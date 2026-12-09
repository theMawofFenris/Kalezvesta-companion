const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const {chromium}=require('playwright');
const campaign='77777777-7777-4777-8777-777777777777';
const member='11111111-1111-4111-8111-111111111111',dm='22222222-2222-4222-8222-222222222222',outsider='33333333-3333-4333-8333-333333333333';
(async()=>{
 const allowed=new Set(['formation-v030.js','formation-v030.css','encounter-v030.css','missions-v030.js','rewards-v030.js','workflow-v030.css','index.html','character-data.js','account-storage.js','personal-sync.js','portraits.js','campaign-party.js','campaign-library.js','tactical-command.js','encounter-initiative.js','combat-log.js','mobile.css','mobile.js','ui-v029.css','ui-lifecycle-v029.js','campaign-communications.js']);
 let server,browser;
 if(!process.env.KV_BASE_URL){
  server=http.createServer((q,r)=>{
   const f=new URL(q.url,'http://localhost').pathname.slice(1)||'index.html';
   if(!allowed.has(f)){r.writeHead(404).end();return;}
   r.setHeader('Content-Type',f.endsWith('.html')?'text/html':f.endsWith('.css')?'text/css':'application/javascript');r.end(fs.readFileSync(path.resolve(__dirname,'..',f)));
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
 }
 const base=process.env.KV_BASE_URL||`http://127.0.0.1:${server.address().port}/`;
 try{
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
  let row=null,forbidden=0;const errors=[];
  async function pageFor(uid){
   const c=await browser.newContext();
   await c.route('**/*',rt=>{
    const q=rt.request(),url=new URL(q.url()),m=q.method();
    if(url.origin===new URL(base).origin)return rt.continue();
    if(url.hostname!=='zsnzirwteensiwtqtwyi.supabase.co')return rt.abort();
    const headers={'access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,PATCH,OPTIONS','access-control-allow-headers':'*'};
    const send=(json=[],status=200)=>rt.fulfill({json,status,headers});
    if(m==='OPTIONS')return rt.fulfill({status:204,headers});
    if(url.pathname==='/auth/v1/token')return send({user:{id:uid,email:'fixture@example.test'},access_token:uid,refresh_token:uid});
    if(url.pathname==='/rest/v1/campaigns')return send(uid===outsider?[]:[{id:campaign,name:'Synthetic Blackstone',dm_id:dm}]);
    if(url.pathname!=='/rest/v1/campaign_party')return send();
    if(uid===outsider){forbidden++;return send({},403);}
    if(m!=='POST')assert.equal(url.searchParams.get('campaign_id'),'eq.'+campaign);
    if(m==='GET')return send(row?[row]:[]);
    const input=q.postDataJSON();
    if(m==='POST'){
      if(row)return send({},409);
      assert.equal(input.campaign_id,campaign);assert.equal(input.revision,1);
    }else if(Number(url.searchParams.get('revision').slice(3))!==row.revision)return send([]);
    row={revision:input.revision,coins:input.coins,items:input.items};
    return send([row]);
   });
   const p=await c.newPage();
   p.on('pageerror',e=>errors.push(e.message));
   await p.goto(base);assert.match(await p.locator('body').innerText(),/V0\.(?:29|30)/);
   assert.equal(await p.locator('#partyBox').isVisible(),false);
   await p.locator('#accountEmail').fill('fixture@example.test');
   await p.locator('#accountPassword').fill('synthetic-password');
   await p.locator('#accountForm').evaluate(f=>f.requestSubmit());
   await p.waitForFunction(()=>document.querySelector('#accountStatus').textContent.includes('Manual cloud backups available'));
   return p;
  }
  const status=(p,text)=>p.waitForFunction(text=>document.querySelector('#partyStatus').textContent.includes(text),text);
  const a=await pageFor(dm),b=await pageFor(member),z=await pageFor(outsider);
  assert.equal(await z.locator('#partyLoad').isEnabled(),false);assert.equal(forbidden,0);
  await a.locator('#partyLoad').click();await status(a,'No party inventory yet');
  await a.getByRole('button',{name:'+ Add shared item',exact:true}).click();
  await a.locator('#partyFields').getByLabel('Item name',{exact:true}).fill('Shared Rope');
  await a.locator('#partyFields').getByLabel('Gold',{exact:true}).fill('15');
  await a.locator('#partySave').click();await status(a,'treasury saved');
  await b.locator('#partyLoad').click();await status(b,'inventory loaded');
  assert.equal(await b.locator('#partyFields').getByLabel('Gold',{exact:true}).inputValue(),'15');
  assert.equal(await b.locator('#partyFields').getByLabel('Item name',{exact:true}).inputValue(),'Shared Rope');
  const fields=a.locator('#partyFields');
  const actions=fields.locator('.record-actions');
  const gold=fields.getByLabel('Gold',{exact:true});
  await gold.fill('19');
  await actions.getByRole('button',{name:'Clear party view',exact:true}).click();
  assert.equal(await gold.count(),0);
  await actions.getByRole('button',{name:'Show party details',exact:true}).click();
  assert.equal(await gold.inputValue(),'19');
  a.once('dialog',d=>d.accept());
  await actions.getByRole('button',{name:'Discard party draft',exact:true}).click();
  assert.equal(await gold.inputValue(),'15');assert.equal(row.coins[1],15);
  a.once('dialog',d=>d.accept());
  await fields.getByRole('button',{name:'Archive shared item',exact:true}).click();
  assert.equal(await fields.getByLabel('Item name',{exact:true}).count(),0);
  const id=row.items[0].id;
  await a.locator('#partySave').click();await status(a,'treasury saved');
  assert.ok(row.items[0].archivedAt);
  assert.equal(row.items[0].id,id);
  await fields.getByLabel('Shared item view').selectOption('archive');
  await fields.getByText('Shared Rope (archived)',{exact:true}).waitFor();
  await fields.getByRole('button',{name:'Restore shared item',exact:true}).click();
  assert.equal(await fields.getByLabel('Item name',{exact:true}).inputValue(),'Shared Rope');
  await a.locator('#partySave').click();await status(a,'treasury saved');
  assert.equal(row.items[0].archivedAt,undefined);
  assert.equal(row.items[0].id,id);
  await a.locator('#partyBox').getByRole('button',{name:'Dismiss notice',exact:true}).click();
  assert.equal(await a.locator('#partyStatus').textContent(),'');
  assert.deepEqual(errors,[]);
  console.log('Browser: party archive/restore, stable IDs, non-destructive clearing, unsaved treasury discard, dismiss notices.');
 }finally{if(browser)await browser.close();if(server)server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
