# AI Break / AI 摸鱼搭子

A local-only Chrome / Edge extension that lets Douyin play while ChatGPT is generating and pauses it when generation stops.

## 安装与体验
1. 解压 ZIP，在 Chrome 打开 `chrome://extensions/`（Edge: `edge://extensions/`）。
2. 开启开发者模式，选择「加载已解压的扩展程序」，选中含 `manifest.json` 的文件夹。
3. 打开 https://chatgpt.com/ 和 https://www.douyin.com/，已打开的页面请刷新。建议将它们分成两个并排窗口。
4. 在抖音先手动播放一次以满足浏览器自动播放策略。点击扩展图标，启用 AI Break。
5. 在 ChatGPT 发送任务。生成时尝试播放，生成结束或停止后自动暂停，且在 AI 空闲时拦截再次播放。关闭扩展开关即可解除限制。

## 实现
- Manifest V3 content scripts + service worker messaging, no server or AI API key.
- ChatGPT stop-button DOM detection with a short idle debounce. This is not a supported ChatGPT lifecycle API.
- The most recently accessed Douyin tab is selected if no previous selected tab remains. Other Douyin tabs are not controlled. Any tracked ChatGPT tab generating will unlock the selected tab.
- Uses HTMLMediaElement.play()/pause(), never downloads videos, and does not upload conversation content or video. Only local enabled flag and session tab state are stored.
- Douyin's own playback and autoplay-next settings are respected; does not implement automatic scrolling.

## Known limitations / test checklist
- This is an unverified browser integration prototype. Source syntax was checked; real ChatGPT and Douyin login/playback have not been tested in this environment.
- DOM selectors can change, long tool tasks may not expose the stop control, and background-tab timers may be throttled. Generation cancellation/errors may also be treated as idle.
- Chrome's autoplay policy, player structure, account/region availability, or browser power-saving settings may prevent playback. Manual playback once may help, but is not guaranteed.
- Playback lock is a voluntary productivity aid, not a security boundary. Users can disable the extension anytime. No automatic posting or video capture.
- Before publishing, test normal generation, reasoning/tool use, cancellation, two simultaneous chats, tab reload/close, video autoplay and disabling. Publish with a license and accurate privacy disclosures after checking platform rules.
