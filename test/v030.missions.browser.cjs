const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const {chromium}=require('playwright');
const uuid=i=>'00000000-0000-4000-8000-'+String(i).padStart(12,'0');
const [dm,player,cid,character,legacy,newId,protectedId]=Array.from({length:7},(_,i)=>uuid(i+1));
const dir=path.resolve(__dirname,'..'),files=new Set(fs.readdirSync(dir).filter(x=>x==='index.html'||x.endsWith('.js')||x.endsWith('.css')));
(async()=>{
 let server,browser;
 if(!process.env.KV_BASE_URL){
  server=http.createServer((q,r)=>{
   const name=new URL(q.url,'http://localhost').pathname.slice(1)||'index.html';
   if(!files.has(name))return r.writeHead(404).end();
   r.setHeader('Content-Type',name.endsWith('.html')?'text/html':name.endsWith('.css')?'text/css':'application/javascript');
   r.end(fs.readFileSync(path.resolve(dir,name)));
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
 }
 const base=process.env.KV_BASE_URL||`http://127.0.0.1:${server.address().port}/`;
 const now='2026-12-09T00:00:00.000Z';
 const row=(id,title,data={})=>({id,campaign_id:cid,kind:'mission',title,payload:{body:'Original briefing',history:{kept:true}},revealed:true,updated_at:now,archived_at:null,...data});
 const rows=[row(legacy,'Original dispatch'),row(protectedId,'Rewarded archive',{archived_at:now,payload:{status:'Completed'}})];
 const mutations=[],errors=[];
 async function pageFor(uid){
  const c=await browser.newContext({viewport:{width:375,height:812},isMobile:true,hasTouch:true});
  await c.route('**/*',rt=>{
   const q=rt.request(),u=new URL(q.url()),method=q.method();
   if(u.origin===new URL(base).origin)return rt.continue();
   if(u.hostname!=='zsnzirwteensiwtqtwyi.supabase.co')return rt.abort();
   const headers={'access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,PATCH,DELETE,OPTIONS','access-control-allow-headers':'*'};
   const send=(json=[],status=200)=>rt.fulfill({json,status,headers});
   if(method==='OPTIONS')return rt.fulfill({status:204,headers});
   if(u.pathname==='/auth/v1/token')return send({user:{id:uid,email:'fixture@example.test'},access_token:uid,refresh_token:uid});
   if(u.pathname==='/rest/v1/campaigns')return send([{id:cid,name:'Synthetic Blackstone',dm_id:dm}]);
   if(u.pathname==='/rest/v1/rpc/campaign_reward_roster'){
    assert.equal(uid,dm);assert.deepEqual(q.postDataJSON(),{p_campaign:cid});return send([{id:character,name:'Lyra'}]);
   }
   if(u.pathname!=='/rest/v1/campaign_records')return send();
   const p=u.searchParams;
   if(method==='GET'){
    assert.equal(p.get('campaign_id'),'eq.'+cid);
    return send(rows.filter(v=>(uid===dm||v.revealed)&&(!p.has('id')||p.get('id')==='eq.'+v.id)));
   }
   assert.equal(uid,dm);mutations.push(method);
   if(method==='POST'){
    const post=q.postDataJSON();assert.equal(post.campaign_id,cid);assert.equal(post.kind,'mission');assert.equal(post.revealed,false);
    const posted=row(newId,post.title,post);rows.push(posted);return send([posted],201);
   }
   assert.equal(p.get('campaign_id'),'eq.'+cid);assert.equal(p.get('kind'),'eq.mission');
   const match=rows.find(v=>'eq.'+v.id===p.get('id')&&'eq.'+v.updated_at===p.get('updated_at'));
   if(!match)return send([]);
   if(method==='DELETE'){
    assert.ok(match.archived_at);if(match.id===protectedId)return send({message:'Mission has applied rewards and cannot be deleted.'},409);
    rows.splice(rows.indexOf(match),1);return send([match]);
   }
   Object.assign(match,q.postDataJSON());return send([match]);
  });
  const p=await c.newPage();p.on('pageerror',e=>errors.push(e.message));await p.goto(base);
  await p.locator('#accountEmail').fill('fixture@example.test');await p.locator('#accountPassword').fill('synthetic-password');
  await p.locator('#accountForm').evaluate(f=>f.requestSubmit());
  await p.waitForFunction(()=>document.querySelector('#accountStatus').textContent.includes('Manual cloud backups available'));
  return p;
 }
 try{
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
  const p=await pageFor(dm),m=await pageFor(player),pane=p=>p.locator('#missionWorkflowPanel');
  const button=(p,name)=>pane(p).getByRole('button',{name,exact:typeof name==='string'});
  const confirm=async(p,name,value=true)=>{p.once('dialog',d=>value?d.accept():d.dismiss());await button(p,name).click();};
  const filter=(p,state)=>pane(p).getByLabel('Shared mission view').selectOption(state);
  await p.locator('#missionTab').click();await button(p,'Original dispatch · Active').click();
  await pane(p).getByRole('textbox',{name:'Mission briefing and objectives'}).fill('New briefing');
  await pane(p).getByRole('checkbox',{name:'Lyra'}).check();
  await button(p,'Save mission changes').click();await pane(p).getByText('Mission saved.').waitFor();
  assert.deepEqual(rows[0].payload,{body:'New briefing',history:{kept:true},party:[{id:character,name:'Lyra'}]});
  await pane(p).getByRole('textbox',{name:'Mission briefing and objectives'}).fill('Unsaved on this browser');
  rows[0].updated_at='2026-12-10T00:00:00.000Z'; // synthetic concurrent remote edit
  await button(p,'Save mission changes').click();
  await pane(p).getByText(/Another change was saved first/).waitFor();
  assert.equal(await pane(p).getByRole('textbox',{name:'Mission briefing and objectives'}).inputValue(),'Unsaved on this browser');
  assert.equal(rows[0].payload.body,'New briefing');
  await confirm(p,'Deselect mission');
  await button(p,'Refresh missions').click();
  await button(p,'Original dispatch · Active').waitFor();
  await button(p,'New shared mission').click();
  await pane(p).getByLabel('Shared mission title').fill('Synthetic patrol');
  await pane(p).getByLabel('Mission briefing and objectives').fill('Patrol by the river.');
  await pane(p).getByRole('checkbox',{name:'Lyra'}).check();
  await button(p,'Create private mission').click();await button(p,'Synthetic patrol · Active · Private draft').waitFor();
  const sent=()=>rows.find(r=>r.id===newId);
  assert.deepEqual(sent().payload.party,[{id:character,name:'Lyra'}]);
  await m.locator('#missionTab').click();await button(m,'Original dispatch · Active').waitFor();
  assert.equal(await button(m,'Synthetic patrol · Active · Private draft').count(),0);
  assert.equal(await button(m,'New shared mission').isVisible(),false);
  await confirm(p,'Publish mission');await button(p,'Synthetic patrol · Active').waitFor();
  await button(m,'Refresh missions').click();await button(m,'Synthetic patrol · Active').click();
  assert.equal(await button(m,'Archive mission').count(),0);await pane(m).getByText('Assigned party: Lyra').waitFor();
  await confirm(p,'Cancel mission');await button(p,'Synthetic patrol · Canceled').waitFor();
  assert.equal(sent().payload.status,'Canceled');
  await confirm(p,'Archive mission');await button(p,'Synthetic patrol · Canceled · Archived').waitFor();
  await confirm(p,'Restore mission');await button(p,'Synthetic patrol · Canceled').waitFor();
  await confirm(p,'Archive mission');await button(p,'Synthetic patrol · Canceled · Archived').waitFor();
  const writes=mutations.length;
  await confirm(p,'Delete mission permanently',false);assert.equal(mutations.length,writes);assert.ok(sent());
  await confirm(p,'Delete mission permanently');await pane(p).getByText('Archived mission deleted.').waitFor();
  assert.equal(sent(),undefined);
  await button(p,'Rewarded archive · Completed · Archived').click();
  await confirm(p,'Delete mission permanently');
  await pane(p).getByText('Mission has applied rewards and cannot be deleted.').waitFor();
  assert.ok(rows.some(r=>r.id===protectedId));
  await filter(p,'active');await button(p,'Original dispatch · Active').click();
  await confirm(p,'Complete & open rewards');
  await p.locator('#commandPanel').waitFor();
  await p.locator('#missionTab').click();
  await button(p,'Original dispatch · Completed').waitFor();
  assert.equal(rows[0].payload.status,'Completed');assert.equal(Boolean(rows[0].archived_at),false);
  await button(p,'Open mission rewards').waitFor();assert.deepEqual(errors,[]);
  const widths=await pane(p).evaluate(e=>({viewport:innerWidth,width:e.scrollWidth}));
  assert.ok(widths.width<=widths.viewport,JSON.stringify(widths));
  console.log('Shared missions browser: legacy fields, stable assignments, DM/member controls, publish/cancel/archive/restore/delete, linked-deletion failure, complete/rewards entry, and 375px layout passed.');
 }finally{if(browser)await browser.close();if(server)server.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
