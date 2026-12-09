const assert=require('node:assert/strict');
const fs=require('node:fs');
const http=require('node:http');
const path=require('node:path');
const {chromium}=require('playwright');
const uid='3299b9e9-9abb-43ee-b2fa-dd95c6cedf4f';
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const until=async fn=>{
  for(let j=0;j<80;j++){const r=await fn();if(r)return r;await delay(100);}
  throw Error('Timed out waiting for a sync condition');
};
(async()=>{
const files=new Set(['formation-v030.js','formation-v030.css','encounter-v030.css','missions-v030.js','rewards-v030.js','workflow-v030.css','index.html','account-storage.js','character-data.js','personal-sync.js','portraits.js','campaign-party.js','campaign-library.js','tactical-command.js','encounter-initiative.js','combat-log.js','mobile.css','mobile.js','ui-v029.css','ui-lifecycle-v029.js']);
let server,browser;
if(!process.env.KV_BASE_URL){
  server=http.createServer((req,res)=>{
    const p=new URL(req.url,'http://localhost').pathname.slice(1)||'index.html';
    if(!files.has(p)){res.writeHead(404).end();return;}
    res.setHeader('Content-Type',p.endsWith('.html')?'text/html':p.endsWith('.css')?'text/css':'application/javascript');
    res.end(fs.readFileSync(path.resolve(__dirname,'..',p)));
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
}
const base=process.env.KV_BASE_URL||`http://127.0.0.1:${server.address().port}/`;
try{
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
  let row=null,blockB=false,advanceOnPatch=false,staleN=0;
  const errors=[];
  const signIn=async device=>{
    const ctx=await browser.newContext();
    await ctx.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url()),m=req.method();
      if(url.origin===new URL(base).origin)return route.continue();
      if(url.hostname!=='zsnzirwteensiwtqtwyi.supabase.co')return route.abort();
      const headers={'access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,PATCH,OPTIONS','access-control-allow-headers':'*'};
      const answer=(json=[],status=200)=>route.fulfill({json,status,headers});
      if(m==='OPTIONS')return route.fulfill({status:204,headers});
      if(url.pathname==='/auth/v1/token')return answer({access_token:'fixture',refresh_token:'fixture',user:{id:uid,email:'sync@example.test'},expires_in:3600});
      if(url.pathname!=='/rest/v1/personal_sync')return answer();
      if(device==='B'&&blockB)return answer({},503);
      if(m==='GET'){
        assert.equal(url.searchParams.get('user_id'),'eq.'+uid);
        return answer(row?[row]:[]);
      }
      const body=req.postDataJSON();
      if(m==='POST'){
        if(row)return answer({},409);
        assert.equal(body.user_id,uid);assert.equal(body.revision,1);row={revision:1,payload:body.payload};
        return answer([row],201);
      }
      assert.equal(m,'PATCH');assert.equal(url.searchParams.get('user_id'),'eq.'+uid);
      const expected=Number(url.searchParams.get('revision').slice(3));
      if(advanceOnPatch){
        advanceOnPatch=false;row={revision:row.revision+1,payload:{...row.payload,character:row.payload.character.map(c=>({...c,name:'Cloud race winner'}))}};
      }
      if(row.revision!==expected){staleN++;return answer([]);}
      assert.equal(body.revision,expected+1);
      row={revision:body.revision,payload:body.payload};
      return answer([row]);
    });
    const p=await ctx.newPage();
    p.on('pageerror',e=>errors.push(e.message));
    await p.goto(base);
    assert.match(await p.locator('body').innerText(),/V0\.(21|2[2-9]|30)/);
    await p.locator('#homeTab').click();
    await p.locator('#accountEmail').fill('sync@example.test');
    await p.locator('#accountPassword').fill('synthetic-password');
    await p.locator('#accountForm').evaluate(form=>form.requestSubmit());
    await p.waitForFunction(()=>document.querySelector('#accountStatus').textContent.includes('Manual cloud backups available'));
    return p;
  };
  const name=p=>p.getByLabel('Character name',{exact:true});
  const clickSync=async p=>{await p.locator('#homeTab').click();await p.locator('#syncNow').click();};
  const A=await signIn('A');
  await A.locator('#characterTab').click();
  await A.locator('#newCharacter').click();await name(A).fill('Device A original');
  await until(()=>row?.payload.character[0]?.name==='Device A original');
  const B=await signIn('B');
  await B.locator('#characterTab').click();await name(B).waitFor();
  assert.equal(await name(B).inputValue(),'Device A original');
  blockB=true;
  await name(B).fill('Device B offline edit');
  await name(A).fill('Device A cloud edit');
  await until(()=>row.payload.character[0].name==='Device A cloud edit');
  blockB=false;
  await clickSync(B);await B.locator('#syncUseCloud').waitFor();
  B.once('dialog',d=>d.accept());
  await B.locator('#syncUseCloud').click();
  await B.locator('#characterTab').click();
  await until(async()=>await name(B).inputValue()==='Device A cloud edit');
  const rec=await B.evaluate(()=>Object.entries(localStorage).filter(([k])=>k.includes('kalezvesta-sync-recovery-v021')).map(([,v])=>JSON.parse(v)));
  assert.equal(rec[0].device.character[0].name,'Device B offline edit');
  assert.equal(rec[0].cloud.character[0].name,'Device A cloud edit');
  advanceOnPatch=true;
  await name(B).fill('A stale device edit');
  await clickSync(B);await B.locator('#syncUseDevice').waitFor();
  assert.equal(staleN,1);
  assert.equal(row.payload.character[0].name,'Cloud race winner');
  B.once('dialog',d=>d.accept());
  await B.locator('#syncUseDevice').click();
  await until(()=>row.payload.character[0].name==='A stale device edit');
  await B.locator('#characterTab').click();
  blockB=true;
  await name(B).fill('Unsent edit when rewards arrived');
  const receipt='9b943bca-9737-4830-a325-da51bd42bbdf';
  row={revision:row.revision+1,payload:{...row.payload,rewardReceipts:{[receipt]:true},
    character:row.payload.character.map(c=>({...c,xp:120,level:2}))}};
  blockB=false;
  await clickSync(B);await B.locator('#syncUseCloud').waitFor();
  assert.equal(await B.locator('#syncUseDevice').isVisible(),false);
  assert.match(await B.locator('#syncStatus').innerText(),/Rewards arrived/);
  B.once('dialog',d=>d.accept());await B.locator('#syncUseCloud').click();
  await B.locator('#characterTab').click();
  await until(async()=>await B.getByLabel('Experience points',{exact:true}).inputValue()==='120');
  assert.equal(await B.getByLabel('Level',{exact:true}).inputValue(),'2');
  await name(B).fill('Edit after keeping rewards');
  await until(()=>row.payload.character[0].name==='Edit after keeping rewards');
  assert.equal(row.payload.rewardReceipts[receipt],true);
  assert.equal(row.payload.character[0].xp,120);
  const rewardRecovery=await B.evaluate(()=>Object.entries(localStorage).filter(([k])=>k.includes('kalezvesta-sync-recovery-v021')).map(([,v])=>JSON.parse(v)));
  assert.ok(rewardRecovery.some(r=>r.device.character[0].name==='Unsent edit when rewards arrived'));
  assert.deepEqual(errors,[]);
  console.log('Browser: conflict recovery, stale revision checks, and safe reward sync passed.');
}finally{if(browser)await browser.close();if(server)server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
