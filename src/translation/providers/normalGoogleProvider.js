'use strict';

const { KonnyakuError } = require('../../errors/errorHandling');

const TRANSLATE_ENDPOINT = 'https://translate.googleapis.com/translate_a/single';
const MAX_CHARACTERS = 4000;
const MAX_BLOCKS = 100;
const USER_AGENT = 'Mozilla/5.0 Chrome/124.0.0.0 Safari/537.36';

function createNormalGoogleProvider(fetchImpl = globalThis.fetch) {
  assertFetch(fetchImpl);

  return Object.freeze({
    id: 'normal',
    maxCharacters: MAX_CHARACTERS,

    async translateBatch(texts, options = {}) {
      validateBatch(texts, options.target);

      if (texts.length === 0) {
        return [];
      }

      if (texts.length === 1 && texts[0].length === 0) {
        return [''];
      }

      const joined = joinWithSeparators(texts);
      const url = new URL(TRANSLATE_ENDPOINT);
      url.searchParams.set('client', 'gtx');
      url.searchParams.set('sl', 'auto');
      url.searchParams.set('tl', options.target);
      url.searchParams.set('dt', 't');
      url.searchParams.set('q', joined.text);

      let response;

      try {
        response = await fetchImpl(url.toString(), {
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
    },
  });
}

function joinWithSeparators(texts) {
  const source = texts.join('');
  let namespaceIndex = 0;
  let namespace;

  do {
    namespace = `kp${namespaceIndex.toString(36)}`;
    namespaceIndex += 1;
  } while (source.includes(`\uE000${namespace}:`));

  const separators = texts.slice(1).map(
    (_, index) => `\uE000${namespace}:${index.toString(36)}\uE001`,
  );

  let text = texts[0];
  for (let index = 1; index < texts.length; index += 1) {
    text += separators[index - 1] + texts[index];
  }

  return { text, separators };
}

function splitTranslatedText(translatedText, separators, expectedCount) {
  const results = [];
  let cursor = 0;

  for (const separator of separators) {
    const separatorIndex = translatedText.indexOf(separator, cursor);
    if (separatorIndex < 0) {
      throw new KonnyakuError('translation-response-invalid');
    }

    results.push(translatedText.slice(cursor, separatorIndex));
    cursor = separatorIndex + separator.length;
  }

  results.push(translatedText.slice(cursor));

  if (results.length !== expectedCount) {
    throw new KonnyakuError('translation-response-invalid');
  }

  return results;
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
    !Array.isArray(texts)
    || texts.length > MAX_BLOCKS
    || texts.some((text) => typeof text !== 'string')
    || texts.reduce((total, text) => total + text.length, 0) > MAX_CHARACTERS
    || typeof target !== 'string'
    || target.length === 0
  ) {
    throw new KonnyakuError('invalid-request');
  }
}

function assertFetch(fetchImpl) {
  if (typeof fetchImpl !== 'function') {
    throw new KonnyakuError('provider-unavailable');
  }
}

module.exports = {
  createNormalGoogleProvider,
};
