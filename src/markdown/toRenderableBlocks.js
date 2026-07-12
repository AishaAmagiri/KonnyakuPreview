'use strict';

function toRenderableBlocks(blocks) {
  return blocks.map((block) => ({
    id: block.id,
    kind: block.kind,
    text: block.translatedText === undefined ? block.text : block.translatedText,
    level: block.level,
    marker: block.marker,
    language: block.language
  }));
}

module.exports = {
  toRenderableBlocks
};
