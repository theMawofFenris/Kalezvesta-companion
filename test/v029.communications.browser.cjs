const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const {chromium}=require('playwright');
const owner='11111111-1111-4111-8111-111111111111',member='22222222-2222-4222-8222-222222222222',cid='77777777-7777-4777-8777-777777777777';
const allowed=['index.html','character-data.js','account-storage.js','personal-sync.js','portraits.js','campaign-party.js','campaign-library.js','tactical-command.js','encounter-initiative.js','combat-log.js','mobile.css','mobile.js','ui-v029.css','ui-lifecycle-v029.js'];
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
  rows.push({...row('done','mission','Finished patrol','Reported back'),payload:{body:'Reported back',status:'Completed'}},
    {...row('structured','encounter','Initiative record','Do not show'),payload:{format:'initiative-v026'}});
  rows[0].payload.custom={keep:true};
  const errors=[],prefs=new Map();
  const as=async uid=>{
   const c=await browser.newContext();
   await c.route('**/*',rt=>{
    const q=rt.request(),url=new URL(q.url()),m=q.method();
    if(url.origin===new URL(base).origin)return rt.continue();
    if(url.hostname!=='zsnzirwteensiwtqtwyi.supabase.co')return rt.abort();
    const headers={'access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,PATCH,DELETE,OPTIONS','access-control-allow-headers':'*'};
    const send=(json=[],status=200)=>rt.fulfill({json,status,headers});
    if(m==='OPTIONS')return rt.fulfill({status:204,headers});
    if(url.pathname==='/auth/v1/token')return send({user:{id:uid,email:'fixture@example.test'},access_token:uid,refresh_token:uid});
    if(url.pathname==='/rest/v1/campaigns')return send([{id:cid,name:'Synthetic Blackstone',dm_id:owner}]);
    if(url.pathname==='/rest/v1/campaign_message_state'){
      const search=url.searchParams;
      if(m!=='POST'){assert.equal(search.get('campaign_id'),'eq.'+cid);assert.equal(search.get('user_id'),'eq.'+uid);}
      const ownPrefs=[...prefs.values()].filter(v=>v.user_id===uid);
      if(m==='GET')return send(ownPrefs);
      const p=q.postDataJSON();
      if(m==='POST'){
        assert.equal(p.campaign_id,cid);assert.equal(p.user_id,undefined);
        const k=uid+':'+p.record_id;if(prefs.has(k))return send([],409);
        const entry={user_id:uid,...p};prefs.set(k,entry);return send([entry]);
      }
      const row=ownPrefs.find(v=>'eq.'+v.record_id===search.get('record_id'));
      return send(row?[Object.assign(row,p)]:[]);
    }
    if(url.pathname!=='/rest/v1/campaign_records')return send();
    if(m==='GET'){
      assert.equal(url.searchParams.get('campaign_id'),'eq.'+cid);
      const k=url.searchParams.get('kind')?.replace(/^in\.\(|\)$/g,'').split(',');
      // Return the complete fixture to test the client's fail-closed visibility filter too.
      return send(rows.filter(v=>!k||k.includes(v.kind)));
    }
    assert.equal(uid,owner);
    const post=m==='DELETE'?null:q.postDataJSON();
    if(m==='POST'){
      assert.equal(post.campaign_id,cid);assert.equal(post.revealed,false);assert.equal(post.kind,'session');
      const draft={...post,id:'new-draft',updated_at:now};rows.push(draft);return send([draft]);
    }
    assert.equal(url.searchParams.get('campaign_id'),'eq.'+cid);
    const r=rows.find(x=>'eq.'+x.id===url.searchParams.get('id')&&'eq.'+x.updated_at===url.searchParams.get('updated_at'));
    if(!r)return send([]);
    if(m==='DELETE'){rows.splice(rows.indexOf(r),1);for(const [k,v] of prefs)if(v.record_id===r.id)prefs.delete(k);}
    else Object.assign(r,post);return send([r]);
   });
   const p=await c.newPage();p.on('pageerror',e=>errors.push(e.message));await p.goto(base);
   assert.match(await p.locator('body').innerText(),/V0\.2[4-9]/);
   await p.locator('#accountEmail').fill('fixture@example.test');await p.locator('#accountPassword').fill('synthetic-password');
   await p.locator('#accountForm').evaluate(f=>f.requestSubmit());
   await p.waitForFunction(()=>document.querySelector('#accountStatus').textContent.includes('Manual cloud backups available'));
   return p;
  };
  const b=await as(member),a=await as(owner);
  const lib=p=>p.locator('[data-campaign-library="dispatch"]'), card=(p,title)=>lib(p).locator('article').filter({has:p.getByRole('heading',{name:title,exact:true})});
  const msg='Opening dispatch', filter=(p,value)=>lib(p).getByLabel('Campaign entry filter').selectOption(value);
  const live=async p=>{await p.locator('#homeTab').click();await card(p,msg).waitFor();};
  await live(b);await live(a);
  assert.equal(await card(b,'DM secret').count(),0);
  assert.equal(await card(b,'Finished patrol').count(),0);
  assert.equal(await card(a,'Initiative record').count(),0);
  await card(b,msg).getByRole('button',{name:'Mark read',exact:true}).click();
  await card(b,msg).getByRole('button',{name:'Mark unread',exact:true}).waitFor();
  await filter(b,'unread');await card(b,msg).waitFor({state:'hidden'});
  await filter(b,'active');
  await card(b,msg).getByRole('button',{name:'Dismiss for me'}).click();
  await card(b,msg).waitFor({state:'hidden'});
  await card(a,msg).waitFor(); // member state did not change the DM view
  const b2=await as(member);await b2.locator('#homeTab').click();
  await lib(b2).getByText(/campaign entries loaded/).waitFor();
  assert.equal(await card(b2,msg).count(),0);
  await filter(b2,'dismissed');await card(b2,msg).getByRole('button',{name:'Restore to my view'}).click();
  await card(b2,msg).waitFor({state:'hidden'});
  await filter(b2,'active');await card(b2,msg).getByRole('button',{name:'Mark unread',exact:true}).waitFor();
  await card(b2,msg).getByRole('button',{name:'Mark unread',exact:true}).click();
  await card(b2,msg).getByRole('button',{name:'Mark read',exact:true}).waitFor();
  await filter(b2,'completed');await card(b2,'Finished patrol').waitFor();
  await filter(b2,'active');
  await lib(b2).getByRole('button',{name:'Clear this view'}).click();assert.equal(await lib(b2).locator('article').count(),0);
  await lib(b2).getByRole('button',{name:'Refresh campaign feed'}).click();await card(b2,msg).waitFor();
  assert.equal(await card(b2,msg).getByRole('button',{name:'Archive for campaign'}).count(),0);
  await card(a,msg).getByRole('button',{name:'Edit entry'}).click();
  await lib(a).getByLabel('Draft title').fill('Edited dispatch');
  a.once('dialog',d=>d.accept());await lib(a).getByRole('button',{name:'Save changes'}).click();
  const edited=card(a,'Edited dispatch');await edited.waitFor();
  assert.deepEqual(rows.find(r=>r.id==='mission').payload.custom,{keep:true});
  for(const [button,wait] of [['Archive for campaign','hidden'],['Restore to campaign','hidden'],['Archive for campaign','hidden']]){
    a.once('dialog',d=>d.accept());await edited.getByRole('button',{name:button}).click();await edited.waitFor({state:wait});
    await filter(a,button==='Restore to campaign'?'active':'archive');await edited.waitFor();
  }
  a.once('dialog',d=>d.dismiss());await edited.getByRole('button',{name:'Delete permanently for campaign'}).click();await edited.waitFor();
  a.once('dialog',d=>d.accept());await edited.getByRole('button',{name:'Delete permanently for campaign'}).click();await edited.waitFor({state:'hidden'});
  assert.deepEqual(errors,[]);
  console.log('Browser: read/unread, account-private synchronized dismissal, restore, campaign archive/delete, edits, filters, clear view, and encounter exclusion passed.');
 }finally{if(browser)await browser.close();if(server)server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
