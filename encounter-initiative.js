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
  const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
  const state=p=>p.cancelledAt?'Cancelled':p.endedAt?'Ended':p.startedAt||p.active?'In progress':'Draft';
  const finished=p=>Boolean(p.endedAt||p.cancelledAt);
  const withinHp=value=>value==null||(Number.isInteger(value)&&value>=0&&value<=99999);
  function formationRoster(payload,formation){
    if(!uuid(formation?.id)||!Array.isArray(formation?.payload?.units))return null;
    const combatants=[...payload.combatants],seen=new Set(combatants.map(c=>c.formationUnitId).filter(Boolean));
    for(const unit of formation.payload.units){
      if(!unit||typeof unit.id!=='string'||seen.has(unit.id)||!['pc','ally','enemy'].includes(unit.side)
        ||typeof unit.name!=='string'||!unit.name.trim()||combatants.length>=60)continue;
      seen.add(unit.id);
      combatants.push({id:root.crypto.randomUUID(),name:unit.name.trim().slice(0,80),initiative:0,
        side:unit.side,formationUnitId:unit.id, ...(uuid(unit.characterId)?{characterId:unit.characterId}:{})});
    }
    return {...payload,formationId:formation.id,combatants};
  }
  const empty=()=>({format:FORMAT,body:'',round:1,active:null,combatants:[]});
  const valid=p=>p?.format===FORMAT&&typeof p.body==='string'&&p.body.length<=20000&&Number.isSafeInteger(p.round)&&p.round>=1
    &&Array.isArray(p.combatants)&&p.combatants.length<=60&&p.combatants.every(x=>x&&typeof x.id==='string'
    &&typeof x.name==='string'&&x.name.length<=80&&Number.isSafeInteger(x.initiative)&&Math.abs(x.initiative)<=999
    &&withinHp(x.hp)&&withinHp(x.maxHp)&&(x.hp==null||x.maxHp==null||x.hp<=x.maxHp)
    &&(x.conditions==null||(typeof x.conditions==='string'&&x.conditions.length<=250)));
  function install({apiUrl,apiKey,getSession,getCampaigns,getSelectedFormation=()=>null,getMission=()=>null,onEncounterEnded=()=>{}}){
    const p=document.getElementById('initiativePanel'), endpoint=apiUrl+'/rest/v1/campaign_records';
    const make=(box,tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;box.append(e);return e;};
    const field=(box,name,tag='input')=>{const e=make(make(box,'label',name),tag);e.setAttribute('aria-label',name);return e;};
    const button=(box,text,fn)=>{const b=make(box,'button',text);b.type='button';b.onclick=fn;return b;};
    let owner=null,campaign=null,rows=[],draft=null,busy=false,dirty=false,hasLoaded=false,autoSelect=true;
    const current=()=>{const c=getCampaigns().find(v=>v.id===campaign),s=getSession();if(!c||!s?.user?.id||!s.access_token)return null;
      return {id:c.id,user:s.user.id,token:s.access_token,dm:c.dm_id===s.user.id};};
    const same=ctx=>{const now=current();return now?.id===ctx.id&&now?.user===ctx.user&&now?.token===ctx.token;};
    function status(t){msg.textContent=t;}
    make(p,'h2','Combat encounter');
    make(p,'p','Create a draft, add combatants or import a saved formation, then start combat. The DM can save changes privately or publish the encounter to the party.');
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
    function notice(){dirty=true;status('Unsaved encounter changes. Save to keep them.');}
    function source(getter,ctx){
      const value=getter(ctx.id);
      return value?.campaign_id===ctx.id&&uuid(value.id)&&!value.archived_at?value:null;
    }
    function render(){
      const ctx=current(),dm=!!ctx?.dm,d=ctx&&(dm||draft?.revealed===true)?draft:null,editable=dm&&!d?.archived_at;
      loadBtn.disabled=!ctx||busy;filter.disabled=!ctx||busy;add.hidden=!dm||filter.value==='archived';add.disabled=busy;
      clear.disabled=!d||busy;
      prev.replaceChildren();const placeholder=make(prev,'option','Select a saved encounter');placeholder.value='';
      for(const r of ctx?rows.filter(r=>dm||r.revealed===true):[]){const o=make(prev,'option',r.title+(r.revealed?'':' · Private draft')+(r.archived_at?' · Archived':' · '+state(r.payload)));o.value=r.id;}
      prev.value=d?.id||'';prev.disabled=!ctx||busy||prev.options.length<2;
      const focused=document.activeElement;
      const focusedAction=editor.contains(focused)&&focused.matches('.encounter-actions button')?focused.textContent:null;
      editor.replaceChildren();editor.hidden=!d;
      if(!d)return;
      if(editable){
        title=field(editor,'Encounter title');title.value=d.title;title.maxLength=120;title.disabled=busy;title.oninput=()=>{d.title=title.value;notice();};
        body=field(editor,'Encounter notes','textarea');body.value=d.payload.body;body.maxLength=20000;body.disabled=busy;body.oninput=()=>{d.payload.body=body.value;notice();};
      }else {make(editor,'h3',d.title);make(editor,'p',d.payload.body).style.whiteSpace='pre-wrap';}
      const active=d.payload.combatants.find(v=>v.id===d.payload.active);
      make(editor,'p','Status: '+state(d.payload)+(d.archived_at?' · Archived':''));
      if(d.payload.missionId)make(editor,'p','Mission: '+(d.payload.missionTitle||'Linked mission'));
      if(d.payload.formationId)make(editor,'p','Formation: '+(d.payload.formationTitle||'Imported formation'));
      if(editable&&!finished(d.payload)){
        const formation=source(getSelectedFormation,ctx),mission=source(getMission,ctx);
        const sources=make(editor,'div');sources.className='encounter-actions';
        button(sources,formation?'Import formation: '+formation.title:'Import selected formation',()=>{
          const next=source(getSelectedFormation,ctx);
          if(!next||!Array.isArray(next.payload?.units)||!next.payload.units.length){status('Save and select a populated formation from this campaign first.');return;}
          if(d.payload.formationId&&d.payload.formationId!==next.id){
            status('This encounter already has an imported formation. Use a new encounter to import a different one.');
            return;
          }
          const nextMission=next.payload.missionId;
          if(nextMission&&d.payload.missionId&&nextMission!==d.payload.missionId){
            status('This formation belongs to a different mission. Use a matching formation.');return;
          }
          const proposed=formationRoster(d.payload,next);
          if(nextMission&&!proposed.missionId){proposed.missionId=nextMission;proposed.missionTitle=mission?.id===nextMission?mission.title:'Linked mission';}
          if(proposed.combatants.length===d.payload.combatants.length){status('No new combatants to import, or the 60-combatant limit has been reached.');return;}
          const added=proposed.combatants.length-d.payload.combatants.length;
          d.payload={...proposed,formationTitle:String(next.title||'Formation').slice(0,120)};notice();render();
          status('Imported '+added+' combatant'+(added===1?'':'s')+'. Set initiative and optional HP, then start combat or save.');
        }).disabled=busy;
        button(sources,mission?'Link mission: '+mission.title:'Link selected mission',()=>{
          const next=source(getMission,ctx);
          if(!next){status('Select a saved mission from this campaign first.');return;}
          const f=source(getSelectedFormation,ctx);
          if(d.payload.formationId&&f?.id===d.payload.formationId&&f.payload.missionId&&f.payload.missionId!==next.id){
            status('The imported formation belongs to a different mission.');return;
          }
          d.payload.missionId=next.id;d.payload.missionTitle=String(next.title||'Mission').slice(0,120);notice();render();
        }).disabled=busy;
        if(d.payload.missionId)button(sources,'Unlink mission',()=>{delete d.payload.missionId;delete d.payload.missionTitle;notice();render();}).disabled=busy;
      }
      make(editor,'p','Round '+d.payload.round+' · '+(active?(finished(d.payload)?'Last active: ':'Active: ')+active.name:'No active turn'));
      list=make(editor,'ol');list.className='encounter-combatants';
      for(const item of rank(d.payload.combatants)){
        const li=make(list,'li');
        if(item.id===d.payload.active)li.classList.add('encounter-active');
        if(!editable||finished(d.payload)){
          make(li,'span',item.name+' · Initiative '+item.initiative+(item.id===d.payload.active&&!finished(d.payload)?' · Acting':''));
          if(item.hp!=null||item.maxHp!=null)make(li,'small','HP: '+(item.hp??'—')+' / '+(item.maxHp??'—'));
          if(item.conditions)make(li,'small','Conditions: '+item.conditions);
          continue;
        }
        if(item.side)make(li,'small',({pc:'PC',ally:'Ally',enemy:'Enemy'})[item.side]||'');
        const name=field(li,'Combatant name');name.value=item.name;name.maxLength=80;name.disabled=busy;name.oninput=()=>{item.name=name.value;notice();};
        const number=(label,key,min,max)=>{
          const e=field(li,label);e.type='number';e.min=String(min);e.max=String(max);e.step='1';e.value=item[key]??'';e.disabled=busy;
          e.onchange=()=>{
            const n=e.valueAsNumber, hp=key!=='initiative';
            if(hp&&e.value===''){delete item[key];notice();return;}
            if(!e.validity.valid||!Number.isSafeInteger(n)||n<min||n>max||key==='hp'&&item.maxHp!=null&&n>item.maxHp||key==='maxHp'&&item.hp!=null&&n<item.hp){
              e.value=item[key]??'';status('Check the value. Current HP must not exceed maximum HP.');return;
            }
            item[key]=n;notice();
          };
          return e;
        };
        number('Initiative','initiative',-999,999);
        number('Current HP','hp',0,99999);
        number('Maximum HP','maxHp',0,99999);
        const conditions=field(li,'Conditions');conditions.value=item.conditions||'';conditions.maxLength=250;conditions.disabled=busy;
        conditions.oninput=()=>{item.conditions=conditions.value;notice();};
        button(li,'Remove combatant',()=>{
          if(!confirm('Remove '+(item.name||'this combatant')+' from the encounter?'))return;
          d.payload.combatants=d.payload.combatants.filter(x=>x.id!==item.id);
          if(d.payload.active===item.id){d.payload.startedAt||=new Date().toISOString();d.payload.active=null;}
          notice();render();
        }).disabled=busy;
      }
      const actions=make(editor,'div');actions.className='encounter-actions';
      if(dm&&d.archived_at){
        button(actions,'Restore encounter',()=>save(null,'restore')).disabled=busy||!d.id;
        button(actions,'Delete archived encounter',removeArchived).disabled=busy||!d.id;
      }
      if(editable){
        if(!finished(d.payload)){
          button(actions,'+ Add combatant',()=>{d.payload.combatants.push({id:root.crypto.randomUUID(),name:'',initiative:0});notice();render();}).disabled=busy||d.payload.combatants.length>=60;
          if(state(d.payload)==='Draft')button(actions,'Start encounter',()=>save(null,'start')).disabled=busy||!d.payload.combatants.length;
          button(actions,'Next turn',()=>{
            d.payload=advance(d.payload);notice();render();
            status('Round '+d.payload.round+'. '+(d.payload.combatants.find(c=>c.id===d.payload.active)?.name||'No combatant')+' is acting. Save encounter to keep the turn.');
          }).disabled=busy||state(d.payload)==='Draft'||!d.payload.combatants.length;
          button(actions,'Reset round',()=>{if(confirm('Reset to round one and clear the active turn?')){d.payload.startedAt||=new Date().toISOString();d.payload.round=1;d.payload.active=null;notice();render();}}).disabled=busy||state(d.payload)==='Draft';
          if(state(d.payload)==='In progress')button(actions,'End encounter',()=>save(null,'end')).disabled=busy||!d.id;
          button(actions,'Cancel encounter',()=>save(null,'cancel')).disabled=busy||!d.id;
        }else if(!d.payload.cancelledAt){
          button(actions,'Resume encounter',()=>{if(confirm('Resume this encounter without resetting initiative or the round?')){d.payload.endedAt=null;d.payload.startedAt||=new Date().toISOString();notice();render();}}).disabled=busy;
        }
        button(actions,state(d.payload)==='In progress'?'End & archive encounter':'Archive encounter',()=>save(null,'archive')).disabled=busy||!d.id;
        button(actions,'Save encounter',()=>save(null)).disabled=busy;
        button(actions,d.revealed?'Withdraw from players':'Publish encounter',()=>save(!d.revealed)).disabled=busy||!d.id;
      }
      if(focusedAction)[...editor.querySelectorAll('.encounter-actions button')].find(b=>!b.disabled&&b.textContent===focusedAction)?.focus({preventScroll:true});
    }
    async function api(ctx,method,query,body){
      const res=await fetch(endpoint+query,{method,headers:{apikey:apiKey,Authorization:'Bearer '+ctx.token,'Content-Type':'application/json',Prefer:'return=representation'},...(body?{body:JSON.stringify(body)}:{})});
      if(!same(ctx))return null;
      if(!res.ok){
        if(method==='DELETE')throw Error('The encounter was not deleted. Archived encounters with linked combat history must be kept.');
        throw Error('Encounter request failed ('+res.status+'). Try reloading saved encounters before retrying.');
      }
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
      if(!ctx?.dm||!d||busy||(d.archived_at&&lifecycle!=='restore')||(lifecycle&&lifecycle!=='start'&&!d.id))return;
      if(!d.title.trim()||!valid(d.payload)||d.payload.combatants.some(c=>!c.name.trim())){status('Enter an encounter title and every combatant name.');return;}
      if(publish!==null&&!confirm(publish?'Publish this encounter and its initiative to the party?':'Withdraw the encounter from the party?'))return;
      const confirmations={archive:'End and archive this encounter? Initiative and linked combat history will be kept.',
        restore:'Restore this encounter to the active list? Its current combat state will be kept.',
        end:'End this encounter and keep its initiative and combat history?',
        cancel:'Cancel this encounter? Its records and linked combat history will be kept.'};
      if(lifecycle==='start'&&(!d.payload.combatants.length||state(d.payload)!=='Draft'))return;
      if(confirmations[lifecycle]&&!confirm(confirmations[lifecycle]))return;
      busy=true;render();
      try{
        const now=new Date().toISOString();
        let payload=d.payload;
        if(lifecycle==='start')payload=advance({...payload,startedAt:now,round:1,active:null});
        if(lifecycle==='end'||(lifecycle==='archive'&&state(payload)==='In progress'))payload={...payload,endedAt:payload.endedAt||now};
        if(lifecycle==='cancel')payload={...payload,cancelledAt:now};
        const update={title:d.title.trim(),payload,revealed:publish??d.revealed,updated_at:now};
        if(lifecycle==='archive'||lifecycle==='restore')update.archived_at=lifecycle==='archive'?now:null;
        const full=d.id?update:{...update,campaign_id:ctx.id,kind:'encounter',revealed:false};
        const data=await api(ctx,d.id?'PATCH':'POST',d.id?query(ctx)+'&id=eq.'+encodeURIComponent(d.id)+'&updated_at=eq.'+encodeURIComponent(d.updated_at):'',full);
        if(data===null)return;
        if(data.length!==1){status('Encounter changed elsewhere. Your draft was kept.');return;}
        const n=data[0],i=rows.findIndex(v=>v.id===n.id);if(i<0)rows.unshift(n);else rows[i]=n;
        dirty=false;
        if((lifecycle==='end'||lifecycle==='archive')&&!d.payload.endedAt&&n.payload.endedAt) {
          try{onEncounterEnded({encounterId:n.id,missionId:n.payload.missionId||null,campaignId:ctx.id,title:n.title});}catch{/* External handoff cannot undo the saved encounter. */}
        }
        if(lifecycle==='archive'||lifecycle==='restore'){
          rows=rows.filter(v=>v.id!==n.id);draft=null;autoSelect=false;
          status(lifecycle==='archive'?(n.payload.endedAt?'Encounter ended and archived. History is unchanged.':'Encounter archived. History is unchanged.'):'Encounter restored to the active list.');
        }else{
          draft=JSON.parse(JSON.stringify(n));
          const outcome={start:'Encounter started.',end:'Encounter ended. History is unchanged.',cancel:'Encounter cancelled. History is unchanged.'}[lifecycle];
          status(outcome||(n.revealed?'Encounter saved and visible to the party.':(state(n.payload)==='Draft'?'Private encounter draft saved.':'Private encounter saved.')));
        }
      }catch(error){if(same(ctx))status(error.message);}
      finally{busy=false;if(same(ctx))render();}
    }
    async function removeArchived(){
      const ctx=current(),d=draft;
      if(!ctx?.dm||!d?.id||!d.archived_at||busy)return;
      if(!confirm('Permanently delete this archived encounter? Encounters linked to combat history cannot be deleted.'))return;
      busy=true;render();
      try{
        const data=await api(ctx,'DELETE',query(ctx)+'&id=eq.'+encodeURIComponent(d.id)+'&updated_at=eq.'+encodeURIComponent(d.updated_at)+'&archived_at=not.is.null&select=id');
        if(data===null)return;
        if(data.length!==1){status('The encounter was not deleted. It may have changed elsewhere or have linked combat history.');return;}
        rows=rows.filter(r=>r.id!==d.id);draft=null;dirty=false;autoSelect=false;status('Archived encounter deleted.');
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
    return {refreshCampaigns,refreshSources:render};
  }
  if(typeof module==='object')module.exports={rank,advance,formationRoster,state};else root.KalezvestaInitiative={install};
})(globalThis);
