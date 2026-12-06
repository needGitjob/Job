(() => {
  let mode='free', lastVideo=null, lastPlayAttempt=0;
  function videos(){return Array.from(document.querySelectorAll('video'));}
  function visibleArea(v){const r=v.getBoundingClientRect();return Math.max(0,Math.min(r.right,innerWidth)-Math.max(r.left,0))*Math.max(0,Math.min(r.bottom,innerHeight)-Math.max(r.top,0));}
  function current(){return videos().filter(v=>visibleArea(v)>0).sort((a,b)=>visibleArea(b)-visibleArea(a))[0] || null;}
  function apply(force=false){
    if(mode==='pause'){videos().forEach(v=>{if(!v.paused)v.pause();});return;}
    if(mode!=='play')return;
    const v=current();
    if(!v)return;
    if(v!==lastVideo){lastVideo=v;force=true;}
    if(v.paused && !v.ended && (force || Date.now()-lastPlayAttempt>2000)){
      lastPlayAttempt=Date.now();
      // Browser autoplay restrictions may reject this; user can play once manually.
      v.play().catch(()=>{});
    }
  }
  document.addEventListener('play',e=>{if(mode==='pause' && e.target instanceof HTMLVideoElement)e.target.pause();},true);
  chrome.runtime.onMessage.addListener((m,_,reply)=>{
    if(m.type==='MEDIA_MODE') {const changed=mode!==m.mode;mode=m.mode;apply(changed);reply({mode});}
  });
  let scheduled=false;
  new MutationObserver(()=>{if(!scheduled){scheduled=true;setTimeout(()=>{scheduled=false;apply();},150);}}).observe(document.documentElement,{childList:true,subtree:true});
  setInterval(apply,500);
  chrome.runtime.sendMessage({type:'VIDEO_READY'}).catch(()=>{});
})();
