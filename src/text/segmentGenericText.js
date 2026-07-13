'use strict';

const { createGenericLineClassifier } = require('./classifyGenericLine');

function segmentGenericText(source, languageId) {
  if (typeof source !== 'string') {
    throw new TypeError('Generic text source must be a string.');
  }

  const classifyLine = createGenericLineClassifier(languageId);
  return splitLines(source).map((line, lineIndex) => {
    const classified = classifyLine(line.content);
    return {
      id: `generic-line-${lineIndex}`,
      order: lineIndex,
      kind: 'genericLine',
      startLine: lineIndex,
      endLineExclusive: lineIndex + 1,
      text: classified.text,
      translatable: classified.translatable,
      prefix: classified.prefix,
      suffix: classified.suffix,
      lineEnding: line.ending,
      source: `${line.content}${line.ending}`
    };
  });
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
