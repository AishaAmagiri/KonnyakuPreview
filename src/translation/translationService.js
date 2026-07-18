'use strict';

const {
  PROTECTED_VALUE_INTEGRITY_CODES,
  ProtectedValueIntegrityError,
  createProtectedTokenAllocator,
  protectText,
  restoreProtectedText
} = require('../markdown/protectedText');
const {
  createBatches,
  splitTextSafely,
  countCharacters,
  HARD_MAX_BLOCKS,
  HARD_MAX_CHARACTERS
} = require('./createBatches');
const {
  translateBatchWithProtectedValueRecovery
} = require('./protectedValueRecovery');
const {
  createProtectedValueTransport
} = require('./protectedValueTransport');
const {
  createTableCellTranslationPlan
} = require('./tableCellTranslation');

async function translateBlocks(blocks, provider, options = {}) {
  if (!Array.isArray(blocks)) {
    throw new TypeError('Translation blocks must be an array.');
  }
  if (!provider || typeof provider.translateBatch !== 'function') {
    throw new TypeError('Translation provider must implement translateBatch.');
  }

  throwIfAborted(options.signal);
  const target = typeof options.target === 'string' && options.target ? options.target : 'ja';
  const maxBlocks = getProviderLimit(provider.maxBlocks, HARD_MAX_BLOCKS);
  const maxCharacters = getProviderLimit(provider.maxCharacters, HARD_MAX_CHARACTERS);
  const blockParts = blocks.map(() => []);
  const requestItems = [];
  const tablePlansByBlockIndex = new Map();
  const tokenAllocator = createProtectedTokenAllocator(blocks.map((block) => block.text));

  for (let blockIndex = 0; blockIndex < blocks.length;) {
    const block = blocks[blockIndex];
    validateBlock(block, blockIndex);

    const tablePlan = createTableCellTranslationPlan(blocks, blockIndex, {
      target,
      tokenAllocator
    });
    if (tablePlan) {
      for (let tableBlockIndex = blockIndex; tableBlockIndex < tablePlan.nextIndex; tableBlockIndex += 1) {
        tablePlansByBlockIndex.set(tableBlockIndex, tablePlan);
        validateBlock(blocks[tableBlockIndex], tableBlockIndex);
      }
      for (const part of tablePlan.requestParts) {
        blockParts[part.blockIndex].push(part);
        requestItems.push(part);
      }
      blockIndex = tablePlan.nextIndex;
      continue;
    }

    if (!block.translatable || block.text.length === 0) {
      blockIndex += 1;
      continue;
    }

    const chunks = splitTextSafely(block.text, maxCharacters);
    chunks.forEach((sourceText, chunkIndex) => {
      const protectedChunk = protectText(sourceText, tokenAllocator);
      const part = {
        id: block.id,
        blockIndex,
        chunkIndex,
        chunkCount: chunks.length,
        text: protectedChunk.text,
        tokens: protectedChunk.tokens,
        sourceCharacters: countCharacters(sourceText),
        translatedText: sourceText
      };
      blockParts[blockIndex].push(part);

      if (containsUnprotectedProse(protectedChunk.text, protectedChunk.tokens, target)) {
        requestItems.push(part);
      }
    });
    blockIndex += 1;
  }

  const allProtectedPlaceholders = blockParts.flatMap((parts) => (
    parts.flatMap((part) => part.tokens.map((token) => token.placeholder))
  ));
  const allowReorderedProtectedValues = provider.id === 'normal';
  const protectedValueTransport = provider.id === 'normal'
    ? createProtectedValueTransport(
      blockParts.flatMap((parts) => parts.map((part) => ({
        blockIndex: part.blockIndex,
        chunkIndex: part.chunkIndex,
        placeholders: part.tokens.map((token) => token.placeholder)
      })))
    )
    : undefined;

  const getBatchCharacterCount = typeof provider.getBatchCharacterCount === 'function'
    ? (batch) => provider.getBatchCharacterCount(
      batch.map((item) => item.text),
      batch.map((item) => item.tokens.map((token) => token.placeholder)),
      protectedValueTransport
    )
    : undefined;
  const batches = createGroupedBatches(requestItems, {
    maxBlocks,
    maxCharacters,
    getBatchCharacterCount
  });
  const translatedBatches = await Promise.all(batches.map((batch) => (
    translateBatchWithProtectedValueRecovery(
      batch,
      (attemptBatch) => translateBatchAttempt(attemptBatch, provider, {
        target,
        signal: options.signal,
        allProtectedPlaceholders,
        allowReorderedProtectedValues,
        protectedValueTransport
      }),
      {
        enabled: provider.id === 'normal',
        checkAborted: () => throwIfAborted(options.signal),
        onDiagnostic: options.onDiagnostic
      }
    )
  )));

  throwIfAborted(options.signal);
  translatedBatches.forEach((translatedTexts, batchIndex) => {
    const batch = batches[batchIndex];
    translatedTexts.forEach((translatedText, itemIndex) => {
      batch[itemIndex].translatedText = translatedText;
    });
  });

  return blocks.map((block, blockIndex) => {
    const tablePlan = tablePlansByBlockIndex.get(blockIndex);
    if (tablePlan) {
      return {
        ...block,
        translatedText: tablePlan.reconstruct(blockIndex)
      };
    }

    const parts = blockParts[blockIndex];
    const translatedText = parts.length === 0
      ? block.text
      : parts.sort((left, right) => left.chunkIndex - right.chunkIndex)
        .map((part) => part.translatedText)
        .join('');
    return { ...block, translatedText };
  });
}

async function translateBatchAttempt(batch, provider, options) {
  throwIfAborted(options.signal);
  const translated = await provider.translateBatch(
    batch.map((item) => item.text),
    {
      target: options.target,
      signal: options.signal,
      protectedTokens: batch.map((item) => (
        item.tokens.map((token) => token.placeholder)
      )),
      protectedValueTransport: options.protectedValueTransport
    }
  );
  throwIfAborted(options.signal);

  if (!Array.isArray(translated) || translated.length !== batch.length) {
    throw new Error('Translation provider returned an unexpected number of results.');
  }
  if (translated.some((translatedText) => typeof translatedText !== 'string')) {
    throw new Error('Translation provider returned a non-text result.');
  }

  translated.forEach((translatedText, index) => {
    assertProtectedTokenOwnership(
      translatedText,
      batch[index].tokens,
      options.allProtectedPlaceholders
    );
  });

  return translated.map((translatedText, index) => restoreProtectedText(
    translatedText,
    batch[index].tokens,
    { allowReordered: options.allowReorderedProtectedValues }
  ));
}

function assertProtectedTokenOwnership(translatedText, ownedTokens, allPlaceholders) {
  const ownedPlaceholders = new Set(ownedTokens.map((token) => token.placeholder));
  for (const placeholder of allPlaceholders) {
    if (!ownedPlaceholders.has(placeholder) && translatedText.includes(placeholder)) {
      throw new ProtectedValueIntegrityError(
        PROTECTED_VALUE_INTEGRITY_CODES.CROSS_OWNED
      );
    }
  }
}

function containsUnprotectedProse(text, tokens, target) {
  let remaining = text;
  for (const token of tokens) {
    remaining = remaining.replace(token.placeholder, '');
  }
  const value = remaining.trim();
  if (!/[\p{L}\p{N}]/u.test(value)) {
    return false;
  }
  if (target !== 'ja') {
    return true;
  }

  const hasJapanese = /[\u3040-\u30ff\u3400-\u9fff]/u.test(value);
  const hasNonJapaneseLetters = /[A-Za-z\u00c0-\u02af\uac00-\ud7af]/u.test(value);
  return !hasJapanese || hasNonJapaneseLetters;
}

function validateBlock(block, blockIndex) {
  if (!block || (typeof block.id !== 'string' && typeof block.id !== 'number')) {
    throw new TypeError(`Translation block ${blockIndex} must have an id.`);
  }
  if (typeof block.text !== 'string') {
    throw new TypeError(`Translation block ${blockIndex} must have text.`);
  }
}

function getProviderLimit(value, hardMaximum) {
  if (value === undefined) {
    return hardMaximum;
  }
  if (!Number.isInteger(value) || value < 1) {
    throw new RangeError('Provider batch limits must be positive integers.');
  }
  return Math.min(value, hardMaximum);
}

function createGroupedBatches(requestItems, options) {
  const groups = [];
  const groupByKey = new Map();

  for (const item of requestItems) {
    const key = item.batchGroup || 'default';
    if (!groupByKey.has(key)) {
      const group = [];
      groupByKey.set(key, group);
      groups.push(group);
    }
    groupByKey.get(key).push(item);
  }

  return groups.flatMap((group) => createBatches(group, options));
}

function throwIfAborted(signal) {
  if (signal && signal.aborted) {
    const error = new Error('Translation was cancelled.');
    error.name = 'AbortError';
    error.code = 'ABORT_ERR';
    throw error;
  }
}

module.exports = {
  translateBlocks
};
