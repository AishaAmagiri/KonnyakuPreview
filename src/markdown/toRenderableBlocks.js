'use strict';

const { createMarkdownTable } = require('./markdownTable');

function toRenderableBlock(block) {
  const translatedText = block.translatedText === undefined
    ? block.text
    : block.translatedText;
  return {
    id: block.id,
    kind: block.kind,
    text: block.kind === 'genericLine'
      ? `${block.prefix || ''}${translatedText}${block.suffix || ''}`
      : translatedText,
    level: block.level,
    marker: block.marker,
    language: block.language
  };
}

function toRenderableBlocks(blocks) {
  const renderable = [];
  for (let index = 0; index < blocks.length;) {
    const table = createMarkdownTable(blocks, index);
    if (table) {
      renderable.push(table.block);
      index = table.nextIndex;
      continue;
    }
    renderable.push(toRenderableBlock(blocks[index]));
    index += 1;
  }
  return renderable;
}

module.exports = {
  toRenderableBlocks
};
