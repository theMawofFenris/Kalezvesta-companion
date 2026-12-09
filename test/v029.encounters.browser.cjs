const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const {chromium}=require('playwright');
const owner='11111111-1111-4111-8111-111111111111',member='22222222-2222-4222-8222-222222222222',cid='77777777-7777-4777-8777-777777777777';
const allowed=['formation-v030.js','formation-v030.css','encounter-v030.css','missions-v030.js','rewards-v030.js','workflow-v030.css','encounter-v030.css','ui-v029.css','ui-lifecycle-v029.js','index.html','character-data.js','account-storage.js','personal-sync.js','portraits.js','campaign-party.js','campaign-library.js','tactical-command.js','encounter-initiative.js','combat-log.js','mobile.css','mobile.js','tactical-command.js','encounter-initiative.js','combat-log.js','mobile.css','mobile.js'];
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
  const logs=[{id:'older-log',campaign_id:cid,kind:'note',description:'Older note',created_at:now}];
  let groupQuery=null,hasProtectedHistory=true;
  const errors=[];
  const as=async uid=>{
   const c=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
   await c.route('**/*',rt=>{
    const q=rt.request(),url=new URL(q.url()),m=q.method();
    if(url.origin===new URL(base).origin)return rt.continue();
    if(url.hostname!=='zsnzirwteensiwtqtwyi.supabase.co')return rt.abort();
    const headers={'access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,PATCH,DELETE,OPTIONS','access-control-allow-headers':'*'};
    const send=(json=[],status=200)=>rt.fulfill({json,status,headers});
    if(m==='OPTIONS')return rt.fulfill({status:204,headers});
    if(url.pathname==='/auth/v1/token')return send({user:{id:uid,email:'fixture@example.test'},access_token:uid,refresh_token:uid});
    if(url.pathname==='/rest/v1/campaigns')return send([{id:cid,name:'Synthetic Blackstone',dm_id:owner}]);
    if(url.pathname==='/rest/v1/campaign_combat_log'){
      assert(['GET','POST'].includes(m));
      if(m==='POST'){
        const body=q.postDataJSON();
        assert.equal(body.context_id,'synthetic-session');
        const saved={...body,id:'new-log',author_id:uid,created_at:now};
        logs.unshift(saved);return send([saved]);
      }
      groupQuery=url.searchParams.get('context_id');
      return send(logs);
    }
    if(url.pathname!=='/rest/v1/campaign_records')return send();
    if(m==='GET'){
      if(url.searchParams.get('kind')==='in.(session,encounter)')return send([
        ...rows,{...row('synthetic-session','session','Synthetic session',''),revealed:true},
        {...row('private-session','session','Private session',''),revealed:false}
      ]);
      assert.equal(url.searchParams.get('campaign_id'),'eq.'+cid);
      if(url.searchParams.get('kind')==='eq.formation')return send([]);
      assert.equal(url.searchParams.get('kind'),'eq.encounter');
      assert.equal(url.searchParams.get('payload->>format'),'eq.initiative-v026');
      const k=['encounter'];
      // Return the complete fixture to test the client's fail-closed visibility filter too.
      return send(rows.filter(v=>!k||k.includes(v.kind)));
    }
    assert.equal(uid,owner);
    if(m==='DELETE'){
      assert.equal(url.searchParams.get('campaign_id'),'eq.'+cid);
      if(url.searchParams.get('kind')==='eq.formation')return send([]);
      assert.equal(url.searchParams.get('kind'),'eq.encounter');
      assert.equal(url.searchParams.get('archived_at'),'not.is.null');
      const i=rows.findIndex(x=>'eq.'+x.id===url.searchParams.get('id')&&x.archived_at&&'eq.'+x.updated_at===url.searchParams.get('updated_at'));
      if(i<0||hasProtectedHistory)return send([]);
      return send(rows.splice(i,1));
    }
    const post=q.postDataJSON();
    if(m==='POST'){
      assert.equal(post.campaign_id,cid);assert.equal(post.revealed,false);assert.equal(post.kind,'encounter');assert.equal(post.payload.format,'initiative-v026');
      const draft={...post,id:rows.length?'new-draft-2':'new-draft',updated_at:now};rows.push(draft);return send([draft]);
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
  assert.equal(await ui(a).getByRole('button',{name:'Next turn'}).isEnabled(),false);
  await ui(a).getByLabel('Maximum HP').first().fill('15');
  await ui(a).getByLabel('Current HP').first().fill('11');
  await ui(a).getByLabel('Conditions').first().fill('Prone');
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
  await ui(b).getByText('HP: 11 / 15',{exact:true}).waitFor();
  await ui(b).getByText('Conditions: Prone',{exact:true}).waitFor();
  assert.ok(rows[0].payload.startedAt);
  await ui(a).getByRole('button',{name:'Clear encounter selection'}).click();
  await ui(a).getByRole('button',{name:'Load encounters'}).click();
  await ui(a).getByText('1 encounter loaded.',{exact:true}).waitFor();
  assert.equal(await ui(a).getByLabel('Encounter title').isVisible(),false);
  const picker=ui(a).getByLabel('Encounter',{exact:true});
  await picker.selectOption('new-draft');
  a.once('dialog',d=>d.dismiss());await ui(a).getByRole('button',{name:'Reset round'}).click();
  await ui(a).getByText('Round 2 · Active: Scout',{exact:true}).waitFor();
  a.once('dialog',d=>d.accept());await ui(a).getByRole('button',{name:'Reset round'}).click();
  await ui(a).getByText('Round 1 · No active turn',{exact:true}).waitFor();
  await ui(a).getByRole('button',{name:'Next turn'}).click();
  a.once('dialog',d=>d.accept());await ui(a).getByRole('button',{name:'End & archive encounter'}).click();
  await ui(a).getByText('Encounter ended and archived. History is unchanged.',{exact:true}).waitFor();
  assert.equal(rows[0].payload.active,rows[0].payload.combatants.find(c=>c.name==='Scout').id);
  assert.equal(rows[0].payload.combatants.length,2);
  assert.ok(rows[0].archived_at);
  for(const p of [a,b]){
    await ui(p).getByLabel('Encounter view').selectOption('archived');
    await ui(p).getByText('1 encounter loaded.',{exact:true}).waitFor();
    await ui(p).getByLabel('Encounter',{exact:true}).selectOption('new-draft');
    await ui(p).getByText('Round 1 · Last active: Scout',{exact:true}).waitFor();
    assert.equal(await ui(p).getByRole('button',{name:'Next turn'}).count(),0);
  }
  assert.equal(await ui(b).getByRole('button',{name:'Restore encounter'}).count(),0);
  a.once('dialog',d=>d.accept());await ui(a).getByRole('button',{name:'Restore encounter'}).click();
  await ui(a).getByText('Encounter restored to the active list.',{exact:true}).waitFor();
  assert.equal(rows[0].archived_at,null);
  await ui(a).getByLabel('Encounter view').selectOption('active');
  await picker.selectOption('new-draft');
  assert.equal(await ui(a).getByRole('button',{name:'Next turn'}).count(),0);
  a.once('dialog',d=>d.accept());await ui(a).getByRole('button',{name:'Resume encounter'}).click();
  assert.equal(await ui(a).getByRole('button',{name:'Next turn'}).isEnabled(),true);
  const log=a.locator('#combatLogPanel');
  await log.getByRole('button',{name:'Refresh combat log'}).click();
  const filter=log.getByLabel('Encounter or session');
  await filter.locator('option[value="synthetic-session"]').waitFor({state:'attached'});
  assert.equal(await filter.locator('option[value="private-session"]').count(),0);
  await filter.selectOption('synthetic-session');
  await log.getByText('Older note',{exact:true}).waitFor({state:'detached'});
  assert.equal(groupQuery,'eq.synthetic-session');
  await log.getByLabel('Combat note or roll label').fill('New synthetic note');
  await log.getByRole('button',{name:'Record combat note'}).click();
  await log.getByText('New synthetic note',{exact:true}).waitFor();
  await filter.selectOption('unlinked');
  await log.getByText('Older note',{exact:true}).waitFor();
  assert.equal(groupQuery,'is.null');
  assert.equal(await log.getByText('New synthetic note',{exact:true}).count(),0);
  a.once('dialog',d=>d.dismiss());await ui(a).getByRole('button',{name:'End encounter',exact:true}).click();
  assert.equal(await ui(a).getByRole('button',{name:'Next turn'}).isEnabled(),true);
  a.once('dialog',d=>d.accept());await ui(a).getByRole('button',{name:'End encounter',exact:true}).click();
  await ui(a).getByText('Encounter ended. History is unchanged.',{exact:true}).waitFor();
  assert.equal(await ui(a).getByRole('button',{name:'Next turn'}).count(),0);
  await ui(a).getByRole('button',{name:'New encounter draft'}).click();
  await ui(a).getByLabel('Encounter title').fill('Unused draft');
  await ui(a).getByRole('button',{name:'Save encounter'}).click();
  await ui(a).getByText('Private encounter draft saved.',{exact:true}).waitFor();
  a.once('dialog',d=>d.accept());await ui(a).getByRole('button',{name:'Cancel encounter',exact:true}).click();
  await ui(a).getByText('Encounter cancelled. History is unchanged.',{exact:true}).waitFor();
  assert.equal(await ui(a).getByRole('button',{name:'Resume encounter'}).count(),0);
  a.once('dialog',d=>d.accept());await ui(a).getByRole('button',{name:'Archive encounter',exact:true}).click();
  await ui(a).getByText('Encounter archived. History is unchanged.',{exact:true}).waitFor();
  await ui(a).getByLabel('Encounter view').selectOption('archived');
  await picker.selectOption('new-draft-2');
  a.once('dialog',d=>d.accept());await ui(a).getByRole('button',{name:'Delete archived encounter',exact:true}).click();
  await ui(a).getByText('The encounter was not deleted.',{exact:false}).waitFor();
  hasProtectedHistory=false;
  a.once('dialog',d=>d.accept());await ui(a).getByRole('button',{name:'Delete archived encounter',exact:true}).click();
  await ui(a).getByText('Archived encounter deleted.',{exact:true}).waitFor();
  assert.ok(rows.every(r=>r.title!=='Unused draft'));
  assert.deepEqual(errors,[]);
  console.log('Mobile Chromium: initiative lifecycle, member permissions, selection/reset and combat history filters passed.');
 }finally{if(browser)await browser.close();if(server)server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
