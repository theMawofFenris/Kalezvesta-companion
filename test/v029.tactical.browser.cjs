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
  const rows=[];let forbidden=0, writes=0;const errors=[];
  async function pageFor(uid,width){
   const c=await browser.newContext(width?{viewport:{width,height:844},isMobile:true,hasTouch:true}:{});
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
    if(url.pathname==='/rest/v1/rpc/clear_tactical_board'){
      assert.equal(uid,dm);assert.equal(m,'POST');
      assert.deepEqual(q.postDataJSON(),{p_campaign:campaign,p_confirmation:'CLEAR BOARD'});
      let count=0;
      for(const row of rows)if(!row.archived_at){row.archived_at=new Date().toISOString();row.archive_reason='board_reset';row.revision++;count++;}
      writes++;return send(count);
    }
    if(url.pathname!=='/rest/v1/tactical_units')return send();
    if(uid===outsider){forbidden++;return send({},403);}
    if(m!=='POST')assert.equal(url.searchParams.get('campaign_id'),'eq.'+campaign);
    if(m==='GET'){
      const archived=url.searchParams.get('archived_at')==='not.is.null';
      if(archived)assert.equal(uid,dm);
      return send(rows.filter(row=>Boolean(row.archived_at)===archived));
    }
    const input=q.postDataJSON();
    if(m==='POST'){
      assert.equal(uid,dm);assert.equal(input.campaign_id,campaign);
      const row={...input,id:'unit-'+rows.length,x:0,y:0,status:'Ready',orders:'',revision:1,archived_at:null,archive_reason:null};
      rows.push(row);writes++;return send([row]);
    }
    const row=rows.find(r=>'eq.'+r.id===url.searchParams.get('id'));
    assert.ok(row&&(uid===dm||row.assigned_to===uid));
    if(Number(url.searchParams.get('revision').slice(3))!==row.revision)return send([]);
    if(Object.hasOwn(input,'archived_at'))assert.equal(uid,dm);
    Object.assign(row,input);writes++;return send([row]);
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
  const a=await pageFor(dm);
  await a.locator('#commandTab').click();await a.locator('#legacyCommand > summary').click();await status(a,'Loaded 0');
  await a.locator('#tacticalName').fill('Scout Section');await a.locator('#tacticalAssign').selectOption(member);
  await a.locator('#tacticalAdd').click();await status(a,'Unit added');
  await a.locator('#tacticalName').fill('Marshal Guard');await a.locator('#tacticalAssign').selectOption('');
  await a.locator('#tacticalAdd').click();await status(a,'Unit added');

  for (const width of [320,390,430]) {
    const b=await pageFor(member,width);
    await b.locator('#commandTab').click();await b.locator('#legacyCommand > summary').click();await status(b,'Loaded 2');
    const vp=b.locator('.tactical-viewport');
    const pos=()=>vp.evaluate(e=>e.scrollLeft);
    assert.equal(await b.locator('#tacticalUnit').inputValue(),'');
    assert.equal(await b.locator('#tacticalReset').isVisible(),false);
    assert.equal(await b.locator('#tacticalDeselect').isEnabled(),false);
    const max=await vp.evaluate(e=>e.scrollWidth-e.clientWidth);
    assert.ok(max>=135,'meaningful pan at '+width+'px, found '+max);
    const before=writes;
    await b.locator('#tacticalUnit').selectOption('unit-0');
    assert.equal(await b.locator('#tacticalMove').getAttribute('aria-pressed'),'false');
    assert.equal(await b.getByRole('button',{name:'Cell 3, 2',exact:true}).isEnabled(),false);
    await b.locator('#tacticalPanRight').click();
    assert.ok(await pos()>100);
    await b.locator('#tacticalRecenter').click();
    assert.equal(await pos(),0,'recenter on selected unit at west edge');
    await b.locator('#tacticalPanRight').click();
    await b.locator('#tacticalPanLeft').click();
    assert.ok(await pos()<=1);
    await b.locator('#tacticalMove').click();
    await vp.scrollIntoViewIfNeeded();
    const box=await vp.boundingBox();
    const cdp=await b.context().newCDPSession(b);
    const y=box.y+Math.min(90,box.height*.35),x=box.x+box.width*.80;
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
    for(let i=1;i<=10;i++)await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x-i*box.width*.065,y}]});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await b.waitForFunction(()=>document.querySelector('.tactical-viewport').scrollLeft>20);
    assert.equal(await b.locator('#tacticalSave').isEnabled(),false,'a native swipe must not set a draft destination');
    assert.equal(writes,before);
    assert.match(await b.locator('#tacticalPosition').innerText(),/^Column 1 · Row 1/);
    await b.locator('#tacticalDeselect').click();
    assert.equal(await b.locator('#tacticalUnit').inputValue(),'');
    assert.equal(await b.locator('#tacticalMove').getAttribute('aria-pressed'),'false');
    assert.equal(writes,before);
    if(width===390){
      await b.locator('#tacticalRecenter').click();
      assert.ok(Math.abs(await pos()-max/2)<=2,'recenter without a selection uses board midpoint');
      await b.locator('#tacticalUnit').selectOption('unit-0');
      await b.locator('#tacticalPanLeft').click();
      await b.locator('#tacticalMove').click();
      await b.getByRole('button',{name:'Cell 3, 2',exact:true}).click();
      assert.equal(writes,before,'choosing a destination only drafts it');
      await b.locator('#tacticalSave').click();await status(b,'orders saved');
      assert.deepEqual([rows[0].x,rows[0].y],[2,1]);
      // Restore the fixture position for the 430px geometry check without any production requests.
      rows[0].x=0;rows[0].y=0;
    }
    await b.context().close();
  }
  await a.locator('#tacticalLoad').click();await status(a,'Loaded 2');
  await a.locator('#tacticalUnit').selectOption('unit-0');
  a.once('dialog',dialog=>dialog.dismiss());
  await a.locator('#tacticalRemove').click();
  assert.equal(rows[0].archived_at,null);
  a.once('dialog',dialog=>dialog.accept());
  await a.locator('#tacticalRemove').click();await status(a,'is archived');
  assert.equal(rows[0].archive_reason,'removed');
  assert.equal(await a.locator('#tacticalUnit').inputValue(),'');
  await a.getByText('Archived units (1)',{exact:true}).click();
  a.once('dialog',dialog=>dialog.accept());
  await a.getByRole('button',{name:'Restore Scout Section',exact:true}).click();await status(a,'was restored');
  assert.equal(rows[0].archived_at,null);
  await a.locator('#tacticalUnit').selectOption('unit-1');
  a.once('dialog',dialog=>dialog.accept());
  await a.locator('#tacticalDisband').click();await status(a,'is archived');
  assert.equal(rows[1].archive_reason,'disbanded');
  a.once('dialog',dialog=>dialog.dismiss());
  await a.locator('#tacticalReset').click();assert.equal(rows[0].archived_at,null);
  a.once('dialog',dialog=>dialog.accept());
  await a.locator('#tacticalReset').click();await status(a,'Board cleared');
  assert.equal(rows[0].archive_reason,'board_reset');
  assert.equal(rows.length,2,'clearing the board must not delete historic units');
  if(!await a.getByRole('button',{name:'Restore Scout Section'}).isVisible())await a.getByText('Archived units (2)',{exact:true}).click();
  a.once('dialog',dialog=>dialog.accept());
  await a.getByRole('button',{name:'Restore Scout Section'}).click();await status(a,'was restored');
  assert.equal(rows[0].archived_at,null);
  assert.deepEqual(errors,[]);
  assert.equal(forbidden,0);
  console.log('Browser: native emulated swipes, navigation, recenter/deselect, deliberate move, confirmed remove/disband/reset and archive restoration passed at 320, 390 and 430px.');
 }finally{if(browser)await browser.close();if(server)server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
