const assert=require('node:assert/strict');
const fs=require('node:fs');
const http=require('node:http');
const path=require('node:path');
const {chromium}=require('playwright');
const keyC='kalezvesta-characters-v1',keyI='kalezvesta-inventory-v1';
const uid1='3299b9e9-9abb-43ee-b2fa-dd95c6cedf4f',uid2='a73eb20c-8511-49bb-a0c4-6e2c3a02413f';
const character={name:'Legacy guest',player:'Test',race:'',class:'',level:1,hp:0,maxhp:0,ac:10,prof:2,str:10,dex:10,con:10,int:10,wis:10,cha:10,xp:0,background:'',notes:''};
const savedItem={coins:[0,1,0,0,0],items:[{name:'Guest gear',category:'Equipment',qty:1,equipped:false,notes:''}]};
(async()=>{
const files=new Set(['formation-v030.js','formation-v030.css','encounter-v030.css','missions-v030.js','rewards-v030.js','workflow-v030.css','index.html','account-storage.js','character-data.js','personal-sync.js','portraits.js','campaign-party.js','campaign-library.js','tactical-command.js','encounter-initiative.js','combat-log.js','mobile.css','mobile.js','ui-v029.css','ui-lifecycle-v029.js']);
let server;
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
let browser;
try{
browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
const ctx=await browser.newContext();
const backups={};
let refreshGate,releaseRefresh;
await ctx.route('**/*',route=>{
  const url=new URL(route.request().url());
  if(url.origin===new URL(base).origin)return route.continue();
  if(url.hostname!=='zsnzirwteensiwtqtwyi.supabase.co')return route.abort();
  const answer=(json=[])=>route.fulfill({json,headers:{'access-control-allow-origin':'*'}});
  const method=route.request().method();
  if(method==='OPTIONS')return route.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'*'}});
  if(url.pathname==='/auth/v1/token'){
    const {email,refresh_token}=route.request().postDataJSON();
    const id=email==='two@example.test'||refresh_token===uid2?uid2:uid1;
    const payload={user:{id,email:id===uid1?'one@example.test':'two@example.test'},access_token:id,refresh_token:id,expires_in:3600};
    return refresh_token&&refreshGate?refreshGate.then(()=>answer(payload)):answer(payload);
  }
  if(url.pathname==='/rest/v1/player_records'){
    const owner=route.request().headers().authorization.slice(7);
    if(method==='POST'){
      backups[owner]=route.request().postDataJSON();
      assert.ok(backups[owner].every(r=>r.user_id===owner&&!r.campaign_id));
      return answer(backups[owner]);
    }
    assert.equal(url.searchParams.get('user_id'),'eq.'+owner);
    assert.equal(url.searchParams.get('campaign_id'),'is.null');
    return answer((backups[owner]||[]).map((row,i)=>({...row,id:String(i),updated_at:'2026-12-09T00:00:00Z'})));
  }
  return answer();
});
await ctx.addInitScript(({keyC,keyI,character,savedItem})=>{
 if(sessionStorage.seeded)return;
 sessionStorage.seeded='1';
 localStorage.setItem(keyC,JSON.stringify([character]));
 localStorage.setItem(keyI,JSON.stringify({'character-0':savedItem}));
},{keyC,keyI,character,savedItem});
const page=await ctx.newPage(),errors=[];
page.on('pageerror',e=>errors.push(e.message));
const signIn=async(email, remember=false)=>{
 await page.locator('#homeTab').click();
 await page.locator('#accountEmail').fill(email);
 await page.locator('#accountPassword').fill('synthetic-password');
 if(remember)await page.locator('#rememberAccount').check();
 await page.locator('#accountForm').evaluate(form=>form.requestSubmit());
 await page.waitForFunction(()=>document.querySelector('#accountStatus').textContent.includes('Manual cloud backups available'));
};
const signOut=async()=>{
 await page.locator('#homeTab').click();
 await page.locator('#accountLogout').click();
 await page.waitForFunction(()=>document.querySelector('#accountStatus').textContent.includes('Signed out'));
};
await page.goto(base);
assert.match(await page.locator('body').innerText(),/V0\.(?:29|30)/);
const missions=()=>page.locator('#missionList');
await page.locator('#missionTab').click();if(!await page.locator('#legacyMissions').evaluate(n=>n.open))await page.locator('#legacyMissions > summary').click();
await page.locator('#missionNew').click();
await page.locator('#missionEditor').getByLabel('Mission title',{exact:true}).fill('Guest-only journal');
assert.match(await missions().innerText(),/Guest-only journal/);
await signIn('one@example.test');
await page.locator('#missionTab').click();if(!await page.locator('#legacyMissions').evaluate(n=>n.open))await page.locator('#legacyMissions > summary').click();
assert.doesNotMatch(await missions().innerText(),/Guest-only journal/);
await page.locator('#homeTab').click();
page.once('dialog',d=>d.accept());
await page.locator('#copyGuestData').click();
await page.locator('#missionTab').click();if(!await page.locator('#legacyMissions').evaluate(n=>n.open))await page.locator('#legacyMissions > summary').click();
const copied=missions().getByRole('button',{name:/Guest-only journal/});
await copied.click();
await page.locator('#missionEditor').getByLabel('Mission title',{exact:true}).fill('Account one journal');
await page.locator('#homeTab').click();
page.once('dialog',d=>d.accept());
await page.locator('#cloudUpload').click();
await page.waitForFunction(()=>document.querySelector('#cloudStatus').textContent.includes('Backup created'));
assert.equal(backups[uid1].find(r=>r.kind==='mission').payload.data[0].title,'Account one journal');
await signOut();
await page.locator('#missionTab').click();if(!await page.locator('#legacyMissions').evaluate(n=>n.open))await page.locator('#legacyMissions > summary').click();
assert.match(await missions().innerText(),/Guest-only journal/);
assert.doesNotMatch(await missions().innerText(),/Account one journal/);
await signIn('two@example.test');
await page.locator('#missionTab').click();if(!await page.locator('#legacyMissions').evaluate(n=>n.open))await page.locator('#legacyMissions > summary').click();
assert.doesNotMatch(await missions().innerText(),/Guest-only|Account one/);
await page.locator('#missionNew').click();
await page.locator('#missionEditor').getByLabel('Mission title',{exact:true}).fill('Account two journal');
await signOut();
await signIn('one@example.test');
await page.locator('#missionTab').click();if(!await page.locator('#legacyMissions').evaluate(n=>n.open))await page.locator('#legacyMissions > summary').click();
assert.match(await missions().innerText(),/Account one journal/);
assert.doesNotMatch(await missions().innerText(),/Account two journal/);
assert.deepEqual(errors,[]);
console.log('Browser: guest journal preserved, explicit copy, account an independent local working store, owner-only backup.');
}finally{if(browser)await browser.close();if(server)server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
