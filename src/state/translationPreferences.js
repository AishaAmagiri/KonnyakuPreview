'use strict';

const { KonnyakuError } = require('../errors/errorHandling');
const {
  DEFAULT_TARGET_LANGUAGES,
  canonicalizeLanguageCode,
  normalizeTargetLanguages
} = require('./targetLanguageSettings');

const ALLOWED_MODES = Object.freeze(['normal', 'cloud']);
const SETTINGS_KEY = 'konnyakuPreview.translationPreferences';

function validateMode(value) {
  if (!ALLOWED_MODES.includes(value)) {
    throw new KonnyakuError('invalid-preference');
  }

  return value;
}

function createTranslationPreferences(savedState = {}, configuredTargets = DEFAULT_TARGET_LANGUAGES) {
  let targetLanguages = normalizeTargetLanguages(configuredTargets).languages;
  let target = normalizeSavedTarget(savedState.target, targetLanguages);
  let mode = validateMode(savedState.mode === undefined ? 'normal' : savedState.mode);

  function getState() {
    return Object.freeze({ target, mode });
  }

  return Object.freeze({
    getState,

    getTargetLanguages() {
      return Object.freeze([...targetLanguages]);
    },

    setTarget(value) {
      const canonical = canonicalizeLanguageCode(value);
      if (canonical === 'ko' && !targetLanguages.includes(canonical)) {
        target = fallbackTarget(targetLanguages);
        return getState();
      }
      if (!canonical || !targetLanguages.includes(canonical)) {
        throw new KonnyakuError('invalid-preference');
      }
      target = canonical;
      return getState();
    },

    replaceTargetLanguages(value) {
      targetLanguages = normalizeTargetLanguages(value).languages;
      target = normalizeSavedTarget(target, targetLanguages);
      return getState();
    },

    setMode(value) {
      mode = validateMode(value);
      return getState();
    },

    getSettingsKey() {
      return `${SETTINGS_KEY}:${mode}:${target}`;
    },
  });
}

function normalizeSavedTarget(value, targetLanguages) {
  const canonical = canonicalizeLanguageCode(value === undefined ? 'ja' : value);
  return canonical && targetLanguages.includes(canonical)
    ? canonical
    : fallbackTarget(targetLanguages);
}

function fallbackTarget(targetLanguages) {
  return targetLanguages.includes('ja') ? 'ja' : targetLanguages[0];
}

module.exports = {
  ALLOWED_MODES,
  createTranslationPreferences,
};
