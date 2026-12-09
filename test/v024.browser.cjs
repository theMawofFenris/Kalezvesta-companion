const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const {chromium}=require('playwright');
const owner='11111111-1111-4111-8111-111111111111',member='22222222-2222-4222-8222-222222222222',cid='77777777-7777-4777-8777-777777777777';
const allowed=fs.readdirSync(path.resolve(__dirname,'..')).filter(x=>x==='index.html'||x.endsWith('.js')||x.endsWith('.css'));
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
  const rows=[row('mission','mission','Opening dispatch','Meet the Marshal'),row('atlas','atlas','Northern Bridge','A crossing'),row('codex','codex','Archivist','Quiet historian'),row('private','session','DM secret','Not public',false)];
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
      assert.equal(url.searchParams.get('campaign_id'),'eq.'+cid);
      const k=url.searchParams.get('kind')?.replace(/^in\.\(|\)$/g,'').split(',');
      // Return the complete fixture to test the client's fail-closed visibility filter too.
      return send(rows.filter(v=>!k||k.includes(v.kind)));
    }
    assert.equal(uid,owner);
    const post=q.postDataJSON();
    if(m==='POST'){
      assert.equal(post.campaign_id,cid);assert.equal(post.revealed,false);assert.equal(post.kind,'session');
      const draft={...post,id:'new-draft',updated_at:now};rows.push(draft);return send([draft]);
    }
    assert.equal(url.searchParams.get('campaign_id'),'eq.'+cid);
    const r=rows.find(x=>'eq.'+x.id===url.searchParams.get('id')&&'eq.'+x.updated_at===url.searchParams.get('updated_at'));
    if(!r)return send([]);Object.assign(r,post);return send([r]);
   });
   const p=await c.newPage();p.on('pageerror',e=>errors.push(e.message));await p.goto(base);
   assert.match(await p.locator('body').innerText(),/V0\.(?:2[4-9]|30)/);
   await p.locator('#accountEmail').fill('fixture@example.test');await p.locator('#accountPassword').fill('synthetic-password');
   await p.locator('#accountForm').evaluate(f=>f.requestSubmit());
   await p.waitForFunction(()=>document.querySelector('#accountStatus').textContent.includes('Manual cloud backups available'));
   return p;
  };
  const b=await as(member),a=await as(owner);
  await b.locator('#missionTab').click();if(!await b.locator('#legacyMissions').evaluate(n=>n.open))await b.locator('#legacyMissions > summary').click();
  const lib=p=>p.locator('[data-campaign-library="journal"]');
  await lib(b).getByText('Opening dispatch',{exact:true}).waitFor();
  assert.equal(await lib(b).getByText('DM secret',{exact:true}).count(),0);
  assert.equal(await lib(b).getByRole('button',{name:'Save private draft'}).isVisible(),false);
  await b.locator('#atlasTab').click();
  const atlas=b.locator('[data-campaign-library="atlas"]');await atlas.getByText('Northern Bridge',{exact:true}).waitFor();
  await atlas.getByLabel('Search shared entries').fill('no such place');await atlas.getByText('No matching entries.',{exact:true}).waitFor();
  await b.locator('#codexTab').click();await b.locator('[data-campaign-library="codex"]').getByText('Archivist',{exact:true}).waitFor();
  await a.locator('#missionTab').click();if(!await a.locator('#legacyMissions').evaluate(n=>n.open))await a.locator('#legacyMissions > summary').click();await lib(a).getByText('DM secret',{exact:true}).waitFor();
  await lib(a).getByLabel('Draft title').fill('A new session');await lib(a).getByLabel('Draft text').fill('Test story');await lib(a).getByRole('button',{name:'Save private draft'}).click();
  const article=lib(a).locator('article').filter({hasText:'A new session'});
  await article.getByText('Session journal · Private DM draft',{exact:true}).waitFor();
  a.once('dialog',d=>d.accept());await article.getByRole('button',{name:'Publish entry'}).click();
  await article.getByText('Session journal · Published · Unread',{exact:true}).waitFor();
  await b.locator('#missionTab').click();if(!await b.locator('#legacyMissions').evaluate(n=>n.open))await b.locator('#legacyMissions > summary').click();await lib(b).getByRole('button',{name:'Load shared entries'}).click();
  await lib(b).getByText('A new session',{exact:true}).waitFor();
  assert.equal(await lib(b).getByText('DM secret',{exact:true}).count(),0);
  assert.deepEqual(errors,[]);
  console.log('Browser: shared journal, atlas/codex categories, search, DM drafts, reveal and member isolation passed.');
 }finally{if(browser)await browser.close();if(server)server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
