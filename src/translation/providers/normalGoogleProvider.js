'use strict';

const { KonnyakuError } = require('../../errors/errorHandling');
const {
  isProtectedValueTransport
} = require('../protectedValueTransport');

const TRANSLATE_ENDPOINT = 'https://translate.googleapis.com/translate_a/single';
const MAX_CHARACTERS = 4000;
const MAX_BLOCKS = 10;
const USER_AGENT = 'Mozilla/5.0 Chrome/124.0.0.0 Safari/537.36';
const SEPARATOR_TOKEN_PREFIX = '%1';
const TOKEN_SUFFIX = '%';
const BLOCK_BOUNDARY = '\n\n';

function createNormalGoogleProvider(fetchImpl = globalThis.fetch) {
  assertFetch(fetchImpl);

  return Object.freeze({
    id: 'normal',
    maxBlocks: MAX_BLOCKS,
    maxCharacters: MAX_CHARACTERS,

    getBatchCharacterCount(texts, protectedTokenGroups, protectedValueTransport) {
      validateTexts(texts);
      const tokenGroups = normalizeProtectedTokenGroups(texts, protectedTokenGroups);
      const request = createProtectedRequest(
        texts,
        tokenGroups,
        protectedValueTransport
      );
      return getMaximumProviderRequestCharacterCount(request.providerTexts);
    },

    async translateBatch(texts, options = {}) {
      validateBatch(texts, options.target);

      if (texts.length === 0) {
        return [];
      }

      if (texts.length === 1 && texts[0].length === 0) {
        return [''];
      }

      const tokenGroups = normalizeProtectedTokenGroups(texts, options.protectedTokens);
      const request = createProtectedRequest(
        texts,
        tokenGroups,
        options.protectedValueTransport
      );
      if (request.providerTexts.length === 0) {
        return request.restore([]);
      }

      const providerTextBatches = createProviderTextBatches(request.providerTexts);
      const translatedBatches = [];
      for (const batch of providerTextBatches) {
        translatedBatches.push(await translateProviderTextBatch(batch, {
          fetchImpl,
          target: options.target,
          signal: options.signal
        }));
      }
      return request.restore(translatedBatches.flat());
    },
  });
}

async function translateProviderTextBatch(texts, options) {
  const joined = joinWithSeparators(texts);
  if (texts.length > MAX_BLOCKS || countCharacters(joined.text) > MAX_CHARACTERS) {
    throw new KonnyakuError('invalid-request');
  }

  const url = new URL(TRANSLATE_ENDPOINT);
  url.searchParams.set('client', 'gtx');
  url.searchParams.set('sl', 'auto');
  url.searchParams.set('tl', options.target);
  url.searchParams.set('dt', 't');
  url.searchParams.set('q', joined.text);

  let response;
  try {
    response = await options.fetchImpl(url.toString(), {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'User-Agent': USER_AGENT,
      },
      redirect: 'error',
      signal: options.signal,
    });
  } catch {
    throw new KonnyakuError(
      options.signal && options.signal.aborted
        ? 'request-cancelled'
        : 'translation-request-failed',
    );
  }

  if (!response || response.ok !== true) {
    throw new KonnyakuError('translation-request-failed');
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new KonnyakuError('translation-response-invalid');
  }

  const translatedText = readNormalTranslation(payload);
  return splitTranslatedText(translatedText, joined.separators, texts.length);
}

function createProviderTextBatches(texts) {
  const batches = [];
  let currentBatch = [];

  for (const text of texts) {
    const candidate = [...currentBatch, text];
    if (
      candidate.length > MAX_BLOCKS
      || countCharacters(joinWithSeparators(candidate).text) > MAX_CHARACTERS
    ) {
      if (currentBatch.length === 0) {
        throw new KonnyakuError('invalid-request');
      }
      batches.push(currentBatch);
      currentBatch = [text];
      if (countCharacters(joinWithSeparators(currentBatch).text) > MAX_CHARACTERS) {
        throw new KonnyakuError('invalid-request');
      }
    } else {
      currentBatch = candidate;
    }
  }

  if (currentBatch.length > 0) {
    batches.push(currentBatch);
  }
  return batches;
}

function getMaximumProviderRequestCharacterCount(texts) {
  const batches = createProviderTextBatches(texts);
  return batches.reduce((maximum, batch) => Math.max(
    maximum,
    countCharacters(joinWithSeparators(batch).text)
  ), 0);
}

function normalizeProtectedTokenGroups(texts, protectedTokenGroups) {
  if (protectedTokenGroups === undefined) {
    return texts.map(() => []);
  }
  if (
    !Array.isArray(protectedTokenGroups)
    || protectedTokenGroups.length !== texts.length
    || protectedTokenGroups.some((group) => (
      !Array.isArray(group)
      || group.some((token) => typeof token !== 'string' || token.length === 0)
      || new Set(group).size !== group.length
    ))
  ) {
    throw new KonnyakuError('invalid-request');
  }
  return protectedTokenGroups;
}

function createProtectedRequest(texts, protectedTokenGroups, protectedValueTransport) {
  if (isProtectedValueTransport(protectedValueTransport)) {
    return protectedValueTransport.createRequest(texts, protectedTokenGroups);
  }
  if (protectedTokenGroups.some((group) => group.length > 0)) {
    throw new KonnyakuError('invalid-request');
  }

  const providerTexts = Object.freeze([...texts]);
  return Object.freeze({
    providerTexts,
    restore(translatedTexts) {
      if (
        !Array.isArray(translatedTexts)
        || translatedTexts.length !== providerTexts.length
        || translatedTexts.some((text) => typeof text !== 'string')
      ) {
        throw new KonnyakuError('translation-response-invalid');
      }
      return translatedTexts;
    }
  });
}

function joinWithSeparators(texts) {
  if (texts.length === 0) {
    return { text: '', separators: [] };
  }

  const source = texts.join('');
  const separators = [];
  let candidateIndex = 0;

  for (let separatorIndex = 1; separatorIndex < texts.length; separatorIndex += 1) {
    while (true) {
      const separator = `${SEPARATOR_TOKEN_PREFIX}${candidateIndex}${TOKEN_SUFFIX}`;
      candidateIndex += 1;
      if (!source.includes(separator)) {
        separators.push(separator);
        break;
      }
    }
  }

  let text = texts[0];
  for (let index = 1; index < texts.length; index += 1) {
    text += BLOCK_BOUNDARY + separators[index - 1] + BLOCK_BOUNDARY + texts[index];
  }

  return { text, separators };
}

function splitTranslatedText(translatedText, separators, expectedCount) {
  const separatorPositions = [];
  let previousPosition = -1;

  for (const separator of separators) {
    const separatorIndex = translatedText.indexOf(separator);
    if (separatorIndex < 0) {
      throw new KonnyakuError('translation-response-invalid');
    }
    if (
      translatedText.indexOf(separator, separatorIndex + separator.length) !== -1
      || separatorIndex <= previousPosition
    ) {
      throw new KonnyakuError('translation-response-invalid');
    }
    separatorPositions.push(separatorIndex);
    previousPosition = separatorIndex;
  }

  const results = [];
  let cursor = 0;
  separatorPositions.forEach((separatorPosition, index) => {
    results.push(translatedText.slice(cursor, separatorPosition));
    cursor = separatorPosition + separators[index].length;
  });
  results.push(translatedText.slice(cursor));

  if (results.length !== expectedCount) {
    throw new KonnyakuError('translation-response-invalid');
  }

  return results.map((result, index) => removeTransportBoundary(result, index, results.length));
}

function removeTransportBoundary(text, index, resultCount) {
  let result = text;
  if (index > 0) {
    result = result.replace(/^(?:[ \t]*\r?\n){1,2}[ \t]*/u, '');
  }
  if (index < resultCount - 1) {
    result = result.replace(/[ \t]*(?:\r?\n[ \t]*){1,2}$/u, '');
  }
  return result;
}

function readNormalTranslation(payload) {
  if (!Array.isArray(payload) || !Array.isArray(payload[0])) {
    throw new KonnyakuError('translation-response-invalid');
  }

  const translatedSegments = [];

  for (const segment of payload[0]) {
    if (!Array.isArray(segment) || typeof segment[0] !== 'string') {
      throw new KonnyakuError('translation-response-invalid');
    }

    translatedSegments.push(segment[0]);
  }

  if (translatedSegments.length === 0) {
    throw new KonnyakuError('translation-response-invalid');
  }

  return translatedSegments.join('');
}

function validateBatch(texts, target) {
  if (
    !isValidTexts(texts)
    || typeof target !== 'string'
    || target.length === 0
  ) {
    throw new KonnyakuError('invalid-request');
  }
}

function validateTexts(texts) {
  if (!isValidTexts(texts)) {
    throw new KonnyakuError('invalid-request');
  }
}

function isValidTexts(texts) {
  return (
    Array.isArray(texts)
    && texts.length <= MAX_BLOCKS
    && texts.every((text) => typeof text === 'string')
  );
}

function countCharacters(text) {
  return Array.from(text).length;
}

function assertFetch(fetchImpl) {
  if (typeof fetchImpl !== 'function') {
    throw new KonnyakuError('provider-unavailable');
  }
}

module.exports = {
  createNormalGoogleProvider,
};
