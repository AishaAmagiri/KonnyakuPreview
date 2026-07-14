'use strict';

const { KonnyakuError } = require('../../errors/errorHandling');

const TRANSLATE_ENDPOINT = 'https://translation.googleapis.com/language/translate/v2';
const MAX_CHARACTERS = 30000;
const MAX_BLOCKS = 100;
const CONTROL_CHARACTER = /\p{Cc}/u;

function createCloudGoogleProvider(apiKey, fetchImpl = globalThis.fetch) {
  if (!isValidApiKey(apiKey)) {
    throw new KonnyakuError('credential-invalid');
  }

  assertFetch(fetchImpl);

  return Object.freeze({
    id: 'cloud',
    maxCharacters: MAX_CHARACTERS,

    async translateBatch(texts, options = {}) {
      validateBatch(texts, options.target, MAX_CHARACTERS);

      if (texts.length === 0) {
        return [];
      }

      let response;

      try {
        response = await fetchImpl(TRANSLATE_ENDPOINT, {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json; charset=utf-8',
            'X-Goog-Api-Key': apiKey,
          },
          redirect: 'error',
          signal: options.signal,
          body: JSON.stringify({
            q: texts,
            target: options.target,
            format: 'text',
          }),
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

      return readCloudTranslations(payload, texts.length);
    },
  });
}

function readCloudTranslations(payload, expectedCount) {
  const translations = (
    isRecord(payload)
    && isRecord(payload.data)
    && Array.isArray(payload.data.translations)
  )
    ? payload.data.translations
    : undefined;

  if (!translations || translations.length !== expectedCount) {
    throw new KonnyakuError('translation-response-invalid');
  }

  return translations.map((translation) => {
    if (!isRecord(translation) || typeof translation.translatedText !== 'string') {
      throw new KonnyakuError('translation-response-invalid');
    }

    return translation.translatedText;
  });
}

function validateBatch(texts, target, maxCharacters) {
  if (
    !Array.isArray(texts)
    || texts.length > MAX_BLOCKS
    || texts.some((text) => typeof text !== 'string')
    || texts.reduce((total, text) => total + text.length, 0) > maxCharacters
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

function isValidApiKey(value) {
  return (
    typeof value === 'string'
    && value.length > 0
    && value === value.trim()
    && !CONTROL_CHARACTER.test(value)
  );
}

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

module.exports = {
  createCloudGoogleProvider,
};
