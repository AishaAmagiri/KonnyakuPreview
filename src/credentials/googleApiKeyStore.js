'use strict';

const { KonnyakuError } = require('../errors/errorHandling');

const GOOGLE_BASIC_API_KEY_SECRET_ID = 'konnyakuPreview.googleBasicApiKey';
const CONTROL_CHARACTER = /\p{Cc}/u;

const INPUT_OPTIONS = Object.freeze({
  title: 'Konnyaku Preview: Set Google Translation API Key',
  prompt: 'Enter the API key to save in VS Code secure storage.',
  password: true,
  ignoreFocusOut: true,
});

const SAVED_MESSAGE = 'Konnyaku Preview: Google Translation API key saved.';
const SAVE_FAILED_MESSAGE = 'Konnyaku Preview: Google Translation API key could not be saved.';
const DELETED_MESSAGE = 'Konnyaku Preview: Google Translation API key deleted.';
const DELETE_FAILED_MESSAGE = 'Konnyaku Preview: Google Translation API key could not be deleted.';
const INVALID_MESSAGE = 'Konnyaku Preview: Enter a valid Google Translation API key.';

function createGoogleApiKeyStore(vscode, secretStorage) {
  if (!vscode || !vscode.window) {
    throw new TypeError('A VS Code window API is required.');
  }

  if (
    !secretStorage
    || typeof secretStorage.get !== 'function'
    || typeof secretStorage.store !== 'function'
    || typeof secretStorage.delete !== 'function'
  ) {
    throw new TypeError('VS Code SecretStorage is required.');
  }

  return Object.freeze({
    async get() {
      let apiKey;

      try {
        apiKey = await secretStorage.get(GOOGLE_BASIC_API_KEY_SECRET_ID);
      } catch {
        throw new KonnyakuError('credential-read-failed');
      }

      if (apiKey === undefined) {
        return undefined;
      }

      if (!isValidApiKey(apiKey)) {
        throw new KonnyakuError('credential-read-failed');
      }

      return apiKey;
    },

    async promptAndStore() {
      let apiKey;

      try {
        apiKey = await vscode.window.showInputBox(INPUT_OPTIONS);
      } catch {
        await vscode.window.showErrorMessage(SAVE_FAILED_MESSAGE);
        return false;
      }

      if (apiKey === undefined) {
        return false;
      }

      if (!isValidApiKey(apiKey)) {
        await vscode.window.showErrorMessage(INVALID_MESSAGE);
        return false;
      }

      try {
        await secretStorage.store(GOOGLE_BASIC_API_KEY_SECRET_ID, apiKey);
      } catch {
        await vscode.window.showErrorMessage(SAVE_FAILED_MESSAGE);
        return false;
      }

      await vscode.window.showInformationMessage(SAVED_MESSAGE);
      return true;
    },

    async delete() {
      try {
        await secretStorage.delete(GOOGLE_BASIC_API_KEY_SECRET_ID);
      } catch {
        await vscode.window.showErrorMessage(DELETE_FAILED_MESSAGE);
        return false;
      }

      await vscode.window.showInformationMessage(DELETED_MESSAGE);
      return true;
    },
  });
}

function isValidApiKey(value) {
  return (
    typeof value === 'string'
    && value.length > 0
    && value === value.trim()
    && !CONTROL_CHARACTER.test(value)
  );
}

module.exports = {
  GOOGLE_BASIC_API_KEY_SECRET_ID,
  createGoogleApiKeyStore,
};
