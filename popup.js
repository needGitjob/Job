let enabled=false;
const status=document.querySelector('#status'),toggle=document.querySelector('#toggle');
async function update(message){try{const r=await chrome.runtime.sendMessage(message);if(r.error)throw Error(r.error);enabled=r.enabled;status.textContent=!enabled?'已关闭':(r.generating?'AI 工作中 · 播放':'AI 空闲 · 锁定暂停')+(r.videoFound?'':'（未找到抖音网页）');toggle.textContent=enabled?'关闭 / 解锁':'启用';toggle.disabled=false;}catch(e){status.textContent='出错：'+e.message;toggle.disabled=false;}}
toggle.onclick=()=>{toggle.disabled=true;update({type:'SET_ENABLED',enabled:!enabled});};
update({type:'GET_STATE'});
