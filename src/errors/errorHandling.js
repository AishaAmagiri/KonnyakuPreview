'use strict';

const {
  ProtectedValueIntegrityError,
  isProtectedValueIntegrityCode
} = require('../markdown/protectedText');

const DEFAULT_ERROR_CODE = 'unexpected';
const RECOVERY_ACTIONS = new Set(['split', 'retry', 'exhausted']);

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
  constructor(code = DEFAULT_ERROR_CODE, diagnostic) {
    const safeCode = Object.prototype.hasOwnProperty.call(ERROR_MESSAGES, code)
      ? code
      : DEFAULT_ERROR_CODE;

    super(ERROR_MESSAGES[safeCode]);
    this.name = 'KonnyakuError';
    this.code = safeCode;
    this.diagnostic = safeCode === 'translation-response-invalid'
      ? normalizeProtectedDiagnostic(diagnostic)
      : undefined;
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
        appendProtectedDiagnostic(outputChannel, safeError.diagnostic);
      }

      return vscode.window.showErrorMessage(
        `Konnyaku Preview: ${safeError.message}`,
      );
    },
  });
}

function getSafeError(error) {
  if (error instanceof KonnyakuError) {
    return new KonnyakuError(error.code, error.diagnostic);
  }
  if (error instanceof ProtectedValueIntegrityError) {
    return new KonnyakuError('translation-response-invalid', {
      reason: error.code,
      recovery: []
    });
  }
  return new KonnyakuError(DEFAULT_ERROR_CODE);
}

function normalizeProtectedDiagnostic(diagnostic) {
  if (!diagnostic || !isProtectedValueIntegrityCode(diagnostic.reason)) {
    return undefined;
  }

  const recovery = Array.isArray(diagnostic.recovery)
    ? diagnostic.recovery.map(normalizeRecoveryEvent).filter(Boolean)
    : [];
  return Object.freeze({
    reason: diagnostic.reason,
    recovery: Object.freeze(recovery)
  });
}

function normalizeRecoveryEvent(event) {
  if (
    !event
    || !isProtectedValueIntegrityCode(event.reason)
    || !RECOVERY_ACTIONS.has(event.action)
    || !Number.isInteger(event.batchItemCount)
    || event.batchItemCount < 1
    || !Number.isInteger(event.splitDepth)
    || event.splitDepth < 0
    || !Number.isInteger(event.retryAttempt)
    || event.retryAttempt < 0
  ) {
    return undefined;
  }

  return Object.freeze({
    reason: event.reason,
    action: event.action,
    batchItemCount: event.batchItemCount,
    splitDepth: event.splitDepth,
    retryAttempt: event.retryAttempt
  });
}

function appendProtectedDiagnostic(outputChannel, diagnostic) {
  if (!diagnostic) {
    return;
  }
  if (diagnostic.recovery.length === 0) {
    outputChannel.appendLine(`[${diagnostic.reason}] action=rejected`);
    return;
  }

  for (const event of diagnostic.recovery) {
    outputChannel.appendLine(
      `[${event.reason}] action=${event.action}`
      + ` batchItemCount=${event.batchItemCount}`
      + ` splitDepth=${event.splitDepth}`
      + ` retryAttempt=${event.retryAttempt}`
      + ` exhausted=${event.action === 'exhausted'}`
    );
  }
}

module.exports = {
  KonnyakuError,
  createErrorReporter,
};
