'use strict';

function createStaleResultGuard() {
  let generation = 0;
  let activeRequest;

  function begin(sourceKey, version, settingsKey) {
    const token = Object.freeze({ generation: ++generation });
    activeRequest = { token, sourceKey, version, settingsKey };
    return token;
  }

  function invalidate() {
    generation += 1;
    activeRequest = undefined;
  }

  function isCurrent(token, sourceKey, version, settingsKey) {
    return Boolean(
      activeRequest
      && token === activeRequest.token
      && sourceKey === activeRequest.sourceKey
      && version === activeRequest.version
      && settingsKey === activeRequest.settingsKey
    );
  }

  return { begin, invalidate, isCurrent };
}

module.exports = { createStaleResultGuard };
