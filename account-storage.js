/* Per-account local storage. Existing guest records stay in their original keys. */
((root) => {
  'use strict';
  const data = root.KalezvestaCharacterData;
  const accountPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const authKey = 'kalezvesta-auth-refresh-v1';
  const event = 'kalezvesta-account-storage-change';
  const prefix = 'kalezvesta-account-v020:';
  const pending = Symbol('pending-account-restore');
  let identity = null;
  try { if (root.localStorage.getItem(authKey)) identity = pending; } catch {}
  function setUser(userId) {
    const next = userId == null ? null : typeof userId === 'string' && accountPattern.test(userId) ? userId.toLowerCase() : pending;
    if (next === identity) return;
    identity = next;
    root.dispatchEvent(new Event(event));
  }
  const isPending = () => identity === pending;
  const isAccount = () => typeof identity === 'string';
  function adapterFor(id = identity, storage = root.localStorage) {
    if (id === pending) throw Error('Wait for account verification before opening saved records.');
    if (id !== null && (typeof id !== 'string' || !accountPattern.test(id))) throw Error('Invalid account scope.');
    const qualify = key => id === null ? key : prefix + id.toLowerCase() + ':' + key;
    return {
      getItem(key) { return storage.getItem(qualify(key)); },
      setItem(key,value) { storage.setItem(qualify(key),value); },
      removeItem(key) { storage.removeItem(qualify(key)); }
    };
  }
  function guestAvailable() {
    try {
      const guest = adapterFor(null);
      return Boolean(guest.getItem(data.characterKey) || guest.getItem(data.inventoryKey));
    } catch { return false; }
  }
  function copyGuest() {
    if (!isAccount()) throw Error('Sign in before copying guest records.');
    const to = adapterFor();
    const from = adapterFor(null);
    const previousCharacters = to.getItem(data.characterKey);
    const previousInventory = to.getItem(data.inventoryKey);
    // Only fill an unused account. If there is existing data, a deliberate file import is safer.
    if (previousCharacters !== null || previousInventory !== null) throw Error('This account already has local characters or inventory. Export guest records and use Import instead.');
    const snapshot = {};
    if (from.getItem(data.characterKey) !== null) snapshot.character = data.read(from,data.characterKey);
    if (from.getItem(data.inventoryKey) !== null) snapshot.inventory = data.read(from,data.inventoryKey);
    if (!Object.keys(snapshot).length) throw Error('No guest records are available on this device.');
    const next = data.prepareCloudRestore(snapshot);
    const change = [];
    try {
      for (const [kind,value] of Object.entries(next)) {
        const k = kind === 'character' ? data.characterKey : data.inventoryKey;
        to.setItem(k,JSON.stringify(value)); change.push(k);
      }
    } catch (err) {
      for (const k of change) to.removeItem(k);
      throw err;
    }
    root.dispatchEvent(new Event(event));
  }
  root.KalezvestaAccountStorage = { event, setUser, isAccount, isPending, adapterFor, guestAvailable, copyGuest };
})(globalThis);
