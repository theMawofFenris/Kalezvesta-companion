/* V0.30 acceptance: actual UI, mobile Chromium and synthetic network only. */
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const {chromium}=require('playwright');
const dm='11111111-1111-4111-8111-111111111111';
const campaign='77777777-7777-4777-8777-777777777777';
const scout='22222222-2222-4222-8222-222222222222';
const roster=[{id:scout,name:'Synthetic Scout'}];
const label='Synthetic Blackstone Gate',formationTitle='Gate Entry',enemy='Test Gatekeeper';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css'};
(async()=>{
 let server,browser;
 const pageErrors=[],routeErrors=[];
 try{
  if(!process.env.KV_BASE_URL){
   server=http.createServer((req,res)=>{
    const name=new URL(req.url,'http://localhost').pathname.slice(1)||'index.html';
    const file=path.resolve(__dirname,'..',name), type=mime[path.extname(name)];
    if(!/^[a-z0-9.-]+$/i.test(name)||!type||!fs.existsSync(file))return res.writeHead(404).end();
    res.setHeader('Content-Type',type);res.end(fs.readFileSync(file));
   });
   await new Promise(r=>server.listen(0,'127.0.0.1',r));
  }
  const base=process.env.KV_BASE_URL||`http://127.0.0.1:${server.address().port}/`;
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
  const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:3});
  const rows=[],receipts=[],requests=[];
  await context.route('**/*',async route=>{
   const req=route.request(), u=new URL(req.url()), method=req.method();
   if(u.origin===new URL(base).origin)return route.continue();
   if(u.hostname!=='zsnzirwteensiwtqtwyi.supabase.co')return route.abort();
   const headers={'access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,PATCH,OPTIONS','access-control-allow-headers':'*'};
   const send=(json=[],status=200)=>route.fulfill({json,status,headers});
   if(method==='OPTIONS')return route.fulfill({status:204,headers});
   const body=req.postDataJSON();
   requests.push({method,path:u.pathname,body});
   try{
    if(u.pathname==='/auth/v1/token')return send({user:{id:dm,email:'test@example.test'},access_token:dm,refresh_token:dm});
    assert.equal(req.headers().authorization,'Bearer '+dm);
    if(u.pathname==='/rest/v1/campaigns')return send([{id:campaign,dm_id:dm,name:'Synthetic Blackstone'}]);
    if(u.pathname==='/rest/v1/rpc/campaign_reward_roster'){
     assert.equal(method,'POST');assert.deepEqual(body,{p_campaign:campaign});return send(roster);
    }
    if(u.pathname==='/rest/v1/campaign_reward_batches'){
     assert.equal(method,'GET');
     return send(receipts.filter(r=>!u.searchParams.has('mission_id')||u.searchParams.get('mission_id')==='eq.'+r.mission_id));
    }
    if(u.pathname==='/rest/v1/rpc/distribute_campaign_rewards'){
     const mission=rows.find(r=>r.kind==='mission'),encounter=rows.find(r=>r.kind==='encounter');
     assert.equal(method,'POST');assert.equal(body.p_campaign,campaign);assert.equal(body.p_mission,mission.id);
     assert.equal(encounter.payload.missionId,mission.id);assert.ok(encounter.payload.endedAt);
     assert.notEqual(mission.payload.status,'Completed','Rewards must precede completion in this workflow');
     assert.equal(receipts.length,0,'The same mission must not be awarded twice');
     const receipt={id:randomUUID(),campaign_id:campaign,mission_id:mission.id,created_at:new Date().toISOString()};
     receipts.push(receipt);return send(receipt);
    }
    if(u.pathname!=='/rest/v1/campaign_records')return send();
    const filters=(r)=>[...u.searchParams].every(([key,value])=>{
     if(!['campaign_id','kind','id','updated_at','archived_at','payload->>format'].includes(key))return true;
     const actual=key==='payload->>format'?r.payload?.format:r[key];
     if(value==='is.null')return actual==null;
     if(value==='not.is.null')return actual!=null;
     if(value.startsWith('eq.'))return String(actual)===value.slice(3);
     if(value.startsWith('in.('))return value.slice(4,-1).split(',').includes(actual);
     return true;
    });
    if(method==='GET')return send(rows.filter(filters));
    if(method==='POST'){
     assert.equal(body.campaign_id,campaign);const original={...body,id:randomUUID(),archived_at:null,updated_at:new Date().toISOString()};
     rows.push(original);return send([original]);
    }
    assert.equal(method,'PATCH');
    const row=rows.find(filters);if(!row)return send([]);
    Object.assign(row,body,{updated_at:new Date().toISOString()});return send([row]);
   }catch(error){routeErrors.push(error);return send({message:error.message},400);}
  });
  const p=await context.newPage();p.setDefaultTimeout(5500);p.on('pageerror',e=>pageErrors.push(e.message));
  const mission=p.locator('#missionWorkflowPanel'), board=p.locator('#formationPanel'), combat=p.locator('#initiativePanel');
  const tap=(region,name)=>region.getByRole('button',{name,exact:true}).tap();
  const confirm=async(region,name)=>{p.once('dialog',dialog=>dialog.accept());await tap(region,name);};
  const ready=async()=>{
   await p.goto(base);assert.match(await p.locator('body').innerText(),/V0\.30/);
   await p.locator('#accountEmail').fill('test@example.test');
   await p.locator('#accountPassword').fill('synthetic-password');
   await p.locator('#accountForm').evaluate(f=>f.requestSubmit());
   await p.waitForFunction(()=>document.querySelector('#accountStatus').textContent.includes('Manual cloud backups available'));
  };
  await ready();
  const inWidth=async()=>assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  await p.locator('#missionTab').tap();await inWidth();
  await tap(mission,'New shared mission');
  await mission.getByLabel('Shared mission title').fill(label);
  await mission.getByLabel('Mission briefing and objectives').fill('Secure the north entrance.');
  await tap(mission,'Create private mission');
  await mission.getByLabel('Synthetic Scout').check();
  await tap(mission,'Save mission changes');
  await mission.getByText('Mission saved.',{exact:true}).waitFor();
  const missionRow=rows.find(r=>r.kind==='mission');
  assert.deepEqual(missionRow.payload.party,roster);
  await confirm(mission,'Publish mission');
  await mission.getByText('Active · Published to campaign',{exact:true}).waitFor();
  await p.locator('#commandTab').tap();await inWidth();
  await board.getByLabel('Formation name').fill(formationTitle);
  await tap(board,'Link selected mission');
  await board.getByLabel('Party member').selectOption(scout);
  await tap(board,'Place unit');
  await tap(board,'Column 1, row 1: empty');
  await tap(board,'Move selected unit');
  await tap(board,'Column 2, row 1: empty');
  assert.equal(await board.getByRole('button',{name:/Column 2, row 1: Synthetic Scout/}).count(),1);
  await board.getByLabel('Unit type').selectOption('enemy');
  await board.getByLabel('Unit name').fill(enemy);
  await tap(board,'Place unit');await tap(board,'Column 4, row 3: empty');
  await tap(board,'Save formation');
  await board.getByText('Formation saved.',{exact:true}).waitFor();
  const formation=rows.find(r=>r.kind==='formation');
  assert.equal(formation.payload.missionId,missionRow.id);assert.equal(formation.payload.units.length,2);
  assert.equal(formation.payload.units.find(u=>u.characterId===scout).x,1);
  await tap(combat,'New encounter draft');
  await combat.getByLabel('Encounter title').fill('The Gate Fight');
  await tap(combat,'Import formation: '+formationTitle);
  await tap(combat,'Link mission: '+label);
  for(const [name,value] of [[roster[0].name,'16'],[enemy,'10']]){
   const nameField=combat.getByLabel('Combatant name');
   const matches=await nameField.all();
   const values=await Promise.all(matches.map(e=>e.inputValue()));
   const input=combat.getByLabel('Initiative',{exact:true}).nth(values.indexOf(name));
   await input.fill(value);await input.press('Tab');
  }
  await tap(combat,'Start encounter');
  await combat.getByText('Round 1 · Active: Synthetic Scout',{exact:true}).waitFor();
  await tap(combat,'Next turn');
  await combat.getByText('Round 1 · Active: '+enemy,{exact:true}).waitFor();
  await tap(combat,'Next turn');
  await combat.getByText('Round 2 · Active: Synthetic Scout',{exact:true}).waitFor();
  await confirm(combat,'End encounter');
  await combat.getByText('Encounter ended. History is unchanged.',{exact:true}).waitFor();
  const finished=rows.find(r=>r.kind==='encounter');
  assert.equal(finished.payload.round,2);assert.equal(finished.payload.formationId,formation.id);
  assert.ok(finished.payload.endedAt);
  const reward=p.locator('#rewardsPanel');
  await reward.getByLabel('Award mode').waitFor();
  await reward.getByLabel('Award mode').selectOption('equal');
  await reward.getByLabel('Total XP',{exact:true}).fill('120');
  await reward.getByLabel('Total gold',{exact:true}).fill('18');
  await reward.getByText('Synthetic Scout · personal rewards',{exact:true}).tap();
  await reward.getByLabel('Loot for Synthetic Scout',{exact:true}).fill('2 x Iron Ration');
  await reward.getByLabel('Treasury gold',{exact:true}).fill('11');
  await reward.getByLabel('Party loot',{exact:true}).fill('Sealed Charter');
  await confirm(reward,'Distribute rewards');
  await p.waitForFunction(()=>document.querySelector('#rewardsPanel')?.innerText.match(/reward.{0,25}(saved|recorded|distributed|awarded)|already (been )?(awarded|distributed)/i));
  assert.equal(receipts.length,1);
  const award=requests.find(r=>r.path.endsWith('/distribute_campaign_rewards')).body;
  assert.deepEqual(award.p_awards,[{id:scout,xp:120,gold:18,milestone:0,loot:[{name:'Iron Ration',qty:2}]}]);
  assert.deepEqual(award.p_treasury,{gold:11,loot:[{name:'Sealed Charter',qty:1}]});
  await p.locator('#missionTab').tap();
  await tap(mission,'Open mission rewards');
  await reward.getByText('Rewards already distributed for '+label+'.',{exact:true}).waitFor();
  assert.equal(await reward.getByRole('button',{name:'Distribute rewards',exact:true}).count(),0);
  await p.locator('#missionTab').tap();
  await confirm(mission,'Complete mission');
  await mission.getByRole('button',{name:label+' · Completed',exact:true}).waitFor();
  assert.equal(missionRow.payload.status,'Completed');
  await confirm(mission,'Archive mission');
  await mission.getByRole('button',{name:label+' · Completed · Archived',exact:true}).waitFor();
  assert.ok(missionRow.archived_at);
  await mission.getByLabel('Shared mission view').selectOption('active');
  assert.equal(await mission.getByRole('button',{name:new RegExp(label)}).count(),0);
  await mission.getByLabel('Shared mission view').selectOption('archive');
  await mission.getByRole('button',{name:label+' · Completed · Archived',exact:true}).waitFor();
  await tap(mission,'Refresh missions');
  await mission.getByText('Shared missions loaded.',{exact:true}).waitFor();
  await mission.getByRole('button',{name:label+' · Completed · Archived',exact:true}).waitFor();
  assert.equal(receipts.length,1);
  await inWidth();
  assert.deepEqual(routeErrors,[]);assert.deepEqual(pageErrors,[]);
  console.log('Browser: V0.30 DM loop passed at 390px with intercepted synthetic campaign data. No physical iPhone or live database tested.');
 }catch(error){
  if(routeErrors.length||pageErrors.length)console.error({routeErrors,pageErrors});
  throw error;
 }finally{await browser?.close();await new Promise(r=>server?server.close(r):r());}
})().catch(e=>{console.error(e);process.exitCode=1;});
