const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const {chromium}=require('playwright');
const owner='11111111-1111-4111-8111-111111111111',member='22222222-2222-4222-8222-222222222222',cid='77777777-7777-4777-8777-777777777777';
const allowed=['formation-v030.js','formation-v030.css','encounter-v030.css','missions-v030.js','rewards-v030.js','workflow-v030.css','encounter-v030.css','index.html','character-data.js','account-storage.js','personal-sync.js','portraits.js','campaign-party.js','campaign-library.js','tactical-command.js','encounter-initiative.js','combat-log.js','mobile.css','mobile.js','ui-v029.css','ui-lifecycle-v029.js','tactical-command.js','encounter-initiative.js','combat-log.js','mobile.css','mobile.js','ui-v029.css','ui-lifecycle-v029.js'];
(async()=>{
 let server,browser;
 if(!process.env.KV_BASE_URL){
  server=http.createServer((q,r)=>{
   const f=new URL(q.url,'http://localhost').pathname.slice(1)||'index.html';
   if(!allowed.includes(f)){r.writeHead(404).end();return;}
   r.setHeader('Content-Type',f.endsWith('.html')?'text/html':f.endsWith('.css')?'text/css':'application/javascript');r.end(fs.readFileSync(path.resolve(__dirname,'..',f)));
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
 }
 const base=process.env.KV_BASE_URL||`http://127.0.0.1:${server.address().port}/`;
 try{
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
  const now='2026-12-09T00:00:00.000Z';
  const row=(id,kind,title,body,revealed=true)=>({id,kind,title,payload:{body},revealed,campaign_id:cid,updated_at:now});
  const rows=[];
  const errors=[];
  const as=async uid=>{
   const c=await browser.newContext();
   await c.route('**/*',rt=>{
    const q=rt.request(),url=new URL(q.url()),m=q.method();
    if(url.origin===new URL(base).origin)return rt.continue();
    if(url.hostname!=='zsnzirwteensiwtqtwyi.supabase.co')return rt.abort();
    const headers={'access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,PATCH,OPTIONS','access-control-allow-headers':'*'};
    const send=(json=[],status=200)=>rt.fulfill({json,status,headers});
    if(m==='OPTIONS')return rt.fulfill({status:204,headers});
    if(url.pathname==='/auth/v1/token')return send({user:{id:uid,email:'fixture@example.test'},access_token:uid,refresh_token:uid});
    if(url.pathname==='/rest/v1/campaigns')return send([{id:cid,name:'Synthetic Blackstone',dm_id:owner}]);
    if(url.pathname!=='/rest/v1/campaign_records')return send();
    if(m==='GET'){
      if(url.searchParams.get('kind')==='in.(session,encounter)')return send([]);
      assert.equal(url.searchParams.get('campaign_id'),'eq.'+cid);
      if(url.searchParams.get('kind')==='eq.formation')return send([]);
      assert.equal(url.searchParams.get('kind'),'eq.encounter');
      assert.equal(url.searchParams.get('payload->>format'),'eq.initiative-v026');
      const k=['encounter'];
      // Return the complete fixture to test the client's fail-closed visibility filter too.
      return send(rows.filter(v=>!k||k.includes(v.kind)));
    }
    assert.equal(uid,owner);
    const post=q.postDataJSON();
    if(m==='POST'){
      assert.equal(post.campaign_id,cid);assert.equal(post.revealed,false);assert.equal(post.kind,'encounter');assert.equal(post.payload.format,'initiative-v026');
      const draft={...post,id:'new-draft',updated_at:now};rows.push(draft);return send([draft]);
    }
    assert.equal(url.searchParams.get('campaign_id'),'eq.'+cid);
    const r=rows.find(x=>'eq.'+x.id===url.searchParams.get('id')&&'eq.'+x.updated_at===url.searchParams.get('updated_at'));
    if(!r)return send([]);Object.assign(r,post);return send([r]);
   });
   const p=await c.newPage();p.setDefaultTimeout(5000);p.on('pageerror',e=>errors.push(e.message));await p.goto(base);
   assert.match(await p.locator('body').innerText(),/V0\.(2[6-9]|30)/);
   await p.locator('#accountEmail').fill('fixture@example.test');await p.locator('#accountPassword').fill('synthetic-password');
   await p.locator('#accountForm').evaluate(f=>f.requestSubmit());
   await p.waitForFunction(()=>document.querySelector('#accountStatus').textContent.includes('Manual cloud backups available'));
   return p;
  };
  const b=await as(member),a=await as(owner);
  const ui=p=>p.locator('#initiativePanel');
  await a.locator('#commandTab').click();
  await ui(a).getByText('0 encounters loaded.',{exact:true}).waitFor();
  await ui(a).getByRole('button',{name:'New encounter draft'}).click();
  await ui(a).getByLabel('Encounter title').fill('The Stone Hall');
  await ui(a).getByLabel('Encounter notes').fill('Synthetic encounter');
  for(const [i,n] of ['Scout','Guardian'].entries()){
    await ui(a).getByRole('button',{name:'+ Add combatant',exact:true}).click();
    const candidate=await ui(a).getByLabel('Combatant name').all();
    let idx=0;
    for(let j=0;j<candidate.length;j++){if(!(await candidate[j].inputValue())){idx=j;break;}}
    await candidate[idx].fill(n);
    await ui(a).getByLabel('Initiative',{exact:true}).nth(idx).fill(i===0?'14':'8');
    await ui(a).getByLabel('Initiative',{exact:true}).nth(idx).press('Tab');
  }
  await ui(a).getByRole('button',{name:'Start encounter'}).click();
  await ui(a).getByText('Encounter started.',{exact:true}).waitFor();
  await ui(a).getByText('Round 1 · Active: Scout',{exact:true}).waitFor();
  await ui(a).getByRole('button',{name:'Next turn'}).click();
  await ui(a).getByText('Round 1 · Active: Guardian',{exact:true}).waitFor();
  await ui(a).getByRole('button',{name:'Next turn'}).click();
  await ui(a).getByText('Round 2 · Active: Scout',{exact:true}).waitFor();
  await ui(a).getByRole('button',{name:'Save encounter',exact:true}).click();
  await ui(a).getByText('Private encounter saved.',{exact:true}).waitFor();
  await b.locator('#commandTab').click();
  await ui(b).getByText('0 encounters loaded.',{exact:true}).waitFor();
  assert.equal(await ui(b).getByRole('button',{name:'New encounter draft'}).isVisible(),false);
  a.once('dialog',d=>d.accept());await ui(a).getByRole('button',{name:'Publish encounter'}).click();
  await ui(a).getByText('Encounter saved and visible to the party.',{exact:true}).waitFor();
  await ui(b).getByRole('button',{name:'Load encounters'}).click();
  await ui(b).getByText('Round 2 · Active: Scout',{exact:true}).waitFor();
  assert.equal(await ui(b).getByRole('button',{name:'Save encounter',exact:true}).count(),0);
  assert.deepEqual(errors,[]);
  console.log('Browser: initiative order, turn and round progression, private draft and member view passed.');
 }finally{if(browser)await browser.close();if(server)server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
