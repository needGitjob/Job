(() => {
  let last, idleSince = null, lastSentAt = 0;
  const selectors = ['button[data-testid="stop-button"]','button[data-testid="stop-generation-button"]'];
  const isVisible = e => !!(e && e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden');
  function rawBusy(){
    if(selectors.some(s=>Array.from(document.querySelectorAll(s)).some(isVisible))) return true;
    return Array.from(document.querySelectorAll('button[aria-label]')).some(b=>isVisible(b)&& /^(stop (streaming|generating|responding|response|generation)|停止(生成|回答|回复|响应)|停止串流)$/i.test((b.getAttribute('aria-label')||'').trim()));
  }
  function report(){
    const now=Date.now(), raw=rawBusy();
    if(raw) idleSince=null; else idleSince ??= now;
    // Debounce transient disappearance of the stop button.
    const busy=raw || (last===true && now-idleSince<600);
    if(busy!==last || now-lastSentAt>15000){
      last=busy; lastSentAt=now;
      chrome.runtime.sendMessage({type:'CHAT_STATE',busy}).catch(()=>{});
    }
    return busy;
  }
  let scheduled=false;
  const observer=new MutationObserver(()=>{if(!scheduled){scheduled=true;setTimeout(()=>{scheduled=false;report();},100);}});
  observer.observe(document.documentElement,{childList:true,subtree:true,attributes:true,attributeFilter:['aria-label','data-testid','hidden']});
  setInterval(report,500);
  chrome.runtime.onMessage.addListener((m,_,reply)=>{if(m.type==='GET_CHAT_STATE')reply({busy:rawBusy()});});
  report();
})();
