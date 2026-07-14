'use strict';

const { protectText } = require('../markdown/protectedText');
const { createGenericLineClassifier } = require('./classifyGenericLine');

const PARAGRAPH_LANGUAGES = new Set(['plaintext', 'log']);

function segmentGenericText(source, languageId) {
  if (typeof source !== 'string') {
    throw new TypeError('Generic text source must be a string.');
  }

  const classifyLine = createGenericLineClassifier(languageId);
  const lines = splitLines(source).map((line, lineIndex) => ({
    classified: classifyLine(line.content),
    line,
    lineIndex
  }));
  const normalizedLanguageId = String(languageId || 'plaintext').toLowerCase();
  if (!PARAGRAPH_LANGUAGES.has(normalizedLanguageId)) {
    return lines.map((line, order) => createGenericBlock([line], order));
  }

  return groupPlainTextParagraphs(lines);
}

function groupPlainTextParagraphs(lines) {
  const blocks = [];
  let paragraph = [];
  let paragraphKind;

  const flushParagraph = () => {
    if (paragraph.length === 0) {
      return;
    }
    blocks.push(createGenericBlock(paragraph, blocks.length));
    paragraph = [];
    paragraphKind = undefined;
  };

  for (const line of lines) {
    const lineKind = getParagraphKind(line.classified);
    if (!lineKind) {
      flushParagraph();
      blocks.push(createGenericBlock([line], blocks.length));
      continue;
    }
    if (paragraphKind && paragraphKind !== lineKind) {
      flushParagraph();
    }
    paragraphKind = lineKind;
    paragraph.push(line);
  }
  flushParagraph();
  return blocks;
}

function getParagraphKind(classified) {
  if (!classified.translatable) {
    return undefined;
  }

  const protectedText = protectText(classified.text);
  let remaining = protectedText.text;
  for (const token of protectedText.tokens) {
    remaining = remaining.replace(token.placeholder, '');
  }
  if (!/\p{L}/u.test(remaining)) {
    return undefined;
  }

  const hasJapanese = /[\u3040-\u30ff\u3400-\u9fff]/u.test(remaining);
  const hasNonJapaneseLetters = /[A-Za-z\u00c0-\u02af\uac00-\ud7af]/u.test(remaining);
  return hasJapanese && !hasNonJapaneseLetters ? 'japanese' : 'other';
}

function createGenericBlock(lines, order) {
  const first = lines[0];
  const last = lines[lines.length - 1];
  const source = lines.map(({ line }) => `${line.content}${line.ending}`).join('');
  const prefix = first.classified.prefix;
  const suffix = last.classified.suffix;
  const lineEnding = last.line.ending;
  const textEnd = source.length - suffix.length - lineEnding.length;

  return {
    id: `generic-line-${first.lineIndex}`,
    order,
    kind: 'genericLine',
    startLine: first.lineIndex,
    endLineExclusive: last.lineIndex + 1,
    text: source.slice(prefix.length, textEnd),
    translatable: lines.some(({ classified }) => classified.translatable),
    prefix,
    suffix,
    lineEnding,
    source
  };
}

function splitLines(source) {
  const lines = [];
  const expression = /([^\r\n]*)(\r\n|\n|\r|$)/gu;
  let match;

  while ((match = expression.exec(source)) !== null) {
    if (match[0] === '' && lines.length > 0) {
      break;
    }
    lines.push({ content: match[1], ending: match[2] });
    if (match[2] === '') {
      break;
    }
    if (expression.lastIndex === source.length) {
      lines.push({ content: '', ending: '' });
      break;
    }
  }

  return lines;
}

module.exports = {
  segmentGenericText
};
