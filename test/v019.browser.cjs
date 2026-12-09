const assert=require('node:assert/strict');
const fs=require('node:fs');
const http=require('node:http');
const path=require('node:path');
const {chromium}=require('playwright');
const character={name:'Same name',player:'Test',race:'',class:'',level:1,hp:0,maxhp:0,ac:10,prof:2,str:10,dex:10,con:10,int:10,wis:10,cha:10,xp:0,background:'',notes:''};
const inventory=name=>({coins:[0,1,0,0,0],items:[{name,category:'Equipment',qty:1,equipped:false,notes:''}]});
const keys=['kalezvesta-characters-v1','kalezvesta-inventory-v1'];
(async()=>{
let server;
if(!process.env.KV_BASE_URL){
  server=http.createServer((req,res)=>{
    const route=new URL(req.url,'http://localhost').pathname;const file=route==='/'?'index.html':route.slice(1);
    if(!['formation-v030.js','formation-v030.css','encounter-v030.css','missions-v030.js','rewards-v030.js','workflow-v030.css','index.html','account-storage.js','character-data.js','personal-sync.js','portraits.js','campaign-party.js','campaign-library.js','tactical-command.js','encounter-initiative.js','combat-log.js','mobile.css','mobile.js','ui-v029.css','ui-lifecycle-v029.js'].includes(file)){res.writeHead(404).end();return;}
    res.setHeader('Content-Type',file.endsWith('.html')?'text/html':file.endsWith('.css')?'text/css':'application/javascript');
    res.end(fs.readFileSync(path.resolve(__dirname,'..',file)));
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
}
const base=process.env.KV_BASE_URL||`http://127.0.0.1:${server.address().port}/`;
let browser;
try{
browser=await chromium.launch({ executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox'] });
const context=await browser.newContext();
await context.route('**/*',r=>new URL(r.request().url()).origin===new URL(base).origin?r.continue():r.abort());
await context.addInitScript(({keys,character,records})=>{
  if(sessionStorage.seeded)return;
  sessionStorage.seeded='1';
  localStorage.setItem(keys[0],JSON.stringify([character,{...character,notes:'second'}]));
  localStorage.setItem(keys[1],JSON.stringify(records));
},{keys,character,records:{'character-0':inventory('first helmet'),'character-1':inventory('second torch'),'character-5':inventory('orphan item'),unassigned:inventory('party item')}});
const page=await context.newPage();
const errors=[];page.on('pageerror',e=>errors.push(e.message));
await page.goto(base);
assert.match(await page.locator('body').innerText(),/V0\.(19|2[0-9]|30)/);
await page.locator('#characterTab').click();
const read=()=>page.evaluate(([a,b])=>[JSON.parse(localStorage.getItem(a)),JSON.parse(localStorage.getItem(b))],keys);
const [initial,migrated]=await read();
const [a,b]=initial.map(c=>c.id);
assert.notEqual(a,b);
assert.equal(migrated['character:'+a].items[0].name,'first helmet');
assert.equal(migrated['character:'+b].items[0].name,'second torch');
assert.equal(migrated['legacy:character-5'].items[0].name,'orphan item');
await page.locator('#characterPick').selectOption(b);
await page.getByLabel('Character name',{exact:true}).fill('Renamed');
page.once('dialog',dialog=>dialog.dismiss());
await page.locator('#deleteCharacter').click();
assert.equal((await read())[0][1].archivedAt,undefined);
await page.locator('#characterPick').selectOption(a);
page.once('dialog',dialog=>dialog.accept());
await page.locator('#deleteCharacter').click();
assert.equal(await page.locator('#characterPick option').count(),1);
assert.equal(await page.locator('#characterPick').inputValue(),b);
await page.locator('#inventoryTab').click();
await page.locator('#inventoryOwnerView').selectOption('all');
await page.locator('#inventoryOwner').selectOption('character:'+a);
assert.equal(await page.getByLabel('Item name',{exact:true}).inputValue(),'first helmet');
await page.locator('#inventoryOwner').selectOption('character:'+b);
assert.equal(await page.getByLabel('Item name',{exact:true}).inputValue(),'second torch');
await page.locator('#characterTab').click();
await page.locator('#characterArchives summary').click();
await page.getByRole('button',{name:'Restore Same name',exact:true}).click();
assert.equal(await page.locator('#characterPick').inputValue(),a);
await page.locator('#newCharacter').click();
const next=await page.locator('#characterPick').inputValue();
assert.ok(next!==a&&next!==b);
await page.reload();
const [again,unchanged]=await read();
assert.equal(again[2].id,next);
assert.equal(again[1].name,'Renamed');
assert.deepEqual(unchanged,migrated);
assert.deepEqual(errors,[]);
console.log('Browser: actual entry point, duplicate names, positional migration, rename, cancellation, archive, inventory access, restore, reload all passed.');
}finally{if(browser)await browser.close(); if(server)server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
