'use strict';

const { KonnyakuError } = require('../errors/errorHandling');

const transportInstances = new WeakSet();

function createProtectedValueTransport(tokenOwners) {
  const owners = normalizeTokenOwners(tokenOwners);
  const entryByPlaceholder = new Map();
  const entriesByOwner = new Map();

  for (const owner of owners) {
    const ownerKey = createOwnerKey(owner.blockIndex, owner.chunkIndex);
    const entries = owner.placeholders.map((placeholder, tokenIndex) => Object.freeze({
      placeholder,
      blockIndex: owner.blockIndex,
      chunkIndex: owner.chunkIndex,
      tokenIndex
    }));
    entriesByOwner.set(ownerKey, entries);
    for (const entry of entries) {
      entryByPlaceholder.set(entry.placeholder, entry);
    }
  }

  const transport = Object.freeze({
    createRequest(texts, protectedTokenGroups) {
      validateTextGroups(texts, protectedTokenGroups);
      const resolvedGroups = resolveGroups(
        protectedTokenGroups,
        entryByPlaceholder,
        entriesByOwner
      );
      assertNoCrossOwnedPlaceholders(texts, resolvedGroups, entryByPlaceholder);
      const providerTexts = [];
      const assemblies = texts.map((text, textIndex) => createAssembly(
        text,
        resolvedGroups[textIndex],
        providerTexts
      ));

      return Object.freeze({
        providerTexts: Object.freeze([...providerTexts]),
        restore(translatedFragments) {
          if (
            !Array.isArray(translatedFragments)
            || translatedFragments.length !== providerTexts.length
            || translatedFragments.some((fragment) => typeof fragment !== 'string')
          ) {
            throw new KonnyakuError('translation-response-invalid');
          }

          return assemblies.map((assembly) => assembly.map((part) => {
            if (part.type === 'translated') {
              return translatedFragments[part.fragmentIndex];
            }
            return part.value;
          }).join(''));
        }
      });
    }
  });

  transportInstances.add(transport);
  return transport;
}

function isProtectedValueTransport(value) {
  return Boolean(value && transportInstances.has(value));
}

function createAssembly(text, entries, providerTexts) {
  const assembly = [];
  let cursor = 0;

  for (const entry of entries) {
    const position = text.indexOf(entry.placeholder);
    if (
      position < cursor
      || position < 0
      || text.indexOf(entry.placeholder, position + entry.placeholder.length) !== -1
    ) {
      throw new KonnyakuError('invalid-request');
    }

    addFragment(assembly, providerTexts, text.slice(cursor, position));
    assembly.push(Object.freeze({ type: 'local', value: entry.placeholder }));
    cursor = position + entry.placeholder.length;
  }

  addFragment(assembly, providerTexts, text.slice(cursor));
  return Object.freeze(assembly);
}

function assertNoCrossOwnedPlaceholders(texts, resolvedGroups, entryByPlaceholder) {
  texts.forEach((text, textIndex) => {
    const ownedPlaceholders = new Set(
      resolvedGroups[textIndex].map((entry) => entry.placeholder)
    );
    for (const placeholder of entryByPlaceholder.keys()) {
      if (!ownedPlaceholders.has(placeholder) && text.includes(placeholder)) {
        throw new KonnyakuError('invalid-request');
      }
    }
  });
}

function addFragment(assembly, providerTexts, fragment) {
  const leadingWhitespace = fragment.match(/^\s*/u)[0];
  const withoutLeading = fragment.slice(leadingWhitespace.length);
  const trailingWhitespace = withoutLeading.match(/\s*$/u)[0];
  const core = withoutLeading.slice(0, withoutLeading.length - trailingWhitespace.length);

  if (leadingWhitespace) {
    assembly.push(Object.freeze({ type: 'local', value: leadingWhitespace }));
  }
  if (/[\p{L}\p{N}]/u.test(core)) {
    const fragmentIndex = providerTexts.length;
    providerTexts.push(core);
    assembly.push(Object.freeze({ type: 'translated', fragmentIndex }));
  } else if (core) {
    assembly.push(Object.freeze({ type: 'local', value: core }));
  }
  if (trailingWhitespace) {
    assembly.push(Object.freeze({ type: 'local', value: trailingWhitespace }));
  }
}

function resolveGroups(protectedTokenGroups, entryByPlaceholder, entriesByOwner) {
  const requestOwners = new Set();
  return protectedTokenGroups.map((placeholders) => {
    if (placeholders.length === 0) {
      return [];
    }

    const entries = placeholders.map((placeholder) => entryByPlaceholder.get(placeholder));
    if (entries.some((entry) => !entry)) {
      throw new KonnyakuError('invalid-request');
    }
    const ownerKey = createOwnerKey(entries[0].blockIndex, entries[0].chunkIndex);
    if (
      entries.some((entry) => (
        createOwnerKey(entry.blockIndex, entry.chunkIndex) !== ownerKey
      ))
      || requestOwners.has(ownerKey)
    ) {
      throw new KonnyakuError('invalid-request');
    }

    const ownerEntries = entriesByOwner.get(ownerKey);
    if (
      !ownerEntries
      || ownerEntries.length !== entries.length
      || ownerEntries.some((entry, index) => entry.placeholder !== entries[index].placeholder)
    ) {
      throw new KonnyakuError('invalid-request');
    }

    requestOwners.add(ownerKey);
    return entries;
  });
}

function normalizeTokenOwners(tokenOwners) {
  if (!Array.isArray(tokenOwners)) {
    throw new TypeError('Protected-value transport owners must be an array.');
  }

  const ownerKeys = new Set();
  const placeholders = new Set();
  return tokenOwners.map((owner) => {
    if (
      !owner
      || !Number.isInteger(owner.blockIndex)
      || owner.blockIndex < 0
      || !Number.isInteger(owner.chunkIndex)
      || owner.chunkIndex < 0
      || !Array.isArray(owner.placeholders)
      || owner.placeholders.some((placeholder) => (
        typeof placeholder !== 'string' || placeholder.length === 0
      ))
      || new Set(owner.placeholders).size !== owner.placeholders.length
    ) {
      throw new TypeError('A protected-value transport owner is malformed.');
    }

    const ownerKey = createOwnerKey(owner.blockIndex, owner.chunkIndex);
    if (ownerKeys.has(ownerKey)) {
      throw new TypeError('Protected-value transport owners must be unique.');
    }
    ownerKeys.add(ownerKey);

    for (const placeholder of owner.placeholders) {
      if (placeholders.has(placeholder)) {
        throw new TypeError('Protected-value transport placeholders must be unique.');
      }
      placeholders.add(placeholder);
    }

    return Object.freeze({
      blockIndex: owner.blockIndex,
      chunkIndex: owner.chunkIndex,
      placeholders: Object.freeze([...owner.placeholders])
    });
  });
}

function validateTextGroups(texts, protectedTokenGroups) {
  if (
    !Array.isArray(texts)
    || !Array.isArray(protectedTokenGroups)
    || texts.length !== protectedTokenGroups.length
    || texts.some((text) => typeof text !== 'string')
    || protectedTokenGroups.some((group) => (
      !Array.isArray(group)
      || group.some((placeholder) => typeof placeholder !== 'string' || !placeholder)
      || new Set(group).size !== group.length
    ))
  ) {
    throw new KonnyakuError('invalid-request');
  }
}

function createOwnerKey(blockIndex, chunkIndex) {
  return `${blockIndex}:${chunkIndex}`;
}

module.exports = {
  createProtectedValueTransport,
  isProtectedValueTransport
};
