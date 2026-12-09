/* Fantasy tabletop command board, with per-unit optimistic writes. */
((root)=>{
  'use strict';
  const statuses=['Ready','Wounded','Fallen','Missing'];
  const selectedColumns='id,campaign_id,assigned_to,label,x,y,status,orders,revision';
  function install({apiUrl,apiKey,getSession,getCampaigns}){
    const el=id=>document.getElementById(id);
    let owner=null,selected=null;
    const boards=new Map(), key='tactical_units';
    const make=(p,tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;p.append(e);return e;};
    const status=s=>{el('tacticalStatus').textContent=s;};
    function board(){
      if(!selected)return null;
      if(!boards.has(selected))boards.set(selected,{rows:[],profiles:[],loaded:false,busy:false,unit:null,draft:null});
      return boards.get(selected);
    }
    function context(){
      const s=getSession(),c=getCampaigns().find(x=>x.id===selected);
      if(!s?.user?.id||!s.access_token||!c)return null;
      return {id:c.id,user:s.user.id,token:s.access_token,dm:c.dm_id===s.user.id,board:board()};
    }
    const same=ctx=>getSession()?.user?.id===ctx.user&&getSession()?.access_token===ctx.token&&selected===ctx.id;
    const canMove=(ctx,row)=>row&&(ctx.dm||row.assigned_to===ctx.user);
    async function request(ctx,table,method,filter='',body){
      const r=await fetch(apiUrl+'/rest/v1/'+table+filter,{method,headers:{apikey:apiKey,Authorization:'Bearer '+ctx.token,'Content-Type':'application/json',Prefer:'return=representation'},...(body?{body:JSON.stringify(body)}:{})});
      if(!same(ctx))return null;
      if(!r.ok)throw Error('Tactical board request failed ('+r.status+').');
      const list=await r.json();if(!Array.isArray(list))throw Error('Unexpected tactical board result.');return list;
    }
    function draw(){
      const ctx=context(),b=ctx?.board;
      el('tacticalLoad').disabled=!ctx||Boolean(b?.busy);
      el('tacticalCreate').hidden=!ctx?.dm;
      el('tacticalAdd').disabled=!ctx?.dm||Boolean(b?.busy);
      const pick=el('tacticalUnit'),grid=el('tacticalGrid'),as=el('tacticalAssign');
      const previousAssignee=as.value;pick.replaceChildren();grid.replaceChildren();as.replaceChildren();el('tacticalEditor').hidden=true;
      const none=make(as,'option','DM control');none.value='';
      if(!b?.loaded)return;
      for(const m of b.profiles){const option=make(as,'option',m.name);option.value=m.id;}
      if([...as.options].some(o=>o.value===previousAssignee))as.value=previousAssignee;
      if(!b.rows.some(r=>r.id===b.unit))b.unit=b.rows[0]?.id??null;
      for(const row of b.rows){
        const option=make(pick,'option',row.label+' · '+row.status);option.value=row.id;
      }
      pick.disabled=!b.rows.length;
      if(b.unit)pick.value=b.unit;
      const row=b.rows.find(r=>r.id===b.unit),draft=b.draft?.id===row?.id?b.draft:null,canEdit=canMove(ctx,row);
      for(let y=0;y<8;y++)for(let x=0;x<8;x++){
        const found=b.rows.filter(r=>r.x===x&&r.y===y);
        const target=make(grid,'button',found.map(r=>r.label).join(', ')||'·');target.type='button';
        target.setAttribute('aria-label','Cell '+(x+1)+', '+(y+1)+(found.length?': '+found.map(r=>r.label).join(', '):''));
        if((draft||row)?.x===x&&(draft||row)?.y===y)target.setAttribute('aria-current','true');
        target.disabled=!canEdit&&found.length===0;
        target.onclick=()=>{
          if(!canEdit&&found.length){if(b.draft&&!confirm('Discard the unsaved unit changes?'))return;b.unit=found[0].id;b.draft=null;draw();return;}
          if(canEdit){
            ensureDraft();b.draft.x=x;b.draft.y=y;status('Draft position changed. Save to move this unit for the party.');draw();
          }
        };
      }
      if(row){
        el('tacticalEditor').hidden=false;
        el('tacticalPosition').textContent='Column '+((draft||row).x+1)+' · Row '+((draft||row).y+1)+(canEdit?' · Tap a cell to move.':' · View only.');
        el('tacticalOrders').value=(draft||row).orders;el('tacticalState').value=(draft||row).status;
        el('tacticalOrders').disabled=!canEdit;el('tacticalState').disabled=!canEdit;
        el('tacticalSave').disabled=!canEdit||!draft||b.busy;
        el('tacticalDiscard').disabled=!draft||b.busy;
      }
    }
    function ensureDraft(){
      const ctx=context(),row=ctx?.board.rows.find(r=>r.id===ctx.board.unit);
      if(!ctx||!canMove(ctx,row))return null;
      if(!ctx.board.draft)ctx.board.draft={...row};
      return ctx.board.draft;
    }
    async function load(quiet=false){
      const ctx=context();if(!ctx||ctx.board.busy)return;
      if(ctx.board.draft){
        if(quiet||!confirm('Discard unsaved orders and position, then reload the current board?'))return;
      }
      const before=JSON.stringify(ctx.board.draft);
      ctx.board.busy=true;el('tacticalLoad').disabled=true;
      try{
        const filter='?campaign_id=eq.'+encodeURIComponent(ctx.id);
        const rows=await request(ctx,key,'GET',filter+'&select='+selectedColumns+'&order=label&limit=180');
        if(rows===null)return;
        if(JSON.stringify(ctx.board.draft)!==before){if(!quiet)status('A new edit was made while loading. Your draft was kept.');return;}
        ctx.board.rows=rows.filter(r=>r.campaign_id===ctx.id&&Number.isInteger(r.x)&&Number.isInteger(r.y)&&typeof r.label==='string');
        ctx.board.loaded=true;ctx.board.draft=null;
        if(ctx.dm&&!quiet){
          const ro=await request(ctx,'campaign_members','GET',filter+'&select=user_id');
          const profiles=await request(ctx,'campaign_profiles','GET',filter+'&select=user_id,display_name');
          if(!same(ctx))return;
          ctx.board.profiles=(ro??[]).filter(r=>r.user_id!==ctx.user).map(r=>({
            id:r.user_id,name:(profiles??[]).find(v=>v.user_id===r.user_id)?.display_name||'Player '+r.user_id.slice(-6)
          }));
        }
        if(!quiet)status('Loaded '+ctx.board.rows.length+(ctx.board.rows.length===1?' unit.':' units.')+' Positions are shared within this campaign.');
      }catch(error){if(same(ctx)&&!quiet)status(error.message);}
      finally{ctx.board.busy=false;if(same(ctx))draw();}
    }
    async function mutate(add){
      const ctx=context();if(!ctx||ctx.board.busy)return;
      let body,q='',method;
      if(add){
        if(!ctx.dm)return;
        const label=el('tacticalName').value.trim();if(!label){status('Enter a unit name.');return;}
        body={campaign_id:ctx.id,label,assigned_to:el('tacticalAssign').value||null};
        method='POST';q='?select='+selectedColumns;
      }else{
        const d=ctx.board.draft;if(!d||!canMove(ctx,d))return;
        method='PATCH';
        q='?campaign_id=eq.'+encodeURIComponent(ctx.id)+'&id=eq.'+encodeURIComponent(d.id)+'&revision=eq.'+d.revision+'&select='+selectedColumns;
        body={x:d.x,y:d.y,status:d.status,orders:d.orders,revision:d.revision+1};
      }
      const before=JSON.stringify(ctx.board.draft);
      ctx.board.busy=true;draw();
      try{
        const data=await request(ctx,key,method,q,body);
        if(data===null||!same(ctx))return;
        if(data.length!==1){status('That unit changed elsewhere. Your draft was kept. Reload to get the latest orders.');return;}
        const row=data[0],i=ctx.board.rows.findIndex(r=>r.id===row.id);
        if(i<0)ctx.board.rows.push(row);else ctx.board.rows[i]=row;
        if(add){
          el('tacticalName').value='';
          if(!ctx.board.draft)ctx.board.unit=row.id;
        }else if(JSON.stringify(ctx.board.draft)===before)ctx.board.draft=null;
        else if(ctx.board.draft?.id===row.id)ctx.board.draft.revision=row.revision;
        ctx.board.loaded=true;status(add?'Unit added to the shared board.':'Unit position and orders saved.');
      }catch(error){if(same(ctx))status(error.message);}
      finally{ctx.board.busy=false;if(same(ctx))draw();}
    }
    function refreshCampaigns(){
      const next=getSession()?.user?.id??null;
      if(next!==owner){owner=next;selected=null;boards.clear();el('tacticalName').value='';el('tacticalOrders').value='';}
      const rows=owner?getCampaigns():[];
      if(!rows.some(c=>c.id===selected))selected=rows[0]?.id??null;
      const pick=el('tacticalCampaign');pick.replaceChildren();pick.disabled=!selected;
      for(const c of rows){const o=make(pick,'option',c.name);o.value=c.id;}
      if(selected)pick.value=selected;
      if(!selected)status(owner?'Join a campaign to use the shared tactical board.':'Sign in to see your campaign tactical board. Local Command stays separate.');
      draw();
    }
    el('tacticalCampaign').onchange=e=>{selected=e.target.value;draw();load();};
    el('tacticalLoad').onclick=()=>load();
    el('tacticalAdd').onclick=()=>mutate(true);
    el('tacticalSave').onclick=()=>mutate(false);
    el('tacticalDiscard').onclick=()=>{const b=board();if(b?.draft&&confirm('Discard these unsaved orders and position?')){b.draft=null;draw();}};
    el('tacticalUnit').onchange=e=>{const b=board();if(b.draft&&!confirm('Discard the unsaved unit changes?')){e.target.value=b.unit;return;}b.unit=e.target.value;b.draft=null;draw();};
    el('tacticalOrders').oninput=e=>{const d=ensureDraft();if(d){d.orders=e.target.value;el('tacticalSave').disabled=board().busy;el('tacticalDiscard').disabled=board().busy;}};
    el('tacticalState').onchange=e=>{const d=ensureDraft();if(d&&statuses.includes(e.target.value)){d.status=e.target.value;draw();}};
    document.getElementById('commandTab').addEventListener('click',()=>{refreshCampaigns();if(selected&&!board().loaded)load();});
    root.setInterval(()=>{if(!document.hidden&&!el('commandPanel').hidden&&board()?.loaded)load(true);},15000);
    refreshCampaigns();return {refreshCampaigns};
  }
  root.KalezvestaTactical={install};
})(globalThis);
