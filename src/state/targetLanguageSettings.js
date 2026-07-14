'use strict';

const CONFIGURATION_SECTION = 'konnyakuPreview';
const TARGET_LANGUAGES_KEY = 'targetLanguages';
const TARGET_LANGUAGES_CONFIGURATION = `${CONFIGURATION_SECTION}.${TARGET_LANGUAGES_KEY}`;
const LANGUAGE_CODE_PATTERN = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;
const DEFAULT_TARGET_LANGUAGES = Object.freeze(['ja', 'en']);

function normalizeTargetLanguages(value) {
  if (!Array.isArray(value) || value.length === 0) {
    return createResult(DEFAULT_TARGET_LANGUAGES, false);
  }

  const languages = [];
  const seen = new Set();
  for (const entry of value) {
    const canonical = canonicalizeLanguageCode(entry);
    const comparisonKey = canonical && canonical.toLowerCase();
    if (!canonical || seen.has(comparisonKey)) {
      return createResult(DEFAULT_TARGET_LANGUAGES, false);
    }
    seen.add(comparisonKey);
    languages.push(canonical);
  }

  return createResult(languages, true);
}

function canonicalizeLanguageCode(value) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    return undefined;
  }

  try {
    const canonical = Intl.getCanonicalLocales(value.trim())[0];
    return canonical && LANGUAGE_CODE_PATTERN.test(canonical)
      ? canonical
      : undefined;
  } catch {
    return undefined;
  }
}

function readTargetLanguages(vscode) {
  assertWorkspaceConfiguration(vscode);
  const configuration = vscode.workspace.getConfiguration(CONFIGURATION_SECTION);
  const configured = configuration.get(
    TARGET_LANGUAGES_KEY,
    [...DEFAULT_TARGET_LANGUAGES]
  );
  return normalizeTargetLanguages(configured);
}

function observeTargetLanguageChanges(vscode, listener) {
  assertWorkspaceConfiguration(vscode);
  if (typeof vscode.workspace.onDidChangeConfiguration !== 'function') {
    throw new TypeError('A VS Code configuration-change API is required.');
  }
  if (typeof listener !== 'function') {
    throw new TypeError('A target-language configuration listener is required.');
  }

  return vscode.workspace.onDidChangeConfiguration((event) => {
    if (
      event
      && typeof event.affectsConfiguration === 'function'
      && event.affectsConfiguration(TARGET_LANGUAGES_CONFIGURATION)
    ) {
      listener(readTargetLanguages(vscode));
    }
  });
}

function createResult(languages, valid) {
  return Object.freeze({
    languages: Object.freeze([...languages]),
    valid
  });
}

function assertWorkspaceConfiguration(vscode) {
  if (
    !vscode
    || !vscode.workspace
    || typeof vscode.workspace.getConfiguration !== 'function'
  ) {
    throw new TypeError('A VS Code workspace configuration API is required.');
  }
}

module.exports = {
  DEFAULT_TARGET_LANGUAGES,
  TARGET_LANGUAGES_CONFIGURATION,
  canonicalizeLanguageCode,
  normalizeTargetLanguages,
  observeTargetLanguageChanges,
  readTargetLanguages
};
