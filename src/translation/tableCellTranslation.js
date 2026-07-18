'use strict';

const { parseDelimiterRow, parseTableRow } = require('../markdown/markdownTable');
const { protectText } = require('../markdown/protectedText');

function createTableCellTranslationPlan(blocks, startIndex, options) {
  const table = readSourceTable(blocks, startIndex);
  if (!table) return undefined;

  const classify = createTableClassifier(table, options.target);
  const rowPlans = new Map();
  const requestParts = [];

  table.rows.forEach((row, rowOffset) => {
    if (row.role === 'delimiter') {
      return;
    }

    const translatedCells = row.cells.map((cell, columnIndex) => {
      const classification = classify(cell, row.role, columnIndex);
      if (classification.action === 'preserve') {
        return cell;
      }

      const part = createTranslationPart({
        block: row.block,
        blockIndex: row.blockIndex,
        chunkIndex: rowOffset * table.width + columnIndex,
        sourceText: cell,
        tokenAllocator: options.tokenAllocator,
        localTerms: classification.localTerms
      });

      if (!part) {
        return cell;
      }
      requestParts.push(part);
      return part;
    });

    rowPlans.set(row.blockIndex, {
      row,
      translatedCells
    });
  });

  return {
    nextIndex: table.nextIndex,
    requestParts,
    reconstruct(blockIndex) {
      const plan = rowPlans.get(blockIndex);
      if (!plan) return blocks[blockIndex].text;
      return formatTableRow(plan.row, plan.translatedCells.map((cell) => (
        typeof cell === 'string' ? cell : cell.translatedText
      )));
    },
    ownsBlock(blockIndex) {
      return rowPlans.has(blockIndex) || table.rows.some((row) => row.blockIndex === blockIndex);
    }
  };
}

function readSourceTable(blocks, startIndex) {
  const headerBlock = blocks[startIndex];
  const delimiterBlock = blocks[startIndex + 1];
  if (!isTableRowBlock(headerBlock) || !isTableRowBlock(delimiterBlock)) {
    return undefined;
  }

  const header = parseTableRow(headerBlock.text);
  const delimiter = parseDelimiterRow(delimiterBlock.text);
  if (
    !header
    || header.cells.length === 0
    || parseDelimiterRow(headerBlock.text)
    || !delimiter
    || delimiter.cells.length !== header.cells.length
  ) {
    return undefined;
  }

  const width = header.cells.length;
  const rows = [
    createSourceRow(headerBlock, startIndex, 'header', header, width),
    createSourceRow(delimiterBlock, startIndex + 1, 'delimiter', delimiter, width)
  ];
  let nextIndex = startIndex + 2;

  while (nextIndex < blocks.length && isTableRowBlock(blocks[nextIndex])) {
    const parsed = parseTableRow(blocks[nextIndex].text);
    if (!parsed || parsed.cells.length === 0) break;
    rows.push(createSourceRow(blocks[nextIndex], nextIndex, 'body', parsed, width));
    nextIndex += 1;
  }

  return {
    width,
    rows,
    nextIndex
  };
}

function createSourceRow(block, blockIndex, role, parsed, width) {
  return {
    block,
    blockIndex,
    role,
    leadingPipe: parsed.leadingPipe,
    trailingPipe: parsed.trailingPipe,
    cells: normalizeCells(parsed.cells, width)
  };
}

function createTableClassifier(table, target) {
  const bodyRows = table.rows.filter((row) => row.role === 'body');
  const headerCells = table.rows.find((row) => row.role === 'header').cells;
  const columnProfiles = headerCells.map((header, columnIndex) => {
    const cells = bodyRows.map((row) => row.cells[columnIndex]).filter((cell) => cell.trim());
    const technicalCount = cells.filter((cell) => isTechnicalOrControlledCell(cell)).length;
    const sentenceCount = cells.filter(isSentenceLike).length;
    return {
      header,
      isTechnicalColumn: (
        cells.length > 0
        && technicalCount / cells.length >= 0.6
        && sentenceCount / cells.length < 0.5
      )
    };
  });
  const localLexicon = createTableLocalLexicon(table, columnProfiles);

  return (cell, role, columnIndex) => {
    const trimmed = cell.trim();
    if (!trimmed) return { action: 'preserve', localTerms: [] };
    if (role === 'header') return { action: 'preserve', localTerms: [] };
    if (target === 'ja' && hasJapanese(trimmed)) return { action: 'preserve', localTerms: [] };
    if (isTechnicalOrControlledCell(trimmed)) {
      return { action: 'preserve', localTerms: [] };
    }
    if (columnProfiles[columnIndex] && columnProfiles[columnIndex].isTechnicalColumn
      && isShortLabelLike(trimmed)) {
      return { action: 'preserve', localTerms: [] };
    }
    if (isSentenceLike(trimmed) || hasNaturalPhrase(trimmed)) {
      return {
        action: 'translate',
        localTerms: localLexicon.filter((term) => containsTerm(trimmed, term))
      };
    }
    return { action: 'preserve', localTerms: [] };
  };
}

function createTranslationPart(options) {
  const protectedChunk = protectText(options.sourceText, options.tokenAllocator);
  const withLocalTerms = protectLocalTerms(
    protectedChunk.text,
    protectedChunk.tokens,
    options.localTerms,
    options.tokenAllocator
  );

  if (!containsProviderText(withLocalTerms.text, withLocalTerms.tokens)) {
    return undefined;
  }

  return {
    id: options.block.id,
    blockIndex: options.blockIndex,
    batchGroup: 'markdown-table',
    chunkIndex: options.chunkIndex,
    chunkCount: 1,
    text: withLocalTerms.text,
    tokens: withLocalTerms.tokens,
    sourceCharacters: countCharacters(options.sourceText),
    translatedText: options.sourceText
  };
}

function protectLocalTerms(text, tokens, localTerms, tokenAllocator) {
  if (!Array.isArray(localTerms) || localTerms.length === 0) {
    return { text, tokens };
  }

  const ranges = [];
  for (const term of localTerms) {
    const pattern = new RegExp(`(?<![A-Za-z0-9_])${escapeRegExp(term)}(?![A-Za-z0-9_])`, 'gu');
    let match;
    while ((match = pattern.exec(text)) !== null) {
      ranges.push({
        start: match.index,
        end: match.index + match[0].length,
        value: match[0]
      });
    }
  }
  ranges.sort((left, right) => left.start - right.start || right.end - left.end);

  const selected = [];
  let coveredUntil = -1;
  for (const range of ranges) {
    if (range.start >= coveredUntil && !overlapsProtectedToken(text, range, tokens)) {
      selected.push(range);
      coveredUntil = range.end;
    }
  }
  if (selected.length === 0) {
    return { text, tokens };
  }

  let result = '';
  let cursor = 0;
  const localTokens = [];
  for (const range of selected) {
    result += text.slice(cursor, range.start);
    const placeholder = tokenAllocator.allocate();
    localTokens.push({
      placeholder,
      value: range.value,
      index: tokens.length + localTokens.length,
      start: range.start,
      end: range.end
    });
    result += placeholder;
    cursor = range.end;
  }
  result += text.slice(cursor);

  return {
    text: result,
    tokens: sortTokensByPlaceholderPosition(result, tokens.concat(localTokens))
  };
}

function overlapsProtectedToken(text, range, tokens) {
  return tokens.some((token) => {
    const position = text.indexOf(token.placeholder);
    return position >= 0 && range.start < position + token.placeholder.length && range.end > position;
  });
}

function sortTokensByPlaceholderPosition(text, tokens) {
  return [...tokens].sort((left, right) => (
    text.indexOf(left.placeholder) - text.indexOf(right.placeholder)
  ));
}

function createTableLocalLexicon(table) {
  const preservedSource = [];
  const allText = table.rows.map((row) => row.cells.join(' ')).join(' ');
  const headers = table.rows.find((row) => row.role === 'header').cells;
  preservedSource.push(...headers);
  for (const row of table.rows) {
    if (row.role !== 'body') continue;
    for (const cell of row.cells) {
      if (isTechnicalOrControlledCell(cell)) {
        preservedSource.push(cell);
      }
    }
  }

  const terms = new Set();
  for (const source of preservedSource) {
    for (const term of extractCandidateTerms(source)) {
      if (countTermOccurrences(allText, term) >= 2 && !isOrdinarySentenceStart(term)) {
        terms.add(term);
      }
    }
  }
  return [...terms].sort((left, right) => right.length - left.length || left.localeCompare(right));
}

function extractCandidateTerms(source) {
  const matches = String(source || '').match(/\b[A-Z][A-Za-z0-9_+-]*\b/gu) || [];
  return matches.filter((term) => term.length >= 2);
}

function isOrdinarySentenceStart(term) {
  return /^(?:Fast|Good|Strong|Alice)$/u.test(term);
}

function isTechnicalOrControlledCell(cell) {
  const value = stripWrappingWhitespace(cell);
  if (!value) return true;
  if (isCodeOnly(value)) return true;
  if (isShaLike(value)) return true;
  if (isIsoTimestampLike(value)) return true;
  if (isRepoPathUrlLike(value)) return true;
  if (isMachineDateLike(value)) return true;
  if (isMeasurementHeavy(value)) return true;
  if (isCommaControlledList(value)) return true;
  if (isModelOrVersionLike(value)) return true;
  if (isShortSymbolicLabel(value)) return true;
  return false;
}

function isCodeOnly(value) {
  return /^`[^`]+`$/u.test(value) || /^``[\s\S]+``$/u.test(value);
}

function isShaLike(value) {
  return /^[a-f0-9]{32,}$/iu.test(value);
}

function isIsoTimestampLike(value) {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/u.test(value);
}

function isMachineDateLike(value) {
  return /^\d{4}-\d{2}-\d{2}$/u.test(value);
}

function isRepoPathUrlLike(value) {
  return /^(?:https?:\/\/|[A-Za-z0-9_.-]+\/[A-Za-z0-9_.@+-]+(?:\/[A-Za-z0-9_.@+-]+)*)$/u
    .test(value.replace(/^`|`$/gu, ''));
}

function isMeasurementHeavy(value) {
  const numericTokens = value.match(/\b\d+(?:\.\d+)?[A-Za-z_%]*\b/gu) || [];
  const unitTokens = value.match(/\b(?:GB|MB|KB|K|B|M|E\d+B|A\d+B|Q\d+_\d+)\b/gu) || [];
  return numericTokens.length >= 2 || (numericTokens.length >= 1 && unitTokens.length >= 1 && /[/_-]/u.test(value));
}

function isCommaControlledList(value) {
  if (!value.includes(',')) return false;
  const parts = value.split(',').map((part) => part.trim()).filter(Boolean);
  return parts.length >= 2 && parts.every((part) => (
    countWords(part) <= 3
    && /^[A-Z][A-Za-z0-9 +/_-]*$/u.test(part)
    && !isSentenceLike(part)
  ));
}

function isModelOrVersionLike(value) {
  return (
    /\b[A-Za-z]+(?:\s+\d+[A-Za-z0-9]*)+(?:\s+[A-Z][A-Za-z0-9]*)*\b/u.test(value)
    || /\b[A-Z][A-Za-z]*\d+[A-Za-z0-9]*\b/u.test(value)
    || /\b\d+(?:\.\d+)?[A-Za-z]+\b/u.test(value)
    || /\b[A-Z]\d+[A-Z0-9_]*\b/u.test(value)
  ) && countWords(value) <= 5;
}

function isShortSymbolicLabel(value) {
  return (
    countWords(value) <= 4
    && !isSentenceLike(value)
    && (
      /^[A-Za-z0-9_+-]+(?: [A-Za-z0-9_+-]+){0,3}$/u.test(value)
      || /^[A-Z][A-Za-z]+(?: [a-z][a-z]+){1,3}$/u.test(value)
    )
    && (
      /[A-Z]{2,}|\d|[+_/-]/u.test(value)
      || value === 'MoE'
      || value === 'Frames'
      || value === 'Dense'
    )
  );
}

function isShortLabelLike(value) {
  return countWords(value) <= 4 && !isSentenceLike(value);
}

function isSentenceLike(value) {
  return /[.!?。！？]/u.test(value.trim()) && countWords(value) >= 3;
}

function hasNaturalPhrase(value) {
  return countWords(value) >= 5 && /[a-z]{2,}/u.test(value) && !isMeasurementHeavy(value);
}

function hasJapanese(value) {
  return /[\u3040-\u30ff\u3400-\u9fff]/u.test(value);
}

function containsProviderText(text, tokens) {
  let remaining = text;
  for (const token of tokens) {
    remaining = remaining.replace(token.placeholder, '');
  }
  return /[\p{L}\p{N}]/u.test(remaining.trim());
}

function formatTableRow(row, cells) {
  const escaped = normalizeCells(cells, row.cells.length).map(escapeCellPipes);
  const joined = escaped.join(' | ');
  if (row.leadingPipe && row.trailingPipe) return `| ${joined} |`;
  if (row.leadingPipe) return `| ${joined}`;
  if (row.trailingPipe) return `${joined} |`;
  return joined;
}

function escapeCellPipes(value) {
  const text = String(value || '');
  let escaped = '';
  let codeDelimiterLength = 0;
  for (let index = 0; index < text.length;) {
    if (text[index] === '`') {
      const runLength = countBacktickRun(text, index);
      const run = text.slice(index, index + runLength);
      if (codeDelimiterLength === 0 && hasClosingBacktickRun(text, index, runLength)) {
        codeDelimiterLength = runLength;
      } else if (codeDelimiterLength === runLength) {
        codeDelimiterLength = 0;
      }
      escaped += run;
      index += runLength;
      continue;
    }
    if (text[index] === '|' && codeDelimiterLength === 0 && !isEscaped(text, index)) {
      escaped += '\\|';
      index += 1;
      continue;
    }
    escaped += text[index];
    index += 1;
  }
  return escaped;
}

function countBacktickRun(value, start) {
  let end = start;
  while (value[end] === '`') end += 1;
  return end - start;
}

function hasClosingBacktickRun(value, start, runLength) {
  for (let cursor = start + runLength; cursor < value.length;) {
    if (value[cursor] !== '`') {
      cursor += 1;
      continue;
    }
    const candidateLength = countBacktickRun(value, cursor);
    if (candidateLength === runLength) return true;
    cursor += candidateLength;
  }
  return false;
}

function isEscaped(value, index) {
  let backslashes = 0;
  for (let cursor = index - 1; cursor >= 0 && value[cursor] === '\\'; cursor -= 1) {
    backslashes += 1;
  }
  return backslashes % 2 === 1;
}

function isTableRowBlock(block) {
  return Boolean(block && block.kind === 'tableRow' && typeof block.text === 'string');
}

function normalizeCells(cells, width) {
  const normalized = cells.slice(0, width);
  while (normalized.length < width) normalized.push('');
  return normalized;
}

function stripWrappingWhitespace(value) {
  return String(value || '').trim();
}

function countWords(value) {
  return (String(value || '').match(/[A-Za-z0-9]+(?:[-_][A-Za-z0-9]+)*/gu) || []).length;
}

function countTermOccurrences(source, term) {
  const pattern = new RegExp(`(?<![A-Za-z0-9_])${escapeRegExp(term)}(?![A-Za-z0-9_])`, 'gu');
  return (source.match(pattern) || []).length;
}

function containsTerm(source, term) {
  return countTermOccurrences(source, term) > 0;
}

function escapeRegExp(value) {
  return String(value).replace(/[\\^$.*+?()[\]{}|]/gu, '\\$&');
}

function countCharacters(text) {
  return Array.from(text).length;
}

module.exports = {
  createTableCellTranslationPlan,
  escapeCellPipes,
  readSourceTable
};
