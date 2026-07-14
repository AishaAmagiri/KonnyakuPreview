'use strict';

const { isSupportedTextEditor } = require('./isSupportedTextEditor');

function registerSourceTracking(vscode, previewController) {
  let visibleRangeTimer;
  let pendingVisibleEditor;

  const activeEditorSubscription = vscode.window.onDidChangeActiveTextEditor((editor) => {
    if (previewController.isOpen() && isSupportedTextEditor(editor)) {
      void previewController.followEditor(editor);
    }
  });

  const visibleRangeSubscription = vscode.window.onDidChangeTextEditorVisibleRanges((event) => {
    if (!previewController.isCurrentDocument(event.textEditor.document)) {
      return;
    }

    pendingVisibleEditor = event.textEditor;
    if (visibleRangeTimer) {
      clearTimeout(visibleRangeTimer);
    }
    visibleRangeTimer = setTimeout(() => {
      const editor = pendingVisibleEditor;
      pendingVisibleEditor = undefined;
      visibleRangeTimer = undefined;
      if (editor) {
        previewController.syncVisibleRanges(editor.visibleRanges);
      }
    }, 50);
  });

  const selectionSubscription = vscode.window.onDidChangeTextEditorSelection((event) => {
    if (previewController.isCurrentDocument(event.textEditor.document)) {
      previewController.syncSelection(event.selections[0]);
    }
  });

  const saveSubscription = vscode.workspace.onDidSaveTextDocument((document) => {
    if (previewController.isCurrentDocument(document)) {
      void previewController.refreshDocument(document);
    }
  });

  const changeSubscription = vscode.workspace.onDidChangeTextDocument((event) => {
    if (previewController.isCurrentDocument(event.document)) {
      previewController.scheduleDocumentRefresh(event.document);
    }
  });

  return {
    dispose() {
      if (visibleRangeTimer) {
        clearTimeout(visibleRangeTimer);
      }
      activeEditorSubscription.dispose();
      visibleRangeSubscription.dispose();
      selectionSubscription.dispose();
      saveSubscription.dispose();
      changeSubscription.dispose();
    }
  };
}

module.exports = {
  registerSourceTracking
};
