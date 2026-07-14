'use strict';

const vscode = require('vscode');
const { registerCommands } = require('./commands/registerCommands');
const { createGoogleApiKeyStore } = require('./credentials/googleApiKeyStore');
const { KonnyakuError, createErrorReporter } = require('./errors/errorHandling');
const {
  observeTargetLanguageChanges,
  readTargetLanguages
} = require('./state/targetLanguageSettings');
const { createTranslationPreferences } = require('./state/translationPreferences');
const { registerSourceTracking } = require('./tracking/registerSourceTracking');
const { PreviewController } = require('./webview/previewController');

/**
 * @param {import('vscode').ExtensionContext} context
 */
function activate(context) {
  const outputChannel = vscode.window.createOutputChannel('Konnyaku Preview');
  const errorReporter = createErrorReporter(vscode, outputChannel);
  const keyStore = createGoogleApiKeyStore(vscode, context.secrets);
  const initialTargetLanguages = readTargetLanguages(vscode);
  const preferences = createTranslationPreferences({}, initialTargetLanguages.languages);
  const previewController = new PreviewController({
    vscode,
    keyStore,
    preferences,
    errorReporter
  });
  reportInvalidTargetLanguages(initialTargetLanguages, errorReporter);
  const targetLanguageSubscription = observeTargetLanguageChanges(
    vscode,
    (result) => {
      reportInvalidTargetLanguages(result, errorReporter);
      void previewController.updateTargetLanguages(result.languages);
    }
  );

  context.subscriptions.push(
    outputChannel,
    previewController,
    targetLanguageSubscription,
    ...registerCommands(vscode, {
      previewController,
      keyStore,
      errorReporter
    }),
    registerSourceTracking(vscode, previewController)
  );
}

function reportInvalidTargetLanguages(result, errorReporter) {
  if (!result.valid) {
    void errorReporter.report(new KonnyakuError('target-languages-configuration-invalid'));
  }
}

function deactivate() {}

module.exports = {
  activate,
  deactivate
};
