/* Stable character identity and reversible inventory migration, shared by the UI and backups. */
((root) => {
  'use strict';
  const characterKey = 'kalezvesta-characters-v1';
  const inventoryKey = 'kalezvesta-inventory-v1';
  const recoveryPrefix = 'kalezvesta-v019-before-migration-';
  const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const legacyPattern = /^character-(0|[1-9]\d*)$/;
  const newId = () => globalThis.crypto.randomUUID();
  const active = characters => characters.filter(character => !character.archivedAt);
  const ownerKey = id => 'character:' + id;
  const normalize = (characters, id = newId) => {
    const taken = new Set();
    return characters.map(character => {
      let next = typeof character.id === 'string' ? character.id.toLowerCase() : '';
      if (!idPattern.test(next) || taken.has(next)) {
        do { next = id(); } while (taken.has(next));
      }
      taken.add(next);
      return next === character.id ? character : { ...character, id: next };
    });
  };
  function migrateInventory(records, characters, linkLegacy) {
    const result = Object.assign(Object.create(null), records);
    for (const key of Object.keys(records)) {
      const match = legacyPattern.exec(key);
      if (!match) continue;
      const character = linkLegacy ? characters[Number(match[1])] : null;
      let target = character ? ownerKey(character.id) : 'legacy:' + key;
      if (Object.hasOwn(result, target)) {
        // An existing stable record may be newer. Never overwrite or silently combine it.
        const base = 'legacy:' + key;
        target = base;
        for (let suffix = 2; Object.hasOwn(result, target); suffix++) target = base + ':' + suffix;
      }
      result[target] = records[key];
      delete result[key];
    }
    return result;
  }
  const read = (storage, key) => {
    const raw = storage.getItem(key);
    return raw === null ? null : JSON.parse(raw);
  };
  const objectRecords = d => d !== null && typeof d === 'object' && !Array.isArray(d);
  const characterRecords = d => Array.isArray(d) && d.every(value => value !== null && typeof value === 'object' && !Array.isArray(value));
  function persistStartup(storage, input, allowInitialLink) {
    const records = read(storage, inventoryKey);
    const normalized = normalize(input);
    const legacy = objectRecords(records) && Object.keys(records).some(k => legacyPattern.test(k));
    const updated = legacy ? migrateInventory(records, normalized, allowInitialLink) : records;
    if (legacy) {
      const backup = JSON.stringify({ character: input, inventory: records });
      const key = recoveryPrefix + fingerprint(backup);
      // Store the original pair before changing either dataset. A failed backup aborts migration.
      if (storage.getItem(key) === null) storage.setItem(key, backup);
    }
    // Store stable character IDs first. If writing inventory fails, retry startup with the same IDs.
    if (JSON.stringify(input) !== JSON.stringify(normalized)) storage.setItem(characterKey, JSON.stringify(normalized));
    if (legacy) storage.setItem(inventoryKey, JSON.stringify(updated));
    return normalized;
  }
  function fingerprint(value) {
    let code = 2166136261;
    for (let i = 0; i < value.length; i++) code = Math.imul(code ^ value.charCodeAt(i), 16777619);
    return (code >>> 0).toString(16) + '-' + value.length;
  }
  function prepareCloudRestore(snapshot) {
    const next = { ...snapshot };
    if (Object.hasOwn(next, 'character')) {
      if (!characterRecords(next.character)) throw Error('The backup contains invalid character records.');
      next.character = normalize(next.character);
    }
    if (Object.hasOwn(next, 'inventory')) {
      if (!objectRecords(next.inventory)) throw Error('The backup contains invalid inventory records.');
      next.inventory = migrateInventory(next.inventory, next.character ?? [], Boolean(next.character));
    }
    return next;
  }
  const api = { characterKey, inventoryKey, newId, normalize, active, ownerKey, migrateInventory, read, persistStartup, prepareCloudRestore };
  if (typeof module === 'object') module.exports = api;
  else root.KalezvestaCharacterData = api;
})(globalThis);
