const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const {chromium}=require('playwright');
const dm='11111111-1111-4111-8111-111111111111',player='22222222-2222-4222-8222-222222222222';
const campaign='33333333-3333-4333-8333-333333333333',character='44444444-4444-4444-8444-444444444444';
const rows=[], errors=[];
let writes=0,legacyWrites=0,uid=0;
(async()=>{
 let browser,server;
 try {
  if(!process.env.KV_BASE_URL){
   server=http.createServer((q,r)=>{
    const file=new URL(q.url,'http://localhost').pathname.slice(1)||'index.html';
    if(!/^[-a-z.0-9]+\.(?:js|css|html)$/.test(file)){r.writeHead(404).end();return;}
    try{
     let body=fs.readFileSync(path.resolve(__dirname,'..',file),'utf8');
     if(file==='index.html'&&process.env.FORMATION_MODULE_ONLY==='1'){
      body=`<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="formation-v030.css">
       <div id="formationPanel"></div><script src="formation-v030.js"></script>
       <script>window.fixtureFormation=KalezvestaFormationV030.install({apiUrl:'https://zsnzirwteensiwtqtwyi.supabase.co',apiKey:'fixture',getSession:()=>({user:{id:location.hash.slice(1)},access_token:location.hash.slice(1)}),getCampaigns:()=>[{id:'${campaign}',dm_id:'${dm}',name:'Blackstone'}]});</script>`;
     }
     r.setHeader('Content-Type',file.endsWith('.html')?'text/html':file.endsWith('.css')?'text/css':'application/javascript');r.end(body);
    }catch{r.writeHead(404).end();}
   });
   await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  }
  const base=process.env.KV_BASE_URL||`http://127.0.0.1:${server.address().port}/`;
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
  async function pageFor(user,width){
   const context=await browser.newContext({viewport:{width,height:844},isMobile:true,hasTouch:true});
   await context.route('**/*',rt=>{
    const req=rt.request(),url=new URL(req.url()),m=req.method();
    if(url.origin===new URL(base).origin)return rt.continue();
    if(url.hostname!=='zsnzirwteensiwtqtwyi.supabase.co')return rt.abort();
    const headers={'access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,PATCH,DELETE,OPTIONS','access-control-allow-headers':'*'};
    const send=(json=[],status=200)=>rt.fulfill({json,status,headers});
    if(m==='OPTIONS')return rt.fulfill({status:204,headers});
    if(url.pathname==='/auth/v1/token')return send({user:{id:user,email:'fixture@example.test'},access_token:user,refresh_token:user});
    if(url.pathname==='/rest/v1/campaigns')return send([{id:campaign,name:'Blackstone',dm_id:dm}]);
    if(url.pathname==='/rest/v1/rpc/campaign_reward_roster'){assert.equal(user,dm);assert.equal(req.postDataJSON().p_campaign,campaign);return send([{id:character,name:'Lyra Longsurname Test Character'}]);}
    if(url.pathname==='/rest/v1/tactical_units'&&m!=='GET')legacyWrites++;
    if(url.pathname!=='/rest/v1/campaign_records')return send();
    if(m==='GET'){if(url.searchParams.get('kind')!=='eq.formation')return send();assert.equal(url.searchParams.get('campaign_id'),'eq.'+campaign);return send(rows.filter(r=>user===dm||(!r.archived_at&&r.revealed)));}
    assert.equal(user,dm,'No writes allowed from player UI');
    if(m==='POST'){
     const incoming=req.postDataJSON();
     assert.equal(incoming.campaign_id,campaign);
     assert.equal(incoming.kind,'formation');
     const row={...incoming,id:'55555555-5555-4555-8555-'+String(++uid).padStart(12,'0'),updated_at:new Date().toISOString(),archived_at:null};
     rows.push(row);writes++;return send([row]);
    }
    assert.equal(url.searchParams.get('campaign_id'),'eq.'+campaign);
    assert.equal(url.searchParams.get('kind'),'eq.formation');
    const index=rows.findIndex(r=>url.searchParams.get('id')==='eq.'+r.id&&url.searchParams.get('updated_at')==='eq.'+r.updated_at);
    if(index<0)return send([]);
    if(m==='DELETE'){
     assert.ok(rows[index].archived_at);
     writes++;return send(rows.splice(index,1));
    }
    Object.assign(rows[index],req.postDataJSON(),{updated_at:new Date().toISOString()});
    writes++;return send([rows[index]]);
   });
   const p=await context.newPage();
   p.on('pageerror',e=>errors.push(e.message));
   await p.goto(base+'#'+user);
   if(process.env.FORMATION_MODULE_ONLY!=='1'){
    await p.locator('#accountEmail').fill('fixture@example.test');
    await p.locator('#accountPassword').fill('synthetic-password');
    await p.locator('#accountForm').evaluate(f=>f.requestSubmit());
    await p.waitForFunction(()=>document.querySelector('#accountStatus').textContent.includes('Manual cloud backups available'));
    if(!await p.locator('#formationPanel').isVisible()){
     const nav=p.getByRole('button',{name:/party formation/i}).first();
     if(await nav.count())await nav.click();else await p.locator('#commandTab').click();
    }
   }
   await p.locator('#formationPanel').waitFor({state:'visible'});
   await wait(p,'active formation(s) loaded');
   return p;
  }
  const wait=(p,s)=>p.waitForFunction(s=>document.querySelector('#formationStatus')?.textContent.includes(s),s);
  const sheet=p=>p.locator('.formation-sheet');
  const button=(p,name)=>sheet(p).getByRole('button',{name,exact:true});
  const cell=(p,x,y)=>sheet(p).getByRole('button',{name:new RegExp('^Column '+x+', row '+y+':')});
  const label=(p,v)=>sheet(p).getByLabel(v,{exact:true});
  const p=await pageFor(dm,390);
  assert.equal(await cell(p,1,1).isEnabled(),false,'Placement requires explicit activation');
  await label(p,'Formation name').fill('Watchtower at dawn');
  await label(p,'Party member').selectOption(character);
  await button(p,'Place unit').tap();
  await cell(p,1,1).tap();
  assert.equal(writes,0);
  await button(p,'Deselect unit').tap();
  assert.equal(await cell(p,1,1).getAttribute('aria-pressed'),'false');
  await cell(p,1,1).tap();
  await button(p,'Move selected unit').tap();
  await cell(p,5,4).tap();
  assert.match(await cell(p,5,4).getAttribute('aria-label'),/Lyra/);
  assert.equal(writes,0);
  await label(p,'Unit type').selectOption('ally');
  await label(p,'Unit name').fill('Sergeant Elara');
  await button(p,'Place unit').tap();
  await cell(p,2,1).tap();
  await label(p,'Unit type').selectOption('enemy');
  await label(p,'Unit name').fill('Undead sentinel');
  await button(p,'Place unit').tap();
  await cell(p,3,1).tap();
  await button(p,'Save formation').tap();await wait(p,'Formation saved.');
  assert.equal(rows.length,1);
  assert.deepEqual(rows[0].payload.units.map(({x,y,side})=>[x,y,side]),[[4,3,'pc'],[1,0,'ally'],[2,0,'enemy']]);
  assert.equal(rows[0].payload.units[0].characterId,character);
  const memberBefore=await pageFor(player,320);
  assert.equal(await label(memberBefore,'Saved formation').locator('option').count(),1,'Private formation not visible to a player');
  assert.ok(!await button(memberBefore,'Save formation').isVisible());
  await memberBefore.context().close();
  await label(p,'Share with party').check();
  await button(p,'Save formation').tap();await wait(p,'shared with the party');
  // Simulate a concurrent save after the DM loaded the row; optimistic match must fail.
  rows[0].updated_at=new Date(Date.now()+1000).toISOString();
  await label(p,'Formation name').fill('A stale change');
  const beforeConflict=writes;
  await button(p,'Save formation').tap();await wait(p,'changed elsewhere');
  assert.equal(writes,beforeConflict);
  assert.equal(rows[0].title,'Watchtower at dawn');
  await button(p,'Load formations').tap();await wait(p,'Unsaved edits kept');
  p.once('dialog',d=>d.accept());
  await label(p,'Saved formation').selectOption('');
  await label(p,'Saved formation').selectOption(rows[0].id);
  assert.equal(await label(p,'Formation name').inputValue(),'Watchtower at dawn');
  for(const width of [320,390,430]){
   const q=await pageFor(player,width);
   await label(q,'Saved formation').selectOption(rows[0].id);
   assert.match(await cell(q,5,4).getAttribute('aria-label'),/Lyra/);
   assert.ok(!await button(q,'Move selected unit').isVisible());
   assert.equal(await q.locator('.formation-grid').evaluate(e=>e.scrollWidth<=e.clientWidth+1),true,'Formation grid fits '+width+'px');
   assert.equal(await q.locator('.formation-grid').locator('button').count(),20);
   const b=await cell(q,5,4).boundingBox();
   assert.ok(b.height>=44&&b.width>=44,'Formation touch targets are at least 44px at '+width+'px');
   await q.context().close();
  }
  await cell(p,3,1).tap();
  p.once('dialog',d=>d.accept());
  await button(p,'Remove selected unit').tap();
  assert.equal(await cell(p,3,1).isEnabled(),false);
  assert.equal(rows[0].payload.units.length,3,'Removal from draft is not immediately persisted');
  p.once('dialog',d=>d.dismiss());
  await button(p,'Reset placements').tap();
  assert.equal(await cell(p,5,4).isEnabled(),true,'Cancel keeps placements');
  p.once('dialog',d=>d.accept());
  await button(p,'Reset placements').tap();
  assert.equal(await cell(p,5,4).isEnabled(),false,'Confirmed reset clears draft');
  p.once('dialog',d=>d.accept());
  await label(p,'Saved formation').selectOption('');
  await label(p,'Saved formation').selectOption(rows[0].id);
  assert.equal(await cell(p,5,4).isEnabled(),true,'Saved formation survives draft reset');
  p.once('dialog',d=>d.accept());
  await button(p,'Archive formation').tap();
  await wait(p,'Formation archived');
  assert.ok(rows[0].archived_at);
  await sheet(p).getByText('Archived formations',{exact:true}).tap();
  p.once('dialog',d=>d.accept());
  await button(p,'Restore').tap();
  await wait(p,'Formation restored');
  assert.equal(rows[0].archived_at,null);
  assert.equal(rows[0].payload.units.length,3);
  await label(p,'Saved formation').selectOption(rows[0].id);
  p.once('dialog',d=>d.accept());
  await button(p,'Archive formation').tap();await wait(p,'Formation archived');
  if(!await button(p,'Delete permanently').isVisible())await sheet(p).getByText('Archived formations',{exact:true}).tap();
  p.once('dialog',d=>d.dismiss());
  await button(p,'Delete permanently').tap();assert.equal(rows.length,1);
  p.once('dialog',d=>d.accept());
  await button(p,'Delete permanently').tap();await wait(p,'Archived formation deleted');assert.equal(rows.length,0);
  assert.equal(legacyWrites,0);
  assert.deepEqual(errors,[]);
  console.log('Formation browser: touch placement and movement, player read-only, mobile sizing (320/390/430), draft reset, and save/archive/restore/delete passed with synthetic API.');
 }finally{if(browser)await browser.close();if(server)server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
