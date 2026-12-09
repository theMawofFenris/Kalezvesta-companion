/* One shared mission workflow. The local journal and backups are independent. */
((root)=>{
  'use strict';
  const closed=new Map([['completed','Completed'],['canceled','Canceled'],['cancelled','Canceled'],['failed','Failed'],['abandoned','Abandoned']]);
  const status=row=>closed.get(String(row?.payload?.status??'').toLowerCase())??'Active';
  const validId=id=>typeof id==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
  function install({apiUrl,apiKey,getSession,getCampaigns,onRewards,onChange}){
    const host=document.getElementById('missionWorkflowPanel');
    if(!host)return {refreshCampaigns(){},getMission(){return null;},setActiveCampaign(){},openMission(){}};
    host.style.overflowWrap='anywhere';
    const add=(parent,tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;parent.append(e);return e;};
    const btn=(parent,text,fn)=>{const b=add(parent,'button',text);b.type='button';b.onclick=fn;return b;};
    const field=(parent,tag,label)=>add(add(parent,'label',label),tag);
    const opt=(parent,value,label)=>{const o=add(parent,'option',label);o.value=value;return o;};
    const actions=parent=>{const e=add(parent,'div');e.className='campaign-record-actions';return e;};
    const here=document.getElementById('missionTab');
    let owner=null,campaign=null,selected=null,draft=null,rows=[],roster=[],loaded=false,busy=false,rosterOK=false,turn=0,limit=50,more=false;
    add(host,'h2','Shared missions');
    add(host,'p','Campaign missions and their party members. The private journal below stays on this device.');
    const select=field(host,'select','Mission campaign');
    const filter=field(host,'select','Shared mission view');
    for(const [value,label] of [['active','Active'],['closed','Completed / canceled'],['archive','Archived'],['all','All shared missions']])opt(filter,value,label);
    const toolbar=actions(host);
    const refresh=btn(toolbar,'Refresh missions',()=>load());
    const create=btn(toolbar,'New shared mission',()=>{
      if(!dm()||!discard())return;
      selected=null;
      draft={row:null,title:'',body:'',members:new Map(),dirty:false,partyDirty:false};
      show();host.querySelector('input[name=missionTitle]')?.focus();
    });
    const notice=add(host,'p');notice.setAttribute('role','status');
    const items=add(host,'div');
    const older=btn(host,'Load older missions',()=>{limit+=50;load();});
    const editor=add(host,'div');
    function me(){return getSession()?.user?.id??null;}
    function available(){return owner!==null&&getCampaigns().some(c=>c.id===campaign);}
    function dm(){return available()&&getCampaigns().some(c=>c.id===campaign&&c.dm_id===owner);}
    function current(){return rows.find(r=>r.id===selected)??null;}
    function getMission(){
      const m=current();
      return m&&m.campaign_id===campaign&&owner===me()&&available()?m:null;
    }
    function discard(){return !draft?.dirty||root.confirm('Discard unsaved changes to this mission?');}
    function reset(){
      turn++;selected=null;draft=null;rows=[];roster=[];loaded=false;busy=false;rosterOK=false;limit=50;more=false;filter.value='active';notice.textContent='';
    }
    function setActiveCampaign(id){
      if(!getCampaigns().some(c=>c.id===id))return false;
      if(id===campaign)return true;
      if(!discard())return false;
      campaign=id;reset();show();
      if(here?.getAttribute('aria-pressed')==='true')void load();
      return true;
    }
    function refreshCampaigns(){
      const uid=me(), choices=uid?getCampaigns():[];
      if(uid!==owner){reset();owner=uid;campaign=null;}
      // Sign-in refresh briefly clears the campaign list. Hide the prior campaign
      // while it is absent, but preserve the current user's unsaved draft.
      if(choices.length&&!choices.some(c=>c.id===campaign)){
        const next=choices[0]?.id??null;
        if(next!==campaign){reset();campaign=next;}
      }
      show();
      if(available()&&!loaded&&!busy&&here?.getAttribute('aria-pressed')==='true')void load();
    }
    function context(){const session=getSession();return {id:campaign,user:owner,token:session?.access_token,turn,canManage:dm()};}
    const unchanged=ctx=>turn===ctx.turn&&campaign===ctx.id&&available()&&me()===ctx.user&&getSession()?.access_token===ctx.token;
    async function request(ctx,resource,method='GET',body){
      const response=await fetch(apiUrl+'/rest/v1/'+resource,{method,headers:{apikey:apiKey,Authorization:'Bearer '+ctx.token,'Content-Type':'application/json',Prefer:'return=representation'},...(body===undefined?{}:{body:JSON.stringify(body)})});
      if(!unchanged(ctx))return null;
      if(!response.ok){
        let message;
        try{message=(await response.json()).message;}catch{}
        throw Error(message||'Campaign mission request failed ('+response.status+').');
      }
      const result=await response.json();
      if(!Array.isArray(result))throw Error('Unexpected response from the campaign.');
      return result;
    }
    const encoded=encodeURIComponent;
    const columns='id,campaign_id,kind,title,payload,revealed,updated_at,archived_at';
    const base=ctx=>'campaign_records?campaign_id=eq.'+encoded(ctx.id)+'&kind=eq.mission';
    const includes=(ctx,r)=>r.campaign_id===ctx.id&&r.kind==='mission'&&typeof r.title==='string'&&(ctx.canManage||r.revealed===true);
    async function load(targetId=null){
      if(!available()||!me()||(busy&&!targetId))return;
      const ctx=context();if(!ctx.token)return;
      ctx.turn=++turn;busy=true;notice.textContent='Loading shared missions…';show();
      const q=base(ctx)+'&select='+columns;
      try{
        let next=[],hasMore=false;
        for(let offset=0;offset<limit;offset+=50){
          const p=await request(ctx,q+'&order=updated_at.desc,id.asc&limit=50&offset='+offset);
          if(!unchanged(ctx)||p===null)return;
          next=next.concat(p.filter(r=>includes(ctx,r)&&!next.some(n=>n.id===r.id)));
          hasMore=p.length===50;
          if(!hasMore)break;
        }
        const wanted=targetId||selected;
        if(wanted&&!next.some(r=>r.id===wanted)){
          const specific=await request(ctx,q+'&id=eq.'+encoded(wanted));
          if(!unchanged(ctx)||specific===null)return;
          next=next.concat(specific.filter(r=>includes(ctx,r)));
        }
        if(ctx.canManage){
          try{
            const p=await request(ctx,'rpc/campaign_reward_roster','POST',{p_campaign:ctx.id});
            if(!unchanged(ctx)||p===null)return;
            roster=p.filter(m=>validId(m?.id)&&typeof m.name==='string');
            rosterOK=true;
          }catch{if(!unchanged(ctx))return;rosterOK=false;}
        }
        rows=next;more=hasMore;loaded=true;
        if(targetId){const match=rows.find(r=>r.id===targetId);if(match)openRow(match,true);else selected=null;}
        else if(selected&&!current()&&!draft?.dirty){selected=null;draft=null;}
        if(!draft?.dirty&&current()&&draft)draft=makeDraft(current());
        notice.textContent=targetId&&!selected?'That mission is no longer available.'
          :ctx.canManage&&!rosterOK?'Missions loaded. Campaign characters could not be loaded. Existing assignments are unchanged.'
          :'Shared missions loaded.';
      }catch(e){if(unchanged(ctx))notice.textContent=e.message;}
      finally{if(turn===ctx.turn){busy=false;show();}}
    }
    const savedMembers=row=>Array.isArray(row?.payload?.party)?row.payload.party.filter(m=>validId(m?.id)&&typeof m.name==='string'):[];
    function makeDraft(row){return {row,title:row.title,body:typeof row.payload?.body==='string'?row.payload.body:'',members:new Map(savedMembers(row).map(m=>[m.id,m.name])),dirty:false,partyDirty:false};}
    function showFilter(row){filter.value=row.archived_at?'archive':status(row)==='Active'?'active':'closed';}
    function openRow(row,jump=false){
      selected=row.id;
      draft=dm()?makeDraft(row):null;
      if(jump)showFilter(row);
      show();
    }
    function openMission(campaignId,id){
      if(!validId(id)||!getCampaigns().some(c=>c.id===campaignId)||!discard())return false;
      if(campaign!==campaignId){campaign=campaignId;reset();}else draft=null;
      const row=rows.find(r=>r.id===id);
      if(row){openRow(row,true);return true;}
      void load(id);return true;
    }
    function notify(row){
      try{onChange?.(row);}catch(e){console.error(e);}
    }
    async function mutate(row,patch,{fund=false,deleteRow=false}={}){
      if(busy||!dm())return;
      const ctx=context();if(!ctx.token)return;
      ctx.turn=++turn;busy=true;show();notice.textContent='Saving mission…';
      try{
        const stamp=new Date().toISOString();
        const received=await (deleteRow?request(ctx,query(ctx,row),'DELETE')
          :row?request(ctx,query(ctx,row),'PATCH',{...patch,updated_at:stamp})
          :request(ctx,'campaign_records?select='+columns,'POST',{...patch,campaign_id:ctx.id,kind:'mission',updated_at:stamp}));
        if(!unchanged(ctx)||received===null)return;
        if(received.length!==1||!includes(ctx,received[0]))throw Error('Another change was saved first. Your edits were kept. Copy them, then deselect and refresh before retrying.');
        const updated=received[0];
        if(deleteRow){rows=rows.filter(x=>x.id!==row.id);selected=null;draft=null;notice.textContent='Archived mission deleted.';}
        else{
          rows=[updated,...rows.filter(x=>x.id!==updated.id)];loaded=true;openRow(updated,true);
          notice.textContent=fund?'Mission completed. Review rewards before awarding them.':'Mission saved.';
        }
        notify(updated);
        if(fund)onRewards?.(updated);
      }catch(e){if(unchanged(ctx))notice.textContent=e.message;}
      finally{if(turn===ctx.turn){busy=false;show();}}
    }
    const query=(ctx,row)=>base(ctx)+'&id=eq.'+encoded(row.id)+'&updated_at=eq.'+encoded(row.updated_at)+'&select='+columns;
    function save(){
      if(!draft||!dm())return;
      let {row,title,body,members}=draft;title=title.trim();
      if(!title){notice.textContent='Enter a mission title.';editor.querySelector('input[name=missionTitle]')?.focus();return;}
      const original=row?.payload??{};
      const payload={...original,body,...(!row?{status:'Active',party:[]}:{})};
      if(rosterOK&&draft.partyDirty){
        const liveNames=new Map(roster.map(m=>[m.id,m.name]));
        if(members.size>20){notice.textContent='Choose up to 20 party members.';return;}
        if([...members].some(([id])=>!liveNames.has(id))){
          notice.textContent='Remove inactive assignments before saving party changes. Existing assignments were kept.';return;
        }
        payload.party=[...members].map(([id])=>({id,name:liveNames.get(id)}));
      }
      return mutate(row,{title,payload,...(!row?{revealed:false}:{})});
    }
    function lifecycle(row,patch,ask,opts){
      if(!dm()||busy||!discard()||!root.confirm(ask))return;
      void mutate(row,patch,opts);
    }
    function show(){
      host.hidden=!owner;
      select.replaceChildren();
      const choices=owner?getCampaigns():[];
      for(const c of choices)opt(select,c.id,c.name);
      if(available())select.value=campaign;
      select.disabled=!available()||busy;filter.disabled=!available()||busy;
      create.hidden=!dm();create.disabled=busy;
      refresh.disabled=!available()||busy;older.hidden=!available()||!more;older.disabled=busy;
      items.replaceChildren();editor.replaceChildren();
      if(!available()){notice.textContent='';add(items,'p','Join a campaign to manage shared missions.');return;}
      const mode=filter.value;
      const shown=rows.filter(r=>mode==='all'||(mode==='archive'?Boolean(r.archived_at):!r.archived_at&&(mode==='closed'?status(r)!=='Active':status(r)==='Active')));
      if(!shown.length&&loaded)add(items,'p','No missions in this view.');
      for(const row of shown){
        const launch=btn(items,row.title+' · '+status(row)+(row.archived_at?' · Archived':!row.revealed?' · Private draft':''),()=>{if(discard())openRow(row);});
        launch.style.display='block';launch.style.width='100%';launch.disabled=busy;
        launch.setAttribute('aria-pressed',String(row.id===selected));
      }
      const row=current();
      if(!row&&!draft)return;
      add(editor,'h3',draft?.row===null?'New private mission':row.title);
      if(row)add(editor,'p',status(row)+(row.archived_at?' · Archived':row.revealed?' · Published to campaign':' · Private draft'));
      if(draft&&dm()&&(!row||(!row.archived_at&&status(row)==='Active'))){
        const title=field(editor,'input','Shared mission title');title.name='missionTitle';title.maxLength=150;title.value=draft.title;
        const body=field(editor,'textarea','Mission briefing and objectives');body.maxLength=20000;body.value=draft.body;
        for(const [el,attr] of [[title,'title'],[body,'body']]){
          el.disabled=busy;el.oninput=()=>{draft[attr]=el.value;draft.dirty=true;};
        }
        const group=add(editor,'fieldset');group.style.minWidth='0';add(group,'legend','Assigned party members');
        group.disabled=busy||!rosterOK;
        if(!rosterOK)add(group,'p','Character roster is unavailable. Refresh missions to try again.');
        else if(!roster.length)add(group,'p','No active cloud characters are shared with this campaign.');
        const options=new Map(roster.map(m=>[m.id,m.name]));
        for(const [id,name] of draft.members)if(!options.has(id))options.set(id,name+' (not currently active)');
        for(const [id,name] of options){
          const label=add(group,'label');label.style.cssText='display:flex;align-items:center;gap:8px;min-height:44px;width:100%;min-width:0';
          const ck=add(label,'input');ck.type='checkbox';ck.style.cssText='width:22px;min-height:22px;flex:none';ck.checked=draft.members.has(id);
          const selectable=roster.some(m=>m.id===id);
          if(!selectable)ck.disabled=true;
          add(label,'span',name);
          ck.onchange=()=>{if(ck.checked)draft.members.set(id,name);else draft.members.delete(id);draft.dirty=true;draft.partyDirty=true;};
          if(!selectable&&rosterOK)btn(group,'Remove '+name,()=>{draft.members.delete(id);draft.dirty=true;draft.partyDirty=true;show();}).disabled=busy;
        }
        btn(actions(editor),row?'Save mission changes':'Create private mission',save).disabled=busy;
      }else if(row){
        const briefing=add(editor,'p',row.payload?.body??'');briefing.style.whiteSpace='pre-wrap';
        const party=savedMembers(row);add(editor,'p',party.length?'Assigned party: '+party.map(x=>x.name).join(', '):'No party members assigned.');
      }
      const tools=actions(editor);
      const button=(label,fn)=>{btn(tools,label,fn).disabled=busy;};
      button(row?'Deselect mission':'Discard draft',()=>{if(!discard())return;selected=null;draft=null;show();});
      if(!row||!dm())return;
      if(row.archived_at){
        button('Restore mission',()=>lifecycle(row,{archived_at:null},'Restore this mission to its previous stage?'));
        button('Delete mission permanently',()=>lifecycle(row,null,'Permanently delete this archived mission? This cannot be undone.',{deleteRow:true}));
        return;
      }
      button('Archive mission',()=>lifecycle(row,{archived_at:new Date().toISOString()},'Archive this mission for the whole campaign? It can be restored later.'));
      if(status(row)==='Active'){
        button(row.revealed?'Withdraw mission':'Publish mission',()=>lifecycle(row,{revealed:!row.revealed},row.revealed?'Remove this mission from the party view?':'Publish this mission to the campaign?'));
        button('Cancel mission',()=>lifecycle(row,{payload:{...row.payload,status:'Canceled'}},'Cancel this mission? The record and assignments will be kept.'));
        const fund=typeof onRewards==='function';
        if(fund)button('Open mission rewards',()=>{if(discard()){draft=makeDraft(row);show();onRewards(row);}});
        button('Complete mission',()=>lifecycle(row,{payload:{...row.payload,status:'Completed'}},'Complete this mission? No rewards are granted automatically.'));
        if(fund)button('Complete & open rewards',()=>lifecycle(row,{payload:{...row.payload,status:'Completed'}},'Complete this mission and open rewards? No rewards are granted automatically.',{fund:true}));
      }else if(status(row)==='Completed'&&typeof onRewards==='function'){
        button('Open mission rewards',()=>onRewards(row));
      }
    }
    select.onchange=()=>{if(!setActiveCampaign(select.value))show();else if(!loaded&&!busy)void load();};
    filter.onchange=()=>{if(!discard()){if(current())showFilter(current());return;}selected=null;draft=null;show();};
    here?.addEventListener('click',()=>{refreshCampaigns();if(campaign&&!busy&&!draft?.dirty)void load();});
    refreshCampaigns();
    return {refreshCampaigns,getMission,setActiveCampaign,openMission};
  }
  root.KalezvestaMissions={install};
})(globalThis);
