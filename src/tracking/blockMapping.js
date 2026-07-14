'use strict';

function findBlockForLine(blocks, line) {
  if (!Array.isArray(blocks) || blocks.length === 0 || !Number.isFinite(line)) {
    return undefined;
  }

  const sourceLine = Math.max(0, Math.trunc(line));
  let previous;

  for (const block of blocks) {
    if (!hasValidRange(block)) {
      continue;
    }

    if (sourceLine < block.startLine) {
      if (!previous) {
        return block;
      }

      const distanceFromPrevious = sourceLine - (previous.endLineExclusive - 1);
      const distanceToNext = block.startLine - sourceLine;
      return distanceFromPrevious <= distanceToNext ? previous : block;
    }

    if (sourceLine < block.endLineExclusive) {
      return block;
    }

    previous = block;
  }

  return previous;
}

function findBlockIdsForRange(blocks, startLine, endLine, endColumn) {
  if (!Array.isArray(blocks) || blocks.length === 0) {
    return [];
  }

  const firstLine = normalizeLine(startLine);
  let lastLine = Math.max(firstLine, normalizeLine(endLine));

  if (endColumn === 0 && lastLine > firstLine) {
    lastLine -= 1;
  }

  const ids = [];
  const seen = new Set();

  for (const block of blocks) {
    if (
      !hasValidRange(block)
      || block.startLine > lastLine
      || block.endLineExclusive <= firstLine
      || seen.has(block.id)
    ) {
      continue;
    }

    seen.add(block.id);
    ids.push(block.id);
  }

  return ids;
}

function hasValidRange(block) {
  return Boolean(
    block
    && Number.isInteger(block.startLine)
    && Number.isInteger(block.endLineExclusive)
    && block.endLineExclusive > block.startLine
  );
}

function normalizeLine(line) {
  return Number.isFinite(line) ? Math.max(0, Math.trunc(line)) : 0;
}

module.exports = { findBlockForLine, findBlockIdsForRange };
