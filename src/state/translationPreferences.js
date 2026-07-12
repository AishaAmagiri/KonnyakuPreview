'use strict';

const { KonnyakuError } = require('../errors/errorHandling');

const ALLOWED_TARGETS = Object.freeze(['ja', 'en', 'zh-CN', 'zh-TW']);
const ALLOWED_MODES = Object.freeze(['normal', 'cloud']);
const SETTINGS_KEY = 'konnyakuPreview.translationPreferences';

function normalizeTarget(value) {
  if (value === 'ko') {
    return 'ja';
  }

  if (!ALLOWED_TARGETS.includes(value)) {
    throw new KonnyakuError('invalid-preference');
  }

  return value;
}

function validateMode(value) {
  if (!ALLOWED_MODES.includes(value)) {
    throw new KonnyakuError('invalid-preference');
  }

  return value;
}

function createTranslationPreferences(savedState = {}) {
  let target = normalizeTarget(savedState.target === undefined ? 'ja' : savedState.target);
  let mode = validateMode(savedState.mode === undefined ? 'normal' : savedState.mode);

  function getState() {
    return Object.freeze({ target, mode });
  }

  return Object.freeze({
    getState,

    setTarget(value) {
      target = normalizeTarget(value);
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

module.exports = {
  ALLOWED_MODES,
  ALLOWED_TARGETS,
  createTranslationPreferences,
};
