'use strict';

const {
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
  const tokenAllocator = createProtectedTokenAllocator(blocks.map((block) => block.text));

  blocks.forEach((block, blockIndex) => {
    validateBlock(block, blockIndex);
    if (!block.translatable || block.text.length === 0) {
      return;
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
  });

  const allProtectedPlaceholders = blockParts.flatMap((parts) => (
    parts.flatMap((part) => part.tokens.map((token) => token.placeholder))
  ));
  const allowReorderedProtectedValues = provider.id === 'normal';

  const getBatchCharacterCount = typeof provider.getBatchCharacterCount === 'function'
    ? (batch) => provider.getBatchCharacterCount(
      batch.map((item) => item.text),
      batch.map((item) => item.tokens.map((token) => token.placeholder))
    )
    : undefined;
  const batches = createBatches(requestItems, {
    maxBlocks,
    maxCharacters,
    getBatchCharacterCount
  });
  await Promise.all(batches.map(async (batch) => {
    throwIfAborted(options.signal);
    const translated = await provider.translateBatch(
      batch.map((item) => item.text),
      {
        target,
        signal: options.signal,
        protectedTokens: batch.map((item) => (
          item.tokens.map((token) => token.placeholder)
        ))
      }
    );
    throwIfAborted(options.signal);
    if (!Array.isArray(translated) || translated.length !== batch.length) {
      throw new Error('Translation provider returned an unexpected number of results.');
    }

    translated.forEach((translatedText, index) => {
      if (typeof translatedText !== 'string') {
        throw new Error('Translation provider returned a non-text result.');
      }
      assertProtectedTokenOwnership(
        translatedText,
        batch[index].tokens,
        allProtectedPlaceholders
      );
      batch[index].translatedText = restoreProtectedText(
        translatedText,
        batch[index].tokens,
        { allowReordered: allowReorderedProtectedValues }
      );
    });
  }));

  throwIfAborted(options.signal);
  return blocks.map((block, blockIndex) => {
    const parts = blockParts[blockIndex];
    const translatedText = parts.length === 0
      ? block.text
      : parts.sort((left, right) => left.chunkIndex - right.chunkIndex)
        .map((part) => part.translatedText)
        .join('');
    return { ...block, translatedText };
  });
}

function assertProtectedTokenOwnership(translatedText, ownedTokens, allPlaceholders) {
  const ownedPlaceholders = new Set(ownedTokens.map((token) => token.placeholder));
  for (const placeholder of allPlaceholders) {
    if (!ownedPlaceholders.has(placeholder) && translatedText.includes(placeholder)) {
      throw new Error('Translation moved a protected value across blocks or chunks.');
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
