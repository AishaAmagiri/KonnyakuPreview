'use strict';

const TEXT_FENCE_LANGUAGES = new Set([
  'adoc',
  'asciidoc',
  'markdown',
  'md',
  'mdown',
  'mkd',
  'plain',
  'plaintext',
  'prompt',
  'rst',
  'text',
  'txt'
]);

function segmentMarkdown(markdown) {
  if (typeof markdown !== 'string') {
    throw new TypeError('Markdown source must be a string.');
  }

  const lines = markdown.split(/\r\n|\n|\r/);
  const blocks = [];
  let lineIndex = 0;

  const addBlock = (definition) => {
    const order = blocks.length;
    const text = definition.text || '';
    blocks.push({
      id: `block-${definition.startLine}-${order}`,
      order,
      kind: definition.kind,
      startLine: definition.startLine,
      endLineExclusive: definition.endLineExclusive,
      text,
      translatable: definition.translatable === undefined
        ? hasTranslatableProse(text)
        : definition.translatable,
      prefix: definition.prefix || '',
      suffix: definition.suffix || '',
      source: definition.source,
      ...(definition.level ? { level: definition.level } : {}),
      ...(definition.marker ? { marker: definition.marker } : {}),
      ...(definition.language !== undefined ? { language: definition.language } : {})
    });
  };

  if (lines[0] === '---') {
    const end = findFrontMatterEnd(lines);
    if (end !== -1) {
      const source = lines.slice(0, end + 1).join('\n');
      addBlock({
        kind: 'frontmatter',
        startLine: 0,
        endLineExclusive: end + 1,
        text: source,
        translatable: false,
        source
      });
      lineIndex = end + 1;
    }
  }

  while (lineIndex < lines.length) {
    const line = lines[lineIndex];

    if (line.trim() === '') {
      const startLine = lineIndex;
      while (lineIndex < lines.length && lines[lineIndex].trim() === '') {
        lineIndex += 1;
      }
      const source = lines.slice(startLine, lineIndex).join('\n');
      addBlock({
        kind: 'blank',
        startLine,
        endLineExclusive: lineIndex,
        text: source,
        translatable: false,
        source
      });
      continue;
    }

    const fence = parseFenceOpening(line);
    if (fence) {
      const startLine = lineIndex;
      const closingLine = findFenceEnd(lines, lineIndex + 1, fence.marker);
      const endLineExclusive = closingLine === -1 ? lines.length : closingLine + 1;
      const bodyEnd = closingLine === -1 ? lines.length : closingLine;
      const body = lines.slice(lineIndex + 1, bodyEnd).join('\n');
      const suffix = closingLine === -1 ? '' : `\n${lines[closingLine]}`;
      const source = lines.slice(startLine, endLineExclusive).join('\n');
      const language = fence.language.toLowerCase();
      const isTextFence = TEXT_FENCE_LANGUAGES.has(language);

      addBlock({
        kind: 'fence',
        startLine,
        endLineExclusive,
        text: body,
        translatable: isTextFence && hasTranslatableProse(body),
        prefix: `${line}\n`,
        suffix,
        marker: fence.marker,
        language,
        source
      });
      lineIndex = endLineExclusive;
      continue;
    }

    if (/^(?: {4}|\t)/.test(line)) {
      const startLine = lineIndex;
      while (lineIndex < lines.length && (/^(?: {4}|\t)/.test(lines[lineIndex]) || lines[lineIndex].trim() === '')) {
        lineIndex += 1;
      }
      const source = lines.slice(startLine, lineIndex).join('\n');
      addBlock({
        kind: 'code',
        startLine,
        endLineExclusive: lineIndex,
        text: source,
        translatable: false,
        source
      });
      continue;
    }

    const heading = /^( {0,3})(#{1,6})([ \t]+)(.*?)([ \t]+#+[ \t]*)?$/.exec(line);
    if (heading) {
      addBlock({
        kind: 'heading',
        startLine: lineIndex,
        endLineExclusive: lineIndex + 1,
        text: heading[4],
        prefix: `${heading[1]}${heading[2]}${heading[3]}`,
        suffix: heading[5] || '',
        marker: heading[2],
        level: heading[2].length,
        source: line
      });
      lineIndex += 1;
      continue;
    }

    if (lineIndex + 1 < lines.length && /^( {0,3})(=+|-+)[ \t]*$/.test(lines[lineIndex + 1])) {
      const underline = /^( {0,3})(=+|-+)[ \t]*$/.exec(lines[lineIndex + 1]);
      addBlock({
        kind: 'heading',
        startLine: lineIndex,
        endLineExclusive: lineIndex + 2,
        text: line,
        suffix: `\n${lines[lineIndex + 1]}`,
        marker: underline[2],
        level: underline[2][0] === '=' ? 1 : 2,
        source: `${line}\n${lines[lineIndex + 1]}`
      });
      lineIndex += 2;
      continue;
    }

    if (isHorizontalRule(line)) {
      addBlock({
        kind: 'horizontalRule',
        startLine: lineIndex,
        endLineExclusive: lineIndex + 1,
        text: line,
        translatable: false,
        source: line
      });
      lineIndex += 1;
      continue;
    }

    const listItem = /^(\s{0,3}(?:[-+*]|\d+[.)])[ \t]+(?:\[[ xX]\][ \t]+)?)(.*)$/.exec(line);
    if (listItem) {
      addBlock({
        kind: 'listItem',
        startLine: lineIndex,
        endLineExclusive: lineIndex + 1,
        text: listItem[2],
        prefix: listItem[1],
        marker: listItem[1].trim(),
        source: line
      });
      lineIndex += 1;
      continue;
    }

    const quote = /^(\s{0,3}(?:>[ \t]*)+)(.*)$/.exec(line);
    if (quote) {
      addBlock({
        kind: 'blockquote',
        startLine: lineIndex,
        endLineExclusive: lineIndex + 1,
        text: quote[2],
        prefix: quote[1],
        marker: '>',
        source: line
      });
      lineIndex += 1;
      continue;
    }

    if (isStandaloneHtml(line)) {
      addBlock({
        kind: 'html',
        startLine: lineIndex,
        endLineExclusive: lineIndex + 1,
        text: line,
        translatable: false,
        source: line
      });
      lineIndex += 1;
      continue;
    }

    if (looksLikeTableRow(line)) {
      addBlock({
        kind: 'tableRow',
        startLine: lineIndex,
        endLineExclusive: lineIndex + 1,
        text: line,
        translatable: !isTableDelimiter(line) && hasTranslatableProse(line),
        source: line
      });
      lineIndex += 1;
      continue;
    }

    const startLine = lineIndex;
    lineIndex += 1;
    while (lineIndex < lines.length && !startsNewBlock(lines, lineIndex)) {
      lineIndex += 1;
    }
    const source = lines.slice(startLine, lineIndex).join('\n');
    addBlock({
      kind: 'paragraph',
      startLine,
      endLineExclusive: lineIndex,
      text: source,
      source
    });
  }

  return blocks;
}

function findFrontMatterEnd(lines) {
  for (let index = 1; index < lines.length; index += 1) {
    if (/^(?:---|\.\.\.)[ \t]*$/.test(lines[index])) {
      return index;
    }
  }
  return -1;
}

function parseFenceOpening(line) {
  const match = /^( {0,3})(`{3,}|~{3,})[ \t]*([^ \t`]*)/.exec(line);
  if (!match) {
    return undefined;
  }
  return { marker: match[2], language: match[3] || '' };
}

function findFenceEnd(lines, startLine, openingMarker) {
  const markerCharacter = openingMarker[0];
  for (let index = startLine; index < lines.length; index += 1) {
    const trimmed = lines[index].trim();
    if (trimmed.length >= openingMarker.length &&
        trimmed.split('').every((character) => character === markerCharacter)) {
      return index;
    }
  }
  return -1;
}

function startsNewBlock(lines, index) {
  const line = lines[index];
  if (line.trim() === '' || parseFenceOpening(line) || /^(?: {4}|\t)/.test(line)) {
    return true;
  }
  if (/^ {0,3}#{1,6}[ \t]+/.test(line) || isHorizontalRule(line)) {
    return true;
  }
  if (/^\s{0,3}(?:[-+*]|\d+[.)])[ \t]+/.test(line) || /^\s{0,3}>/.test(line)) {
    return true;
  }
  if (isStandaloneHtml(line) || looksLikeTableRow(line)) {
    return true;
  }
  return index + 1 < lines.length && /^( {0,3})(=+|-+)[ \t]*$/.test(lines[index + 1]);
}

function isHorizontalRule(line) {
  return /^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/.test(line);
}

function isStandaloneHtml(line) {
  return /^\s*<\/?[A-Za-z][^>]*>\s*$/.test(line);
}

function looksLikeTableRow(line) {
  return line.includes('|') && !/^\s*https?:\/\//i.test(line);
}

function isTableDelimiter(line) {
  return /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(line);
}

function hasTranslatableProse(text) {
  const value = text.trim();
  if (!value || !/[\p{L}\p{N}]/u.test(value)) {
    return false;
  }
  const hasJapanese = /[\u3040-\u30ff\u3400-\u9fff]/u.test(value);
  const hasNonJapaneseLetters = /[A-Za-z\u00c0-\u02af\uac00-\ud7af]/u.test(value);
  return !hasJapanese || hasNonJapaneseLetters;
}

module.exports = {
  segmentMarkdown
};
