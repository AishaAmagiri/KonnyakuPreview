'use strict';

const path = require('node:path');
const { KonnyakuError } = require('../errors/errorHandling');
const { segmentMarkdown } = require('../markdown/segmentMarkdown');
const { toRenderableBlocks } = require('../markdown/toRenderableBlocks');
const { findBlockForLine, findBlockIdsForRange } = require('../tracking/blockMapping');
const { createStaleResultGuard } = require('../tracking/staleResultGuard');
const { translateBlocks } = require('../translation/translationService');
const { createCloudGoogleProvider } = require('../translation/providers/cloudGoogleProvider');
const { createNormalGoogleProvider } = require('../translation/providers/normalGoogleProvider');
const { createWebviewHtml } = require('./createWebviewHtml');

class PreviewController {
  constructor(dependencies) {
    this.vscode = dependencies.vscode;
    this.keyStore = dependencies.keyStore;
    this.preferences = dependencies.preferences;
    this.errorReporter = dependencies.errorReporter;
    this.guard = createStaleResultGuard();
    this.panel = undefined;
    this.panelSubscriptions = [];
    this.current = undefined;
    this.blocks = [];
    this.ready = false;
    this.viewMessage = undefined;
    this.lastRevealMessage = undefined;
    this.lastHighlightMessage = { type: 'highlight', ids: [] };
    this.abortController = undefined;
    this.disposed = false;
  }

  isOpen() {
    return Boolean(this.panel);
  }

  isCurrentDocument(document) {
    return Boolean(
      this.current
      && document
      && document.uri.toString() === this.current.sourceKey
    );
  }

  async open(editor) {
    this.ensurePanel();
    this.panel.reveal(this.vscode.ViewColumn.Beside, true);
    await this.followEditor(editor, true);
  }

  async followEditor(editor, force = false) {
    if (!editor || editor.document.languageId !== 'markdown') {
      return;
    }

    const document = editor.document;
    const sourceKey = document.uri.toString();
    if (
      !force
      && this.current
      && this.current.sourceKey === sourceKey
      && this.current.version === document.version
      && !document.isDirty
    ) {
      this.syncVisibleRanges(editor.visibleRanges);
      this.syncSelection(editor.selection);
      return;
    }

    await this.translateDocument(document);
    if (this.isCurrentDocument(document)) {
      this.syncVisibleRanges(editor.visibleRanges);
      this.syncSelection(editor.selection);
    }
  }

  async refreshDocument(document) {
    if (this.isCurrentDocument(document)) {
      await this.translateDocument(document);
    }
  }

  async refreshCurrentIfCloud() {
    const state = this.preferences.getState();
    if (state.mode === 'cloud' && this.current && this.current.document) {
      await this.translateDocument(this.current.document);
    }
  }

  async updateTargetLanguages(targetLanguages) {
    const before = this.currentPreferenceKey();
    this.preferences.replaceTargetLanguages(targetLanguages);
    this.sendState();
    if (before !== this.currentPreferenceKey() && this.current && this.current.document) {
      await this.translateDocument(this.current.document);
    }
  }

  markDocumentDirty(document) {
    if (!this.isCurrentDocument(document) || !document.isDirty) {
      return;
    }

    this.cancelActiveTranslation();
    this.guard.invalidate();
    this.current.version = document.version;
    this.blocks = [];
    this.lastRevealMessage = undefined;
    this.lastHighlightMessage = { type: 'highlight', ids: [] };
    this.setView({
      type: 'error',
      message: 'Save the Markdown source to refresh Konnyaku Preview.'
    });
  }

  syncVisibleRanges(visibleRanges) {
    if (!Array.isArray(visibleRanges) || visibleRanges.length === 0) {
      return;
    }

    const block = findBlockForLine(this.blocks, visibleRanges[0].start.line);
    if (!block) {
      return;
    }

    this.lastRevealMessage = { type: 'reveal', id: block.id };
    this.post(this.lastRevealMessage);
  }

  syncSelection(selection) {
    let ids = [];
    if (selection && !selection.isEmpty) {
      ids = findBlockIdsForRange(
        this.blocks,
        selection.start.line,
        selection.end.line,
        selection.end.character
      );
    }

    this.lastHighlightMessage = { type: 'highlight', ids };
    this.post(this.lastHighlightMessage);
  }

  ensurePanel() {
    if (this.panel) {
      return;
    }

    this.panel = this.vscode.window.createWebviewPanel(
      'konnyakuPreview',
      'Konnyaku Preview',
      {
        viewColumn: this.vscode.ViewColumn.Beside,
        preserveFocus: true
      },
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: []
      }
    );
    this.ready = false;
    this.panel.webview.html = createWebviewHtml(this.panel.webview);

    this.panelSubscriptions.push(
      this.panel.webview.onDidReceiveMessage((message) => {
        void this.handleWebviewMessage(message);
      }),
      this.panel.onDidDispose(() => {
        this.handlePanelDisposed();
      })
    );
  }

  async handleWebviewMessage(message) {
    if (!message || typeof message !== 'object') {
      return;
    }

    if (message.type === 'ready') {
      this.ready = true;
      this.sendState();
      if (this.viewMessage) this.post(this.viewMessage);
      if (this.lastRevealMessage) this.post(this.lastRevealMessage);
      this.post(this.lastHighlightMessage);
      return;
    }

    if (message.type !== 'setPreference') {
      return;
    }

    const before = this.currentPreferenceKey();
    try {
      if (message.target !== undefined) {
        this.preferences.setTarget(message.target);
      }
      if (message.mode !== undefined) {
        this.preferences.setMode(message.mode);
      }
    } catch (error) {
      this.errorReporter.report(error);
      this.sendState();
      return;
    }

    this.sendState();
    if (before !== this.currentPreferenceKey() && this.current && this.current.document) {
      await this.translateDocument(this.current.document);
    }
  }

  async translateDocument(document) {
    this.ensurePanel();
    this.cancelActiveTranslation();

    const state = this.preferences.getState();
    const sourceKey = document.uri.toString();
    const version = document.version;
    const settingsKey = this.currentPreferenceKey();
    const sourceName = sourceDisplayName(document);
    const token = this.guard.begin(sourceKey, version, settingsKey);

    this.current = { sourceKey, version, sourceName, document };
    this.blocks = [];
    this.lastRevealMessage = undefined;
    this.lastHighlightMessage = { type: 'highlight', ids: [] };
    if (this.panel) {
      this.panel.title = `Konnyaku Preview: ${sourceName}`;
    }
    this.sendState();

    if (document.isUntitled || document.isDirty) {
      this.setView({
        type: 'error',
        message: 'Save the Markdown source to refresh Konnyaku Preview.'
      });
      return;
    }

    const sourceText = document.getText();
    const blocks = segmentMarkdown(sourceText);
    this.blocks = blocks;
    this.setView({ type: 'loading', message: `Translating ${sourceName}…` });
    this.abortController = new AbortController();
    const signal = this.abortController.signal;

    try {
      let provider;
      if (state.mode === 'cloud') {
        const apiKey = await this.keyStore.get();
        if (!this.isResultCurrent(token, document, settingsKey)) {
          return;
        }
        if (!apiKey) {
          throw new KonnyakuError('credential-missing');
        }
        provider = createCloudGoogleProvider(apiKey);
      } else {
        provider = createNormalGoogleProvider();
      }

      const translatedBlocks = await translateBlocks(blocks, provider, {
        target: state.target,
        signal
      });

      if (!this.isResultCurrent(token, document, settingsKey)) {
        return;
      }

      this.blocks = translatedBlocks;
      this.setView({
        type: 'render',
        blocks: toRenderableBlocks(translatedBlocks)
      });
      if (this.lastRevealMessage) this.post(this.lastRevealMessage);
      this.post(this.lastHighlightMessage);
    } catch (error) {
      if (!this.isResultCurrent(token, document, settingsKey)) {
        return;
      }
      const message = this.errorReporter.toUserMessage(error);
      this.setView({ type: 'error', message });
      this.errorReporter.report(error);
    } finally {
      if (this.abortController && this.abortController.signal === signal) {
        this.abortController = undefined;
      }
    }
  }

  isResultCurrent(token, document, settingsKey) {
    return Boolean(
      this.current
      && !document.isDirty
      && document.version === this.current.version
      && this.currentPreferenceKey() === settingsKey
      && this.guard.isCurrent(
        token,
        this.current.sourceKey,
        this.current.version,
        settingsKey
      )
    );
  }

  currentPreferenceKey() {
    const state = this.preferences.getState();
    return `${state.mode}:${state.target}`;
  }

  sendState() {
    const state = this.preferences.getState();
    this.post({
      type: 'state',
      target: state.target,
      mode: state.mode,
      targetLanguages: this.preferences.getTargetLanguages(),
      sourceName: this.current ? this.current.sourceName : ''
    });
  }

  setView(message) {
    this.viewMessage = message;
    this.post(message);
  }

  post(message) {
    if (this.panel && this.ready) {
      void this.panel.webview.postMessage(message);
    }
  }

  cancelActiveTranslation() {
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = undefined;
    }
  }

  handlePanelDisposed() {
    this.cancelActiveTranslation();
    this.guard.invalidate();
    this.panel = undefined;
    this.ready = false;
    this.current = undefined;
    this.blocks = [];
    this.viewMessage = undefined;
    this.lastRevealMessage = undefined;
    this.lastHighlightMessage = { type: 'highlight', ids: [] };
    for (const subscription of this.panelSubscriptions.splice(0)) {
      subscription.dispose();
    }
  }

  dispose() {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.cancelActiveTranslation();
    this.guard.invalidate();
    if (this.panel) {
      this.panel.dispose();
    } else {
      for (const subscription of this.panelSubscriptions.splice(0)) {
        subscription.dispose();
      }
    }
  }
}

function sourceDisplayName(document) {
  const uriPath = document.uri.fsPath || document.uri.path || document.uri.toString();
  return path.basename(uriPath) || 'Markdown';
}

module.exports = {
  PreviewController
};
