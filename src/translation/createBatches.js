'use strict';

const HARD_MAX_BLOCKS = 100;
const HARD_MAX_CHARACTERS = 30000;

function createBatches(items, options = {}) {
  if (!Array.isArray(items)) {
    throw new TypeError('Translation items must be an array.');
  }

  const maxBlocks = normalizeLimit(options.maxBlocks, HARD_MAX_BLOCKS, 'maxBlocks');
  const maxCharacters = normalizeLimit(options.maxCharacters, HARD_MAX_CHARACTERS, 'maxCharacters');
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
  let currentCharacters = 0;

  for (const item of expandedItems) {
    const characterCount = getItemCharacterCount(item);
    const exceedsBlockLimit = currentBatch.length >= maxBlocks;
    const exceedsCharacterLimit = currentBatch.length > 0 && currentCharacters + characterCount > maxCharacters;
    if (exceedsBlockLimit || exceedsCharacterLimit) {
      batches.push(currentBatch);
      currentBatch = [];
      currentCharacters = 0;
    }
    currentBatch.push(item);
    currentCharacters += characterCount;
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

module.exports = {
  createBatches,
  splitTextSafely,
  countCharacters,
  HARD_MAX_BLOCKS,
  HARD_MAX_CHARACTERS
};
