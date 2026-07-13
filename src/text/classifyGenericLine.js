'use strict';

const PLAIN_TEXT_LANGUAGES = new Set(['plaintext', 'log']);
const DATA_LANGUAGES = new Set([
  'json',
  'jsonc',
  'yaml',
  'xml',
  'ini',
  'properties',
  'dotenv'
]);

function createGenericLineClassifier(languageId) {
  const normalizedLanguageId = String(languageId || 'plaintext').toLowerCase();
  const state = { inBlockComment: false };

  return (line) => {
    if (PLAIN_TEXT_LANGUAGES.has(normalizedLanguageId)) {
      return classifyPlainLine(line);
    }
    if (DATA_LANGUAGES.has(normalizedLanguageId)) {
      return classifyDataLine(line, normalizedLanguageId, state);
    }
    return classifyCodeLine(line, state);
  };
}

function classifyPlainLine(line) {
  if (containsAmbiguousWindowsPath(line)) {
    return unchanged(line);
  }
  return splitNaturalText('', line, '', hasLetters(line));
}

function classifyDataLine(line, languageId, state) {
  if (languageId === 'json' || languageId === 'jsonc') {
    return classifyJsonLine(line, languageId === 'jsonc', state);
  }
  if (languageId === 'yaml') {
    return classifyYamlLine(line);
  }
  if (languageId === 'xml') {
    return classifyXmlLine(line);
  }
  return classifyPropertyLine(line, languageId);
}

function classifyJsonLine(line, allowComments, state) {
  if (allowComments) {
    const comment = classifyCodeComment(line, state, new Set(['//']));
    if (comment) return comment;
  }

  const property = /^([ \t]*"(?:\\.|[^"\\])*"[ \t]*:[ \t]*")([^"\\]*?)("[ \t]*,?[ \t]*)$/u.exec(line);
  if (property) {
    return splitNaturalText(property[1], property[2], property[3], isSafeScalarProse(property[2]));
  }

  const arrayValue = /^([ \t]*")([^"\\]*?)("[ \t]*,?[ \t]*)$/u.exec(line);
  if (arrayValue) {
    return splitNaturalText(arrayValue[1], arrayValue[2], arrayValue[3], isSafeScalarProse(arrayValue[2]));
  }

  return unchanged(line);
}

function classifyYamlLine(line) {
  const comment = classifyFullLineComment(line, new Set(['#']));
  if (comment) return comment;

  const trimmed = line.trim();
  if (
    trimmed === ''
    || /^(?:---|\.\.\.|[%{[&*!|>@?])/u.test(trimmed)
  ) {
    return unchanged(line);
  }

  const quotedProperty = /^([ \t]*(?:-[ \t]+)?[A-Za-z0-9_.-]+[ \t]*:[ \t]*)(["'])([^"'\\]*)(\2)([ \t]*)$/u.exec(line);
  if (quotedProperty) {
    return splitNaturalText(
      `${quotedProperty[1]}${quotedProperty[2]}`,
      quotedProperty[3],
      `${quotedProperty[4]}${quotedProperty[5]}`,
      isSafeScalarProse(quotedProperty[3])
    );
  }

  const property = /^([ \t]*(?:-[ \t]+)?[A-Za-z0-9_.-]+[ \t]*:[ \t]+)([^#]*?)([ \t]*)$/u.exec(line);
  if (property && isSafeUnquotedScalar(property[2])) {
    return splitNaturalText(property[1], property[2], property[3], isSafeScalarProse(property[2]));
  }

  const quotedListItem = /^([ \t]*-[ \t]+)(["'])([^"'\\]*)(\2)([ \t]*)$/u.exec(line);
  if (quotedListItem) {
    return splitNaturalText(
      `${quotedListItem[1]}${quotedListItem[2]}`,
      quotedListItem[3],
      `${quotedListItem[4]}${quotedListItem[5]}`,
      isSafeScalarProse(quotedListItem[3])
    );
  }

  const listItem = /^([ \t]*-[ \t]+)([^#]*?)([ \t]*)$/u.exec(line);
  if (listItem && isSafeUnquotedScalar(listItem[2])) {
    return splitNaturalText(listItem[1], listItem[2], listItem[3], isSafeScalarProse(listItem[2]));
  }

  return unchanged(line);
}

function classifyXmlLine(line) {
  const comment = /^([ \t]*<!--(?:[ \t]*))(.*?)([ \t]*-->[ \t]*)$/u.exec(line);
  if (comment) {
    return splitNaturalText(comment[1], comment[2], comment[3], isSafeCommentProse(comment[2]));
  }

  const scalar = /^([ \t]*<([A-Za-z_][\w:.-]*)(?:[ \t]+[^<>]*)?>)([^<>]*)(<\/\2>[ \t]*)$/u.exec(line);
  if (scalar) {
    return splitNaturalText(scalar[1], scalar[3], scalar[4], isSafeScalarProse(scalar[3]));
  }

  return unchanged(line);
}

function classifyPropertyLine(line, languageId) {
  const allowedComments = languageId === 'dotenv'
    ? new Set(['#'])
    : new Set(['#', ';']);
  const comment = classifyFullLineComment(line, allowedComments);
  if (comment) return comment;
  if (line.trim() === '' || /^\s*\[[^\]]+\]\s*$/u.test(line)) {
    return unchanged(line);
  }

  const assignment = /^([ \t]*[A-Za-z_][A-Za-z0-9_.-]*[ \t]*(?:=|:)[ \t]*)(.*?)([ \t]*)$/u.exec(line);
  if (
    !assignment
    || containsInlinePropertyComment(assignment[2], languageId)
  ) {
    return unchanged(line);
  }

  const quoted = /^(["'])([^"'\\]*)(\1)$/u.exec(assignment[2]);
  if (quoted) {
    return splitNaturalText(
      `${assignment[1]}${quoted[1]}`,
      quoted[2],
      `${quoted[3]}${assignment[3]}`,
      isSafeScalarProse(quoted[2])
    );
  }
  if (!isSafeUnquotedScalar(assignment[2])) {
    return unchanged(line);
  }

  return splitNaturalText(
    assignment[1],
    assignment[2],
    assignment[3],
    isSafeScalarProse(assignment[2])
  );
}

function classifyCodeLine(line, state) {
  return classifyCodeComment(line, state, new Set(['//', '#', ';', '--'])) || unchanged(line);
}

function classifyCodeComment(line, state, allowedLineDelimiters) {
  if (state.inBlockComment) {
    const closeIndex = line.indexOf('*/');
    if (closeIndex === -1) {
      const continuation = /^([ \t]*(?:\*[ \t]?)?)(.*)$/u.exec(line);
      return splitNaturalText(
        continuation[1],
        continuation[2],
        '',
        isSafeCommentProse(continuation[2])
      );
    }
    state.inBlockComment = false;
    const beforeClose = line.slice(0, closeIndex);
    const continuation = /^([ \t]*(?:\*[ \t]?)?)(.*)$/u.exec(beforeClose);
    return splitNaturalText(
      continuation[1],
      continuation[2],
      line.slice(closeIndex),
      isSafeCommentProse(continuation[2])
    );
  }

  const opening = /^([ \t]*\/\*+[ \t]*)(.*)$/u.exec(line);
  if (opening) {
    const closeIndex = opening[2].indexOf('*/');
    if (closeIndex === -1) {
      state.inBlockComment = true;
      return splitNaturalText(opening[1], opening[2], '', isSafeCommentProse(opening[2]));
    }
    return splitNaturalText(
      opening[1],
      opening[2].slice(0, closeIndex),
      opening[2].slice(closeIndex),
      isSafeCommentProse(opening[2].slice(0, closeIndex))
    );
  }

  return classifyFullLineComment(line, allowedLineDelimiters);
}

function classifyFullLineComment(line, allowedDelimiters) {
  const match = /^([ \t]*)(\/\/|#|;|--)([ \t]*)(.*)$/u.exec(line);
  if (!match || !allowedDelimiters.has(match[2])) {
    return undefined;
  }
  return splitNaturalText(
    `${match[1]}${match[2]}${match[3]}`,
    match[4],
    '',
    isSafeCommentProse(match[4])
  );
}

function splitNaturalText(prefix, text, suffix, translatable) {
  const whitespace = /^([ \t]*)(.*?)([ \t]*)$/u.exec(text);
  return {
    prefix: `${prefix}${whitespace[1]}`,
    text: whitespace[2],
    suffix: `${whitespace[3]}${suffix}`,
    translatable: Boolean(translatable && whitespace[2])
  };
}

function unchanged(line) {
  return {
    prefix: '',
    text: line,
    suffix: '',
    translatable: false
  };
}

function hasLetters(value) {
  return /\p{L}/u.test(value);
}

function isSafeScalarProse(value) {
  const text = value.trim();
  if (
    !hasLetters(text)
    || isReservedScalar(text)
    || /^(?:[A-Za-z]:\\|\\\\|(?:https?|file):\/\/|(?:~|\.{0,2})?\/)/iu.test(text)
  ) {
    return false;
  }
  return (
    /[\u3040-\u30ff\u3400-\u9fff]/u.test(text)
    || /\p{L}[ \t]+\p{L}/u.test(text)
  );
}

function isSafeCommentProse(value) {
  const text = value.trim();
  if (
    !hasLetters(text)
    || /^(?:!|@ts-|biome-ignore\b|cspell:|define\b|deno-lint-ignore\b|el(?:if|se)\b|endif\b|error\b|eslint(?:-|\b)|fmt:|if\b|ifn?def\b|import\b|include\b|line\b|noqa\b|nolint\b|noinspection\b|pragma\b|prettier-ignore\b|pylint:|(?:end)?region\b|shellcheck\b|stylelint\b|tslint:|type:[ \t]*ignore\b|undef\b|using\b|warning\b)/iu.test(text)
  ) {
    return false;
  }
  return (
    /[\u3040-\u30ff\u3400-\u9fff]/u.test(text)
    || /\p{L}[ \t]+\p{L}/u.test(text)
    || /[.!?。！？]$/u.test(text)
  );
}

function isSafeUnquotedScalar(value) {
  const text = value.trim();
  return Boolean(
    text
    && !/^["'\[{&*!|>@?%]/u.test(text)
    && !/[\r\n]/u.test(text)
    && !isReservedScalar(text)
  );
}

function containsInlinePropertyComment(value, languageId) {
  const expression = languageId === 'dotenv'
    ? /[ \t]#/u
    : /[ \t][#;]/u;
  return expression.test(value);
}

function containsAmbiguousWindowsPath(value) {
  const withoutQuotedPaths = value.replace(
    /(["'])(?:[A-Za-z]:\\|\\\\)[^"'\r\n<>|?*]+\1/gu,
    ''
  );
  return (
    /^(?:[ \t]*)(?:[A-Za-z]:\\|\\\\)[^\r\n]*[ \t]+/u.test(withoutQuotedPaths)
    || /(?:[A-Za-z]:\\|\\\\)[^\r\n]*[ \t]+[^\\\r\n]*\\/u.test(withoutQuotedPaths)
  );
}

function isReservedScalar(value) {
  return /^(?:true|false|null|yes|no|on|off|~|[-+]?\d+(?:\.\d+)?(?:e[-+]?\d+)?)$/iu.test(value.trim());
}

module.exports = {
  createGenericLineClassifier
};
