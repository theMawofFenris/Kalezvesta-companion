const assert=require('node:assert/strict');
const {advance,state,formationRoster}=require('../encounter-initiative.js');

const fid='11111111-1111-4111-8111-111111111111',character='22222222-2222-4222-8222-222222222222';
const formation={id:fid,payload:{units:[
  {id:'pc-1',side:'pc',name:' Lyra ',characterId:character,x:2,y:1},
  {id:'ally-1',side:'ally',name:'Tobraxas'},
  {id:'enemy-1',side:'enemy',name:'Scout'},
  {id:'enemy-1',side:'enemy',name:'Duplicate'},
  {id:'bad',side:'unknown',name:'Not a combatant'},
  {id:'malformed',side:'ally',name:'  '},null
]}};
const draft={format:'initiative-v026',round:1,active:null,body:'',combatants:[{id:'dm-npc',name:'Marshal',initiative:12,hp:6,maxHp:10,conditions:'Prone'}]};
const imported=formationRoster(draft,formation);
assert.equal(draft.combatants.length,1);
assert.equal(imported.formationId,fid);
assert.deepEqual(imported.combatants.map(c=>c.name),['Marshal','Lyra','Tobraxas','Scout']);
assert.deepEqual(imported.combatants.map(c=>c.side),[undefined,'pc','ally','enemy']);
assert.equal(imported.combatants[1].characterId,character);
assert.equal(imported.combatants[0].conditions,'Prone');
assert.equal(new Set(imported.combatants.map(c=>c.id)).size,4);
assert.deepEqual(formationRoster(imported,formation),imported);
assert.equal(formationRoster(draft,{id:'not-saved',payload:formation.payload}),null);
assert.equal(formationRoster({...draft,combatants:Array(59).fill(draft.combatants[0])},formation).combatants.length,60);
assert.equal(state(draft),'Draft');
const first=advance(imported);
assert.equal(first.active,'dm-npc');
assert.equal(state(first),'In progress');
assert.equal(state({...first,active:null,startedAt:'timestamp'}),'In progress');
assert.equal(state({...first,endedAt:'timestamp'}),'Ended');
assert.equal(state({...first,cancelledAt:'timestamp'}),'Cancelled');
console.log('Encounter formation snapshot, duplicate and capacity checks, legacy initiative and lifecycle passed.');
