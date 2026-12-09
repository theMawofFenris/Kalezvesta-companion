const assert = require('node:assert/strict');
const { test } = require('node:test');
const crypto = require('node:crypto');
if (!globalThis.crypto) globalThis.crypto = crypto.webcrypto;
const d = require('../character-data.js');
const inventory = (name) => ({ coins: [0, 8, 0, 0, 0], items: [{ name }] });
const memory = init => { const m = new Map(Object.entries(init).map(([k,v])=>[k,JSON.stringify(v)])); return {m, getItem:k=>m.get(k)??null, setItem:(k,v)=>m.set(k,v)}; };
test('migration links original positions even with duplicate display names; keeps orphans and party', () => {
  const input = [{name:'Scout'},{name:'Scout'}];
  const s = memory({[d.characterKey]:input,[d.inventoryKey]:{'character-0':inventory('shield'),'character-1':inventory('lantern'),'character-9':inventory('orphan'),unassigned:inventory('party')}});
  const updated = d.persistStartup(s,input,true);
  assert.notEqual(updated[0].id,updated[1].id);
  const r = d.read(s,d.inventoryKey);
  assert.equal(r[d.ownerKey(updated[0].id)].items[0].name,'shield');
  assert.equal(r[d.ownerKey(updated[1].id)].items[0].name,'lantern');
  assert.equal(r['legacy:character-9'].items[0].name,'orphan');
  assert.equal(r.unassigned.items[0].name,'party');
  assert.equal([...s.m.keys()].filter(k=>k.includes('before-migration')).length,1);
  d.persistStartup(s,d.read(s,d.characterKey),true);
  assert.deepEqual(d.read(s,d.inventoryKey),r);
});
test('an interrupted inventory write can retry without inventing new IDs or losing data', () => {
  const s=memory({[d.inventoryKey]:{'character-0':inventory('shield')}});
  const base=s.setItem;s.setItem=(k,v)=>{if(k===d.inventoryKey)throw Error('full');base(k,v)};
  assert.throws(()=>d.persistStartup(s,[{name:'Original'}],true),/full/);
  const before=d.read(s,d.characterKey);
  s.setItem=base;
  assert.deepEqual(d.persistStartup(s,before,true),before);
  assert.equal(d.read(s,d.inventoryKey)[d.ownerKey(before[0].id)].items[0].name,'shield');
});
test('collisions are recovered separately without modifying stable inventories', () => {
  const c=d.normalize([{name:'Paired'}]);
  const k=d.ownerKey(c[0].id);
  const result=d.migrateInventory({[k]:inventory('current'),'character-0':inventory('old'),'legacy:character-0':inventory('older')},c,true);
  assert.equal(result[k].items[0].name,'current');
  assert.equal(result['legacy:character-0:2'].items[0].name,'old');
});
test('legacy standalone inventory is never assigned to an unrelated character', () => {
  const only=d.prepareCloudRestore({inventory:{'character-0':inventory('unlinked')}});
  assert.deepEqual(Object.keys(only.inventory),['legacy:character-0']);
  const paired=d.prepareCloudRestore({character:[{name:'Previous'}],inventory:{'character-0':inventory('linked')}});
  assert.equal(paired.inventory[d.ownerKey(paired.character[0].id)].items[0].name,'linked');
});
test('archiving keeps an owner key for inventory and allows zero active characters', () => {
  const c=d.normalize([{name:'Solo'}])[0];const k=d.ownerKey(c.id);
  assert.deepEqual(d.active([{...c,archivedAt:'now'}]),[]);
  assert.equal(d.ownerKey(d.active([{...c,archivedAt:null}])[0].id),k);
});
