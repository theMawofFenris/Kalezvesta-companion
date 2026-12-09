/* Per-account local storage. Existing guest records stay in their original keys. */
((root) => {
  'use strict';
  const data = root.KalezvestaCharacterData;
  const accountPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const authKey = 'kalezvesta-auth-refresh-v1';
  const event = 'kalezvesta-account-storage-change';
  const prefix = 'kalezvesta-account-v020:';
  const localKeys = ['blackstone-v1','kalezvesta-missions-v1','kalezvesta-atlas-v1','kalezvesta-codex-v1'];
  const copyableKeys = includeDM=>includeDM?[...localKeys,'kalezvesta-dm-v1']:localKeys;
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
  function guestAvailable(includeDM=false) {
    try {
      const guest = adapterFor(null);
      return [data.characterKey,data.inventoryKey,...copyableKeys(includeDM)].some(key=>guest.getItem(key)!==null);
    } catch { return false; }
  }
  function copyGuest(includeDM=false) {
    if (!isAccount()) throw Error('Sign in before copying guest records.');
    const to = adapterFor();
    const from = adapterFor(null);
    const keysToCopy = new Map();
    // Keep character/inventory pairs together. Other guest datasets can be copied
    // individually, but never overwrite an account's existing copy.
    if(to.getItem(data.characterKey)===null && to.getItem(data.inventoryKey)===null){
      const snapshot={};
      if(from.getItem(data.characterKey)!==null)snapshot.character=data.read(from,data.characterKey);
      if(from.getItem(data.inventoryKey)!==null)snapshot.inventory=data.read(from,data.inventoryKey);
      for(const [kind,value] of Object.entries(data.prepareCloudRestore(snapshot))){
        keysToCopy.set(kind==='character'?data.characterKey:data.inventoryKey,JSON.stringify(value));
      }
    }
    for(const key of copyableKeys(includeDM)){
      const raw=from.getItem(key);
      if(raw!==null&&to.getItem(key)===null){
        const decoded=JSON.parse(raw);
        if(!Array.isArray(decoded))throw Error('A guest backup needs recovery. Existing records are unchanged.');
        keysToCopy.set(key,raw);
      }
    }
    if(!keysToCopy.size)throw Error('Nothing to copy without replacing existing account data. Use Import to review a backup first.');
    const change=[];
    try {
      for(const [key,value] of keysToCopy){to.setItem(key,value);change.push(key);}
    } catch (err) {
      for(const key of change)to.removeItem(key);
      throw err;
    }
    root.dispatchEvent(new Event(event));
  }
  // Lifecycle hooks for older, local-only tools. Ignore sync events unless this
  // scope or this dataset actually changed.
  function bindLocal(key, onLoad) {
    let storage, raw, lastIdentity, generation=0;
    function refresh(force=false){
      const next=identity;
      let nextStorage, nextRaw=null, error=null;
      try{nextStorage=adapterFor();nextRaw=nextStorage.getItem(key);}catch(e){error=e;}
      if(!force&&next===lastIdentity&&nextRaw===raw)return;
      generation++;lastIdentity=next;raw=nextRaw;storage=nextStorage;
      if(next===pending){onLoad(null,'Checking your account…');return;}
      try{if(error)throw error;onLoad(raw===null?null:JSON.parse(raw),null);}
      catch{onLoad(null,'Stored records could not be read. Export a backup before making changes.');}
    }
    const listen=()=>refresh();
    root.addEventListener(event,listen);
    root.addEventListener('storage',listen);
    return {
      load:()=>refresh(true),
      stamp:()=>generation,
      raw:()=>raw,
      write(value){
        if(!storage||lastIdentity!==identity)throw Error('The account changed or could not be opened.');
        const next=JSON.stringify(value);storage.setItem(key,next);raw=next;
      }
    };
  }
  root.KalezvestaAccountStorage = { event, setUser, isAccount, isPending, adapterFor, guestAvailable, copyGuest, bindLocal };
})(globalThis);
