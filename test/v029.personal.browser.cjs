const {chromium}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const R=path.join(__dirname,'..');
let server,browser;
(async()=>{
 if(!process.env.KV_BASE_URL){
  server=http.createServer((q,r)=>{
   const f=new URL(q.url,'http://localhost').pathname.slice(1)||'index.html';
   if(!/^[a-z][a-z0-9-]*\.(js|css|html)$/.test(f)||!fs.existsSync(path.join(R,f))){r.writeHead(404).end();return;}
   r.setHeader('Content-Type',f.endsWith('.html')?'text/html':f.endsWith('.css')?'text/css':'application/javascript');
   r.end(fs.readFileSync(path.join(R,f)));
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
 }
 const base=process.env.KV_BASE_URL||`http://127.0.0.1:${server.address().port}/`;
 try{
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
  const c=await browser.newContext(),uid='11111111-1111-4111-8111-111111111111',cid='22222222-2222-4222-8222-222222222222';
  await c.route('**/*',rt=>{
   const req=rt.request(),u=new URL(req.url());
   if(u.origin===new URL(base).origin)return rt.continue();
   if(u.hostname!=='zsnzirwteensiwtqtwyi.supabase.co')return rt.abort();
   const headers={'access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'*'};
   const send=(json=[])=>rt.fulfill({json,headers});
   if(req.method()==='OPTIONS')return rt.fulfill({status:204,headers});
   if(u.pathname==='/auth/v1/token')return send({user:{id:uid,email:'synth@example.test'},access_token:'fixture',refresh_token:'fixture'});
   if(u.pathname==='/rest/v1/campaigns')return send([{id:cid,name:'Fixture',dm_id:uid}]);
   return send();
  });
  const p=await c.newPage();p.setDefaultTimeout(5000);
  const errors=[];p.on('pageerror',e=>errors.push(e.message));
  const loc=id=>p.locator('#'+id);
  const btn=(root,name)=>loc(root).getByRole('button',{name,exact:true});
  const label=(root,name)=>loc(root).getByLabel(name,{exact:true});
  const confirm=()=>p.once('dialog',d=>d.accept());
  const read=key=>p.evaluate(k=>JSON.parse(localStorage.getItem(k)),key);
  await p.goto(base);
  await loc('characterTab').click();await loc('newCharacter').click();await label('characterFields','Character name').fill('Named scout');
  const id=await loc('characterPick').inputValue();
  await loc('characterDeselect').click();assert.equal(await label('characterFields','Character name').count(),0);
  await loc('characterPick').selectOption(id);assert.equal(await label('characterFields','Character name').inputValue(),'Named scout');
  await loc('inventoryTab').click();await loc('inventoryOwner').selectOption('character:'+id);
  await btn('inventoryFields','+ Add item').click();await label('inventoryFields','Item name').fill('Rope');await label('inventoryFields','Quantity').fill('3');
  confirm();await btn('inventoryFields','Remove item').click();assert.equal(await label('inventoryFields','Quantity').count(),0);
  await label('inventoryFields','Filter equipment').selectOption('Archived');assert.ok((await loc('inventoryFields').innerText()).includes('Rope · 3'));
  await btn('inventoryFields','Restore item').click();await label('inventoryFields','Filter equipment').selectOption('All');
  assert.equal(await label('inventoryFields','Quantity').inputValue(),'3');
  await loc('inventoryDeselect').click();assert.ok((await loc('inventoryFields').innerText()).includes('No inventory selected'));
  await loc('characterTab').click();confirm();await loc('deleteCharacter').click();
  assert.equal(await loc('characterPick').inputValue(),'');assert.equal(await label('characterFields','Character name').count(),0);
  await loc('inventoryTab').click();assert.equal(await loc('inventoryOwner').locator('option[value="character:'+id+'"]').count(),0);
  await loc('inventoryOwnerView').selectOption('archived');await loc('inventoryOwner').selectOption('character:'+id);
  assert.equal(await label('inventoryFields','Quantity').inputValue(),'3');
  await loc('characterTab').click();await loc('characterArchives').locator('summary').click();await btn('characterArchives','Restore Named scout').click();
  assert.equal(await loc('characterPick').inputValue(),id);
  assert.equal((await read('kalezvesta-inventory-v1'))['character:'+id].items[0].name,'Rope');
  await loc('missionTab').click();await p.locator('#legacyMissions > summary').click();await loc('missionNew').click();await label('missionEditor','Mission title').fill('Trip to the creek');
  await label('missionEditor','Status').selectOption('Completed');assert.equal(await label('missionEditor','Mission title').count(),0);
  assert.equal(await loc('missionList').getByRole('button').count(),0);
  await loc('missionRecordView').selectOption('closed');await loc('missionList').getByRole('button',{name:'Trip to the creek · Completed'}).click();
  confirm();await btn('missionEditor','Archive mission').click();await loc('missionRecordView').selectOption('archived');
  await loc('missionList').getByRole('button',{name:'Trip to the creek · Completed'}).click();
  await btn('missionEditor','Restore mission').click();assert.equal(await loc('missionList').getByRole('button').count(),0);
  assert.equal((await read('kalezvesta-missions-v1'))[0].title,'Trip to the creek');
  for(const [key,createLabel,item,title] of [['atlas','Location name','location','Hilltop'],['codex','Name / title','entry','Historian']]){
   await loc(key+'Tab').click();await loc(key+'New').click();await label(key+'Editor',createLabel).fill(title);
   await loc(key+'Deselect').click();assert.equal(await label(key+'Editor',createLabel).count(),0);
   await loc(key+'List').getByRole('button',{name:new RegExp(title)}).click();confirm();await btn(key+'Editor','Archive '+item).click();
   await loc(key+'RecordView').selectOption('archived');await loc(key+'List').getByRole('button',{name:new RegExp(title)}).click();
   confirm();await btn(key+'Editor','Delete '+item+' permanently').click();assert.equal(await loc(key+'List').getByRole('button').count(),0);
  }
  await loc('commandTab').click();await p.locator('#legacyCommand > summary').click();await loc('add').click();await label('view','Lieutenant').fill('Local command test');await loc('commandDeselect').click();
  assert.equal(await label('view','Lieutenant').count(),0);await loc('pick').selectOption({label:'Local command test'});
  confirm();await btn('view','Archive section').click();await loc('commandRecordView').selectOption('archived');
  await loc('pick').selectOption({label:'Local command test'});await btn('view','Restore section').click();
  assert.equal(await label('view','Lieutenant').inputValue(),'Local command test');
  await loc('homeTab').click();await loc('accountEmail').fill('synth@example.test');await loc('accountPassword').fill('synthetic-password');
  await loc('accountForm').evaluate(f=>f.requestSubmit());await loc('dmTab').waitFor();await loc('dmTab').click();
  await loc('dmNew').click();await label('dmEditor','Title').fill('Local planning record');
  await label('dmEditor','Status').selectOption('Resolved');assert.equal(await loc('dmList').getByRole('button').count(),0);
  await loc('dmRecordView').selectOption('closed');await loc('dmList').getByRole('button',{name:/Local planning record/}).click();
  confirm();await btn('dmEditor','Archive planning record').click();
  await loc('dmRecordView').selectOption('archived');await loc('dmList').getByRole('button',{name:/Local planning record/}).click();
  await btn('dmEditor','Restore planning record').click();
  assert.equal(await p.evaluate(()=>JSON.parse(KalezvestaAccountStorage.adapterFor().getItem('kalezvesta-dm-v1'))[0].title),'Local planning record');
  assert.equal(await read('kalezvesta-dm-v1'),null,'Private DM planning records must not be stored in guest data');
  assert.deepEqual(errors,[]);
  console.log('Browser: character deselect/archive/restore and stable inventory, reversible item removal, mission closure, atlas/codex archive/delete, command deselect and DM planning lifecycle.');
 }finally{if(browser)await browser.close();if(server)server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
