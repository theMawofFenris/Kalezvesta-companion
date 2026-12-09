const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const {chromium}=require('playwright');
const campaign='77777777-7777-4777-8777-777777777777';
const member='11111111-1111-4111-8111-111111111111',dm='22222222-2222-4222-8222-222222222222',outsider='33333333-3333-4333-8333-333333333333';
(async()=>{
 const allowed=new Set(['formation-v030.js','formation-v030.css','encounter-v030.css','missions-v030.js','rewards-v030.js','workflow-v030.css','index.html','character-data.js','account-storage.js','personal-sync.js','portraits.js','campaign-party.js','campaign-library.js','tactical-command.js','encounter-initiative.js','combat-log.js','mobile.css','mobile.js','ui-v029.css','ui-lifecycle-v029.js']);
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
    if(url.pathname!=='/rest/v1/campaign_combat_log')return send();
    if(uid===outsider){forbidden++;return send({},403);}
    if(m==='GET'){assert.equal(url.searchParams.get('campaign_id'),'eq.'+campaign);return send(rows);}
    const input=q.postDataJSON();
    assert.equal(input.campaign_id,campaign);assert.equal(input.author_id,undefined);
    const row={...input,id:'log-'+rows.length,author_id:uid,created_at:'2026-12-09T00:00:00Z'};
    rows.unshift(row);return send([row],201);
   });
   const p=await c.newPage();
   p.on('pageerror',e=>errors.push(e.message));
   await p.goto(base);assert.match(await p.locator('body').innerText(),/V0\.(?:2[7-9]|30)/);

   await p.locator('#accountEmail').fill('fixture@example.test');
   await p.locator('#accountPassword').fill('synthetic-password');
   await p.locator('#accountForm').evaluate(f=>f.requestSubmit());
   await p.waitForFunction(()=>document.querySelector('#accountStatus').textContent.includes('Manual cloud backups available'));
   return p;
  }
  const a=await pageFor(dm),b=await pageFor(member),z=await pageFor(outsider);
  const ui=p=>p.locator('#combatLogPanel');
  await z.locator('#commandTab').click();
  await ui(z).getByLabel('Dice notation').fill('d20');
  await ui(z).getByRole('button',{name:'Roll dice'}).click();
  await ui(z).getByText(/1d20 →/).waitFor();
  assert.equal(await ui(z).getByRole('button',{name:'Record last roll'}).isEnabled(),false);
  assert.equal(forbidden,0);
  await a.locator('#commandTab').click();
  await ui(a).getByLabel('Dice notation').fill('2d6+3');
  await ui(a).getByRole('button',{name:'Roll dice'}).click();
  await ui(a).getByText(/2d6\+3 →/).waitFor();
  assert.equal(rows.length,0);
  await ui(a).getByLabel('Combat note or roll label').fill('Scout challenges the guardian');
  await ui(a).getByRole('button',{name:'Record last roll'}).click();
  await ui(a).getByText('Recorded for the campaign.',{exact:true}).waitFor();
  assert.equal(rows[0].kind,'roll');assert.equal(rows[0].roll.values.length,2);
  assert.ok(rows[0].roll.total>=5&&rows[0].roll.total<=15);
  await b.locator('#commandTab').click();
  await ui(b).getByText('Scout challenges the guardian',{exact:true}).waitFor();
  await ui(b).getByLabel('Combat note or roll label').fill('Round one ends');
  await ui(b).getByRole('button',{name:'Record combat note'}).click();
  await ui(b).getByText('Recorded for the campaign.',{exact:true}).waitFor();
  assert.equal(rows[0].kind,'note');assert.equal(rows[0].roll,null);
  await ui(a).getByRole('button',{name:'Refresh combat log'}).click();
  await ui(a).getByText('Round one ends',{exact:true}).waitFor();
  assert.deepEqual(errors,[]);
  console.log('Browser: private roll, explicit share, campaign member note, and outsider denial passed.');
 }finally{if(browser)await browser.close();if(server)server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
