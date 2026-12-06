// Serialize events so concurrent tabs cannot overwrite each other's state.
let queue = Promise.resolve();
const run = task => { const p = queue.then(task); queue = p.catch(console.warn); return p; };
const CHAT = 'https://chatgpt.com/*';
const VIDEO = 'https://www.douyin.com/*';
async function read() {
  const { enabled = false } = await chrome.storage.local.get('enabled');
  const { busy = {}, target = null } = await chrome.storage.session.get(['busy','target']);
  return { enabled, busy, target };
}
async function sync(s) {
  const chats = await chrome.tabs.query({url: CHAT});
  const live = new Set(chats.map(t => String(t.id)));
  for (const id of Object.keys(s.busy)) if (!live.has(id)) delete s.busy[id];
  const generating = Object.values(s.busy).some(Boolean);
  const videos = await chrome.tabs.query({url: VIDEO});
  const selected = videos.find(t => t.id === s.target) || videos.sort((a,b)=>(b.lastAccessed||0)-(a.lastAccessed||0))[0];
  s.target = selected?.id ?? null;
  await chrome.storage.session.set({busy:s.busy,target:s.target});
  await Promise.all(videos.map(t => chrome.tabs.sendMessage(t.id, {
    type:'MEDIA_MODE', mode: !s.enabled || t.id !== s.target ? 'free' : generating ? 'play' : 'pause'
  }).catch(()=>{})));
  await chrome.action.setBadgeText({text: !s.enabled ? '' : generating ? 'ON' : 'II'});
  return {enabled:s.enabled,generating,videoFound:!!selected};
}
chrome.runtime.onMessage.addListener((m,sender,reply)=>{
  if (!['CHAT_STATE','VIDEO_READY','SET_ENABLED','GET_STATE'].includes(m.type)) return;
  run(async()=>{
    const s = await read();
    if(m.type==='CHAT_STATE' && sender.tab && sender.url?.startsWith('https://chatgpt.com/')) s.busy[sender.tab.id] = !!m.busy;
    if(m.type==='SET_ENABLED' && !sender.tab) {
      s.enabled=!!m.enabled;
      await chrome.storage.local.set({enabled:s.enabled});
      if(s.enabled) {
        // Request fresh state instead of relying on a stale tab cache.
        const chats=await chrome.tabs.query({url:CHAT});
        s.busy={};
        await Promise.all(chats.map(async t=>{try { const r=await chrome.tabs.sendMessage(t.id,{type:'GET_CHAT_STATE'}); s.busy[t.id]=!!r?.busy; }catch{}}));
      }
    }
    return sync(s);
  }).then(reply,e=>reply({error:String(e)}));
  return true;
});
chrome.tabs.onRemoved.addListener(id=>run(async()=>{const s=await read();delete s.busy[id];if(s.target===id)s.target=null;await sync(s);}));
chrome.tabs.onUpdated.addListener((id,change)=>{if(change.url || change.status==='complete') run(async()=>{const s=await read();await sync(s);});});
