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
    const field=(box,name,tag='input')=>make(make(box,'label',name),tag);
    const button=(box,text,fn)=>{const b=make(box,'button',text);b.type='button';b.onclick=fn;return b;};
    let owner=null,campaign=null,rows=[],draft=null,busy=false,dirty=false;
    const current=()=>{const c=getCampaigns().find(v=>v.id===campaign),s=getSession();if(!c||!s?.user?.id||!s.access_token)return null;
      return {id:c.id,user:s.user.id,token:s.access_token,dm:c.dm_id===s.user.id};};
    const same=ctx=>{const now=current();return now?.id===ctx.id&&now?.user===ctx.user&&now?.token===ctx.token;};
    function status(t){msg.textContent=t;}
    make(p,'h2','Encounter & initiative');
    const cp=field(p,'Encounter campaign','select');
    const loadBtn=button(p,'Load encounters',()=>load());
    const prev=field(p,'Encounter','select');
    const add=button(p,'New encounter draft',()=>{if(changed())return;draft={id:null,title:'',revealed:false,payload:empty()};dirty=true;render();});
    const msg=make(p,'p');msg.setAttribute('role','status');
    const editor=make(p,'div');
    let title,body,list;
    function changed(){return dirty&&!confirm('Discard the unsaved encounter changes?');}
    function notice(){dirty=true;status('Unsaved encounter changes. Save to share them.');}
    function render(){
      const ctx=current(),d=ctx?draft:null,dm=!!ctx?.dm;
      loadBtn.disabled=!ctx||busy;add.hidden=!dm;add.disabled=busy;
      prev.replaceChildren();const placeholder=make(prev,'option','Select a saved encounter');placeholder.value='';
      for(const r of rows){const o=make(prev,'option',r.title+(r.revealed?'':' · Private draft'));o.value=r.id;}
      prev.value=d?.id||'';prev.disabled=busy||!rows.length;
      editor.replaceChildren();editor.hidden=!d;
      if(!d)return;
      if(dm){
        title=field(editor,'Encounter title');title.value=d.title;title.maxLength=120;title.disabled=busy;title.oninput=()=>{d.title=title.value;notice();};
        body=field(editor,'Encounter notes','textarea');body.value=d.payload.body;body.maxLength=20000;body.disabled=busy;body.oninput=()=>{d.payload.body=body.value;notice();};
      }else {make(editor,'h3',d.title);make(editor,'p',d.payload.body).style.whiteSpace='pre-wrap';}
      const active=d.payload.combatants.find(v=>v.id===d.payload.active);
      make(editor,'p','Round '+d.payload.round+' · '+(active?'Active: '+active.name:'No active turn'));
      list=make(editor,'ol');
      for(const item of rank(d.payload.combatants)){
        const li=make(list,'li');
        if(!dm){make(li,'span',item.name+' · '+item.initiative+(item.id===d.payload.active?' · Acting':''));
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
      if(dm){
        button(editor,'+ Add combatant',()=>{d.payload.combatants.push({id:root.crypto.randomUUID(),name:'',initiative:0});notice();render();}).disabled=busy||d.payload.combatants.length>=60;
        button(editor,'Next turn',()=>{d.payload=advance(d.payload);notice();render();}).disabled=busy||!d.payload.combatants.length;
        button(editor,'Reset round',()=>{if(confirm('Reset to round one and clear the active turn?')){d.payload.round=1;d.payload.active=null;notice();render();}}).disabled=busy;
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
        const data=await api(ctx,'GET',query(ctx)+'&select=id,title,payload,revealed,updated_at&order=updated_at.desc&limit=100');
        if(data===null)return;
        rows=data.filter(r=>r.id&&typeof r.title==='string'&&valid(r.payload)&&(ctx.dm||r.revealed===true));
        const candidate=rows.find(r=>r.id===draft?.id)??rows[0];
        draft=candidate?JSON.parse(JSON.stringify(candidate)):null;dirty=false;status(rows.length+' encounter'+(rows.length===1?'':'s')+' loaded.');
      }catch(error){if(same(ctx))status(error.message);}
      finally{busy=false;if(same(ctx))render();}
    }
    async function save(publish){
      const ctx=current(),d=draft;
      if(!ctx?.dm||!d||busy)return;
      if(!d.title.trim()||!valid(d.payload)||d.payload.combatants.some(c=>!c.name.trim())){status('Enter an encounter title and every combatant name.');return;}
      if(publish!==null&&!confirm(publish?'Publish this encounter and its initiative to the party?':'Withdraw the encounter from the party?'))return;
      busy=true;render();
      try{
        const update={title:d.title.trim(),payload:d.payload,revealed:publish??d.revealed,updated_at:new Date().toISOString()};
        const full=d.id?update:{...update,campaign_id:ctx.id,kind:'encounter',revealed:false};
        const data=await api(ctx,d.id?'PATCH':'POST',d.id?query(ctx)+'&id=eq.'+encodeURIComponent(d.id)+'&updated_at=eq.'+encodeURIComponent(d.updated_at):'',full);
        if(data===null)return;
        if(data.length!==1){status('Encounter changed elsewhere. Your draft was kept.');return;}
        const n=data[0],i=rows.findIndex(v=>v.id===n.id);if(i<0)rows.unshift(n);else rows[i]=n;
        draft=JSON.parse(JSON.stringify(n));dirty=false;
        status(n.revealed?'Encounter saved and visible to the party.':'Private encounter draft saved.');
      }catch(error){if(same(ctx))status(error.message);}
      finally{busy=false;if(same(ctx))render();}
    }
    cp.onchange=()=>{if(busy||changed()){cp.value=campaign??'';return;}campaign=cp.value;rows=[];draft=null;dirty=false;render();load();};
    prev.onchange=()=>{if(changed()){prev.value=draft?.id??'';return;}draft=rows.find(r=>r.id===prev.value);if(draft)draft=JSON.parse(JSON.stringify(draft));dirty=false;render();};
    function refreshCampaigns(){
      const u=getSession()?.user?.id??null;
      if(owner!==u){owner=u;campaign=null;rows=[];draft=null;dirty=false;busy=false;}
      const choices=u?getCampaigns():[];
      if(choices.length&&!choices.some(x=>x.id===campaign)){campaign=choices[0].id;rows=[];draft=null;dirty=false;}
      const available=choices.some(x=>x.id===campaign);
      cp.replaceChildren();for(const c of choices){const o=make(cp,'option',c.name);o.value=c.id;}
      if(available)cp.value=campaign;
      else if(!u){rows=[];draft=null;dirty=false;}
      cp.disabled=!available;
      if(!available)status(u?'Join a campaign to use encounters.':'Sign in to see campaign encounters.');
      else if(!rows.length&&!draft)status('Load saved encounters or start a private DM draft.');
      render();
    }
    document.getElementById('commandTab').addEventListener('click',()=>{refreshCampaigns();if(current()&&!draft&&!rows.length)load();});
    refreshCampaigns();
    return {refreshCampaigns};
  }
  if(typeof module==='object')module.exports={rank,advance};else root.KalezvestaInitiative={install};
})(globalThis);
