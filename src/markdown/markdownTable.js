'use strict';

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

function parseTableRow(value) {
  const text = String(value || '').trim();
  if (!text) return undefined;

  const cells = [];
  let cell = '';
  let codeDelimiterLength = 0;
  let structuralPipeCount = 0;
  let leadingPipe = false;
  let trailingPipe = false;

  for (let index = 0; index < text.length;) {
    if (text[index] === '`') {
      const runLength = countBacktickRun(text, index);
      const run = text.slice(index, index + runLength);
      if (codeDelimiterLength === 0 && hasClosingBacktickRun(text, index, runLength)) {
        codeDelimiterLength = runLength;
      } else if (codeDelimiterLength === runLength) {
        codeDelimiterLength = 0;
      }
      cell += run;
      index += runLength;
      continue;
    }

    if (text[index] === '|' && codeDelimiterLength === 0 && isEscaped(text, index)) {
      cell = `${cell.slice(0, -1)}|`;
      index += 1;
      continue;
    }

    if (text[index] === '|' && codeDelimiterLength === 0) {
      structuralPipeCount += 1;
      leadingPipe = leadingPipe || index === 0;
      trailingPipe = index === text.length - 1;
      cells.push(cell.trim());
      cell = '';
      index += 1;
      continue;
    }

    cell += text[index];
    index += 1;
  }
  cells.push(cell.trim());

  if (structuralPipeCount === 0) return undefined;
  if (leadingPipe) cells.shift();
  if (trailingPipe) cells.pop();

  return {
    cells,
    leadingPipe,
    trailingPipe
  };
}

function delimiterAlignment(value) {
  const delimiter = String(value || '').trim();
  if (!/^:?-{3,}:?$/.test(delimiter)) return undefined;
  if (delimiter.startsWith(':') && delimiter.endsWith(':')) return 'center';
  if (delimiter.startsWith(':')) return 'left';
  if (delimiter.endsWith(':')) return 'right';
  return null;
}

function parseDelimiterRow(value) {
  const parsed = parseTableRow(value);
  if (!parsed || parsed.cells.length === 0) return undefined;

  const alignments = parsed.cells.map(delimiterAlignment);
  if (alignments.some((alignment) => alignment === undefined)) return undefined;
  return {
    ...parsed,
    alignments
  };
}

function normalizeCells(cells, width) {
  const normalized = cells.slice(0, width);
  while (normalized.length < width) normalized.push('');
  return normalized;
}

function renderText(block) {
  return block.translatedText === undefined ? block.text : block.translatedText;
}

function rowCells(block, sourceRow, width) {
  const translatedRow = parseTableRow(renderText(block));
  return normalizeCells(translatedRow ? translatedRow.cells : sourceRow.cells, width);
}

function createMarkdownTable(blocks, startIndex) {
  const headerBlock = blocks[startIndex];
  const delimiterBlock = blocks[startIndex + 1];
  if (!headerBlock || !delimiterBlock
    || headerBlock.kind !== 'tableRow'
    || delimiterBlock.kind !== 'tableRow') {
    return undefined;
  }

  const headerSource = parseTableRow(headerBlock.text);
  const delimiter = parseDelimiterRow(delimiterBlock.text);
  if (!headerSource || headerSource.cells.length === 0
    || parseDelimiterRow(headerBlock.text)
    || !delimiter
    || delimiter.cells.length !== headerSource.cells.length) {
    return undefined;
  }

  const width = headerSource.cells.length;
  const body = [];
  let nextIndex = startIndex + 2;
  while (nextIndex < blocks.length && blocks[nextIndex].kind === 'tableRow') {
    const bodyBlock = blocks[nextIndex];
    const sourceRow = parseTableRow(bodyBlock.text);
    if (!sourceRow || sourceRow.cells.length === 0) break;
    body.push({
      id: bodyBlock.id,
      sourceIds: [bodyBlock.id],
      cells: rowCells(bodyBlock, sourceRow, width)
    });
    nextIndex += 1;
  }

  return {
    nextIndex,
    block: {
      id: headerBlock.id,
      kind: 'table',
      sourceIds: [headerBlock.id, delimiterBlock.id, ...body.map((row) => row.id)],
      alignments: delimiter.alignments,
      header: {
        id: headerBlock.id,
        sourceIds: [headerBlock.id, delimiterBlock.id],
        cells: rowCells(headerBlock, headerSource, width)
      },
      body
    }
  };
}

module.exports = {
  createMarkdownTable,
  parseDelimiterRow,
  parseTableRow
};
