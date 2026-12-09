/* Existing campaign_records, surfaced beside the local journal, atlas, and codex. */
((root)=>{
  'use strict';
  const tabs={
    journal:{title:'Shared campaign journal',kinds:['session','mission'],draft:'session',nav:'missionTab'},
    atlas:{title:'Shared campaign atlas',kinds:['atlas'],draft:'atlas',nav:'atlasTab'},
    codex:{title:'Shared campaign codex',kinds:['codex'],draft:'codex',nav:'codexTab'}
  };
  const kindLabel={session:'Session journal',mission:'Mission',atlas:'Location',codex:'Codex entry'};
  function install({apiUrl,apiKey,getSession,getCampaigns}){
    const endpoint=apiUrl+'/rest/v1/campaign_records';
    let owner=null;
    const views=[];
    const make=(p,tag,s)=>{const e=document.createElement(tag);if(s!==undefined)e.textContent=s;p.append(e);return e;};
    const button=(p,s,fn)=>{const e=make(p,'button',s);e.type='button';e.onclick=fn;return e;};
    const account=()=>getSession()?.user?.id??null;
    function refreshOwner(){
      if(owner===account())return;
      owner=account();
      for(const v of views){v.selected=null;v.shown=null;v.stores.clear();}
    }
    const scope=v=>getCampaigns().find(c=>c.id===v.selected);
    const validSession=ctx=>getSession()?.user?.id===ctx.user&&getSession()?.access_token===ctx.token;
    const active=(v,ctx)=>validSession(ctx)&&v.selected===ctx.campaign;
    function store(v){
      if(!v.selected)return null;
      if(!v.stores.has(v.selected))v.stores.set(v.selected,{rows:[],title:'',body:'',loaded:false,busy:false});
      return v.stores.get(v.selected);
    }
    function context(v){
      const s=getSession(),c=scope(v);
      if(!s?.user?.id||!s.access_token||!c)return null;
      return {user:s.user.id,token:s.access_token,campaign:c.id,isDM:c.dm_id===s.user.id,data:store(v)};
    }
    async function request(ctx,method,params,body){
      const r=await fetch(endpoint+params,{method,headers:{apikey:apiKey,Authorization:'Bearer '+ctx.token,'Content-Type':'application/json',Prefer:'return=representation'},...(body?{body:JSON.stringify(body)}:{})});
      if(!validSession(ctx))return null;
      if(!r.ok)throw Error('Campaign library unavailable ('+r.status+').');
      const rows=await r.json();
      if(!Array.isArray(rows))throw Error('Unexpected campaign library response.');
      return rows;
    }
    function configure(v){
      refreshOwner();
      const campaigns=account()?getCampaigns():[];
      if(!campaigns.some(c=>c.id===v.selected))v.selected=campaigns[0]?.id??null;
      v.select.replaceChildren();
      for(const c of campaigns){const opt=make(v.select,'option',c.name);opt.value=c.id;}
      if(v.selected)v.select.value=v.selected;
      v.select.disabled=!v.selected;
      const d=store(v),ctx=context(v);
      v.load.disabled=!ctx||Boolean(d?.busy);
      v.search.disabled=!ctx;
      v.draft.hidden=!ctx?.isDM;
      v.save.disabled=!ctx?.isDM||Boolean(d?.busy);
      if(d){v.title.value=d.title;v.body.value=d.body;}
      else{v.title.value='';v.body.value='';}
      if(!ctx)v.status.textContent=account()?'Join a campaign to view its shared entries.':'Sign in to load shared campaign entries. Your local records stay separate.';
      else if(v.shown!==v.selected)v.status.textContent=d.loaded?d.rows.length+' campaign entries.':'Load shared entries for '+scope(v).name+'.';
      v.shown=v.selected;
      render(v);
    }
    function render(v){
      const ctx=context(v),d=ctx?.data;
      v.rows.replaceChildren();
      if(!d?.loaded)return;
      const query=v.search.value.trim().toLowerCase();
      for(const row of d.rows){
        const body=typeof row.payload?.body==='string'?row.payload.body:'';
        if(query&&!(row.title+' '+body+' '+kindLabel[row.kind]).toLowerCase().includes(query))continue;
        const card=make(v.rows,'article');
        make(card,'h4',row.title);
        make(card,'small',(kindLabel[row.kind]||row.kind)+' · '+(row.revealed?'Published':'Private DM draft'));
        const text=make(card,'p',body);text.style.whiteSpace='pre-wrap';
        if(ctx.isDM){
          const b=button(card,row.revealed?'Withdraw entry':'Publish entry',()=>reveal(v,row));
          b.disabled=d.busy;
        }
      }
      if(!v.rows.children.length)make(v.rows,'p',query?'No matching entries.':'No shared entries yet.');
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
      const rows=await request(ctx,'GET','?campaign_id=eq.'+encodeURIComponent(ctx.campaign)
        +'&kind=in.('+v.config.kinds.join(',')+')&select=id,kind,title,payload,revealed,updated_at&order=updated_at.desc&limit=150');
      if(rows===null||!validSession(ctx))return;
      ctx.data.rows=rows.filter(r=>r&&typeof r.title==='string'&&v.config.kinds.includes(r.kind)&&(ctx.isDM||r.revealed===true));
      ctx.data.loaded=true;
      if(active(v,ctx))v.status.textContent=ctx.data.rows.length+' campaign '+(ctx.data.rows.length===1?'entry.':'entries.');
    }
    function load(v){return action(v,async ctx=>{v.status.textContent='Loading campaign entries…';await fetchRows(v,ctx);});}
    function saveDraft(v){
      return action(v,async ctx=>{
        if(!ctx.isDM)return;
        const title=ctx.data.title.trim(),body=ctx.data.body.trim();
        if(!title||!body)throw Error('Enter a title and some text.');
        const rows=await request(ctx,'POST','',{campaign_id:ctx.campaign,kind:v.config.draft,title,payload:{body},revealed:false});
        if(rows===null||!validSession(ctx))return;
        if(rows.length!==1)throw Error('The draft was not confirmed saved.');
        if(ctx.data.title.trim()===title&&ctx.data.body.trim()===body){ctx.data.title='';ctx.data.body='';}
        await fetchRows(v,ctx);
        if(active(v,ctx))v.status.textContent='Private draft saved. Publish it only when the party should see it.';
      });
    }
    function reveal(v,row){
      return action(v,async ctx=>{
        if(!ctx.isDM||!row.id||typeof row.updated_at!=='string')return;
        if(!confirm(row.revealed?'Withdraw this entry from party view?':'Publish this entry to all members of this campaign?'))return;
        const rows=await request(ctx,'PATCH','?campaign_id=eq.'+encodeURIComponent(ctx.campaign)
          +'&id=eq.'+encodeURIComponent(row.id)+'&updated_at=eq.'+encodeURIComponent(row.updated_at),
          {revealed:!row.revealed,updated_at:new Date().toISOString()});
        if(rows===null||!validSession(ctx))return;
        if(rows.length!==1){await fetchRows(v,ctx);throw Error('The entry changed before this action. Review the refreshed entry.');}
        await fetchRows(v,ctx);
      });
    }
    for(const host of document.querySelectorAll('[data-campaign-library]')){
      const config=tabs[host.dataset.campaignLibrary];
      if(!config)continue;
      const v={config,selected:null,stores:new Map()};
      views.push(v);
      make(host,'h3',config.title);
      const cap=make(host,'label','Shared campaign');
      v.select=make(cap,'select');
      v.load=button(host,'Load shared entries',()=>load(v));
      const sl=make(host,'label','Search shared entries');v.search=make(sl,'input');v.search.type='search';
      v.status=make(host,'p');v.status.setAttribute('role','status');
      v.draft=make(host,'div');v.draft.hidden=true;
      make(v.draft,'h4','New private DM draft');
      v.title=make(make(v.draft,'label','Draft title'),'input');v.title.maxLength=120;
      v.body=make(make(v.draft,'label','Draft text'),'textarea');v.body.maxLength=20000;
      v.save=button(v.draft,'Save private draft',()=>saveDraft(v));
      v.rows=make(host,'div');v.rows.className='campaign-library-rows';
      v.search.oninput=()=>render(v);
      v.title.oninput=()=>{const d=store(v);if(d)d.title=v.title.value;};
      v.body.oninput=()=>{const d=store(v);if(d)d.body=v.body.value;};
      v.select.onchange=()=>{v.selected=v.select.value;configure(v);load(v);};
      document.getElementById(config.nav).addEventListener('click',()=>{configure(v);if(v.selected&&!store(v).loaded)load(v);});
    }
    function refreshCampaigns(){for(const v of views)configure(v);}
    refreshCampaigns();
    return {refreshCampaigns};
  }
  root.KalezvestaCampaignLibrary={install};
})(globalThis);
