const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const {chromium}=require('playwright');
const campaign='77777777-7777-4777-8777-777777777777';
const member='11111111-1111-4111-8111-111111111111',dm='22222222-2222-4222-8222-222222222222',outsider='33333333-3333-4333-8333-333333333333';
(async()=>{
 const allowed=new Set(['formation-v030.js','formation-v030.css','encounter-v030.css','missions-v030.js','rewards-v030.js','workflow-v030.css','index.html','character-data.js','account-storage.js','personal-sync.js','portraits.js','campaign-party.js','campaign-library.js','tactical-command.js','encounter-initiative.js','combat-log.js','mobile.css','mobile.js','campaign-library.js','tactical-command.js','encounter-initiative.js','combat-log.js','mobile.css','mobile.js']);
 let server,browser;
 if(!process.env.KV_BASE_URL){
  server=http.createServer((q,r)=>{
   const f=new URL(q.url,'http://localhost').pathname.slice(1)||'index.html';
   if(!allowed.has(f)&&!/^[-a-z0-9]+\.(?:js|css)$/.test(f)){r.writeHead(404).end();return;}
   r.setHeader('Content-Type',f.endsWith('.html')?'text/html':f.endsWith('.css')?'text/css':'application/javascript');r.end(fs.readFileSync(path.resolve(__dirname,'..',f)));
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
 }
 const base=process.env.KV_BASE_URL||`http://127.0.0.1:${server.address().port}/`;
 try{
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
  const rows=[];let forbidden=0;const errors=[];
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
    if(url.pathname==='/rest/v1/campaign_members')return send([{user_id:member}]);
    if(url.pathname==='/rest/v1/campaign_profiles')return send([{user_id:member,display_name:'Player One'}]);
    if(url.pathname!=='/rest/v1/tactical_units')return send();
    if(uid===outsider){forbidden++;return send({},403);}
    if(m!=='POST')assert.equal(url.searchParams.get('campaign_id'),'eq.'+campaign);
    if(m==='GET')return send(rows);
    const input=q.postDataJSON();
    if(m==='POST'){
      assert.equal(uid,dm);assert.equal(input.campaign_id,campaign);
      const row={...input,id:'unit-'+rows.length,x:0,y:0,status:'Ready',orders:'',revision:1};
      rows.push(row);return send([row]);
    }
    const row=rows.find(r=>'eq.'+r.id===url.searchParams.get('id'));
    assert.ok(row&&(uid===dm||row.assigned_to===uid));
    if(Number(url.searchParams.get('revision').slice(3))!==row.revision)return send([]);
    Object.assign(row,input);return send([row]);
   });
   const p=await c.newPage();
   p.on('pageerror',e=>errors.push(e.message));
   await p.goto(base);assert.match(await p.locator('body').innerText(),/V0\.(?:2[5-9]|30)/);

   await p.locator('#accountEmail').fill('fixture@example.test');
   await p.locator('#accountPassword').fill('synthetic-password');
   await p.locator('#accountForm').evaluate(f=>f.requestSubmit());
   await p.waitForFunction(()=>document.querySelector('#accountStatus').textContent.includes('Manual cloud backups available'));
   return p;
  }
  const status=(p,text)=>p.waitForFunction(text=>document.querySelector('#tacticalStatus').textContent.includes(text),text);
  const a=await pageFor(dm),b=await pageFor(member),z=await pageFor(outsider);
  await z.locator('#commandTab').click();await z.locator('#legacyCommand > summary').click();assert.equal(await z.locator('#tacticalLoad').isEnabled(),false);assert.equal(forbidden,0);
  await a.locator('#commandTab').click();await a.locator('#legacyCommand > summary').click();await status(a,'Loaded 0');
  await a.locator('#tacticalName').fill('Scout Section');await a.locator('#tacticalAssign').selectOption(member);
  await a.locator('#tacticalAdd').click();await status(a,'Unit added');
  await a.locator('#tacticalName').fill('Marshal Guard');await a.locator('#tacticalAssign').selectOption('');
  await a.locator('#tacticalAdd').click();await status(a,'Unit added');
  await b.locator('#commandTab').click();await b.locator('#legacyCommand > summary').click();await status(b,'Loaded 2');
  await b.locator('#tacticalUnit').selectOption('unit-1');assert.equal(await b.locator('#tacticalOrders').isEnabled(),false);
  await b.locator('#tacticalUnit').selectOption('unit-0');assert.equal(await b.locator('#tacticalOrders').isEnabled(),true);
  if(await b.locator('#tacticalMove').count())await b.locator('#tacticalMove').click();
  await b.getByRole('button',{name:'Cell 3, 2',exact:true}).click();
  await b.locator('#tacticalOrders').fill('Hold the fantasy bridge');
  await b.locator('#tacticalState').selectOption('Wounded');await b.locator('#tacticalSave').click();await status(b,'orders saved');
  assert.equal(rows[0].x,2);assert.equal(rows[0].y,1);assert.equal(rows[0].status,'Wounded');
  await a.locator('#tacticalLoad').click();await status(a,'Loaded 2');
  await a.locator('#tacticalUnit').selectOption('unit-0');assert.equal(await a.locator('#tacticalOrders').inputValue(),'Hold the fantasy bridge');
  await b.locator('#tacticalOrders').fill('Retained local orders');rows[0].revision++;
  await b.locator('#tacticalSave').click();await status(b,'changed elsewhere');
  assert.equal(await b.locator('#tacticalOrders').inputValue(),'Retained local orders');
  assert.deepEqual(errors,[]);
  console.log('Browser: DM creation, assigned player control, board movement, shared orders, and stale rejection passed.');
 }finally{if(browser)await browser.close();if(server)server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
