# v0.1.0 全量代码审查

基线：`6c8e3babb472962a12685351a5b1c01811a21ced`。审查范围：全部 7 个原始文件。

| 严重性 | 文件 / 问题 | 本次处理 |
| --- | --- | --- |
| 高 | background.js：导航/刷新不清除旧 busy，Worker 恢复后可能持续允许播放 | 每次同步重新查询当前顶层文档，加载/丢弃/失联状态不许可播放；不信任旧缓存 |
| 高 | douyin.js：初始 free，握手失败不再恢复，启用状态下刷新有放行窗口 | document_start 注入，默认暂停，读取持久开关后握手，失联暂停和有限播放许可 |
| 高 | background.js：仅凭 sender.tab 与字符串前缀，类型、frame 和 popup 身份校验不足 | 按精确 extension URL / origin / frameId 校验消息来源，校验布尔和目标标签 |
| 中 | chatgpt.js：状态查询绕过消失防抖，与主动上报结论不一致 | 共用状态机；停止点击优先；导航重置；未识别 UI 单独显示 unknown |
| 中 | chatgpt.js：Thinking/工具阶段依赖停止控件，没有可靠官方事件 | 保留保守检测，明确适用条件，不声称完全支持不可见任务 |
| 中 | douyin.js：play 异常被吞掉，固定重试会覆盖用户暂停 | 显示 blocked/error；每代/每视频只尝试一次；手动暂停保持有效 |
| 中 | douyin.js：切换视频时未暂停旧视频，异步 play 可能晚于 pause 完成 | 暂停非当前播放器；play resolve 后重新检查当前模式与播放器 |
| 中 | douyin.js：全局后台失联时无截止条件 | 播放许可过期转暂停，play 事件也检查期限；明确节流/冻结限制 |
| 中 | popup.js：只初始化读取状态，UI 停留在旧值 | 周期读取、错误提示、显式目标选择和操作进行中状态 |
| 低 | popup.html：缺少现代视觉、表单语义与键盘焦点 | 新状态卡片、switch 语义、live region、独立 CSS、焦点与减少动画支持 |
| 低 | manifest.json：权限已较小，但缺少图标/最低版本/预发布标识 | 保留唯一 storage 权限和两个精确主机，新增本地图标及版本标识 |
| 中 | README：原型未验收，缺少可执行测试 | 添加策略、后台、模拟 DOM、真实 Chromium 合成页面测试及 CI、验收清单 |

## 仍需真实验证

DOM 选择器并非稳定官方 API；无法通过模拟页面证明当前全部 ChatGPT 模式或抖音账号环境兼容。全局任意聊天忙碌会放行选定视频，产品明确展示这一规则；不做“当前任务专属绑定”。提示音、并排窗口、休眠/唤醒、浏览器策略和商店发布仍需验收。

## 参考实现依据

- [Chrome Service Worker 生命周期](https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/lifecycle)：不能依赖内存全局变量跨重启保留。
- [Storage API](https://developer.chrome.com/docs/extensions/reference/api/storage)：偏好使用 local、临时目标使用 session。
- [Tabs API 权限](https://developer.chrome.com/docs/extensions/reference/api/tabs)：精确 host 权限可查询目标站点，无需宽泛 tabs 权限。
- [Chrome 自动播放策略](https://developer.chrome.com/blog/autoplay)：处理 play Promise 被拒绝，不伪造用户手势或修改声音设置。
