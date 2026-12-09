/* Dismiss transient UI notices/results without deleting or changing their underlying records. */
(() => {
  'use strict';
  const statusIds=[
    'status','characterSave','inventorySave','missionSave','atlasSave','codexSave','dmSave',
    'profileStatus','cloudStatus','sharedStatus','partyStatus','tacticalStatus'
  ];
  const installStatus=(node)=>{
    if(!node||node.dataset.dismissControl)return;
    node.dataset.dismissControl='true';
    const btn=document.createElement('button');btn.type='button';btn.className='clear-notice';
    btn.textContent='Dismiss notice';
    btn.onclick=()=>{node.textContent='';};
    const visibility=()=>{btn.hidden=!node.textContent.trim();};
    new MutationObserver(visibility).observe(node,{childList:true,subtree:true,characterData:true});
    node.after(btn);visibility();
  };
  statusIds.forEach(id=>installStatus(document.getElementById(id)));
  const clears=[
    ['cloudResults','Clear backup list','Backup list cleared. Saved backups were kept.','cloudStatus'],
    ['rosterResults','Clear roster view','Roster view cleared. Membership and invitations were unchanged.','joinStatus'],
    ['profileResults','Clear party profiles view','Party profiles view cleared. Saved identities were kept.','profileStatus'],
    ['joinOutput','Hide invitation output','Invitation output hidden. The code was not revoked.','joinStatus']
  ];
  for(const [id,label,message,where] of clears){
    const node=document.getElementById(id);
    if(!node)continue;
    const b=document.createElement('button');b.type='button';b.textContent=label;
    b.onclick=()=>{node.replaceChildren();const status=document.getElementById(where);if(status)status.textContent=message;};
    const visibility=()=>{b.hidden=!node.textContent.trim()&&!node.children.length;};
    new MutationObserver(visibility).observe(node,{childList:true,subtree:true,characterData:true});
    node.after(b);visibility();
  }
})();
