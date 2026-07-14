'use strict';

const path = require('node:path');
const { KonnyakuError } = require('../errors/errorHandling');
const { segmentMarkdown } = require('../markdown/segmentMarkdown');
const { toRenderableBlocks } = require('../markdown/toRenderableBlocks');
const { segmentGenericText } = require('../text/segmentGenericText');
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
    this.createCloudProvider = dependencies.createCloudProvider || createCloudGoogleProvider;
    this.createNormalProvider = dependencies.createNormalProvider || createNormalGoogleProvider;
    this.setTimer = dependencies.setTimeout || setTimeout;
    this.clearTimer = dependencies.clearTimeout || clearTimeout;
    this.guard = createStaleResultGuard();
    this.panel = undefined;
    this.panelSubscriptions = [];
    this.current = undefined;
    this.blocks = [];
    this.ready = false;
    this.viewMessage = undefined;
    this.lastRevealMessage = undefined;
    this.lastHighlightMessage = { type: 'highlight', ids: [] };
    this.visibleRanges = undefined;
    this.selection = undefined;
    this.abortController = undefined;
    this.activeTranslation = undefined;
    this.editDebounceTimer = undefined;
    this.scheduledRefresh = undefined;
    this.lastRendered = undefined;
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
    if (!editor || !editor.document || typeof editor.document.getText !== 'function') {
      return;
    }

    const document = editor.document;
    const sourceKey = document.uri.toString();
    if (
      !force
      && this.current
      && this.current.sourceKey === sourceKey
      && this.isDocumentVersionHandled(document)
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
    if (!this.isCurrentDocument(document) || this.isDocumentVersionHandled(document)) {
      return;
    }
    await this.translateDocument(document);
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

  scheduleDocumentRefresh(document) {
    if (!this.isCurrentDocument(document)) {
      return;
    }

    this.clearScheduledRefresh();
    this.cancelActiveTranslation();
    this.guard.invalidate();
    this.current.version = document.version;
    this.current.document = document;
    const scheduled = {
      sourceKey: document.uri.toString(),
      documentKey: documentIdentity(document),
      version: document.version,
      settingsKey: this.currentPreferenceKey(),
      document
    };
    this.scheduledRefresh = scheduled;
    this.editDebounceTimer = this.setTimer(() => {
      this.editDebounceTimer = undefined;
      if (this.scheduledRefresh !== scheduled) {
        return;
      }
      this.scheduledRefresh = undefined;
      if (
        this.isCurrentDocument(document)
        && documentIdentity(document) === scheduled.documentKey
        && document.version === scheduled.version
        && this.currentPreferenceKey() === scheduled.settingsKey
      ) {
        void this.translateDocument(document);
      }
    }, 500);
  }

  syncVisibleRanges(visibleRanges) {
    this.visibleRanges = visibleRanges;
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
    this.selection = selection;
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
    this.clearScheduledRefresh();
    this.cancelActiveTranslation();

    const state = this.preferences.getState();
    const sourceKey = document.uri.toString();
    const documentKey = documentIdentity(document);
    const sourceChanged = !this.current || this.current.documentKey !== documentKey;
    const version = document.version;
    const settingsKey = this.currentPreferenceKey();
    const sourceName = sourceDisplayName(document);
    const token = this.guard.begin(documentKey, version, settingsKey);

    if (sourceChanged) {
      this.setView({ type: 'loading', message: `Translating ${sourceName}…` });
    }
    this.current = {
      sourceKey,
      documentKey,
      languageId: document.languageId,
      version,
      sourceName,
      document
    };
    if (sourceChanged) {
      this.blocks = [];
      this.lastRendered = undefined;
      this.lastRevealMessage = undefined;
      this.lastHighlightMessage = { type: 'highlight', ids: [] };
      this.visibleRanges = undefined;
      this.selection = undefined;
    }
    if (this.panel) {
      this.panel.title = `Konnyaku Preview: ${sourceName}`;
    }
    this.sendState();

    const sourceText = document.getText();
    const blocks = document.languageId === 'markdown'
      ? segmentMarkdown(sourceText)
      : segmentGenericText(sourceText, document.languageId);
    const keepRenderedView = Boolean(
      !sourceChanged
      && this.lastRendered
      && this.lastRendered.sourceKey === sourceKey
      && this.viewMessage
      && this.viewMessage.type === 'render'
    );
    if (!sourceChanged && !keepRenderedView) {
      this.setView({ type: 'loading', message: `Translating ${sourceName}…` });
    }
    this.abortController = new AbortController();
    const signal = this.abortController.signal;
    this.activeTranslation = { sourceKey, documentKey, version, settingsKey, signal };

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
        provider = this.createCloudProvider(apiKey);
      } else {
        provider = this.createNormalProvider();
      }

      const translatedBlocks = await translateBlocks(blocks, provider, {
        target: state.target,
        signal
      });

      if (!this.isResultCurrent(token, document, settingsKey)) {
        return;
      }

      this.blocks = translatedBlocks;
      this.lastRendered = { sourceKey, documentKey, version, settingsKey };
      this.setView({
        type: 'render',
        blocks: toRenderableBlocks(translatedBlocks)
      });
      if (this.visibleRanges) {
        this.syncVisibleRanges(this.visibleRanges);
      }
      if (this.selection !== undefined) {
        this.syncSelection(this.selection);
      }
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
      if (this.activeTranslation && this.activeTranslation.signal === signal) {
        this.activeTranslation = undefined;
      }
    }
  }

  isResultCurrent(token, document, settingsKey) {
    return Boolean(
      this.current
      && document.version === this.current.version
      && this.currentPreferenceKey() === settingsKey
      && this.guard.isCurrent(
        token,
        this.current.documentKey,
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
    this.activeTranslation = undefined;
  }

  clearScheduledRefresh() {
    if (this.editDebounceTimer !== undefined) {
      this.clearTimer(this.editDebounceTimer);
      this.editDebounceTimer = undefined;
    }
    this.scheduledRefresh = undefined;
  }

  isDocumentVersionHandled(document) {
    const sourceKey = document.uri.toString();
    const documentKey = documentIdentity(document);
    const version = document.version;
    const settingsKey = this.currentPreferenceKey();
    return Boolean(
      (
        this.scheduledRefresh
        && this.scheduledRefresh.sourceKey === sourceKey
        && this.scheduledRefresh.documentKey === documentKey
        && this.scheduledRefresh.version === version
        && this.scheduledRefresh.settingsKey === settingsKey
      )
      || (
        this.activeTranslation
        && this.activeTranslation.sourceKey === sourceKey
        && this.activeTranslation.documentKey === documentKey
        && this.activeTranslation.version === version
        && this.activeTranslation.settingsKey === settingsKey
      )
      || (
        this.lastRendered
        && this.lastRendered.sourceKey === sourceKey
        && this.lastRendered.documentKey === documentKey
        && this.lastRendered.version === version
        && this.lastRendered.settingsKey === settingsKey
      )
    );
  }

  handlePanelDisposed() {
    this.clearScheduledRefresh();
    this.cancelActiveTranslation();
    this.guard.invalidate();
    this.panel = undefined;
    this.ready = false;
    this.current = undefined;
    this.blocks = [];
    this.viewMessage = undefined;
    this.lastRevealMessage = undefined;
    this.lastHighlightMessage = { type: 'highlight', ids: [] };
    this.visibleRanges = undefined;
    this.selection = undefined;
    this.lastRendered = undefined;
    for (const subscription of this.panelSubscriptions.splice(0)) {
      subscription.dispose();
    }
  }

  dispose() {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.clearScheduledRefresh();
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
  return path.basename(uriPath) || 'Text document';
}

function documentIdentity(document) {
  return `${document.uri.toString()}\u0000${document.languageId}`;
}

module.exports = {
  PreviewController
};
