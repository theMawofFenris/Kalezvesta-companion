/* Pre-encounter positioning. No legacy tactical records are read or rewritten. */
((root)=>{
  'use strict';
  const width=5,height=4,format='formation-v030',roles={pc:'Player character',ally:'Allied NPC',enemy:'Enemy'};
  const isUUID=x=>typeof x==='string'&&/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(x);
  const cleanUnit=u=>u&&isUUID(u.id)&&typeof u.name==='string'&&u.name.trim()&&u.name.length<=100&&Object.hasOwn(roles,u.side)&&
    Number.isInteger(u.x)&&u.x>=0&&u.x<width&&Number.isInteger(u.y)&&u.y>=0&&u.y<height&&
    (u.characterId==null||(u.side==='pc'&&isUUID(u.characterId)));
  function validPayload(p){
    if(p?.format!==format||(p.missionId!==null&&!isUUID(p.missionId))||!Array.isArray(p.units)||p.units.length>width*height||!p.units.every(cleanUnit))return false;
    return new Set(p.units.map(u=>u.id)).size===p.units.length&&new Set(p.units.map(u=>u.x+','+u.y)).size===p.units.length&&
      new Set(p.units.flatMap(u=>u.characterId?[u.characterId]:[])).size===p.units.filter(u=>u.characterId).length;
  }
  function install({apiUrl,apiKey,getSession,getCampaigns,getCharacters=()=>[],getMission=()=>null,onChange=()=>{}}){
    const host=document.getElementById('formationPanel');
    if(!host)throw Error('Missing formation panel');
    const ui=document.createElement('section');ui.className='formation-sheet';host.prepend(ui);
    const make=(p,tag,s)=>{const n=document.createElement(tag);if(s!==undefined)n.textContent=s;p.append(n);return n;};
    const btn=(p,s,fn)=>{const n=make(p,'button',s);n.type='button';n.onclick=fn;return n;};
    const labeled=(p,s,t)=>{const n=make(make(p,'label',s),t);n.setAttribute('aria-label',s);return n;};
    const opt=(p,v,s)=>{const n=make(p,'option',s);n.value=v;return n;};
    make(ui,'h2','Party formation');
    make(ui,'p','Set starting positions before the encounter. Select a unit or choose one below, then choose its destination and save the formation.');
    const controls=make(ui,'div');controls.className='formation-controls';
    const campaigns=labeled(controls,'Campaign','select');
    const reload=btn(controls,'Load formations',load);
    const saved=labeled(controls,'Saved formation','select');
    const status=make(ui,'p');status.id='formationStatus';status.setAttribute('role','status');
    const editor=make(ui,'section');
    const metadata=make(editor,'div');metadata.className='formation-controls';
    const title=labeled(metadata,'Formation name','input');title.maxLength=100;
    const visible=labeled(metadata,'Share with party','input');visible.type='checkbox';
    const mission=make(editor,'p');
    const link=btn(editor,'Link selected mission',()=>changeMission(false));
    const unlink=btn(editor,'Unlink mission',()=>changeMission(true));
    const unitForm=make(editor,'div');unitForm.className='formation-controls';
    const source=labeled(unitForm,'Party member','select');
    const side=labeled(unitForm,'Unit type','select');
    for(const [k,v] of Object.entries(roles))opt(side,k,v);
    const name=labeled(unitForm,'Unit name','input');name.maxLength=100;
    const add=btn(unitForm,'Place unit',armAdd);
    const grid=make(ui,'div');grid.className='formation-grid';grid.setAttribute('role','group');grid.setAttribute('aria-label','Formation cells'); 
    const cells=[];
    for(let y=0;y<height;y++)for(let x=0;x<width;x++)cells.push({x,y,button:btn(grid,'',()=>chooseCell(x,y))});
    const selection=make(ui,'div');selection.className='formation-controls';
    const selectUnit=labeled(selection,'Placed unit','select');
    const picked=make(selection,'small');
    const move=btn(selection,'Move selected unit',()=>{placement=placement?'':selected&&'move';draw();if(placement)note('Choose an empty destination cell.');});
    const deselect=btn(selection,'Deselect unit',()=>{selected=null;placement='';draw();note('Selection cleared. No placements changed.');});
    const remove=btn(selection,'Remove selected unit',()=>{if(!isDM()||!selected||!confirm('Remove this unit from the formation draft?'))return;draft.units=draft.units.filter(u=>u.id!==selected);selected=null;placement='';draw();notify();note('Unit removed from draft. Save formation to keep the change.');});
    const actions=make(editor,'div');actions.className='formation-controls';
    const save=btn(actions,'Save formation',saveFormation);
    const reset=btn(actions,'Reset placements',()=>{if(!isDM()||!draft.units.length||!confirm('Clear all unit placements from this draft? The saved formation stays unchanged until you save.'))return;draft.units=[];selected=null;placement='';draw();notify();note('Draft placements reset.');});
    const archive=btn(actions,'Archive formation',()=>rowAction('archive'));
    const archivePanel=make(editor,'details');make(archivePanel,'summary','Archived formations');
    const archiveList=make(archivePanel,'ul');
    let owner,campaign,wasDM=false,rows=[],roster=[],current=null,selected=null,placement='',busy=false,epoch=0;
    const blank=()=>({title:'',revealed:false,missionId:null,units:[]});
    let draft=blank();
    const note=s=>status.textContent=s;
    let pendingNotification=false;
    function notify(){if(!pendingNotification){pendingNotification=true;queueMicrotask(()=>{pendingNotification=false;onChange();});}}
    const inScope=()=>getCampaigns().find(c=>c.id===campaign);
    const isDM=()=>!!owner&&inScope()?.dm_id===owner;
    const missionRow=()=>{const m=getMission(campaign);return isUUID(m?.id)&&(!m.campaign_id||m.campaign_id===campaign)&&!m.archived_at?m:null;};
    const dirty=()=>{
      const r=current?{title:current.title,revealed:current.revealed,missionId:current.payload.missionId,units:current.payload.units}:blank();
      return draft.title!==r.title||draft.revealed!==r.revealed||draft.missionId!==r.missionId||JSON.stringify(draft.units)!==JSON.stringify(r.units);
    };
    function validCharacterList(list){
      return Array.isArray(list)?list.flatMap(c=>{const id=typeof c==='string'?c:c?.id??c?.characterId??c?.character_id,n=typeof c==='string'?'':c?.name??c?.character_name;return isUUID(id)?[{id,name:typeof n==='string'?n.trim().slice(0,100):''}]:[];}):[];
    }
    function party(){
      const candidates=[...validCharacterList(missionRow()?.payload?.party),...validCharacterList(roster),...validCharacterList(getCharacters(campaign))];
      const byId=new Map();
      for(const c of candidates)if(c.name&&!byId.has(c.id))byId.set(c.id,c);
      const ids=new Set(validCharacterList(missionRow()?.payload?.party).map(c=>c.id));
      if(ids.size){const filtered=[...byId.values()].filter(c=>ids.has(c.id));if(filtered.length)return filtered;}
      return [...byId.values()];
    }
    function draw(){
      const dm=isDM(),ready=!!inScope()&&!!owner, row=draft.units.find(u=>u.id===selected);
      const m=missionRow(),previousSource=source.value;
      editor.hidden=!dm;
      campaigns.disabled=!ready||busy;reload.disabled=!ready||busy;saved.disabled=!ready||busy;
      saved.replaceChildren();opt(saved,'',dm?'New formation':'Choose a shared formation');
      for(const r of rows.filter(r=>!r.archived_at&&(dm||r.revealed)))opt(saved,r.id,r.title);
      saved.value=current?.id??'';
      title.value=draft.title;visible.checked=draft.revealed;title.disabled=visible.disabled=busy;
      mission.textContent=draft.missionId?'Linked mission: '+(m?.id===draft.missionId?m.title:'saved mission'):'No mission linked. Standalone formations are allowed.';
      link.hidden=!m||m.id===draft.missionId;link.disabled=busy;unlink.hidden=!draft.missionId;unlink.disabled=busy;
      source.replaceChildren();opt(source,'','Manual name');
      for(const c of party())opt(source,c.id,c.name);
      if([...source.options].some(o=>o.value===previousSource))source.value=previousSource;
      for(const control of [source,side,name])control.disabled=!dm||busy;
      add.disabled=!dm||busy||draft.units.length>=width*height;
      add.textContent=placement==='add'?'Cancel placement':'Place unit';
      selectUnit.replaceChildren();opt(selectUnit,'','Choose a unit');
      for(const u of draft.units)opt(selectUnit,u.id,u.name+' · '+roles[u.side]);
      selectUnit.value=selected??'';selectUnit.disabled=busy||!draft.units.length;
      picked.textContent=row?row.name+' · Column '+(row.x+1)+', row '+(row.y+1):'No unit selected';
      move.hidden=remove.hidden=!dm;move.disabled=remove.disabled=busy||!row;
      move.textContent=placement==='move'?'Cancel move':'Move selected unit';deselect.disabled=busy||(!row&&!placement);
      save.disabled=busy||!draft.title.trim()||!dm;reset.disabled=busy||!draft.units.length;archive.disabled=busy||!current;
      archiveList.replaceChildren();
      const archived=rows.filter(r=>r.archived_at);
      archivePanel.hidden=!archived.length;
      for(const r of archived){
        const li=make(archiveList,'li');make(li,'span',r.title);
        btn(li,'Restore',()=>rowAction('restore',r)).disabled=busy;
        btn(li,'Delete permanently',()=>rowAction('delete',r)).disabled=busy;
      }
      for(const cell of cells){
        const unit=draft.units.find(u=>u.x===cell.x&&u.y===cell.y), coordinates='Column '+(cell.x+1)+', row '+(cell.y+1);
        const b=cell.button;b.dataset.side=unit?.side??'';b.setAttribute('aria-pressed',String(!!unit&&unit.id===selected));
        b.setAttribute('aria-label',coordinates+(unit?': '+unit.name+', '+roles[unit.side]:': empty'));
        b.replaceChildren();make(b,'span',unit?unit.name:(cell.x+1)+','+(cell.y+1));
        b.disabled=busy||(!unit&&(!dm||!placement));
      }
    }
    function changeMission(removeLink){
      if(!isDM()||busy)return;
      draft.missionId=removeLink?null:missionRow()?.id??null;
      draw();notify();
    }
    function show(row){
      current=row;selected=null;placement='';
      draft=row?{title:row.title,revealed:row.revealed,missionId:row.payload.missionId,units:row.payload.units.map(u=>({...u}))}:blank();
      name.value='';side.value='pc';source.value='';draw();notify();
    }
    selectUnit.onchange=()=>{selected=selectUnit.value||null;placement='';draw();};
    title.oninput=()=>{draft.title=title.value;save.disabled=busy||!draft.title.trim()||!isDM();notify();};
    visible.onchange=()=>{draft.revealed=visible.checked;notify();};
    source.onchange=()=>{if(source.value){name.value=party().find(c=>c.id===source.value)?.name??'';side.value='pc';}};
    side.onchange=()=>{if(side.value!=='pc')source.value='';};
    campaigns.onchange=()=>{
      if(dirty()&&!confirm('Discard unsaved formation changes and switch campaigns?')){campaigns.value=campaign;return;}
      campaign=campaigns.value;wasDM=isDM();rows=[];roster=[];show(null);load();
    };
    saved.onchange=()=>{
      if(dirty()&&!confirm('Discard unsaved formation changes?')){saved.value=current?.id??'';return;}
      show(rows.find(r=>r.id===saved.value&&!r.archived_at)??null);note(current?'Formation loaded.':'New formation. Choose where each unit starts.');
    };
    function armAdd(){
      if(!isDM()||busy)return;
      if(placement==='add'){placement='';draw();return;}
      if(!name.value.trim()){note('Enter a unit name or choose a party member first.');name.focus();return;}
      if(source.value&&draft.units.some(u=>u.characterId===source.value)){note('That character is already on the formation.');return;}
      placement='add';selected=null;draw();note('Choose an empty starting cell.');
    }
    function chooseCell(x,y){
      const unit=draft.units.find(u=>u.x===x&&u.y===y);
      if(unit){selected=unit.id;placement='';draw();return;}
      if(!isDM()||busy||!placement)return;
      if(placement==='move')draft.units=draft.units.map(u=>u.id===selected?{...u,x,y}:u);
      else {
        const characterId=side.value==='pc'&&party().some(c=>c.id===source.value)?source.value:null;
        if(!name.value.trim()||(characterId&&draft.units.some(u=>u.characterId===characterId))){note('Enter a unique party member or a unit name first.');return;}
        const u={id:root.crypto.randomUUID(),name:name.value.trim(),side:side.value,x,y,...(characterId?{characterId}:{})};
        draft.units.push(u);selected=u.id;name.value='';source.value='';
      }
      placement='';draw();notify();note('Placement updated. Save formation to keep the change.');
    }
    function freshScope(){
      const account=getSession()?.user?.id??null,campaignsList=account?getCampaigns():[];
      const currentCampaign=campaignsList.find(c=>c.id===campaign);
      const reset=account!==owner||!currentCampaign||wasDM!==(currentCampaign.dm_id===account);
      if(reset){
        campaign=campaignsList[0]?.id??null;
        owner=account;wasDM=campaignsList.find(c=>c.id===campaign)?.dm_id===account;epoch++;busy=false;rows=[];roster=[];show(null);
      }
      campaigns.replaceChildren();
      for(const c of campaignsList)opt(campaigns,c.id,c.name);
      if(campaign)campaigns.value=campaign;
      draw();
      if(!campaign)note(account?'Join a campaign to use party formations.':'Sign in to use party formations.');
      else if(reset)load();
    }
    const filter=()=>'?campaign_id=eq.'+encodeURIComponent(campaign)+'&kind=eq.formation';
    const fields='id,campaign_id,kind,title,payload,revealed,updated_at,archived_at';
    async function request(s,path,method='GET',body){
      const r=await fetch(apiUrl+'/rest/v1/'+path,{method,headers:{apikey:apiKey,Authorization:'Bearer '+s.access_token,'Content-Type':'application/json',Prefer:'return=representation'},...(body?{body:JSON.stringify(body)}:{})});
      if(!r.ok)throw Error('Formation request failed ('+r.status+').');
      return r.json();
    }
    const accept=(r,expected=campaign)=>r?.campaign_id===expected&&r.kind==='formation'&&isUUID(r.id)&&typeof r.title==='string'&&typeof r.revealed==='boolean'&&validPayload(r.payload);
    async function task(fn){
      const s=getSession(),scope=campaign,at=epoch;
      if(!s?.access_token||s.user?.id!==owner||!scope||!inScope()||busy)return;
      const live=()=>at===epoch&&scope===campaign&&s.user.id===getSession()?.user?.id&&s.access_token===getSession()?.access_token;
      busy=true;draw();
      try{await fn(s,live);}catch(e){if(live())note(e.message);}finally{if(at===epoch&&scope===campaign){busy=false;draw();}}
    }
    function load(){
      return task(async(s,live)=>{
        const before=rowId(current),changed=dirty();
        note('Loading campaign formations…');
        const listed=await request(s,'campaign_records'+filter()+'&select='+fields+'&order=updated_at.desc,id.asc');
        if(!live())return;
        if(!Array.isArray(listed))throw Error('Unexpected formation response.');
        rows=listed.filter(r=>accept(r)&&(isDM()||(r.revealed&&!r.archived_at)));
        if(!changed)show(rows.find(r=>r.id===before&&!r.archived_at)??null);
        note(rows.filter(r=>!r.archived_at).length+' active formation(s) loaded.'+(changed?' Unsaved edits kept.':''));
        if(isDM()){
          try{const rosterRows=await request(s,'rpc/campaign_reward_roster','POST',{p_campaign:campaign});if(live())roster=validCharacterList(rosterRows);}
          catch{if(live())note('Formations loaded. Party roster unavailable; manual placement still works.');}
        }
      });
    }
    const rowId=r=>r?.id??null;
    const updateQuery=r=>filter()+'&id=eq.'+encodeURIComponent(r.id)+'&updated_at=eq.'+encodeURIComponent(r.updated_at);
    const requireRow=items=>{if(!Array.isArray(items)||items.length!==1||!accept(items[0]))throw Error('Formation changed elsewhere. Load formations before trying again.');return items[0];};
    const remember=r=>{rows=[r,...rows.filter(old=>old.id!==r.id)];};
    function saveFormation(){
      if(!isDM())return;
      return task(async(s,live)=>{
        const payload={format,missionId:draft.missionId,units:draft.units}, record={title:draft.title.trim(),revealed:draft.revealed,payload};
        if(!record.title||!validPayload(payload))throw Error('Enter a formation name and check unit placements.');
        const result=await request(s,'campaign_records'+(current?updateQuery(current):''),current?'PATCH':'POST',current?record:{campaign_id:campaign,kind:'formation',...record});
        if(!live())return;
        const r=requireRow(result);remember(r);show(r);note('Formation saved'+(r.revealed?' and shared with the party.':'.'));
      });
    }
    function rowAction(action,r=current){
      if(!isDM()||!r||busy)return;
      const prompt={archive:'Archive this formation? You can restore it later.',restore:'Restore this formation to the active list?',delete:'Permanently delete this archived formation? This cannot be undone.'};
      if((action==='archive'&&dirty()&&!confirm('Discard unsaved edits and continue?'))||!confirm(prompt[action]))return;
      return task(async(s,live)=>{
        const result=await request(s,'campaign_records'+updateQuery(r),action==='delete'?'DELETE':'PATCH',
          action==='delete'?undefined:{archived_at:action==='archive'?new Date().toISOString():null});
        if(!live())return;
        const updated=requireRow(result);
        if(action==='delete')rows=rows.filter(old=>old.id!==updated.id);else remember(updated);
        if(current?.id===updated.id)show(null);
        note(action==='archive'?'Formation archived.':action==='restore'?'Formation restored.':'Archived formation deleted.');
      });
    }
    freshScope();
    return {refreshCampaigns:freshScope,getSelectedFormation(campaignId){
      return current&&!current.archived_at&&!dirty()&&(!campaignId||campaignId===campaign)&&inScope()&&(isDM()||current.revealed)&&getSession()?.user?.id===owner?JSON.parse(JSON.stringify(current)):null;
    }};
  }
  root.KalezvestaFormationV030={install};
})(globalThis);
