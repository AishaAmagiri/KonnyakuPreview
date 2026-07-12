'use strict';

const { KonnyakuError } = require('../errors/errorHandling');

const ALLOWED_TARGETS = Object.freeze(['ja', 'en', 'ko', 'zh-CN', 'zh-TW']);
const ALLOWED_MODES = Object.freeze(['normal', 'cloud']);
const SETTINGS_KEY = 'konnyakuPreview.translationPreferences';

function createTranslationPreferences() {
  let target = 'ja';
  let mode = 'normal';

  function getState() {
    return Object.freeze({ target, mode });
  }

  return Object.freeze({
    getState,

    setTarget(value) {
      if (!ALLOWED_TARGETS.includes(value)) {
        throw new KonnyakuError('invalid-preference');
      }

      target = value;
      return getState();
    },

    setMode(value) {
      if (!ALLOWED_MODES.includes(value)) {
        throw new KonnyakuError('invalid-preference');
      }

      mode = value;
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
