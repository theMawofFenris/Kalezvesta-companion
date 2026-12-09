const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const {chromium}=require('playwright');
(async()=>{
  let server,browser;
  if(!process.env.KV_BASE_URL){
    const allowed=new Set(['formation-v030.js','formation-v030.css','encounter-v030.css','missions-v030.js','rewards-v030.js','workflow-v030.css','index.html','character-data.js','account-storage.js','personal-sync.js','portraits.js','campaign-party.js','campaign-library.js','tactical-command.js','encounter-initiative.js','combat-log.js','mobile.css','mobile.js','ui-v029.css','ui-lifecycle-v029.js']);
    server=http.createServer((req,res)=>{
      const p=new URL(req.url,'http://localhost').pathname.slice(1)||'index.html';
      if(!allowed.has(p)){res.writeHead(404).end();return;}
      res.setHeader('Content-Type',p.endsWith('.html')?'text/html':p.endsWith('.css')?'text/css':'application/javascript');res.end(fs.readFileSync(path.resolve(__dirname,'..',p)));
    });
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  }
  const base=process.env.KV_BASE_URL||`http://127.0.0.1:${server.address().port}/`;
  try{
    browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
    const ctx=await browser.newContext();
    await ctx.route('**/*',r=>new URL(r.request().url()).origin===new URL(base).origin?r.continue():r.abort());
    const page=await ctx.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.goto(base);
    assert.match(await page.locator('body').innerText(),/V0\.(?:2[2-9]|30)/);
    await page.locator('#characterTab').click();
    await page.locator('#newCharacter').click();
    const id=await page.locator('#characterPick').inputValue();
    const png=await page.evaluate(()=>{
      const c=document.createElement('canvas');c.width=560;c.height=320;
      const g=c.getContext('2d');g.fillStyle='#9ca85c';g.fillRect(0,0,560,320);g.fillStyle='red';g.fillRect(12,13,126,141);
      return c.toDataURL('image/png').split(',')[1];
    });
    await page.locator('#characterPortraitFile').setInputFiles({name:'synthetic.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
    const image=page.locator('img#characterPortrait');
    await image.waitFor();
    const portrait=await image.getAttribute('src');
    assert.match(portrait,/^data:image\/jpeg;base64,/);assert.ok(portrait.length<=24000);
    await page.waitForFunction(()=>document.querySelector('img#characterPortrait')?.naturalWidth>0);
    await page.locator('#characterPortraitFile').setInputFiles({name:'invalid.svg',mimeType:'image/svg+xml',buffer:Buffer.from('<svg/>')});
    await page.waitForFunction(()=>document.querySelector('#characterPortraitStatus').textContent.includes('Choose a JPG'));
    assert.equal(await image.getAttribute('src'),portrait);
    await page.locator('#newCharacter').click();assert.equal(await image.count(),0);
    await page.locator('#characterPick').selectOption(id);
    assert.equal(await image.getAttribute('src'),portrait);
    await page.reload();await page.locator('#characterTab').click();
    await page.locator('#characterPick').selectOption(id);
    assert.equal(await image.getAttribute('src'),portrait);
    page.once('dialog',d=>d.dismiss());
    await page.getByRole('button',{name:'Remove portrait',exact:true}).click();
    assert.equal(await image.getAttribute('src'),portrait);
    page.once('dialog',d=>d.accept());
    await page.getByRole('button',{name:'Remove portrait',exact:true}).click();
    assert.equal(await image.count(),0);
    assert.deepEqual(errors,[]);
    console.log('Browser: upload and bounded JPEG conversion, invalid file rejection, character isolation, reload and reversible choice passed.');
  }finally{if(browser)await browser.close();if(server)server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
