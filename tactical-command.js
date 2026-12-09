/* Fantasy tabletop command board, with per-unit optimistic writes. */
((root)=>{
  'use strict';
  const statuses=['Ready','Wounded','Fallen','Missing'];
  const selectedColumns='id,campaign_id,assigned_to,label,x,y,status,orders,revision,archived_at,archive_reason';
  const archiveLabels={removed:'Removed from board',disbanded:'Disbanded',board_reset:'Board cleared'};
  function install({apiUrl,apiKey,getSession,getCampaigns}){
    const el=id=>document.getElementById(id);
    let owner=null,selected=null;
    const boards=new Map(), key='tactical_units';
    const make=(p,tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;p.append(e);return e;};
    const status=s=>{el('tacticalStatus').textContent=s;};
    const grid=el('tacticalGrid'), viewport=grid.parentElement;
    const nav=document.createElement('div');
    nav.className='tactical-navigation'; nav.setAttribute('role','group');nav.setAttribute('aria-label','Board navigation');
    viewport.before(nav);
    const button=(parent,id,label)=>{const b=make(parent,'button',label);b.id=id;b.type='button';return b;};
    const left=button(nav,'tacticalPanLeft','Board left');
    const right=button(nav,'tacticalPanRight','Board right');
    const center=button(nav,'tacticalRecenter','Recenter board');
    const columns=make(nav,'small');columns.className='tactical-visible-columns';
    const selection=document.createElement('div');
    selection.className='tactical-selection'; viewport.after(selection);
    const deselect=button(selection,'tacticalDeselect','Deselect unit');
    const move=button(selection,'tacticalMove','Choose destination');
    move.setAttribute('aria-pressed','false');
    const management=document.createElement('div');management.className='tactical-management';el('tacticalEditor').after(management);
    const remove=button(management,'tacticalRemove','Remove from board');
    const disband=button(management,'tacticalDisband','Disband unit');
    const reset=button(management,'tacticalReset','Clear board');
    const archive=make(management,'details'), summary=make(archive,'summary','Archived units');
    const archivedList=make(archive,'ul');
    const hint=viewport.previousElementSibling?.previousElementSibling;
    if(hint?.classList.contains('mobile-board-hint'))hint.textContent='Swipe the board or use Board left and Board right.';
    let touch=null, suppressClick=false, lastGesture=0;
    viewport.addEventListener('pointerdown',event=>{
      suppressClick=false;
      touch={id:event.pointerId,x:event.clientX,y:event.clientY,scroll:viewport.scrollLeft};
    },{passive:true});
    viewport.addEventListener('pointermove',event=>{
      if(touch?.id===event.pointerId && Math.hypot(event.clientX-touch.x,event.clientY-touch.y)>8){
        suppressClick=true;lastGesture=Date.now();
      }
    },{passive:true});
    viewport.addEventListener('pointercancel',event=>{
      if(touch?.id===event.pointerId){touch=null;suppressClick=true;lastGesture=Date.now();}
    },{passive:true});
    viewport.addEventListener('pointerup',event=>{
      if(touch?.id!==event.pointerId)return;
      if(Math.hypot(event.clientX-touch.x,event.clientY-touch.y)>8 || Math.abs(viewport.scrollLeft-touch.scroll)>3){
        suppressClick=true;lastGesture=Date.now();
      }
      touch=null;
    },{passive:true});
    viewport.addEventListener('click',event=>{
      if(suppressClick && event.detail!==0){event.preventDefault();event.stopImmediatePropagation();}
    },true);
    viewport.addEventListener('scroll',panState,{passive:true});
    root.addEventListener('resize',panState,{passive:true});
    const maxScroll=()=>Math.max(0,viewport.scrollWidth-viewport.clientWidth);
    function panState(){
      const max=maxScroll(), x=Math.max(0,viewport.scrollLeft), width=grid.getBoundingClientRect().width;
      left.disabled=x<=1;right.disabled=x>=max-1;center.disabled=max<=1;
      if(!width||max<=1){columns.textContent='';return;}
      const first=Math.max(1, Math.floor((x+1)/(width/8))+1);
      const last=Math.min(8, Math.ceil((x+viewport.clientWidth-1)/(width/8)));
      columns.textContent='Columns '+first+'–'+last+' of 8';
    }
    function panTo(position){
      viewport.scrollLeft=Math.max(0,Math.min(maxScroll(),position));
      panState();
    }
    left.onclick=()=>panTo(viewport.scrollLeft-viewport.clientWidth*.75);
    right.onclick=()=>panTo(viewport.scrollLeft+viewport.clientWidth*.75);
    center.onclick=()=>{
      const b=board(),r=b?.draft??b?.rows.find(row=>row.id===b.unit);
      panTo(r?((r.x+.5)*grid.getBoundingClientRect().width/8)-viewport.clientWidth/2:maxScroll()/2);
    };
    deselect.onclick=()=>selectUnit(null);
    move.onclick=()=>{
      const ctx=context(),b=ctx?.board;
      if(!b||b.busy||!canMove(ctx,b.rows.find(r=>r.id===b.unit)))return;
      b.moving=!b.moving;
      status(b.moving?'Choose a destination cell. Save tactical orders to commit the move.':'Destination selection canceled.');
      draw();
    };
    remove.onclick=()=>archiveUnit('removed');
    disband.onclick=()=>archiveUnit('disbanded');
    reset.onclick=clearBoard;
    function board(){
      if(!selected)return null;
      if(!boards.has(selected))boards.set(selected,{rows:[],archived:[],profiles:[],loaded:false,busy:false,unit:null,draft:null,moving:false});
      return boards.get(selected);
    }
    function context(){
      const s=getSession(),c=getCampaigns().find(x=>x.id===selected);
      if(!s?.user?.id||!s.access_token||!c)return null;
      return {id:c.id,user:s.user.id,token:s.access_token,dm:c.dm_id===s.user.id,board:board()};
    }
    const same=ctx=>getSession()?.user?.id===ctx.user&&getSession()?.access_token===ctx.token&&selected===ctx.id;
    const canMove=(ctx,row)=>row&&(ctx.dm||row.assigned_to===ctx.user);
    async function request(ctx,table,method,filter='',body,scalar=false){
      const r=await fetch(apiUrl+'/rest/v1/'+table+filter,{method,headers:{apikey:apiKey,Authorization:'Bearer '+ctx.token,'Content-Type':'application/json',Prefer:'return=representation'},...(body?{body:JSON.stringify(body)}:{})});
      if(!same(ctx))return null;
      if(!r.ok)throw Error('Tactical board request failed ('+r.status+').');
      const list=await r.json();if(!(scalar?Number.isInteger(list)&&list>=0:Array.isArray(list)))throw Error('Unexpected tactical board result.');return list;
    }
    function selectUnit(id){
      const b=board();
      if(!b||b.busy)return false;
      if(b.unit===id&&!b.moving)return true;
      if(b.draft&&!confirm('Discard the unsaved unit changes?'))return false;
      b.unit=id;b.draft=null;b.moving=false;
      if(!id)status('No unit selected. No orders were changed.');
      draw();return true;
    }
    function draw(){
      const ctx=context(),b=ctx?.board;
      el('tacticalLoad').disabled=!ctx||Boolean(b?.busy);
      el('tacticalCreate').hidden=!ctx?.dm;
      el('tacticalAdd').disabled=!ctx?.dm||Boolean(b?.busy);
      const pick=el('tacticalUnit'),as=el('tacticalAssign');
      const previousAssignee=as.value;pick.replaceChildren();grid.replaceChildren();as.replaceChildren();el('tacticalEditor').hidden=true;
      const none=make(as,'option','DM control');none.value='';
      make(pick,'option','No unit selected').value='';
      pick.disabled=!b?.loaded||!b.rows.length||b.busy;
      nav.hidden=!b?.loaded; selection.hidden=!b?.loaded; management.hidden=!ctx?.dm||!b?.loaded;
      if(!b?.loaded)return;
      for(const m of b.profiles){const option=make(as,'option',m.name);option.value=m.id;}
      if([...as.options].some(o=>o.value===previousAssignee))as.value=previousAssignee;
      if(!b.rows.some(r=>r.id===b.unit)){b.unit=null;b.draft=null;b.moving=false;}
      for(const row of b.rows){
        const option=make(pick,'option',row.label+' · '+row.status);option.value=row.id;
      }
      pick.value=b.unit??'';
      const row=b.rows.find(r=>r.id===b.unit),draft=b.draft?.id===row?.id?b.draft:null,canEdit=canMove(ctx,row);
      deselect.disabled=!row||b.busy;
      move.disabled=!canEdit||b.busy;move.textContent=b.moving?'Cancel destination':'Choose destination';move.setAttribute('aria-pressed',String(b.moving));
      remove.hidden=disband.hidden=!row;remove.disabled=disband.disabled=b.busy;
      reset.disabled=!b.rows.length||b.busy;
      archive.hidden=!b.archived.length;summary.textContent='Archived units ('+b.archived.length+')';
      archivedList.replaceChildren();
      if(ctx.dm)for(const archived of b.archived){
        const li=make(archivedList,'li',archived.label+' · '+(archiveLabels[archived.archive_reason]??'Archived')+' ');
        const restore=make(li,'button','Restore '+archived.label);restore.type='button';restore.disabled=b.busy;
        restore.onclick=()=>archiveUnit(null,archived);
      }
      for(let y=0;y<8;y++)for(let x=0;x<8;x++){
        const found=b.rows.filter(r=>r.x===x&&r.y===y);
        const target=make(grid,'button',found.map(r=>r.label).join(', ')||'·');target.type='button';
        target.setAttribute('aria-label','Cell '+(x+1)+', '+(y+1)+(found.length?': '+found.map(r=>r.label).join(', '):''));
        if((draft||row)?.x===x&&(draft||row)?.y===y)target.setAttribute('aria-current','true');
        target.disabled=b.busy||(!(canEdit&&b.moving)&&found.length===0);
        target.onclick=event=>{
          if(b.busy)return;
          if(canEdit&&b.moving){
            const next=ensureDraft();if(!next)return;
            next.x=x;next.y=y;b.moving=false;
            status('Draft position changed. Save to move this unit for the party.');draw();
            if(event.detail===0)move.focus({preventScroll:true});
          }else if(found.length){
            selectUnit(found[0].id);
          }
        };
      }
      if(row){
        el('tacticalEditor').hidden=false;
        el('tacticalPosition').textContent='Column '+((draft||row).x+1)+' · Row '+((draft||row).y+1)+(canEdit?(b.moving?' · Choose a destination.':' · Select Choose destination to move.'):' · View only.');
        el('tacticalOrders').value=(draft||row).orders;el('tacticalState').value=(draft||row).status;
        el('tacticalOrders').disabled=!canEdit;el('tacticalState').disabled=!canEdit;
        el('tacticalSave').disabled=!canEdit||!draft||b.busy;
        el('tacticalDiscard').disabled=!draft||b.busy;
      }
      panState();
    }
    function ensureDraft(){
      const ctx=context(),row=ctx?.board.rows.find(r=>r.id===ctx.board.unit);
      if(!ctx||!canMove(ctx,row))return null;
      if(!ctx.board.draft)ctx.board.draft={...row};
      return ctx.board.draft;
    }
    async function load(quiet=false){
      const ctx=context();if(!ctx||ctx.board.busy)return;
      if(quiet&&(touch||ctx.board.moving||Date.now()-lastGesture<1000))return;
      if(ctx.board.draft){
        if(quiet||!confirm('Discard unsaved orders and position, then reload the current board?'))return;
      }
      const before=JSON.stringify(ctx.board.draft);
      ctx.board.busy=true;el('tacticalLoad').disabled=true;
      try{
        const filter='?campaign_id=eq.'+encodeURIComponent(ctx.id);
        const rows=await request(ctx,key,'GET',filter+'&archived_at=is.null&select='+selectedColumns+'&order=label,id');
        if(rows===null)return;
        if(JSON.stringify(ctx.board.draft)!==before){if(!quiet)status('A new edit was made while loading. Your draft was kept.');return;}
        ctx.board.rows=rows.filter(r=>r.campaign_id===ctx.id&&!r.archived_at&&Number.isInteger(r.x)&&Number.isInteger(r.y)&&typeof r.label==='string');
        ctx.board.loaded=true;ctx.board.draft=null;ctx.board.moving=false;
        if(ctx.dm&&(!quiet||archive.open)){
          const archived=await request(ctx,key,'GET',filter+'&archived_at=not.is.null&select='+selectedColumns+'&order=archived_at.desc,id');
          if(!same(ctx)||archived===null)return;
          ctx.board.archived=archived.filter(r=>r.campaign_id===ctx.id&&r.archived_at&&typeof r.label==='string');
        }else if(!ctx.dm)ctx.board.archived=[];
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
        ctx.board.loaded=true;ctx.board.moving=false;status(add?'Unit added to the shared board.':'Unit position and orders saved.');
      }catch(error){if(same(ctx))status(error.message);}
      finally{ctx.board.busy=false;if(same(ctx))draw();}
    }
    async function archiveUnit(reason,archived=null){
      const ctx=context(),b=ctx?.board;
      if(!ctx?.dm||b.busy)return;
      const row=archived??b.rows.find(r=>r.id===b.unit);
      if(!row)return;
      const action=reason==='disbanded'?'Disband':reason==='removed'?'Remove':'Restore';
      const unsaved=b.draft?.id===row.id?' Unsaved edits to this unit will be discarded.':'';
      if(!confirm(action+' '+row.label+'?'+(reason?' Its saved orders and position are kept in the archive.':' It will return to its saved position.')+unsaved))return;
      b.busy=true;draw();
      try{
        const q='?campaign_id=eq.'+encodeURIComponent(ctx.id)+'&id=eq.'+encodeURIComponent(row.id)+'&revision=eq.'+row.revision+'&select='+selectedColumns;
        const data=await request(ctx,key,'PATCH',q,{archived_at:reason?new Date().toISOString():null,archive_reason:reason,revision:row.revision+1});
        if(data===null||!same(ctx))return;
        if(data.length!==1){status('That unit changed elsewhere. Reload the board before trying again.');return;}
        b.rows=b.rows.filter(v=>v.id!==row.id); b.archived=b.archived.filter(v=>v.id!==row.id);
        if(reason){
          b.archived.unshift(data[0]);
          if(b.unit===row.id){b.unit=null;b.draft=null;b.moving=false;}
          status(row.label+' is archived. You can restore it from Archived units.');
        }else{b.rows.push(data[0]);status(row.label+' was restored without changing its saved position or orders.');}
      }catch(error){if(same(ctx))status(error.message);}
      finally{b.busy=false;if(same(ctx))draw();}
    }
    async function clearBoard(){
      const ctx=context(),b=ctx?.board;
      if(!ctx?.dm||b.busy||!b.rows.length)return;
      const warning=b.draft?' Unsaved edits will be discarded.':'';
      if(!confirm('Clear the entire active board? All active units will be archived, not deleted, and may be restored.'+warning))return;
      b.busy=true;draw();
      try{
        const count=await request(ctx,'rpc/clear_tactical_board','POST','',{p_campaign:ctx.id,p_confirmation:'CLEAR BOARD'},true);
        if(count===null||!same(ctx))return;
        b.rows=[];b.unit=null;b.draft=null;b.moving=false;
        try{
          const archived=await request(ctx,key,'GET','?campaign_id=eq.'+encodeURIComponent(ctx.id)+'&archived_at=not.is.null&select='+selectedColumns+'&order=archived_at.desc,id');
          if(archived!==null&&same(ctx))b.archived=archived.filter(r=>r.campaign_id===ctx.id&&r.archived_at);
        }catch{if(same(ctx)){status('Board cleared. Reload to see units in the archive.');return;}}
        if(same(ctx))status('Board cleared. '+count+' '+(count===1?'unit was':'units were')+' archived and can be restored.');
      }catch(error){if(same(ctx))status(error.message);}
      finally{b.busy=false;if(same(ctx))draw();}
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
    el('tacticalCampaign').onchange=e=>{
      const b=board();
      if(b?.busy){e.target.value=selected??'';return;}
      if(b)b.moving=false;
      selected=e.target.value;panTo(0);draw();load();
    };
    el('tacticalLoad').onclick=()=>load();
    el('tacticalAdd').onclick=()=>mutate(true);
    el('tacticalSave').onclick=()=>mutate(false);
    el('tacticalDiscard').onclick=()=>{const b=board();if(b?.draft&&confirm('Discard these unsaved orders and position?')){b.draft=null;b.moving=false;draw();}};
    el('tacticalUnit').onchange=e=>{if(!selectUnit(e.target.value||null))e.target.value=board()?.unit??'';};
    el('tacticalOrders').oninput=e=>{const d=ensureDraft();if(d){d.orders=e.target.value;el('tacticalSave').disabled=board().busy;el('tacticalDiscard').disabled=board().busy;}};
    el('tacticalState').onchange=e=>{const d=ensureDraft();if(d&&statuses.includes(e.target.value)){d.status=e.target.value;draw();}};
    document.getElementById('commandTab').addEventListener('click',()=>{refreshCampaigns();if(selected&&!board().loaded)load();});
    root.setInterval(()=>{if(!document.hidden&&!el('commandPanel').hidden&&board()?.loaded)load(true);},15000);
    refreshCampaigns();return {refreshCampaigns};
  }
  root.KalezvestaTactical={install};
})(globalThis);
