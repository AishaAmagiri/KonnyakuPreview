'use strict';

const HARD_MAX_BLOCKS = 100;
const HARD_MAX_CHARACTERS = 30000;

function createBatches(items, options = {}) {
  if (!Array.isArray(items)) {
    throw new TypeError('Translation items must be an array.');
  }

  const maxBlocks = normalizeLimit(options.maxBlocks, HARD_MAX_BLOCKS, 'maxBlocks');
  const maxCharacters = normalizeLimit(options.maxCharacters, HARD_MAX_CHARACTERS, 'maxCharacters');
  const getBatchCharacterCount = normalizeBatchMeasure(options.getBatchCharacterCount);
  const expandedItems = [];

  for (const item of items) {
    validateItem(item);
    const characterCount = getItemCharacterCount(item);
    if (characterCount <= maxCharacters) {
      expandedItems.push(item);
      continue;
    }

    if (item.sourceCharacters !== undefined && item.sourceCharacters !== countCharacters(item.text)) {
      throw new Error('An already-protected oversized translation item cannot be split safely.');
    }

    const chunks = splitTextSafely(item.text, maxCharacters);
    chunks.forEach((text, chunkIndex) => {
      expandedItems.push({
        ...item,
        text,
        sourceCharacters: countCharacters(text),
        chunkIndex,
        chunkCount: chunks.length
      });
    });
  }

  const batches = [];
  let currentBatch = [];

  for (const item of expandedItems) {
    if (currentBatch.length >= maxBlocks) {
      batches.push(currentBatch);
      currentBatch = [];
    }

    const candidateBatch = [...currentBatch, item];
    if (measureBatch(candidateBatch, getBatchCharacterCount) > maxCharacters) {
      if (currentBatch.length === 0) {
        throw new RangeError('A single translation item exceeds the effective request limit.');
      }
      batches.push(currentBatch);
      currentBatch = [item];
      if (measureBatch(currentBatch, getBatchCharacterCount) > maxCharacters) {
        throw new RangeError('A single translation item exceeds the effective request limit.');
      }
    } else {
      currentBatch = candidateBatch;
    }
  }

  if (currentBatch.length > 0) {
    batches.push(currentBatch);
  }
  return batches;
}

function splitTextSafely(text, maxCharacters) {
  if (typeof text !== 'string') {
    throw new TypeError('Text to split must be a string.');
  }
  const limit = normalizeLimit(maxCharacters, HARD_MAX_CHARACTERS, 'maxCharacters');
  const characters = Array.from(text);
  if (characters.length <= limit) {
    return [text];
  }

  const chunks = [];
  let cursor = 0;
  while (cursor < characters.length) {
    const remaining = characters.length - cursor;
    if (remaining <= limit) {
      chunks.push(characters.slice(cursor).join(''));
      break;
    }

    let cut = cursor + limit;
    const earliestPreferredCut = cursor + Math.floor(limit * 0.6);
    for (let candidate = cut; candidate > earliestPreferredCut; candidate -= 1) {
      const previous = characters[candidate - 1];
      if (/\s/u.test(previous) || /[.!?。！？;；:：,，]/u.test(previous)) {
        cut = candidate;
        break;
      }
    }
    chunks.push(characters.slice(cursor, cut).join(''));
    cursor = cut;
  }
  return chunks;
}

function countCharacters(text) {
  return Array.from(text).length;
}

function normalizeLimit(value, hardMaximum, name) {
  if (value === undefined) {
    return hardMaximum;
  }
  if (!Number.isInteger(value) || value < 1) {
    throw new RangeError(`${name} must be a positive integer.`);
  }
  return Math.min(value, hardMaximum);
}

function validateItem(item) {
  if (!item || (typeof item.id !== 'string' && typeof item.id !== 'number')) {
    throw new TypeError('Each translation item must have an id.');
  }
  if (typeof item.text !== 'string') {
    throw new TypeError('Each translation item must have text.');
  }
  if (item.sourceCharacters !== undefined &&
      (!Number.isInteger(item.sourceCharacters) || item.sourceCharacters < 0)) {
    throw new TypeError('sourceCharacters must be a non-negative integer when provided.');
  }
}

function getItemCharacterCount(item) {
  return item.sourceCharacters === undefined ? countCharacters(item.text) : item.sourceCharacters;
}

function normalizeBatchMeasure(value) {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== 'function') {
    throw new TypeError('getBatchCharacterCount must be a function when provided.');
  }
  return value;
}

function measureBatch(batch, getBatchCharacterCount) {
  const characterCount = getBatchCharacterCount
    ? getBatchCharacterCount(batch)
    : batch.reduce((total, item) => total + getItemCharacterCount(item), 0);

  if (!Number.isInteger(characterCount) || characterCount < 0) {
    throw new TypeError('The effective batch character count must be a non-negative integer.');
  }
  return characterCount;
}

module.exports = {
  createBatches,
  splitTextSafely,
  countCharacters,
  HARD_MAX_BLOCKS,
  HARD_MAX_CHARACTERS
};
