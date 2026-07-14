'use strict';

function isSupportedTextEditor(editor) {
  const document = editor && editor.document;
  return Boolean(
    document
    && typeof document.getText === 'function'
    && document.uri
    && typeof document.uri.toString === 'function'
    && typeof document.languageId === 'string'
  );
}

module.exports = {
  isSupportedTextEditor
};
