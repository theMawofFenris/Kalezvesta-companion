/* Shared dispatches and campaign content. Read/dismiss preferences belong only to the signed-in user. */
((root)=>{
  'use strict';
  const types={session:'Session journal',mission:'Mission',atlas:'Location',codex:'Codex entry',encounter:'Encounter note',faction:'Faction',consequence:'Consequence'};
  const tabs={
    dispatch:{title:'Campaign dispatches',kinds:Object.keys(types),draft:'session',nav:'homeTab'},
    journal:{title:'Shared campaign journal',kinds:['session','mission'],draft:'session',nav:'missionTab'},
    atlas:{title:'Shared campaign atlas',kinds:['atlas'],draft:'atlas',nav:'atlasTab'},
    codex:{title:'Shared campaign codex',kinds:['codex'],draft:'codex',nav:'codexTab'}
  };
  const filters=[['active','Active'],['unread','Unread'],['archive','Campaign archive'],['dismissed','Dismissed (only you)'],['completed','Completed / inactive missions'],['all','All campaign entries']];
  const missionStatuses=['Active','Completed','Failed','Abandoned'];
  const fresh=()=>({id:null,kind:null,title:'',body:'',missionStatus:'Active'});
  const completed=r=>r.kind==='mission'&&['completed','failed','abandoned','canceled','cancelled'].includes(String(r.payload?.status??'').toLowerCase());
  const acceptable=(r,v,isDM)=>r&&typeof r.id==='string'&&typeof r.title==='string'&&v.config.kinds.includes(r.kind)&&r.payload?.format!=='initiative-v026'&&(isDM||r.revealed===true);
  function install({apiUrl,apiKey,getSession,getCampaigns,onMission}){
    const endpoint=apiUrl+'/rest/v1/';
    let owner=null;
    const views=[],states=new Map(),prefVersions=new Map();
    const make=(p,tag,s)=>{const e=document.createElement(tag);if(s!==undefined)e.textContent=s;p.append(e);return e;};
    const button=(p,s,fn)=>{const e=make(p,'button',s);e.type='button';e.onclick=fn;return e;};
    const account=()=>getSession()?.user?.id??null;
    const option=(p,value,label)=>{const e=make(p,'option',label);e.value=value;return e;};
    const addLabel=(p,label,tag)=>make(make(p,'label',label),tag);
    function refreshOwner(){
      if(owner===account())return;
      owner=account();states.clear();prefVersions.clear();
      for(const v of views){v.selected=null;v.shown=null;v.stores.clear();v.search.value='';v.filter.value='active';}
    }
    const scope=v=>getCampaigns().find(c=>c.id===v.selected);
    const validSession=ctx=>getSession()?.user?.id===ctx.user&&getSession()?.access_token===ctx.token;
    const active=(v,ctx)=>validSession(ctx)&&v.selected===ctx.campaign;
    function store(v){
      if(!v.selected)return null;
      if(!v.stores.has(v.selected))v.stores.set(v.selected,{rows:[],draft:fresh(),loaded:false,busy:false,cleared:false,more:false,limit:50});
      return v.stores.get(v.selected);
    }
    function prefs(campaign){
      if(!states.has(campaign))states.set(campaign,new Map());
      return states.get(campaign);
    }
    function context(v){
      const s=getSession(),c=scope(v);
      if(!s?.user?.id||!s.access_token||!c)return null;
      return {user:s.user.id,token:s.access_token,campaign:c.id,isDM:c.dm_id===s.user.id,data:store(v)};
    }
    async function request(ctx,method,params,body,table='campaign_records',allowConflict=false){
      const r=await fetch(endpoint+table+params,{method,headers:{apikey:apiKey,Authorization:'Bearer '+ctx.token,'Content-Type':'application/json',Prefer:'return=representation'},...(body?{body:JSON.stringify(body)}:{})});
      if(!validSession(ctx))return null;
      if(allowConflict&&r.status===409)return false;
      if(!r.ok)throw Error((table==='campaign_records'?'Campaign library':'Personal message state')+' unavailable ('+r.status+').');
      const rows=await r.json();
      if(!Array.isArray(rows))throw Error('Unexpected campaign library response.');
      return rows;
    }
    function configure(v){
      refreshOwner();
      const campaigns=account()?getCampaigns():[];
      if(!campaigns.some(c=>c.id===v.selected))v.selected=campaigns[0]?.id??null;
      v.select.replaceChildren();
      for(const c of campaigns)option(v.select,c.id,c.name);
      if(v.selected)v.select.value=v.selected;
      v.select.disabled=!v.selected;
      const d=store(v),ctx=context(v);
      if(v.config===tabs.dispatch)v.host.hidden=!account();
      v.load.disabled=!ctx||Boolean(d?.busy);
      v.clear.disabled=!ctx||!d.loaded||d.cleared||d.busy;
      v.search.disabled=!ctx;v.filter.disabled=!ctx;
      v.more.hidden=!d?.more||Boolean(d?.cleared);
      v.more.disabled=!ctx||Boolean(d?.busy);
      v.draft.hidden=!ctx?.isDM;
      for(const e of [v.title,v.body,v.kind,v.missionStatus,v.save,v.cancel])e.disabled=!ctx?.isDM||Boolean(d?.busy);
      const f=d?.draft??fresh();
      v.title.value=f.title;v.body.value=f.body;v.kind.value=f.kind??v.config.draft;v.missionStatus.value=f.missionStatus;
      if(!v.missionStatus.value)v.missionStatus.value='Active';
      v.missionStatus.parentElement.hidden=v.kind.value!=='mission';
      v.save.textContent=f.id?'Save changes':'Save private draft';
      v.cancel.textContent=f.id?'Deselect entry':'Clear draft';
      v.formTitle.textContent=f.id?'Editing '+(f.title||'entry'):'New private DM draft';
      if(!ctx)v.status.textContent=account()?'Join a campaign to view its shared entries.':'Sign in to load shared campaign entries. Your local records stay separate.';
      else if(v.shown!==v.selected)v.status.textContent=d.loaded?'Campaign entries loaded.':'Load shared entries for '+scope(v).name+'.';
      v.shown=v.selected;
      render(v);
    }
    function render(v){
      const ctx=context(v),d=ctx?.data;
      v.rows.replaceChildren();
      if(!d?.loaded||d.cleared)return;
      const query=v.search.value.trim().toLowerCase(),filter=v.filter.value;
      const personal=prefs(ctx.campaign);
      const match=(r,m)=>{
        if(filter==='dismissed')return !!m.dismissed_at;
        if(m.dismissed_at)return false;
        if(filter==='archive')return !!r.archived_at;
        if(filter==='completed')return !r.archived_at&&completed(r);
        if(filter==='all')return true;
        if(r.archived_at||completed(r))return false;
        return filter!=='unread'||(r.revealed&&!m.read_at);
      };
      for(const row of d.rows){
        const pref=personal.get(row.id)??{};
        if(!match(row,pref))continue;
        const body=typeof row.payload?.body==='string'?row.payload.body:'';
        if(query&&!(row.title+' '+body+' '+types[row.kind]).toLowerCase().includes(query))continue;
        const card=make(v.rows,'article');
        make(card,'h4',row.title);
        make(card,'small',[types[row.kind],row.revealed?'Published':'Private DM draft',row.archived_at?'Campaign archive':null,
          row.kind==='mission'?row.payload?.status:null,row.revealed?(pref.read_at?'Read':'Unread'):null].filter(Boolean).join(' · '));
        const content=make(card,'p',body);content.style.whiteSpace='pre-wrap';
        const controls=make(card,'div');controls.className='campaign-record-actions';
        function control(label,fn){const b=button(controls,label,fn);b.disabled=d.busy;return b;}
        if(row.revealed)control(pref.read_at?'Mark unread':'Mark read',()=>personalAction(v,row,{read_at:pref.read_at?null:new Date().toISOString()}));
        control(pref.dismissed_at?'Restore to my view':'Dismiss for me',()=>personalAction(v,row,{dismissed_at:pref.dismissed_at?null:new Date().toISOString()}));
        if(row.kind==='mission'&&typeof onMission==='function')control('Open shared mission',()=>onMission({...row,campaign_id:ctx.campaign}));
        else if(ctx.isDM){
          control('Edit entry',()=>edit(v,row));
          if(!row.archived_at)control(row.revealed?'Withdraw entry':'Publish entry',()=>change(v,row,{revealed:!row.revealed},
            row.revealed?'Withdraw this entry from party view?':'Publish this entry to all members of this campaign?'));
          control(row.archived_at?'Restore to campaign':'Archive for campaign',()=>change(v,row,{archived_at:row.archived_at?null:new Date().toISOString()},
            row.archived_at?'Restore this entry to campaign views?':'Archive this entry for everyone? It can be restored from the campaign archive.'));
          if(row.archived_at)control('Delete permanently for campaign',()=>change(v,row,null,
            'Permanently delete "'+row.title+'" for this campaign? This cannot be undone.'));
        }
      }
      if(!v.rows.children.length)make(v.rows,'p',query?'No matching entries.':'No entries in this view.');
    }
    async function action(v,actionFn){
      const ctx=context(v);
      if(!ctx||ctx.data.busy)return;
      ctx.data.busy=true;configure(v);
      try{await actionFn(ctx);}
      catch(error){if(active(v,ctx))v.status.textContent=error.message;}
      finally{ctx.data.busy=false;if(active(v,ctx))configure(v);}
    }
    async function fetchRows(v,ctx){
      const list=[],size=50,seen=new Set();
      let more=false;
      for(let offset=0;offset<ctx.data.limit;offset+=size){
        const page=await request(ctx,'GET','?campaign_id=eq.'+encodeURIComponent(ctx.campaign)
          +'&kind=in.('+v.config.kinds.join(',')+')&select=id,kind,title,payload,revealed,updated_at,archived_at&order=updated_at.desc,id.asc&limit='+size+'&offset='+offset);
        if(page===null||!validSession(ctx))return;
        for(const row of page)if(row?.id&&!seen.has(row.id)){seen.add(row.id);list.push(row);}
        more=page.length===size;
        if(!more)break;
      }
      const rows=list.filter(r=>acceptable(r,v,ctx.isDM));
      // Do not display newly loaded messages until dismissal metadata has been read.
      const found=[],readVersions=new Map(rows.map(row=>[row.id,prefVersions.get(row.id)]));
      for(let start=0;start<rows.length;start+=50){
        const ids=rows.slice(start,start+50).map(r=>encodeURIComponent(r.id)).join(',');
        const personal=await request(ctx,'GET','?campaign_id=eq.'+encodeURIComponent(ctx.campaign)+'&user_id=eq.'+encodeURIComponent(ctx.user)
          +'&record_id=in.('+ids+')&select=record_id,read_at,dismissed_at',undefined,'campaign_message_state');
        if(personal===null||!validSession(ctx))return;
        found.push(...personal);
      }
      const map=prefs(ctx.campaign);
      const currentRead=id=>readVersions.has(id)&&readVersions.get(id)===prefVersions.get(id);
      for(const row of rows)if(currentRead(row.id))map.delete(row.id);
      for(const entry of found)if(currentRead(entry.record_id))map.set(entry.record_id,entry);
      ctx.data.rows=rows;ctx.data.loaded=true;ctx.data.more=more;
      if(active(v,ctx))v.status.textContent=rows.length+' campaign '+(rows.length===1?'entry loaded.':'entries loaded.');
    }
    function load(v,more=false){
      return action(v,async ctx=>{
        ctx.data.cleared=false;
        if(more)ctx.data.limit+=50;
        v.status.textContent='Loading campaign entries…';await fetchRows(v,ctx);
      });
    }
    function personalAction(v,row,patch){
      return action(v,async ctx=>{
        const map=prefs(ctx.campaign);
        const filter='?campaign_id=eq.'+encodeURIComponent(ctx.campaign)+'&user_id=eq.'+encodeURIComponent(ctx.user)+'&record_id=eq.'+encodeURIComponent(row.id);
        let result=await request(ctx,'PATCH',filter,patch,'campaign_message_state');
        if(result===null||!validSession(ctx))return;
        if(!result.length){
          result=await request(ctx,'POST','',{campaign_id:ctx.campaign,record_id:row.id,...patch},'campaign_message_state',true);
          if(result===false)result=await request(ctx,'PATCH',filter,patch,'campaign_message_state');
        }
        if(result===null||!validSession(ctx))return;
        if(!result.length)throw Error('Your message state was not confirmed saved.');
        prefVersions.set(row.id,(prefVersions.get(row.id)??0)+1);
        map.set(row.id,result[0]);
        for(const other of views)if(other!==v&&other.selected===ctx.campaign)render(other);
        if(active(v,ctx))v.status.textContent='Saved to your account. The campaign entry is unchanged.';
      });
    }
    const rowQuery=(ctx,row)=>'?campaign_id=eq.'+encodeURIComponent(ctx.campaign)
      +'&id=eq.'+encodeURIComponent(row.id)+'&updated_at=eq.'+encodeURIComponent(row.updated_at);
    function edit(v,row){
      const ctx=context(v);
      if(!ctx?.isDM)return;
      if(ctx.data.draft.id!==row.id&&dirty(ctx.data.draft)&&!confirm('Discard the unsaved changes to the current entry?'))return;
      ctx.data.draft={id:row.id,kind:row.kind,title:row.title,body:row.payload?.body??'',missionStatus:row.payload?.status??'Active',original:row};
      configure(v);v.title.focus();
    }
    const dirty=f=>f.original?f.title!==f.original.title||f.body!==(f.original.payload?.body??'')||
      f.kind!==f.original.kind||(f.kind==='mission'&&f.missionStatus!==(f.original.payload?.status??'Active')):Boolean(f.title||f.body);
    function saveDraft(v){
      return action(v,async ctx=>{
        if(!ctx.isDM)return;
        const f=ctx.data.draft,title=f.title.trim(),body=f.body.trim(),kind=f.kind??v.config.draft;
        if(!title||!body||!v.config.kinds.includes(kind))throw Error('Enter a title and some text.');
        if(f.original?.revealed&&!confirm('Save changes visible to this campaign?'))return;
        const payload={...(f.original?.payload??{}),body};
        if(kind==='mission')payload.status=missionStatuses.includes(f.missionStatus)?f.missionStatus:'Active';
        const editFields={kind,title,payload,updated_at:new Date().toISOString()};
        const rows=f.id?await request(ctx,'PATCH',rowQuery(ctx,f.original),editFields)
          :await request(ctx,'POST','',{campaign_id:ctx.campaign,...editFields,revealed:false});
        if(rows===null||!validSession(ctx))return;
        if(rows.length!==1)throw Error('The entry changed or was not saved. Your draft is preserved.');
        ctx.data.draft=fresh();
        try{await fetchRows(v,ctx);}
        catch{if(active(v,ctx))v.status.textContent='Entry saved. Refresh to update the list.';return;}
        if(active(v,ctx))v.status.textContent=f.id?'Changes saved.':'Private draft saved. Publish it only when the party should see it.';
      });
    }
    function change(v,row,patch,confirmation){
      return action(v,async ctx=>{
        if(!ctx.isDM||typeof row.updated_at!=='string'||!confirm(confirmation))return;
        const result=await request(ctx,patch?'PATCH':'DELETE',rowQuery(ctx,row),patch?{...patch,updated_at:new Date().toISOString()}:undefined);
        if(result===null||!validSession(ctx))return;
        if(result.length!==1)throw Error('The entry changed before this action. Refresh and review it.');
        if(ctx.data.draft.id===row.id&&!dirty(ctx.data.draft))ctx.data.draft=fresh();
        if(!patch)ctx.data.rows=ctx.data.rows.filter(r=>r.id!==row.id);
        else ctx.data.rows=ctx.data.rows.map(r=>r.id===row.id?{...r,...result[0]}:r);
        try{await fetchRows(v,ctx);}
        catch{if(active(v,ctx))v.status.textContent='Change saved. Refresh to update the list.';}
      });
    }
    for(const host of document.querySelectorAll('[data-campaign-library]')){
      const config=tabs[host.dataset.campaignLibrary];
      if(!config)continue;
      const v={host,config,selected:null,stores:new Map()};
      views.push(v);
      make(host,'h3',config.title);
      v.select=addLabel(host,'Shared campaign','select');
      v.load=button(host,config===tabs.dispatch?'Refresh campaign feed':'Load shared entries',()=>load(v));
      v.clear=button(host,'Clear this view',()=>{
        const d=store(v);if(!d)return;d.cleared=true;v.status.textContent='View cleared. Refresh to bring entries back. No records were changed.';configure(v);
      });
      v.filter=addLabel(host,'Campaign entry filter','select');
      for(const [value,label] of filters)if(value!=='completed'||config.kinds.includes('mission'))option(v.filter,value,label);
      v.search=addLabel(host,'Search shared entries','input');v.search.type='search';
      v.status=make(host,'p');v.status.setAttribute('role','status');
      v.draft=make(host,'div');v.draft.hidden=true;
      v.formTitle=make(v.draft,'h4','New private DM draft');
      v.kind=addLabel(v.draft,'Entry type','select');
      for(const k of config.kinds)if(k!=='mission'||typeof onMission!=='function')option(v.kind,k,types[k]);
      v.title=addLabel(v.draft,'Draft title','input');v.title.maxLength=150;
      v.body=addLabel(v.draft,'Draft text','textarea');v.body.maxLength=20000;
      v.missionStatus=addLabel(v.draft,'Shared mission status','select');
      for(const s of missionStatuses)option(v.missionStatus,s,s);
      v.save=button(v.draft,'Save private draft',()=>saveDraft(v));
      v.cancel=button(v.draft,'Clear draft',()=>{
        const d=store(v);if(!d||dirty(d.draft)&&!confirm('Discard unsaved changes to this draft?'))return;d.draft=fresh();configure(v);
      });
      v.rows=make(host,'div');v.rows.className='campaign-library-rows';
      v.more=button(host,'Load older entries',()=>load(v,true));v.more.hidden=true;
      v.search.oninput=()=>render(v);
      v.filter.onchange=()=>{const d=store(v);if(d)d.cleared=false;configure(v);};
      v.title.oninput=()=>{const d=store(v);if(d)d.draft.title=v.title.value;};
      v.body.oninput=()=>{const d=store(v);if(d)d.draft.body=v.body.value;};
      v.kind.onchange=()=>{const d=store(v);if(d)d.draft.kind=v.kind.value;v.missionStatus.parentElement.hidden=v.kind.value!=='mission';};
      v.missionStatus.onchange=()=>{const d=store(v);if(d)d.draft.missionStatus=v.missionStatus.value;};
      v.select.onchange=()=>{v.selected=v.select.value;configure(v);load(v);};
      document.getElementById(config.nav)?.addEventListener('click',()=>{configure(v);if(v.selected&&!store(v).cleared)load(v);});
    }
    const dispatch=views.find(v=>v.config===tabs.dispatch);
    root.setInterval(()=>{
      const d=dispatch&&store(dispatch);
      if(dispatch&&d&&!d.cleared&&!d.busy&&!dirty(d.draft)&&!document.hidden&&!document.getElementById('homePanel').hidden)load(dispatch);
    },30000);
    function refreshCampaigns(){for(const v of views)configure(v);}
    refreshCampaigns();
    function refreshRecords(campaignId){
      for(const v of views){
        if(v.selected!==campaignId)continue;
        const d=store(v);
        if(d?.loaded&&!d.cleared&&!d.busy&&!dirty(d.draft))void load(v);
      }
    }
    return {refreshCampaigns,refreshRecords};
  }
  root.KalezvestaCampaignLibrary={install};
})(globalThis);
