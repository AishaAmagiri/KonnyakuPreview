'use strict';

const vscode = require('vscode');
const { registerCommands } = require('./commands/registerCommands');
const { createGoogleApiKeyStore } = require('./credentials/googleApiKeyStore');
const { createErrorReporter } = require('./errors/errorHandling');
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
  const preferences = createTranslationPreferences();
  const previewController = new PreviewController({
    vscode,
    keyStore,
    preferences,
    errorReporter
  });

  context.subscriptions.push(
    outputChannel,
    previewController,
    ...registerCommands(vscode, {
      previewController,
      keyStore,
      errorReporter
    }),
    registerSourceTracking(vscode, previewController)
  );
}

function deactivate() {}

module.exports = {
  activate,
  deactivate
};
