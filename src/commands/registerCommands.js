'use strict';

const { KonnyakuError } = require('../errors/errorHandling');
const { isSupportedTextEditor } = require('../tracking/isSupportedTextEditor');

function registerCommands(vscode, dependencies) {
  const { previewController, keyStore, errorReporter } = dependencies;

  const open = vscode.commands.registerCommand('konnyakuPreview.open', async () => {
    const editor = vscode.window.activeTextEditor;
    if (!isSupportedTextEditor(editor)) {
      errorReporter.report(new KonnyakuError('text-editor-required'));
      return;
    }

    await previewController.open(editor);
  });

  const setGoogleBasicApiKey = vscode.commands.registerCommand(
    'konnyakuPreview.setGoogleBasicApiKey',
    async () => {
      const stored = await keyStore.promptAndStore();
      if (stored) {
        await previewController.refreshCurrentIfCloud();
      }
    }
  );

  const deleteGoogleBasicApiKey = vscode.commands.registerCommand(
    'konnyakuPreview.deleteGoogleBasicApiKey',
    async () => {
      await keyStore.delete();
      await previewController.refreshCurrentIfCloud();
    }
  );

  return [open, setGoogleBasicApiKey, deleteGoogleBasicApiKey];
}

module.exports = {
  registerCommands
};
