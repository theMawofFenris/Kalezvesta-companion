/* Optimistic account sync. No unqualified overwrite, even after choosing a conflict resolution. */
((root) => {
  'use strict';
  const canonical = value => {
    if (Array.isArray(value)) return '['+value.map(canonical).join(',')+']';
    if (value!==null && typeof value==='object') {
      return '{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+canonical(value[k])).join(',')+'}';
    }
    return JSON.stringify(value);
  };
  const same=(a,b)=>canonical(a)===canonical(b);
  function decide(device,cloud,base) {
    if(!cloud) return base?'missing':device?'create':'idle';
    if(!device) return 'download';
    if(same(device,cloud.payload)) return 'matched';
    if(!base) return 'conflict';
    const dirty=!same(device,base.payload),changed=!same(cloud.payload,base.payload);
    if(!dirty) return 'download';
    return changed?'conflict':'upload';
  }
  const META='kalezvesta-sync-meta-v021', RECOVERY='kalezvesta-sync-recovery-v021:', CHANGED='kalezvesta-local-state-changed';
  const own=(value,key)=>Object.hasOwn(value,key);
  const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
  const validPayload=p=>object(p)&&p.format===1&&Array.isArray(p.character)&&object(p.inventory)
    &&p.character.every(c=>object(c)&&typeof c.id==='string'&&typeof c.name==='string')
    &&Object.values(p.inventory).every(v=>object(v)&&Array.isArray(v.coins)&&Array.isArray(v.items));
  function install({apiUrl,apiKey,getSession}) {
    const d=root.KalezvestaCharacterData,scope=root.KalezvestaAccountStorage;
    const ui=id=>document.getElementById(id);
    let timer=null,busy=false,queued=false,conflict=null,retries=0;
    const endpoint=apiUrl+'/rest/v1/personal_sync';
    function context(){
      const session=getSession();
      if(!scope.isAccount()||!session?.user?.id||!session.access_token)return null;
      const owner=session.user.id;
      return {owner,token:session.access_token,storage:scope.adapterFor(owner)};
    }
    const current=ctx=>{
      const session=getSession();
      return scope.isAccount()&&session?.user?.id===ctx.owner&&session?.access_token===ctx.token;
    };
    function display(text,choices=false) {
      ui('syncStatus').textContent=text;
      ui('syncConflict').hidden=!choices;
      ui('syncUseDevice').hidden=Boolean(conflict?.rewardChange);
    }
    function schedule(delay=650){
      clearTimeout(timer);
      timer=setTimeout(()=>run(),delay);
    }
    function snapshot(storage) {
      const a=d.read(storage,d.characterKey),b=d.read(storage,d.inventoryKey);
      if(a===null&&b===null)return null;
      const payload={format:1,character:a??[],inventory:b??{}};
      const receipts=d.read(storage,META)?.payload?.rewardReceipts;
      if(object(receipts))payload.rewardReceipts=receipts;
      if(!validPayload(payload))throw Error('Local data needs verification before it can be synced.');
      return payload;
    }
    function apply(storage,payload){
      const old=[storage.getItem(d.characterKey),storage.getItem(d.inventoryKey)], keys=[d.characterKey,d.inventoryKey];
      const values=[payload.character,payload.inventory], done=[];
      try{for(let i=0;i<keys.length;i++){storage.setItem(keys[i],JSON.stringify(values[i]));done.push(i);}}
      catch(error){for(const i of done){if(old[i]===null)storage.removeItem(keys[i]);else storage.setItem(keys[i],old[i]);}throw error;}
      root.dispatchEvent(new Event(scope.event));
    }
    function archive(ctx,device,cloud){
      if(!device)return;
      const raw=JSON.stringify({device,cloud:cloud?.payload??null,revision:cloud?.revision??null});
      ctx.storage.setItem(RECOVERY+new Date().toISOString()+':'+root.crypto.randomUUID(),raw);
    }
    function setBase(storage,cloud){
      storage.setItem(META,JSON.stringify({revision:cloud.revision,payload:cloud.payload}));
    }
    async function request(ctx,method,revision,payload){
      const filter='?user_id=eq.'+encodeURIComponent(ctx.owner);
      const select='&select=revision,payload';
      const url=endpoint+(method==='POST'?'?select=revision,payload':filter+(method==='PATCH'?'&revision=eq.'+revision:'')+select);
      const body=method==='POST'?{user_id:ctx.owner,revision:1,payload}:method==='PATCH'?{revision:revision+1,payload}:undefined;
      const res=await fetch(url,{method,headers:{apikey:apiKey,Authorization:'Bearer '+ctx.token,'Content-Type':'application/json',Prefer:'return=representation'},...(body?{body:JSON.stringify(body)}:{})});
      if(!current(ctx))return null;
      if(res.status===409&&method==='POST')return null;
      if(!res.ok)throw Error('Cloud unavailable ('+res.status+'). Local changes are kept.');
      const rows=await res.json();
      if(!Array.isArray(rows)||rows.length>1)throw Error('Unexpected cloud result. Local changes are kept.');
      const row=rows[0]??null;
      if(row&&(!Number.isSafeInteger(row.revision)||row.revision<1||!validPayload(row.payload)))throw Error('Cloud copy could not be read safely.');
      return row;
    }
    async function run(){
      const ctx=context();
      if(!ctx){conflict=null;display('Sign in to sync your characters and inventory.');return;}
      if(busy){queued=true;return;}
      busy=true;
      try{
        const cloud=await request(ctx,'GET');
        if(!current(ctx))return;
        const device=snapshot(ctx.storage),base=d.read(ctx.storage,META);
        const decision=decide(device,cloud,base);
        if(decision==='missing')throw Error('The previous cloud copy is missing. Local changes are kept.');
        if(decision==='conflict'){
          const rewardChange=Boolean(cloud?.payload?.rewardReceipts)
            && !same(cloud.payload.rewardReceipts,base?.payload?.rewardReceipts);
          conflict={owner:ctx.owner,cloud,rewardChange};
          display(rewardChange
            ? 'Rewards arrived while you had local edits. Use the cloud copy to keep the rewards. Your local edits will be saved in a recovery copy you can export.'
            : 'Both copies changed. Choose which copy to use; both originals will be saved on this device.',true);
          return;
        }
        conflict=null;
        if(decision==='idle'){display('Automatic sync is on. Create a character or add inventory to start.');return;}
        if(decision==='matched'){setBase(ctx.storage,cloud);display('Characters and inventory synced.');return;}
        if(decision==='download'){
          apply(ctx.storage,cloud.payload);
          setBase(ctx.storage,cloud);display('Characters and inventory synced.');return;
        }
        const next=await request(ctx,decision==='create'?'POST':'PATCH',cloud?.revision,device);
        if(!current(ctx))return;
        if(!next){
          if(++retries<=2){queued=true;}else{retries=0;display('Cloud is busy. Local changes are kept; sync will retry.');}
          return;
        }
        retries=0;
        setBase(ctx.storage,next);display('Characters and inventory synced.');
        if(!same(snapshot(ctx.storage),device))queued=true;
      }catch(error){
        if(current(ctx))display(error.message||'Cloud sync paused. Local changes are kept.');
      }finally{
        busy=false;
        if(queued){queued=false;schedule(220);}
      }
    }
    async function resolve(useDevice){
      const ctx=context(),candidate=conflict;
      if(!ctx||!candidate||candidate.owner!==ctx.owner||busy||(useDevice&&candidate.rewardChange))return;
      if(!confirm(useDevice?'Use this device’s version? Both copies will be saved on this device first.':'Use the cloud version? Both copies will be saved on this device first.'))return;
      busy=true;
      try{
        const fresh=await request(ctx,'GET');
        if(!current(ctx))return;
        if(!fresh||fresh.revision!==candidate.cloud.revision||!same(fresh.payload,candidate.cloud.payload)){
          queued=true;display('Cloud changed again. Review the new conflict.');return;
        }
        const device=snapshot(ctx.storage);
        archive(ctx,device,fresh);
        if(useDevice&&device){
          const next=await request(ctx,'PATCH',fresh.revision,device);
          if(!current(ctx))return;
          if(!next){queued=true;return;}
          setBase(ctx.storage,next);
          if(!same(snapshot(ctx.storage),device))queued=true;
        }else{
          apply(ctx.storage,fresh.payload);setBase(ctx.storage,fresh);
        }
        conflict=null;display('Conflict resolved. Both original copies were saved on this device.');
      }catch(error){
        if(current(ctx))display(error.message||'Resolution paused. Both versions were kept.',true);
      }finally{busy=false;if(queued){queued=false;schedule(220);}}
    }
    ui('syncUseDevice').onclick=()=>resolve(true);
    ui('syncUseCloud').onclick=()=>resolve(false);
    ui('syncNow').onclick=()=>schedule(0);
    ui('syncExportRecovery').onclick=()=>{
      const ctx=context();if(!ctx)return;
      const prefix='kalezvesta-account-v020:'+ctx.owner.toLowerCase()+':'+RECOVERY;
      const records=[];
      for(let i=0;i<localStorage.length;i++){
        const k=localStorage.key(i);
        if(k?.startsWith(prefix))records.push(JSON.parse(localStorage.getItem(k)));
      }
      if(!records.length){display('No conflict recovery copies on this device.',Boolean(conflict));return;}
      const link=document.createElement('a');
      const url=URL.createObjectURL(new Blob([JSON.stringify(records,null,2)],{type:'application/json'}));
      link.href=url;link.download='kalezvesta-sync-recovery.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    };
    root.addEventListener(CHANGED,()=>schedule());
    root.addEventListener(scope.event,()=>schedule(0));
    root.addEventListener('online',()=>schedule(0));
    root.addEventListener('focus',()=>schedule(0));
    root.document.addEventListener('visibilitychange',()=>{if(!document.hidden)schedule(0);});
    root.setInterval(()=>{if(!document.hidden)schedule(0);},30000);
    schedule(0);
  }
  if(typeof module==='object')module.exports={canonical,same,decide};
  else root.KalezvestaPersonalSync={install,changed:CHANGED};
})(globalThis);
