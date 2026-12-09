/* Campaign rewards: stable character destinations, server-side single payout per mission. */
((root)=>{
  'use strict';
  const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);
  const split=(total,count)=>count?Array.from({length:count},(_,i)=>Math.floor(total/count)+(i<total%count?1:0)):[];
  function loot(text){
    return text.split('\n').map(x=>x.trim()).filter(Boolean).map(line=>{
      const m=/^(\d+)\s*[x×]\s+(.+)$/i.exec(line);
      const name=(m?.[2]??line).trim(),qty=m?Number(m[1]):1;
      if(!name||name.length>100||!Number.isSafeInteger(qty)||qty<1||qty>100000)throw Error('Loot names must fit 100 characters and quantities must be 1 to 100,000.');
      return {name,qty};
    });
  }
  function install({apiUrl,apiKey,getSession,getCampaigns}){
    const panel=document.getElementById('rewardsPanel'), enrollment=document.getElementById('rewardEnrollmentPanel');
    const base=apiUrl+'/rest/v1/';
    const node=(p,t,s)=>{const e=document.createElement(t);if(s!==undefined)e.textContent=s;p.append(e);return e;};
    const button=(p,s,run)=>{const e=node(p,'button',s);e.type='button';e.onclick=run;return e;};
    const field=(p,s,tag='input')=>node(node(p,'label',s),tag);
    const option=(p,v,s)=>{const e=node(p,'option',s);e.value=v;return e;};
    const integer=(p,s)=>{const e=field(p,s);e.type='number';e.min='0';e.max='100000000';e.step='1';e.inputMode='numeric';e.value='0';return e;};
    const value=e=>{
      const n=e.valueAsNumber;
      if(!Number.isSafeInteger(n)||n<0||n>100000000)throw Error('Enter a whole number from 0 to 100,000,000.');
      return n;
    };
    const checkbox=(p,s)=>{const l=node(p,'label'),input=node(l,'input');input.type='checkbox';l.append(document.createTextNode(' '+s));return input;};
    const lootInput=(p,s)=>{const l=field(p,s,'textarea');l.maxLength=2500;l.placeholder='One item per line, e.g. 2 x Iron Ration';return l;};
    const ctx=cid=>{
      const s=getSession(),c=getCampaigns().find(x=>x.id===cid);
      return s?.access_token&&s.user?.id&&c?{cid,user:s.user.id,token:s.access_token,dm:s.user.id===c.dm_id}:null;
    };
    const same=c=>{const n=ctx(c.cid);return n?.token===c.token&&n?.user===c.user;};
    async function api(c,path,body){
      const r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{apikey:apiKey,Authorization:'Bearer '+c.token,
        'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});
      const data=await r.json().catch(()=>null);
      if(!same(c))return undefined;
      if(!r.ok)throw Error(typeof data?.message==='string'?data.message:'Campaign rewards request failed ('+r.status+').');
      return data;
    }
    node(panel,'h2','Mission rewards');
    const msg=node(panel,'p','Open rewards from a mission or end its linked encounter.');msg.setAttribute('role','status');
    const form=node(panel,'div');form.className='kv-reward-form';
    let viewId=0, openCampaign=null, activeMission=null, formDirty=false, busy=false, owner=null, enrollmentRead=0, enrolled=[];
    function render(c,mission){
      form.replaceChildren();
      const roster=Array.isArray(mission.payload?.party)?mission.payload.party.filter(p=>uuid(p?.id)&&typeof p?.name==='string'):[];
      const heading=node(form,'h3',mission.title);
      heading.id='rewardMissionHeading';
      node(form,'p',roster.length?'Only assigned characters receive personal rewards. You can also deposit directly into the party treasury.':'No characters are assigned. This mission can only reward the party treasury.');
      const mode=field(form,'Award mode','select');option(mode,'equal','Split XP and gold equally');option(mode,'individual','Set each character’s awards');
      mode.parentElement.hidden=!roster.length;
      const shared=node(form,'div');
      const totalXp=integer(shared,'Total XP'),totalGold=integer(shared,'Total gold');
      const mark=checkbox(shared,'Milestone: +1 level each');
      if(roster.length)node(shared,'small','Remainders go to the first characters in the saved party order. Loot can be assigned below in either mode.');
      shared.hidden=!roster.length;
      const accounts=node(form,'div'),fields=[];
      for(const ch of roster){
        const details=node(accounts,'details');node(details,'summary',ch.name+' · personal rewards');
        const sub=node(details,'div');sub.hidden=true;
        const xp=integer(sub,'XP for '+ch.name),gold=integer(sub,'Gold for '+ch.name),milestone=checkbox(sub,'Milestone: +1 level for '+ch.name);
        const drops=lootInput(details,'Loot for '+ch.name);fields.push({ch,sub,xp,gold,milestone,drops,details});
      }
      mode.onchange=()=>{shared.hidden=mode.value!=='equal';for(const f of fields){f.sub.hidden=mode.value!=='individual';if(mode.value==='individual')f.details.open=true;}};
      const treasury=node(form,'fieldset');node(treasury,'legend','Party treasury');
      const tGold=integer(treasury,'Treasury gold'),tLoot=lootInput(treasury,'Party loot');
      form.oninput=()=>{formDirty=true;};
      const submit=button(form,'Distribute rewards',async()=>{
        if(busy||!same(c))return;
        try{
          const eq=mode.value==='equal';
          const xp=eq?split(value(totalXp),roster.length):[],gp=eq?split(value(totalGold),roster.length):[];
          const awards=fields.map((f,i)=>({id:f.ch.id,xp:eq?xp[i]:value(f.xp),gold:eq?gp[i]:value(f.gold),
            milestone:Number(eq?mark.checked:f.milestone.checked),loot:loot(f.drops.value)}))
            .filter(a=>a.xp||a.gold||a.milestone||a.loot.length);
          const shared={gold:value(tGold),loot:loot(tLoot.value)};
          if(!awards.length&&!shared.gold&&!shared.loot.length)throw Error('Enter at least one reward.');
          if(!confirm('Distribute this mission’s rewards now? This payout can only happen once.'))return;
          busy=true;submit.disabled=true;msg.textContent='Distributing rewards…';
          const stamp=viewId;
          const receipt=await api(c,'rpc/distribute_campaign_rewards',{p_campaign:c.cid,p_mission:mission.id,p_awards:awards,p_treasury:shared});
          if(stamp!==viewId||!same(c))return;
          if(receipt?.mission_id!==mission.id)throw Error('Payout could not be confirmed. Refresh mission rewards before retrying.');
          formDirty=false;form.replaceChildren();
          msg.textContent='Rewards distributed for '+mission.title+'. Personal awards appear in character sheets and inventory after sync.';
          document.getElementById('syncNow')?.click();
        }catch(e){if(same(c))msg.textContent=e.message;}
        finally{busy=false;if(submit.isConnected)submit.disabled=false;}
      });
    }
    async function open(campaignId,missionId,{scroll=true}={}){
      const c=ctx(campaignId);
      if(!c?.dm||!uuid(missionId)||busy)return;
      if(formDirty&&activeMission!==missionId&&!confirm('Discard unsaved reward amounts?'))return;
      if(formDirty&&openCampaign===campaignId&&activeMission===missionId){if(scroll)panel.scrollIntoView({block:'start'});return;}
      const stamp=++viewId;openCampaign=campaignId;activeMission=missionId;
      formDirty=false;form.replaceChildren();msg.textContent='Loading mission rewards…';
      if(scroll)panel.scrollIntoView({block:'start'});
      const filter='?campaign_id=eq.'+encodeURIComponent(campaignId);
      try{
        const [records,batches]=await Promise.all([
          api(c,'campaign_records'+filter+'&id=eq.'+encodeURIComponent(missionId)+'&kind=eq.mission&select=id,campaign_id,title,payload,archived_at'),
          api(c,'campaign_reward_batches'+filter+'&mission_id=eq.'+encodeURIComponent(missionId)+'&select=mission_id,created_at')
        ]);
        if(stamp!==viewId||!same(c))return;
        if(!Array.isArray(batches)||!Array.isArray(records))throw Error('Reward records could not be loaded.');
        const mission=records.find(r=>r.id===missionId);
        if(!mission)throw Error('Mission no longer available.');
        if(batches.some(r=>r.mission_id===missionId)){msg.textContent='Rewards already distributed for '+mission.title+'.';return;}
        if(mission.archived_at||!['active','completed'].includes(String(mission.payload?.status??'Active').toLowerCase())){
          msg.textContent='This mission is not available for rewards.';return;
        }
        msg.textContent='Review the payout before distributing. One distribution per mission.';
        render(c,mission);
      }catch(e){if(same(c)&&stamp===viewId)msg.textContent=e.message;}
    }
    node(enrollment,'h3','Campaign roster');
    node(enrollment,'p','Choose which synced characters this campaign’s DM can see and reward. This shares only the names of those characters, not their sheets or inventories.');
    const campaign=field(enrollment,'Enroll in campaign','select'),character=field(enrollment,'Character to enroll','select');
    const enrollStatus=node(enrollment,'p');enrollStatus.setAttribute('role','status');
    const rosterList=node(enrollment,'div');
    const load=button(enrollment,'Refresh roster enrollment',()=>refreshEnrollment());
    const enroll=button(enrollment,'Add character to campaign',()=>setEnrollment(character.value,true));
    const readChars=()=>{
      try{
        const d=root.KalezvestaCharacterData;
        return d.active(d.read(root.KalezvestaAccountStorage.adapterFor(),d.characterKey)??[])
          .filter(x=>uuid(x.id)&&x.name?.trim());
      }catch{return [];}
    };
    function choices(){
      const saved=character.value,chars=readChars();
      character.replaceChildren();for(const ch of chars)option(character,ch.id,ch.name);
      if(chars.some(ch=>ch.id===saved))character.value=saved;
      enroll.disabled=!ctx(campaign.value)||!chars.length||enrolled.some(x=>x.character_id===character.value);
      rosterList.replaceChildren();
      for(const x of enrolled){
        const line=node(rosterList,'div');
        node(line,'span',(chars.find(ch=>ch.id===x.character_id)?.name??'Previously enrolled character')+' ');
        button(line,'Remove from campaign roster',()=>setEnrollment(x.character_id,false));
      }
    }
    character.onchange=choices;
    async function refreshEnrollment(){
      const c=ctx(campaign.value), stamp=++enrollmentRead;
      enrolled=[];choices();if(!c)return;
      load.disabled=true;enrollStatus.textContent='Loading your campaign enrollment…';
      try{
        const rows=await api(c,'campaign_reward_roster_optin?campaign_id=eq.'+encodeURIComponent(c.cid)+'&select=character_id');
        if(!same(c)||stamp!==enrollmentRead)return;
        if(!Array.isArray(rows))throw Error('Enrollment could not be loaded.');
        enrolled=rows;
        enrollStatus.textContent=rows.length?'Select a character to add, or remove an existing enrollment.':'No characters enrolled by this account in this campaign.';
      }catch(e){if(same(c)&&stamp===enrollmentRead)enrollStatus.textContent=e.message;}
      finally{if(stamp===enrollmentRead){load.disabled=false;choices();}}
    }
    async function setEnrollment(id,enabled){
      const c=ctx(campaign.value);if(!c||!uuid(id)||load.disabled)return;
      if(!confirm(enabled?'Allow this campaign’s DM to assign and deliver rewards to this character?':'Remove this character from the campaign roster? Past awards will stay.'))return;
      enroll.disabled=true;load.disabled=true;
      try{
        const answer=await api(c,'rpc/set_campaign_character',{p_campaign:c.cid,p_character:id,p_enabled:enabled});
        if(!same(c)||campaign.value!==c.cid)return;
        if(answer!==enabled)throw Error('Enrollment could not be confirmed.');
        await refreshEnrollment();
      }catch(e){if(same(c)&&campaign.value===c.cid)enrollStatus.textContent=e.message;}
      finally{if(same(c)&&campaign.value===c.cid){load.disabled=false;choices();}}
    }
    campaign.onchange=refreshEnrollment;
    document.getElementById('characterTab')?.addEventListener('click',()=>{refreshCampaigns();if(ctx(campaign.value))refreshEnrollment();});
    root.addEventListener(root.KalezvestaAccountStorage.event,choices);
    function refreshCampaigns(){
      const u=getSession()?.user?.id??null, list=u?getCampaigns():[];
      if(u!==owner){owner=u;enrollmentRead++;enrolled=[];viewId++;activeMission=null;openCampaign=null;form.replaceChildren();formDirty=false;busy=false;msg.textContent='Open rewards from a mission or end its linked encounter.';}
      const current=campaign.value;
      if(!list.some(x=>x.id===current)){enrolled=[];enrollmentRead++;}
      campaign.replaceChildren();for(const x of list)option(campaign,x.id,x.name);
      if(list.some(x=>x.id===current))campaign.value=current;
      enrollment.hidden=!campaign.value;
      load.disabled=!campaign.value;
      panel.hidden=!list.some(x=>x.dm_id===u);
      if(openCampaign&&!ctx(openCampaign)?.dm){viewId++;activeMission=null;openCampaign=null;form.replaceChildren();formDirty=false;msg.textContent='Open rewards from a mission or end its linked encounter.';}
      choices();
    }
    refreshCampaigns();
    return {open,refreshCampaigns};
  }
  if(typeof module==='object')module.exports={loot,split};else root.KalezvestaRewardsV030={install};
})(globalThis);
