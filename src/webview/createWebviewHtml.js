'use strict';

const crypto = require('node:crypto');

function createWebviewHtml(webview) {
  const nonce = crypto.randomBytes(18).toString('base64');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}';">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Konnyaku Preview</title>
  <style nonce="${nonce}">
    :root { color-scheme: light dark; }
    html { scroll-behavior: auto; }
    body {
      box-sizing: border-box;
      max-width: 980px;
      margin: 0 auto;
      padding: 0 28px 64px;
      color: var(--vscode-editor-foreground);
      background: var(--vscode-editor-background);
      font-family: var(--vscode-font-family);
      font-size: var(--vscode-font-size);
      line-height: 1.6;
    }
    .toolbar {
      position: sticky;
      top: 0;
      z-index: 10;
      display: flex;
      align-items: center;
      gap: 8px;
      min-height: 34px;
      padding: 7px 0;
      border-bottom: 1px solid var(--vscode-panel-border);
      background: var(--vscode-editor-background);
    }
    .toolbar label { color: var(--vscode-descriptionForeground); font-size: 0.9em; }
    .toolbar select {
      min-width: 72px;
      padding: 2px 22px 2px 6px;
      color: var(--vscode-dropdown-foreground);
      background: var(--vscode-dropdown-background);
      border: 1px solid var(--vscode-dropdown-border, transparent);
    }
    .source-name {
      min-width: 0;
      margin-left: auto;
      overflow: hidden;
      color: var(--vscode-descriptionForeground);
      font-size: 0.9em;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .status { padding: 24px 0; color: var(--vscode-descriptionForeground); }
    .status.error {
      color: var(--vscode-errorForeground);
      white-space: pre-wrap;
    }
    .document { padding-top: 12px; }
    .block {
      scroll-margin-top: 56px;
      border-radius: 3px;
      transition: background-color 100ms linear, box-shadow 100ms linear;
    }
    .block.selection-highlight {
      color: var(--vscode-editor-selectionForeground, var(--vscode-editor-foreground));
      background: var(--vscode-editor-selectionBackground);
      box-shadow: inset 3px 0 var(--vscode-focusBorder);
    }
    .block.selection-highlight .list-marker,
    .block.selection-highlight a {
      color: var(--vscode-editor-selectionForeground, var(--vscode-editor-foreground));
    }
    .generic-line {
      min-height: 1.6em;
      white-space: pre-wrap;
      overflow-wrap: anywhere;
    }
    h1, h2, h3, h4, h5, h6 { line-height: 1.25; }
    h1, h2 { padding-bottom: 0.25em; border-bottom: 1px solid var(--vscode-panel-border); }
    p { margin: 0.75em 0; white-space: pre-wrap; }
    blockquote {
      margin: 0.75em 0;
      padding: 0.1em 1em;
      color: var(--vscode-descriptionForeground);
      border-left: 4px solid var(--vscode-textBlockQuote-border);
      background: var(--vscode-textBlockQuote-background);
      white-space: pre-wrap;
    }
    .list-item { display: flex; gap: 0.55em; margin: 0.2em 0; }
    .list-marker { flex: none; color: var(--vscode-descriptionForeground); font-family: var(--vscode-editor-font-family); }
    code {
      padding: 0.1em 0.3em;
      border-radius: 3px;
      font-family: var(--vscode-editor-font-family);
      background: var(--vscode-textCodeBlock-background);
    }
    pre {
      overflow: auto;
      padding: 12px 14px;
      border-radius: 4px;
      background: var(--vscode-textCodeBlock-background);
      white-space: pre;
    }
    pre code { padding: 0; background: transparent; }
    a { color: var(--vscode-textLink-foreground); text-decoration: none; }
    a:hover { color: var(--vscode-textLink-activeForeground); text-decoration: underline; }
    hr { border: 0; border-top: 1px solid var(--vscode-panel-border); margin: 1.5em 0; }
    .table-scroll {
      max-width: 100%;
      margin: 0.75em 0;
      overflow-x: auto;
    }
    .markdown-table {
      width: max-content;
      min-width: 100%;
      border-collapse: collapse;
    }
    .markdown-table th,
    .markdown-table td {
      min-width: 4em;
      padding: 0.35em 0.65em;
      border: 1px solid var(--vscode-panel-border);
      vertical-align: top;
    }
    .markdown-table th {
      color: var(--vscode-editor-foreground);
      background: var(--vscode-editorWidget-background, var(--vscode-editor-background));
      font-weight: 600;
    }
    .markdown-table tr.block.selection-highlight > th,
    .markdown-table tr.block.selection-highlight > td {
      color: var(--vscode-editor-selectionForeground, var(--vscode-editor-foreground));
      background: var(--vscode-editor-selectionBackground);
    }
    .markdown-table tr.block.selection-highlight > :first-child {
      box-shadow: inset 3px 0 var(--vscode-focusBorder);
    }
  </style>
</head>
<body>
  <div class="toolbar" aria-label="Translation settings">
    <label for="target">Language</label>
    <select id="target"></select>
    <label for="mode">Mode</label>
    <select id="mode">
      <option value="normal">normal</option>
      <option value="cloud">cloud</option>
    </select>
    <span id="source-name" class="source-name"></span>
  </div>
  <div id="status" class="status">Open a text document to begin.</div>
  <main id="document" class="document" aria-live="polite"></main>
  <script nonce="${nonce}">
    const vscode = acquireVsCodeApi();
    const targetSelect = document.getElementById('target');
    const modeSelect = document.getElementById('mode');
    const sourceName = document.getElementById('source-name');
    const status = document.getElementById('status');
    const documentRoot = document.getElementById('document');
    let highlightedIds = new Set();

    targetSelect.addEventListener('change', () => {
      vscode.postMessage({ type: 'setPreference', target: targetSelect.value });
    });
    modeSelect.addEventListener('change', () => {
      vscode.postMessage({ type: 'setPreference', mode: modeSelect.value });
    });

    function setTargetLanguages(values, selectedTarget) {
      const fragment = document.createDocumentFragment();
      for (const value of Array.isArray(values) ? values : []) {
        if (typeof value !== 'string') continue;
        const option = document.createElement('option');
        option.value = value;
        option.textContent = value;
        fragment.append(option);
      }
      targetSelect.replaceChildren(fragment);
      targetSelect.value = selectedTarget;
    }

    function appendTextWithBreaks(parent, value) {
      const pieces = String(value).split('\\n');
      pieces.forEach((piece, index) => {
        if (index > 0) parent.append(document.createElement('br'));
        parent.append(document.createTextNode(piece));
      });
    }

    function safeLinkTarget(value) {
      const target = String(value).trim();
      if (target.startsWith('#') || /^(https?:|mailto:)/i.test(target)) return target;
      return undefined;
    }

    function appendInlineMarkdown(parent, value) {
      const text = String(value || '');
      const tokenPattern = /(!?\\[[^\\]]+\\]\\([^)]+\\)|\\x60[^\\x60\\n]+\\x60|\\*\\*[^*\\n]+\\*\\*|__[^_\\n]+__|\\*[^*\\n]+\\*|_[^_\\n]+_)/g;
      let cursor = 0;
      let match;
      while ((match = tokenPattern.exec(text)) !== null) {
        appendTextWithBreaks(parent, text.slice(cursor, match.index));
        const token = match[0];
        if (token.charCodeAt(0) === 96) {
          const code = document.createElement('code');
          code.textContent = token.slice(1, -1);
          parent.append(code);
        } else if (token.startsWith('![')) {
          const labelEnd = token.indexOf('](');
          const alt = token.slice(2, labelEnd);
          const imageLabel = document.createElement('em');
          imageLabel.textContent = '[Image: ' + alt + ']';
          parent.append(imageLabel);
        } else if (token.startsWith('[')) {
          const labelEnd = token.indexOf('](');
          const label = token.slice(1, labelEnd);
          const href = safeLinkTarget(token.slice(labelEnd + 2, -1));
          if (href) {
            const anchor = document.createElement('a');
            anchor.href = href;
            anchor.textContent = label;
            parent.append(anchor);
          } else {
            parent.append(document.createTextNode(label));
          }
        } else {
          const strong = token.startsWith('**') || token.startsWith('__');
          const emphasis = document.createElement(strong ? 'strong' : 'em');
          const edge = strong ? 2 : 1;
          emphasis.textContent = token.slice(edge, -edge);
          parent.append(emphasis);
        }
        cursor = tokenPattern.lastIndex;
      }
      appendTextWithBreaks(parent, text.slice(cursor));
    }

    function sourceIdsFor(block) {
      const sourceIds = Array.isArray(block.sourceIds) ? block.sourceIds : [block.id];
      return sourceIds.filter((id) => typeof id === 'string' && id.length > 0);
    }

    function mappedSourceIds(element) {
      const aliases = String(element.dataset.blockIds || '').split(/\\s+/).filter(Boolean);
      if (element.dataset.blockId && !aliases.includes(element.dataset.blockId)) {
        aliases.unshift(element.dataset.blockId);
      }
      return aliases;
    }

    function setBlockMapping(element, block) {
      const sourceIds = sourceIdsFor(block);
      element.id = block.id;
      element.dataset.blockId = block.id;
      element.dataset.blockIds = sourceIds.join(' ');
      element.classList.add('block');
      if (sourceIds.some((id) => highlightedIds.has(id))) {
        element.classList.add('selection-highlight');
      }
    }

    function tableAlignment(block, index) {
      const alignment = Array.isArray(block.alignments) ? block.alignments[index] : null;
      return alignment === 'left' || alignment === 'center' || alignment === 'right'
        ? alignment
        : '';
    }

    function createTableRow(block, row, cellTag) {
      const element = document.createElement('tr');
      for (let index = 0; index < row.cells.length; index += 1) {
        const cell = document.createElement(cellTag);
        if (cellTag === 'th') cell.scope = 'col';
        const alignment = tableAlignment(block, index);
        if (alignment) cell.style.textAlign = alignment;
        appendInlineMarkdown(cell, row.cells[index]);
        element.append(cell);
      }
      setBlockMapping(element, row);
      return element;
    }

    function createTableBlock(block) {
      const wrapper = document.createElement('div');
      wrapper.className = 'table-scroll';
      const table = document.createElement('table');
      table.className = 'markdown-table';
      const head = document.createElement('thead');
      head.append(createTableRow(block, block.header, 'th'));
      const body = document.createElement('tbody');
      for (const row of block.body) body.append(createTableRow(block, row, 'td'));
      table.append(head, body);
      wrapper.append(table);
      return wrapper;
    }

    function createBlock(block) {
      if (block.kind === 'table') return createTableBlock(block);
      let element;
      if (block.kind === 'genericLine') {
        element = document.createElement('div');
        element.className = 'generic-line';
        element.textContent = block.text || '';
      } else if (block.kind === 'heading') {
        const level = Math.min(6, Math.max(1, Number(block.level) || 1));
        element = document.createElement('h' + level);
        appendInlineMarkdown(element, block.text);
      } else if (block.kind === 'list' || block.kind === 'listItem') {
        element = document.createElement('div');
        element.className = 'list-item';
        const marker = document.createElement('span');
        marker.className = 'list-marker';
        marker.textContent = block.marker || '•';
        const content = document.createElement('span');
        appendInlineMarkdown(content, block.text);
        element.append(marker, content);
      } else if (block.kind === 'blockquote') {
        element = document.createElement('blockquote');
        appendInlineMarkdown(element, block.text);
      } else if (block.kind === 'code' || block.kind === 'fencedCode' || block.kind === 'fence') {
        element = document.createElement('pre');
        const code = document.createElement('code');
        if (block.language) code.dataset.language = block.language;
        code.textContent = block.text || '';
        element.append(code);
      } else if (block.kind === 'horizontalRule') {
        element = document.createElement('hr');
      } else {
        element = document.createElement('p');
        appendInlineMarkdown(element, block.text);
      }
      setBlockMapping(element, block);
      return element;
    }

    function render(blocks) {
      const fragment = document.createDocumentFragment();
      for (const block of blocks) fragment.append(createBlock(block));
      documentRoot.replaceChildren(fragment);
      status.hidden = true;
    }

    function setHighlight(ids) {
      highlightedIds = new Set(Array.isArray(ids) ? ids : []);
      for (const element of documentRoot.querySelectorAll('[data-block-id]')) {
        const highlighted = mappedSourceIds(element).some((id) => highlightedIds.has(id));
        element.classList.toggle('selection-highlight', highlighted);
      }
    }

    function findBlockElement(id) {
      const direct = document.getElementById(id);
      if (direct) return direct;
      for (const element of documentRoot.querySelectorAll('[data-block-id]')) {
        if (mappedSourceIds(element).includes(id)) return element;
      }
      return undefined;
    }

    window.addEventListener('message', (event) => {
      const message = event.data || {};
      if (message.type === 'state') {
        setTargetLanguages(message.targetLanguages, message.target);
        modeSelect.value = message.mode;
        sourceName.textContent = message.sourceName || '';
      } else if (message.type === 'loading') {
        documentRoot.replaceChildren();
        status.hidden = false;
        status.className = 'status';
        status.textContent = message.message || 'Translating…';
      } else if (message.type === 'render') {
        render(Array.isArray(message.blocks) ? message.blocks : []);
      } else if (message.type === 'error') {
        documentRoot.replaceChildren();
        status.hidden = false;
        status.className = 'status error';
        status.textContent = message.message || 'Translation failed.';
      } else if (message.type === 'reveal') {
        const element = findBlockElement(message.id);
        if (element) element.scrollIntoView({ block: 'start', behavior: 'auto' });
      } else if (message.type === 'highlight') {
        setHighlight(message.ids);
      }
    });

    vscode.postMessage({ type: 'ready' });
  </script>
</body>
</html>`;
}

module.exports = {
  createWebviewHtml
};
