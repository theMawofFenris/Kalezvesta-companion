/* Shared campaign party inventory, never backed by private character storage. */
((root)=>{
  'use strict';
  const coinNames=['Platinum','Gold','Electrum','Silver','Copper'];
  const MAX=1e9;
  const fresh=()=>({revision:0,coins:[0,0,0,0,0],items:[]});
  const copy=value=>JSON.parse(JSON.stringify(value));
  const quantity=n=>Number.isSafeInteger(n)&&n>=0&&n<=MAX;
  const validItem=i=>i&&typeof i.id==='string'&&typeof i.name==='string'&&i.name.length<=100&&quantity(i.qty)&&typeof i.notes==='string'&&i.notes.length<=1000;
  const valid=s=>s&&Number.isSafeInteger(s.revision)&&s.revision>=0&&Array.isArray(s.coins)&&s.coins.length===5&&s.coins.every(quantity)&&Array.isArray(s.items)&&s.items.length<=250&&s.items.every(validItem);
  function install({apiUrl,apiKey,getSession,getCampaigns}) {
    const ui=id=>document.getElementById(id);
    let owner=null,campaign=null;const states=new Map();
    const endpoint=apiUrl+'/rest/v1/campaign_party';
    const status=text=>{ui('partyStatus').textContent=text;};
    const current=()=>states.get(campaign);
    const el=(parent,tag,text)=>{
      const e=document.createElement(tag);if(text!==undefined)e.textContent=text;parent.append(e);return e;
    };
    function state(id){
      if(!states.has(id))states.set(id,{draft:null,base:null,busy:false,dirty:false,view:'active',collapsed:false});
      return states.get(id);
    }
    function enabled(s){
      ui('partyLoad').disabled=!campaign||Boolean(s?.busy);
      ui('partySave').disabled=!s?.dirty||Boolean(s.busy);
      ui('partyExport').disabled=!s?.draft;
      const discard=ui('partyDiscard');if(discard)discard.disabled=!s?.dirty||Boolean(s.busy);
    }
    function changed(s){s.dirty=JSON.stringify(s.draft)!==JSON.stringify(s.base);enabled(s);status('Unsaved party changes. Save to share them with the campaign.');}
    function render(){
      const s=current();enabled(s);
      const wrap=ui('partyFields');wrap.replaceChildren();
      if(!s?.draft)return;
      const actions=el(wrap,'div');actions.className='record-actions';
      const toggle=el(actions,'button',s.collapsed?'Show party details':'Clear party view');
      toggle.type='button';toggle.setAttribute('aria-expanded',String(!s.collapsed));
      toggle.onclick=()=>{s.collapsed=!s.collapsed;render();if(s.collapsed)status('Party view cleared. Saved records and any unsaved draft were kept.');};
      const discard=el(actions,'button','Discard party draft');discard.type='button';discard.id='partyDiscard';discard.disabled=!s.dirty||s.busy;
      discard.onclick=()=>{if(!s.dirty||s.busy||!confirm('Discard the unsaved party and treasury changes? The saved copy will stay unchanged.'))return;
        s.draft=copy(s.base);s.dirty=false;render();status('Unsaved party changes discarded.');};
      if(s.collapsed)return;
      const coins=el(wrap,'div');coins.className='party-coin-grid';
      for(const [i,name] of coinNames.entries()){
        const label=el(coins,'label',name),input=el(label,'input');
        input.type='number';input.min='0';input.max=String(MAX);input.step='1';input.value=s.draft.coins[i];
        input.oninput=()=>{if(quantity(input.valueAsNumber)){s.draft.coins[i]=input.valueAsNumber;changed(s);}};
        input.onblur=()=>{input.value=s.draft.coins[i];};
      }
      el(wrap,'h4','Shared items');
      const filter=el(el(wrap,'label','Shared item view'),'select');
      for(const [value,label] of [['active','Active'],['archive','Archived'],['all','All']]){
        const o=el(filter,'option',label);o.value=value;
      }
      filter.value=s.view;
      filter.onchange=()=>{s.view=filter.value;render();};
      const visible=s.draft.items.filter(item=>s.view==='all'||Boolean(item.archivedAt)===(s.view==='archive'));
      if(!visible.length)el(wrap,'p',s.view==='archive'?'No archived items.':'No items in this view.');
      for(const item of visible){
        const card=el(wrap,'div');card.className='party-item';
        if(item.archivedAt){
          el(card,'strong',item.name+' (archived)');
          el(card,'p','Quantity: '+item.qty);
          if(item.notes)el(card,'p',item.notes);
          const restore=el(card,'button','Restore shared item');restore.type='button';
          restore.onclick=()=>{delete item.archivedAt;s.view='active';changed(s);render();};
          continue;
        }
        const name=el(el(card,'label','Item name'),'input');name.maxLength=100;name.value=item.name;
        name.oninput=()=>{item.name=name.value;changed(s);};
        const qty=el(el(card,'label','Quantity'),'input');qty.type='number';qty.min='0';qty.max=String(MAX);qty.step='1';qty.value=item.qty;
        qty.oninput=()=>{if(quantity(qty.valueAsNumber)){item.qty=qty.valueAsNumber;changed(s);}};
        qty.onblur=()=>{qty.value=item.qty;};
        const notes=el(el(card,'label','Notes'),'textarea');notes.maxLength=1000;notes.value=item.notes;
        notes.oninput=()=>{item.notes=notes.value;changed(s);};
        const remove=el(card,'button','Archive shared item');remove.type='button';
        remove.onclick=()=>{
          const saved=s.base.items.some(v=>v.id===item.id);
          if(saved){
            if(!confirm('Archive this item? It can be restored. Save to share the change.'))return;
            item.archivedAt=new Date().toISOString();
          }else{
            if(!confirm('Discard this unsaved item?'))return;
            s.draft.items=s.draft.items.filter(v=>v.id!==item.id);
          }
          changed(s);render();
        };
      }
      const add=el(wrap,'button','+ Add shared item');add.type='button';add.disabled=s.draft.items.length>=250;
      add.onclick=()=>{s.view='active';s.draft.items.push({id:root.crypto.randomUUID(),name:'',qty:1,notes:''});changed(s);render();};
    }
    function context(){
      const session=getSession();if(!session?.user?.id||!session.access_token||!campaign)return null;
      return {owner:session.user.id,token:session.access_token,id:campaign,s:state(campaign)};
    }
    const sameSession=ctx=>getSession()?.user?.id===ctx.owner&&getSession()?.access_token===ctx.token;
    const sameView=ctx=>sameSession(ctx)&&ctx.id===campaign;
    async function fetchState(ctx,method,body){
      const filters='?campaign_id=eq.'+encodeURIComponent(ctx.id);
      const columns='select=revision,coins,items';
      const filter=method==='POST'?'?'+columns:filters+(method==='PATCH'?'&revision=eq.'+body.revision:'')+'&'+columns;
      const data=body?{revision:body.revision+1,coins:body.coins,items:body.items,...(method==='POST'?{campaign_id:ctx.id}:{})}:undefined;
      const res=await fetch(endpoint+filter,{method,headers:{apikey:apiKey,Authorization:'Bearer '+ctx.token,'Content-Type':'application/json',Prefer:'return=representation'},...(data?{body:JSON.stringify(data)}:{})});
      if(!sameSession(ctx))return null;
      if(res.status===409&&method==='POST')return null;
      if(!res.ok)throw Error('Party inventory unavailable ('+res.status+'). Your draft was kept.');
      const rows=await res.json();
      if(!Array.isArray(rows)||rows.length>1||rows[0]&&!valid(rows[0]))throw Error('Unexpected party data. Your draft was kept.');
      return rows[0]??null;
    }
    async function load(promptForDraft=true){
      const ctx=context();if(!ctx||ctx.s.busy)return;
      if(ctx.s.dirty&&(!promptForDraft||!confirm('Replace this unsaved draft with the saved party inventory? Download the draft first if you want to keep it.')))return;
      const before=JSON.stringify(ctx.s.draft);
      ctx.s.busy=true;enabled(ctx.s);status('Loading party inventory…');
      try{
        const result=await fetchState(ctx,'GET');
        if(!sameSession(ctx))return;
        if(JSON.stringify(ctx.s.draft)!==before){if(sameView(ctx))status('A new edit was made while loading. Your draft was kept.');return;}
        ctx.s.draft=result??fresh();ctx.s.base=copy(ctx.s.draft);ctx.s.collapsed=false;ctx.s.dirty=false;
        if(sameView(ctx)){render();status(result?'Party inventory loaded.':'No party inventory yet. Add items or coins and save.');}
      }catch(error){if(sameView(ctx))status(error.message);}
      finally{ctx.s.busy=false;if(sameView(ctx))enabled(ctx.s);}
    }
    async function save(){
      const ctx=context();if(!ctx||ctx.s.busy||!ctx.s.dirty)return;
      const sent=copy(ctx.s.draft);
      if(!valid(sent)||sent.items.some(i=>!i.archivedAt&&!i.name.trim())){status('Give every item a name and use valid quantities.');return;}
      ctx.s.busy=true;enabled(ctx.s);status('Saving party changes…');
      try{
        const next=await fetchState(ctx,sent.revision===0?'POST':'PATCH',sent);
        if(!sameSession(ctx))return;
        if(!next){if(sameView(ctx))status('Someone else saved first. Your draft is still here. Download it before reloading the party copy.');return;}
        ctx.s.base=copy(next);
        if(JSON.stringify(ctx.s.draft)===JSON.stringify(sent)){
          ctx.s.draft=next;ctx.s.dirty=false;
        }else{ctx.s.draft.revision=next.revision;ctx.s.dirty=true;}
        if(sameView(ctx))status(ctx.s.dirty?'Saved earlier changes; newer edits are still unsaved.':'Party inventory and treasury saved.');
      }catch(error){if(sameView(ctx))status(error.message);}
      finally{ctx.s.busy=false;if(sameView(ctx))enabled(ctx.s);}
    }
    function refreshCampaigns() {
      const id=getSession()?.user?.id??null;
      if(id!==owner){owner=id;campaign=null;states.clear();}
      const rows=id?getCampaigns():[];
      if(!rows.some(c=>c.id===campaign))campaign=rows[0]?.id??null;
      const select=ui('partyCampaign');select.replaceChildren();
      for(const c of rows){const o=el(select,'option',c.name);o.value=c.id;}
      if(campaign)select.value=campaign;
      select.disabled=!campaign;
      ui('partyBox').hidden=!id;
      if(!campaign) status('Join a campaign to open its shared inventory and treasury.');
      else if(current()?.draft) status(current().dirty?'Unsaved party changes.':'Party inventory loaded.');
      else status('Load this campaign’s shared inventory.');
      render();
    }
    ui('partyCampaign').onchange=e=>{campaign=e.target.value;render();if(!current()?.draft)load(false);else status(current().dirty?'Unsaved party changes.':'Party inventory loaded.');};
    ui('partyLoad').onclick=()=>load();
    ui('partySave').onclick=save;
    ui('partyExport').onclick=()=>{
      const s=current();if(!s?.draft)return;
      const url=URL.createObjectURL(new Blob([JSON.stringify({campaign_id:campaign,...s.draft},null,2)],{type:'application/json'}));
      const link=document.createElement('a');link.href=url;link.download='kalezvesta-party-inventory.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    };
    return {refreshCampaigns};
  }
  root.KalezvestaCampaignParty={install};
})(globalThis);
