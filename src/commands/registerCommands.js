'use strict';

const { KonnyakuError } = require('../errors/errorHandling');

function isMarkdownEditor(editor) {
  return Boolean(editor && editor.document && editor.document.languageId === 'markdown');
}

function registerCommands(vscode, dependencies) {
  const { previewController, keyStore, errorReporter } = dependencies;

  const open = vscode.commands.registerCommand('konnyakuPreview.open', async () => {
    const editor = vscode.window.activeTextEditor;
    if (!isMarkdownEditor(editor)) {
      errorReporter.report(new KonnyakuError('markdown-source-required'));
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
