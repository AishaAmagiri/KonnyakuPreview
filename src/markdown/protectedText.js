'use strict';

const PROTECTED_TOKEN_PREFIX = '%0';
const TOKEN_SUFFIX = '%';
const PROTECTED_VALUE_INTEGRITY_CODES = Object.freeze({
  MISSING: 'protected-value-missing',
  DUPLICATE: 'protected-value-duplicate',
  REORDERED: 'protected-value-reordered',
  CROSS_OWNED: 'protected-value-cross-owned'
});
const PROTECTED_VALUE_INTEGRITY_MESSAGES = Object.freeze({
  [PROTECTED_VALUE_INTEGRITY_CODES.MISSING]: 'Translation omitted a protected value.',
  [PROTECTED_VALUE_INTEGRITY_CODES.DUPLICATE]: 'Translation duplicated a protected value.',
  [PROTECTED_VALUE_INTEGRITY_CODES.REORDERED]: 'Translation reordered protected values.',
  [PROTECTED_VALUE_INTEGRITY_CODES.CROSS_OWNED]: (
    'Translation moved a protected value across blocks or chunks.'
  )
});

class ProtectedValueIntegrityError extends Error {
  constructor(code) {
    if (!isProtectedValueIntegrityCode(code)) {
      throw new TypeError('Protected-value integrity code is invalid.');
    }

    super(PROTECTED_VALUE_INTEGRITY_MESSAGES[code]);
    this.name = 'ProtectedValueIntegrityError';
    this.code = code;
  }
}

function protectText(source, tokenAllocator) {
  if (typeof source !== 'string') {
    throw new TypeError('Protected source must be a string.');
  }

  const ranges = collectProtectedRanges(source);
  if (ranges.length === 0) {
    return { text: source, tokens: [] };
  }

  const tokens = [];
  const allocator = isTokenAllocator(tokenAllocator)
    ? tokenAllocator
    : createProtectedTokenAllocator([source]);
  let protectedSource = '';
  let cursor = 0;

  for (const range of ranges) {
    protectedSource += source.slice(cursor, range.start);
    const placeholder = allocator.allocate();
    const value = source.slice(range.start, range.end);
    tokens.push({
      placeholder,
      value,
      index: tokens.length,
      start: range.start,
      end: range.end
    });
    protectedSource += placeholder;
    cursor = range.end;
  }
  protectedSource += source.slice(cursor);

  return { text: protectedSource, tokens };
}

function restoreProtectedText(translated, tokens, options = {}) {
  if (typeof translated !== 'string') {
    throw new TypeError('Translated text must be a string.');
  }
  if (!Array.isArray(tokens)) {
    throw new TypeError('Protected tokens must be an array.');
  }
  if (!options || typeof options !== 'object') {
    throw new TypeError('Protected restoration options must be an object.');
  }

  const allowReordered = options.allowReordered === true;
  let previousPosition = -1;
  for (const token of tokens) {
    if (!token || typeof token.placeholder !== 'string' || typeof token.value !== 'string') {
      throw new TypeError('A protected token is malformed.');
    }
    const firstPosition = translated.indexOf(token.placeholder);
    if (firstPosition === -1) {
      throw new ProtectedValueIntegrityError(PROTECTED_VALUE_INTEGRITY_CODES.MISSING);
    }
    if (translated.indexOf(token.placeholder, firstPosition + token.placeholder.length) !== -1) {
      throw new ProtectedValueIntegrityError(PROTECTED_VALUE_INTEGRITY_CODES.DUPLICATE);
    }
    if (!allowReordered && firstPosition < previousPosition) {
      throw new ProtectedValueIntegrityError(PROTECTED_VALUE_INTEGRITY_CODES.REORDERED);
    }
    previousPosition = firstPosition;
  }

  let restored = translated;
  for (const token of tokens) {
    restored = restored.replace(token.placeholder, () => token.value);
  }
  return restored;
}

function collectProtectedRanges(source) {
  const candidates = [];
  const allCapsProseLines = collectAllCapsProseLineRanges(source);
  const addMatches = (regularExpression, captureGroup, includeCandidate) => {
    regularExpression.lastIndex = 0;
    let match;
    while ((match = regularExpression.exec(source)) !== null) {
      const groupIndex = captureGroup || 0;
      const value = match[groupIndex];
      if (value) {
        const relativeStart = groupIndex === 0 ? 0 : match[0].lastIndexOf(value);
        const candidate = {
          start: match.index + relativeStart,
          end: match.index + relativeStart + value.length,
          value
        };
        if (!includeCandidate || includeCandidate(candidate)) {
          candidates.push(candidate);
        }
      }
      if (match[0].length === 0) {
        regularExpression.lastIndex += 1;
      }
    }
  };

  // Protect complete prompt/tag lists before their individual words are considered.
  addMatches(/^[ \t]*[a-z0-9_]+(?:[ \t]+[a-z0-9_]+){0,5}(?:[ \t]*,[ \t]*[a-z0-9_]+(?:[ \t]+[a-z0-9_]+){0,5})+[ \t]*$/gm);
  addMatches(/(`+)[\s\S]*?\1/g);
  addMatches(/!?\[[^\]\n]*\]\(([^)\n]+)\)/g, 1);
  addMatches(/^\s{0,3}\[[^\]\n]+\]:[ \t]*(\S+)/gm, 1);
  addMatches(/<(?:(?:https?|mailto):[^>]+)>/gi);
  addMatches(/<\/?[A-Za-z][^>]*>/g);
  addMatches(/https?:\/\/[^\s\]\[<>"']*[^\s\]\[<>.,;:!?"')]/gi);
  addMatches(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g);
  addMatches(/(["'])(?:[A-Za-z]:\\|\\\\)[^"'\r\n<>|?*]+\1/g);
  addMatches(/(["'])(?:~|\.{0,2})?\/[^"'\r\n<>]+\1/g);
  addMatches(/(?:[A-Za-z]:\\|\\\\)[^\s<>:"|?*]+/g);
  addMatches(/(?:~|\.{1,2})?\/(?:[\w.@+-]+\/)*[\w.@+-]+(?:\.[\w-]+)?/g);
  addMatches(/\b[\w.-]+\.(?:c|cc|cpp|cs|css|go|h|hpp|html|java|js|json|jsx|md|mjs|py|rb|rs|sh|toml|ts|tsx|txt|xml|yaml|yml)\b/gi);
  addMatches(/"(?:\\.|[^"\\])*"(?=[ \t]*:)/g);
  addMatches(/\b[A-Za-z_$][\w$]*(?=\()/g);
  addMatches(/\b(?:[a-z]+[A-Z][A-Za-z0-9]*|[A-Za-z][A-Za-z0-9]*_[A-Za-z0-9_]+)\b/g);
  addMatches(/\b[A-Z][A-Z0-9_]{1,}\b/g, 0, (candidate) => (
    /[_\d]/u.test(candidate.value)
    || !isInsideRange(candidate, allCapsProseLines)
  ));
  addMatches(/\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?[A-Za-z0-9:_-]+\b/g);
  addMatches(/\b(?:git|gh|docker|kubectl|node|python3?|pip3?|cargo|go|dotnet)\s+[A-Za-z0-9][A-Za-z0-9:_-]*(?:\s+--?[A-Za-z0-9][A-Za-z0-9-]*)*/g);
  addMatches(/(^|[\r\n]|\b(?:run|using|execute)[ \t]+)(code[ \t]+[A-Za-z0-9][A-Za-z0-9:_.\\/-]*(?:[ \t]+--?[A-Za-z0-9][A-Za-z0-9-]*)*)/g, 2);
  addMatches(/(^|[\s(])(--?[A-Za-z0-9][A-Za-z0-9-]*)\b/g, 2);
  addMatches(/&(?:#\d+|#x[\da-f]+|[a-z][a-z\d]+);/gi);
  addMatches(/\\[\\`*_[\]{}()#+.!>|~-]/g);
  addMatches(/[*_~]{1,3}/g);
  addMatches(/[\[\]{}|]/g);
  addMatches(/\r\n|\n|\r/g);

  candidates.sort((left, right) => left.start - right.start || right.end - left.end);
  const selected = [];
  let coveredUntil = -1;
  for (const candidate of candidates) {
    if (candidate.start >= coveredUntil) {
      selected.push(candidate);
      coveredUntil = candidate.end;
    }
  }
  return selected;
}

function collectAllCapsProseLineRanges(source) {
  const ranges = [];
  const lines = /[^\r\n]+/gu;
  let match;

  while ((match = lines.exec(source)) !== null) {
    const value = match[0];
    const uppercaseWords = value.match(/\b[A-Z]{2,}\b/gu) || [];
    if (uppercaseWords.length >= 2 && !/[a-z]/u.test(value)) {
      ranges.push({ start: match.index, end: match.index + value.length });
    }
  }
  return ranges;
}

function isInsideRange(candidate, ranges) {
  return ranges.some((range) => (
    candidate.start >= range.start && candidate.end <= range.end
  ));
}

function createProtectedTokenAllocator(reservedSources = []) {
  const sources = Array.isArray(reservedSources) ? reservedSources : [reservedSources];
  if (sources.some((source) => typeof source !== 'string')) {
    throw new TypeError('Reserved protected-token sources must be strings.');
  }

  let nextTokenIndex = 0;
  return Object.freeze({
    allocate() {
      while (Number.isSafeInteger(nextTokenIndex)) {
        const token = `${PROTECTED_TOKEN_PREFIX}${nextTokenIndex}${TOKEN_SUFFIX}`;
        nextTokenIndex += 1;
        if (sources.every((source) => !source.includes(token))) {
          return token;
        }
      }
      throw new RangeError('The protected token space was exhausted.');
    }
  });
}

function isTokenAllocator(value) {
  return Boolean(value && typeof value.allocate === 'function');
}

function isProtectedValueIntegrityCode(value) {
  return Object.values(PROTECTED_VALUE_INTEGRITY_CODES).includes(value);
}

module.exports = {
  PROTECTED_VALUE_INTEGRITY_CODES,
  ProtectedValueIntegrityError,
  createProtectedTokenAllocator,
  isProtectedValueIntegrityCode,
  protectText,
  restoreProtectedText
};
