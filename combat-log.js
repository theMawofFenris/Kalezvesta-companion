/* Tabletop dice and an append-only campaign log. Rolls stay local until explicitly recorded. */
((root)=>{
  'use strict';
  const inputPattern=/^(\d{0,2})d(\d{1,4})([+-]\d{1,5})?$/i;
  function parseDice(input){
    const m=inputPattern.exec(String(input).replace(/\s+/g,''));
    if(!m)throw Error('Use dice notation such as d20, 2d6+3, or 1d8-1.');
    const count=Number(m[1]||1),sides=Number(m[2]),modifier=Number(m[3]||0);
    if(count<1||count>50||sides<2||sides>1000||Math.abs(modifier)>10000)throw Error('Use 1–50 dice, 2–1000 sides, and a modifier from −10,000 to +10,000.');
    return {count,sides,modifier,expression:count+'d'+sides+(modifier>0?'+'+modifier:modifier<0?modifier:'')};
  }
  function rollDice(input,random=root.crypto){
    const {count,sides,modifier,expression}=parseDice(input),values=[];
    const limit=0x100000000-(0x100000000%sides),uniform=new Uint32Array(1);
    for(let i=0;i<count;i++){
      do{random.getRandomValues(uniform);}while(uniform[0]>=limit);
      values.push(1+(uniform[0]%sides));
    }
    return {expression,values,total:values.reduce((a,b)=>a+b,modifier)};
  }
  const format=roll=>roll.expression+' → '+roll.total+' ('+roll.values.join(', ')+')';
  const validRoll=x=>x&&typeof x.expression==='string'&&Array.isArray(x.values)&&x.values.length<=50&&x.values.every(Number.isSafeInteger)&&Number.isSafeInteger(x.total);
  function install({apiUrl,apiKey,getSession,getCampaigns}){
    const p=document.getElementById('combatLogPanel');
    const endpoint=apiUrl+'/rest/v1/campaign_combat_log';
    const make=(parent,tag,text)=>{const el=document.createElement(tag);if(text!==undefined)el.textContent=text;parent.append(el);return el;};
    const field=(parent,name,tag='input')=>make(make(parent,'label',name),tag);
    const button=(parent,name,click)=>{const b=make(parent,'button',name);b.type='button';b.onclick=click;return b;};
    let owner=null,campaign=null,last=null,busy=false,rows=[];
    make(p,'h2','Dice & combat log');
    const dice=field(p,'Dice notation');dice.value='d20';dice.maxLength=18;dice.setAttribute('autocapitalize','off');
    const result=make(p,'p');result.setAttribute('role','status');
    button(p,'Roll dice',()=>{try{last=rollDice(dice.value);result.textContent=format(last);}catch(error){last=null;result.textContent=error.message;}buttons();});
    const select=field(p,'Combat log campaign','select');
    const text=field(p,'Combat note or roll label','textarea');text.maxLength=500;text.placeholder='Optional round, opponent, or action';
    const record=button(p,'Record last roll',()=>write('roll'));
    const note=button(p,'Record combat note',()=>write('note'));
    const refresh=button(p,'Refresh combat log',()=>load());
    const status=make(p,'p');status.setAttribute('role','status');
    const list=make(p,'ol');
    const session=()=>getSession();
    function context(){const s=session();if(!s?.user?.id||!s.access_token||!getCampaigns().some(c=>c.id===campaign))return null;return{id:campaign,user:s.user.id,token:s.access_token};}
    function current(ctx){return session()?.user?.id===ctx.user&&session()?.access_token===ctx.token&&campaign===ctx.id;}
    function buttons(){const ok=context();select.disabled=!ok||busy;refresh.disabled=!ok||busy;record.disabled=!ok||busy||!last;note.disabled=!ok||busy; text.disabled=!ok||busy;}
    function render(){
      list.replaceChildren();
      for(const row of rows){
        const li=make(list,'li');
        const label=row.kind==='roll'&&validRoll(row.roll)?format(row.roll):'Combat note';
        make(li,'strong',label);
        if(row.description)make(li,'p',row.description);
        const at=new Date(row.created_at);
        make(li,'small',(row.author_id===owner?'You':'Campaign member')+(Number.isNaN(at.getTime())?'':' · '+at.toLocaleString()));
      }
    }
    async function rest(ctx,method,body){
      const columns='id,campaign_id,author_id,kind,description,roll,created_at';
      const filter=method==='GET'?'?campaign_id=eq.'+encodeURIComponent(ctx.id)+'&select='+columns+'&order=created_at.desc,id.desc&limit=100':'?select='+columns;
      const res=await fetch(endpoint+filter,{method,headers:{apikey:apiKey,Authorization:'Bearer '+ctx.token,'Content-Type':'application/json',Prefer:'return=representation'},...(body?{body:JSON.stringify(body)}:{})});
      if(!current(ctx))return null;
      if(!res.ok)throw Error('Combat log request failed ('+res.status+').');
      const value=await res.json();if(!Array.isArray(value))throw Error('Unexpected combat log response.');
      return value.filter(r=>r.campaign_id===ctx.id);
    }
    async function load(){
      const ctx=context();if(!ctx||busy)return;
      busy=true;buttons();status.textContent='Loading the combat log…';
      try{
        const data=await rest(ctx,'GET');if(data===null)return;
        rows=data;render();status.textContent=rows.length?'Showing '+rows.length+' recent entries.':'No combat entries yet.';
      }catch(error){if(current(ctx))status.textContent=error.message;}
      finally{busy=false;if(current(ctx))buttons();}
    }
    async function write(kind){
      const ctx=context(),description=text.value.trim(),roll=kind==='roll'?last:null;
      if(!ctx||busy)return;
      if(kind==='note'&&!description){status.textContent='Enter a combat note first.';return;}
      if(kind==='roll'&&!roll)return;
      busy=true;buttons();
      try{
        const data=await rest(ctx,'POST',{campaign_id:ctx.id,kind,description,roll});if(data===null)return;
        if(data.length!==1)throw Error('The log entry was not confirmed saved.');
        text.value='';if(kind==='roll'&&roll===last)last=null;
        try{
          const recent=await rest(ctx,'GET');
          if(recent!==null){rows=recent;render();status.textContent='Recorded for the campaign.';}
        }catch{
          if(current(ctx)){rows=[data[0],...rows.filter(r=>r.id!==data[0].id)].slice(0,100);render();status.textContent='Recorded. Could not refresh other recent entries.';}
        }
      }catch(error){if(current(ctx))status.textContent=error.message;}
      finally{busy=false;if(current(ctx))buttons();}
    }
    function refreshCampaigns(){
      const user=session()?.user?.id??null,available=user?getCampaigns():[];
      if(owner!==user){owner=user;campaign=null;last=null;rows=[];busy=false;text.value='';result.textContent='';}
      if(available.length&&!available.some(c=>c.id===campaign)){campaign=available[0].id;rows=[];}
      if(!available.length)rows=[];
      select.replaceChildren();
      for(const c of available){const o=make(select,'option',c.name);o.value=c.id;}
      if(campaign)select.value=campaign;
      if(!context()) status.textContent='Dice work without signing in. Join a campaign to share combat entries.';
      else if(!rows.length)status.textContent='Roll locally, then record it if you want the campaign to see it.';
      render();buttons();
    }
    select.onchange=()=>{campaign=select.value;text.value='';rows=[];render();load();};
    document.getElementById('commandTab').addEventListener('click',()=>{refreshCampaigns();if(context()&&!rows.length)load();});
    refreshCampaigns();return {refreshCampaigns};
  }
  if(typeof module==='object')module.exports={parseDice,rollDice};else root.KalezvestaCombatLog={install};
})(globalThis);
