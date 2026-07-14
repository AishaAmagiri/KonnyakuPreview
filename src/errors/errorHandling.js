'use strict';

const DEFAULT_ERROR_CODE = 'unexpected';

const ERROR_MESSAGES = Object.freeze({
  'text-editor-required': 'Open a document in VS Code\'s normal text editor before running Konnyaku Preview.',
  'invalid-request': 'The translation request was invalid.',
  'provider-unavailable': 'The selected translation service is unavailable.',
  'translation-request-failed': 'The translation service request failed.',
  'translation-response-invalid': 'The translation service returned an invalid response.',
  'request-cancelled': 'The translation request was cancelled.',
  'credential-invalid': 'The Google Translation API key is invalid.',
  'credential-missing': 'Set a Google Translation API key before using cloud mode.',
  'credential-read-failed': 'The Google Translation API key could not be read from secure storage.',
  'credential-write-failed': 'The Google Translation API key could not be saved to secure storage.',
  'credential-delete-failed': 'The Google Translation API key could not be deleted from secure storage.',
  'invalid-preference': 'The selected translation setting is not supported.',
  'target-languages-configuration-invalid': 'The target-language setting is invalid. Using Japanese and English.',
  [DEFAULT_ERROR_CODE]: 'An unexpected error prevented Konnyaku Preview from updating.',
});

class KonnyakuError extends Error {
  constructor(code = DEFAULT_ERROR_CODE) {
    const safeCode = Object.prototype.hasOwnProperty.call(ERROR_MESSAGES, code)
      ? code
      : DEFAULT_ERROR_CODE;

    super(ERROR_MESSAGES[safeCode]);
    this.name = 'KonnyakuError';
    this.code = safeCode;
  }
}

function createErrorReporter(vscode, outputChannel) {
  if (!vscode || !vscode.window || typeof vscode.window.showErrorMessage !== 'function') {
    throw new TypeError('A VS Code window API is required.');
  }

  return Object.freeze({
    toUserMessage(error) {
      return getSafeError(error).message;
    },

    report(error) {
      const safeError = getSafeError(error);

      if (outputChannel && typeof outputChannel.appendLine === 'function') {
        outputChannel.appendLine(`[${safeError.code}] ${safeError.message}`);
      }

      return vscode.window.showErrorMessage(
        `Konnyaku Preview: ${safeError.message}`,
      );
    },
  });
}

function getSafeError(error) {
  return error instanceof KonnyakuError
    ? new KonnyakuError(error.code)
    : new KonnyakuError(DEFAULT_ERROR_CODE);
}

module.exports = {
  KonnyakuError,
  createErrorReporter,
};
