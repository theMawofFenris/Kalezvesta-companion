const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const {chromium}=require('playwright');
const allowed=['formation-v030.js','formation-v030.css','encounter-v030.css','missions-v030.js','rewards-v030.js','workflow-v030.css','index.html','character-data.js','account-storage.js','personal-sync.js','portraits.js','campaign-party.js','campaign-library.js','tactical-command.js','encounter-initiative.js','combat-log.js','mobile.css','mobile.js','ui-v029.css','ui-lifecycle-v029.js'];
const uid='11111111-1111-4111-8111-111111111111',cid='77777777-7777-4777-8777-777777777777';
(async()=>{
 let server,browser;
 if(!process.env.KV_BASE_URL){
  server=http.createServer((q,r)=>{
   const f=new URL(q.url,'http://localhost').pathname.slice(1)||'index.html';
   if(!allowed.includes(f)){r.writeHead(404).end();return;}
   r.setHeader('Content-Type',f.endsWith('.html')?'text/html':f.endsWith('.css')?'text/css':'application/javascript');
   r.end(fs.readFileSync(path.resolve(__dirname,'..',f)));
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
 }
 const base=process.env.KV_BASE_URL||`http://127.0.0.1:${server.address().port}/`;
 try{
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
  const errors=[];
  async function pageAt(w){
   const context=await browser.newContext({viewport:{width:w,height:800},isMobile:w<600,hasTouch:w<600,deviceScaleFactor:1});
   await context.route('**/*',rt=>{
    const r=rt.request(),u=new URL(r.url());
    if(u.origin===new URL(base).origin)return rt.continue();
    if(u.hostname!=='zsnzirwteensiwtqtwyi.supabase.co')return rt.abort();
    const headers={'access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'*'};
    const send=(json=[])=>rt.fulfill({json,headers});
    if(r.method()==='OPTIONS')return rt.fulfill({status:204,headers});
    if(u.pathname==='/auth/v1/token')return send({user:{id:uid,email:'mobile-fixture@example.test'},access_token:'synthetic-token',refresh_token:'synthetic-refresh'});
    if(u.pathname==='/rest/v1/campaigns')return send([{id:cid,name:'Synthetic Campaign',dm_id:uid}]);
    if(u.pathname==='/rest/v1/tactical_units')return send([{id:'unit',campaign_id:cid,assigned_to:null,label:'Long name for the Blackstone Guard',x:4,y:4,status:'Ready',orders:'Hold',revision:1}]);
    return send();
   });
   const page=await context.newPage();
   page.on('pageerror',e=>errors.push(e.message));
   await page.goto(base);
   assert.match(await page.locator('body').innerText(),/V0\.(?:29|30)/);
   return {context,page};
  }
  const metrics=page=>page.evaluate(()=>{
   const nav=document.querySelector('nav[aria-label="Main navigation"]'),buttons=[...nav.querySelectorAll('button')];
   return {docW:document.documentElement.scrollWidth,w:innerWidth,h:innerHeight,navY:nav.getBoundingClientRect().top,
      buttons:buttons.map(b=>{const r=b.getBoundingClientRect();return {x:r.left,y:r.top,r:r.right,b:r.bottom,h:r.height,over:b.scrollWidth-b.clientWidth};})};
  });
  for(const width of [320,390,430,820]){
   const {page,context}=await pageAt(width);
   const m=await metrics(page);
   assert.ok(m.docW<=m.w+1,'Page must not overflow at '+width);
   assert.ok(m.buttons.every(b=>b.x>=0&&b.r<=m.w+1&&b.b<=m.h+1&&b.h>=44&&b.over<=1),'Every nav button must fit at '+width);
   assert.equal(new Set(m.buttons.map(b=>b.y)).size,width<=370?2:1);
   await page.locator('#characterTab').click();
   await page.locator('#newCharacter').click();
   assert.equal(await page.locator('.portrait-box').evaluate(e=>getComputedStyle(e).gridColumn),'1 / -1');
   if(width<600){
    assert.equal(await page.getByLabel('Character name',{exact:true}).evaluate(e=>getComputedStyle(e).fontSize),'16px');
    await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
    await page.locator('#inventoryTab').click();
    await page.waitForFunction(()=>scrollY===0);
    assert.ok((await metrics(page)).docW<=width+1);
   }
   if(width===320){
    await page.locator('#homeTab').click();
    await page.locator('#accountEmail').fill('mobile-fixture@example.test');await page.locator('#accountPassword').fill('synthetic-password');
    await page.locator('#accountForm').evaluate(f=>f.requestSubmit());
    await page.waitForFunction(()=>document.querySelector('#accountStatus').textContent.includes('Manual cloud backups available'));
    await page.locator('#commandTab').click();await page.locator('#legacyCommand > summary').click();
    await page.locator('#tacticalGrid button').first().waitFor();
    const board=await page.locator('.tactical-viewport').evaluate(e=>({scroll:e.scrollWidth,width:e.clientWidth,cell:e.querySelector('button').getBoundingClientRect().height}));
    assert.ok(board.scroll>board.width&&board.cell>=44);
    assert.ok((await metrics(page)).docW<=width+1,'Board scroll must be local, not page-wide');
    if(process.env.MOBILE_SCREENSHOT)await page.screenshot({path:process.env.MOBILE_SCREENSHOT});
   }
   await context.close();
  }
  assert.deepEqual(errors,[]);
  console.log('Browser: 320/390/430/820px layouts, safe nav, full-width portraits, 16px inputs, local board scroll, form keyboard input, and tab navigation passed.');
 }finally{if(browser)await browser.close();if(server)server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
