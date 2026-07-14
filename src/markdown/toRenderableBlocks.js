'use strict';

function toRenderableBlocks(blocks) {
  return blocks.map((block) => {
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
  });
}

module.exports = {
  toRenderableBlocks
};
