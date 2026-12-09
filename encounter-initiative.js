/* Campaign encounter drafts and initiative. Separate from legacy encounter dispatches. */
((root)=>{
  'use strict';
  const FORMAT='initiative-v026';
  const rank=rows=>[...rows].sort((a,b)=>b.initiative-a.initiative||a.name.localeCompare(b.name)||a.id.localeCompare(b.id));
  function advance(initiative){
    const ordered=rank(initiative.combatants);
    if(!ordered.length)return initiative;
    const i=ordered.findIndex(x=>x.id===initiative.active);
    return {...initiative,active:ordered[(i+1)%ordered.length].id,round:initiative.round+(i===ordered.length-1?1:0)};
  }
  const empty=()=>({format:FORMAT,body:'',round:1,active:null,combatants:[]});
  const valid=p=>p?.format===FORMAT&&typeof p.body==='string'&&p.body.length<=20000&&Number.isSafeInteger(p.round)&&p.round>=1
    &&Array.isArray(p.combatants)&&p.combatants.length<=60&&p.combatants.every(x=>x&&typeof x.id==='string'
    &&typeof x.name==='string'&&x.name.length<=80&&Number.isSafeInteger(x.initiative)&&Math.abs(x.initiative)<=999);
  function install({apiUrl,apiKey,getSession,getCampaigns}){
    const p=document.getElementById('initiativePanel'), endpoint=apiUrl+'/rest/v1/campaign_records';
    const make=(box,tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;box.append(e);return e;};
    const field=(box,name,tag='input')=>{const e=make(make(box,'label',name),tag);e.setAttribute('aria-label',name);return e;};
    const button=(box,text,fn)=>{const b=make(box,'button',text);b.type='button';b.onclick=fn;return b;};
    let owner=null,campaign=null,rows=[],draft=null,busy=false,dirty=false,hasLoaded=false,autoSelect=true;
    const current=()=>{const c=getCampaigns().find(v=>v.id===campaign),s=getSession();if(!c||!s?.user?.id||!s.access_token)return null;
      return {id:c.id,user:s.user.id,token:s.access_token,dm:c.dm_id===s.user.id};};
    const same=ctx=>{const now=current();return now?.id===ctx.id&&now?.user===ctx.user&&now?.token===ctx.token;};
    function status(t){msg.textContent=t;}
    make(p,'h2','Encounter & initiative');
    const cp=field(p,'Encounter campaign','select');
    const loadBtn=button(p,'Load encounters',()=>load());
    const filter=field(p,'Encounter view','select');
    for(const [value,label] of [['active','Active encounters'],['archived','Archived encounters']])make(filter,'option',label).value=value;
    const prev=field(p,'Encounter','select');
    const clear=button(p,'Clear encounter selection',()=>{if(changed())return;draft=null;dirty=false;autoSelect=false;status('Encounter selection cleared. Saved records are unchanged.');render();});
    const add=button(p,'New encounter draft',()=>{if(changed())return;draft={id:null,title:'',revealed:false,payload:empty()};dirty=true;render();});
    const msg=make(p,'p');msg.setAttribute('role','status');
    const editor=make(p,'div');
    let title,body,list;
    function changed(){return dirty&&!confirm('Discard the unsaved encounter changes?');}
    function notice(){dirty=true;status('Unsaved encounter changes. Save to share them.');}
    function render(){
      const ctx=current(),dm=!!ctx?.dm,d=ctx&&(dm||draft?.revealed===true)?draft:null,editable=dm&&!d?.archived_at;
      loadBtn.disabled=!ctx||busy;filter.disabled=!ctx||busy;add.hidden=!dm||filter.value==='archived';add.disabled=busy;
      clear.disabled=!d||busy;
      prev.replaceChildren();const placeholder=make(prev,'option','Select a saved encounter');placeholder.value='';
      for(const r of ctx?rows.filter(r=>dm||r.revealed===true):[]){const o=make(prev,'option',r.title+(r.revealed?'':' · Private draft')+(r.archived_at?' · Archived':r.payload.endedAt?' · Ended':''));o.value=r.id;}
      prev.value=d?.id||'';prev.disabled=!ctx||busy||prev.options.length<2;
      editor.replaceChildren();editor.hidden=!d;
      if(!d)return;
      if(editable){
        title=field(editor,'Encounter title');title.value=d.title;title.maxLength=120;title.disabled=busy;title.oninput=()=>{d.title=title.value;notice();};
        body=field(editor,'Encounter notes','textarea');body.value=d.payload.body;body.maxLength=20000;body.disabled=busy;body.oninput=()=>{d.payload.body=body.value;notice();};
      }else {make(editor,'h3',d.title);make(editor,'p',d.payload.body).style.whiteSpace='pre-wrap';}
      const active=d.payload.combatants.find(v=>v.id===d.payload.active);
      if(d.archived_at||d.payload.endedAt)make(editor,'p',d.archived_at?'Archived encounter · Initiative history preserved':'Ended encounter · Initiative is paused');
      make(editor,'p','Round '+d.payload.round+' · '+(active?(d.payload.endedAt?'Last active: ':'Active: ')+active.name:'No active turn'));
      list=make(editor,'ol');
      for(const item of rank(d.payload.combatants)){
        const li=make(list,'li');
        if(!editable){make(li,'span',item.name+' · '+item.initiative+(item.id===d.payload.active?' · Acting':''));
          continue;}
        const name=field(li,'Combatant name');name.value=item.name;name.maxLength=80;name.disabled=busy;name.oninput=()=>{item.name=name.value;notice();};
        const initiative=field(li,'Initiative');initiative.type='number';initiative.min='-999';initiative.max='999';initiative.step='1';initiative.value=item.initiative;initiative.disabled=busy;
        initiative.onchange=()=>{if(Number.isSafeInteger(initiative.valueAsNumber)&&Math.abs(initiative.valueAsNumber)<=999){item.initiative=initiative.valueAsNumber;notice();render();}else initiative.value=item.initiative;};
        const rm=button(li,'Remove combatant',()=>{
          if(!confirm('Remove this combatant from the draft?'))return;
          d.payload.combatants=d.payload.combatants.filter(x=>x.id!==item.id);
          if(d.payload.active===item.id)d.payload.active=null;
          notice();render();
        });rm.disabled=busy;
      }
      if(dm&&d.archived_at){button(editor,'Restore encounter',()=>save(null,'restore')).disabled=busy||!d.id;}
      if(editable){
        button(editor,'+ Add combatant',()=>{d.payload.combatants.push({id:root.crypto.randomUUID(),name:'',initiative:0});notice();render();}).disabled=busy||d.payload.combatants.length>=60;
        button(editor,'Next turn',()=>{d.payload=advance(d.payload);notice();render();}).disabled=busy||!!d.payload.endedAt||!d.payload.combatants.length;
        button(editor,'Reset round',()=>{if(confirm('Reset to round one and clear the active turn?')){d.payload.round=1;d.payload.active=null;notice();render();}}).disabled=busy||!!d.payload.endedAt;
        if(d.payload.endedAt)button(editor,'Resume encounter',()=>{if(confirm('Resume this encounter without resetting initiative or the round?')){d.payload.endedAt=null;notice();render();}}).disabled=busy;
        button(editor,'End & archive encounter',()=>save(null,'archive')).disabled=busy||!d.id;
        button(editor,'Save encounter',()=>save(null)).disabled=busy;
        button(editor,d.revealed?'Withdraw from players':'Publish encounter',()=>save(!d.revealed)).disabled=busy||!d.id;
      }
    }
    async function api(ctx,method,query,body){
      const res=await fetch(endpoint+query,{method,headers:{apikey:apiKey,Authorization:'Bearer '+ctx.token,'Content-Type':'application/json',Prefer:'return=representation'},...(body?{body:JSON.stringify(body)}:{})});
      if(!same(ctx))return null;
      if(!res.ok)throw Error('Encounter request failed ('+res.status+').');
      const result=await res.json();if(!Array.isArray(result))throw Error('Unexpected encounter response.');return result;
    }
    function query(ctx){
      return '?campaign_id=eq.'+encodeURIComponent(ctx.id)+'&kind=eq.encounter&payload-%3E%3Eformat=eq.'+FORMAT;
    }
    async function load(){
      const ctx=current();if(!ctx||busy||changed())return;
      busy=true;render();status('Loading encounters…');
      try{
        const archived=filter.value==='archived';
        const data=await api(ctx,'GET',query(ctx)+'&archived_at='+(archived?'not.is.null':'is.null')+'&select=id,title,payload,revealed,updated_at,archived_at&order=updated_at.desc&limit=100');
        if(data===null)return;
        rows=data.filter(r=>r.id&&typeof r.title==='string'&&valid(r.payload)&&Boolean(r.archived_at)===archived&&(ctx.dm||r.revealed===true));
        hasLoaded=true;
        const candidate=rows.find(r=>r.id===draft?.id)??(autoSelect?rows[0]:null);
        draft=candidate?JSON.parse(JSON.stringify(candidate)):null;dirty=false;status(rows.length+' encounter'+(rows.length===1?'':'s')+' loaded.');
      }catch(error){if(same(ctx))status(error.message);}
      finally{busy=false;if(same(ctx))render();}
    }
    async function save(publish,lifecycle=null){
      const ctx=current(),d=draft;
      if(!ctx?.dm||!d||busy||(d.archived_at&&lifecycle!=='restore')||(lifecycle&&!d.id))return;
      if(!d.title.trim()||!valid(d.payload)||d.payload.combatants.some(c=>!c.name.trim())){status('Enter an encounter title and every combatant name.');return;}
      if(publish!==null&&!confirm(publish?'Publish this encounter and its initiative to the party?':'Withdraw the encounter from the party?'))return;
      if(lifecycle&&!confirm(lifecycle==='archive'?'End and archive this encounter? Initiative and linked combat history will be kept.':'Restore this encounter to the active list? Its initiative stays paused until resumed.'))return;
      busy=true;render();
      try{
        const now=new Date().toISOString();
        const payload=lifecycle==='archive'?{...d.payload,endedAt:d.payload.endedAt||now}:d.payload;
        const update={title:d.title.trim(),payload,revealed:publish??d.revealed,updated_at:now};
        if(lifecycle)update.archived_at=lifecycle==='archive'?now:null;
        const full=d.id?update:{...update,campaign_id:ctx.id,kind:'encounter',revealed:false};
        const data=await api(ctx,d.id?'PATCH':'POST',d.id?query(ctx)+'&id=eq.'+encodeURIComponent(d.id)+'&updated_at=eq.'+encodeURIComponent(d.updated_at):'',full);
        if(data===null)return;
        if(data.length!==1){status('Encounter changed elsewhere. Your draft was kept.');return;}
        const n=data[0],i=rows.findIndex(v=>v.id===n.id);if(i<0)rows.unshift(n);else rows[i]=n;
        dirty=false;
        if(lifecycle){
          rows=rows.filter(v=>v.id!==n.id);draft=null;autoSelect=false;
          status(lifecycle==='archive'?'Encounter ended and archived. History is unchanged.':'Encounter restored to the active list.');
        }else{
          draft=JSON.parse(JSON.stringify(n));
          status(n.revealed?'Encounter saved and visible to the party.':'Private encounter draft saved.');
        }
      }catch(error){if(same(ctx))status(error.message);}
      finally{busy=false;if(same(ctx))render();}
    }
    cp.onchange=()=>{if(busy||changed()){cp.value=campaign??'';return;}campaign=cp.value;rows=[];draft=null;dirty=false;hasLoaded=false;autoSelect=true;render();load();};
    let currentFilter='active';
    filter.onchange=()=>{if(changed()){filter.value=currentFilter;return;}currentFilter=filter.value;rows=[];draft=null;dirty=false;hasLoaded=false;autoSelect=false;render();load();};
    prev.onchange=()=>{if(changed()){prev.value=draft?.id??'';return;}autoSelect=Boolean(prev.value);draft=rows.find(r=>r.id===prev.value);if(draft)draft=JSON.parse(JSON.stringify(draft));dirty=false;render();};
    function refreshCampaigns(){
      const u=getSession()?.user?.id??null;
      if(owner!==u){owner=u;campaign=null;rows=[];draft=null;dirty=false;busy=false;hasLoaded=false;autoSelect=true;filter.value=currentFilter='active';}
      const choices=u?getCampaigns():[];
      if(choices.length&&!choices.some(x=>x.id===campaign)){campaign=choices[0].id;rows=[];draft=null;dirty=false;hasLoaded=false;autoSelect=true;}
      const available=choices.some(x=>x.id===campaign);
      cp.replaceChildren();for(const c of choices){const o=make(cp,'option',c.name);o.value=c.id;}
      if(available)cp.value=campaign;
      else if(!u){rows=[];draft=null;dirty=false;}
      cp.disabled=!available;
      if(!available)status(u?'Join a campaign to use encounters.':'Sign in to see campaign encounters.');
      else if(!rows.length&&!draft)status('Load saved encounters or start a private DM draft.');
      render();
    }
    document.getElementById('commandTab').addEventListener('click',()=>{refreshCampaigns();if(current()&&!draft&&!hasLoaded)load();});
    refreshCampaigns();
    return {refreshCampaigns};
  }
  if(typeof module==='object')module.exports={rank,advance};else root.KalezvestaInitiative={install};
})(globalThis);
