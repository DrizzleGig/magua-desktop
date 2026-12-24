# @magua/widget

Magua 内置记账挂件，fork 自 `dsh-whale-widget@0.4.2` 的 MIT 代码。它提供：

- 模型账户余额（优先 DeepSeek API key，其次 DSH `deepseekAccount` 服务）
- 今日已用、逐轮消耗、峰谷时段与用量账本
- 可拖拽/吸附/缩放的挂件、模块化泡泡、提示音、余额预警与今日预算。Mac 桌面窗口顶部保留 48 像素，避免挂件遮住窗口控件。
- 多厂商余额/额度模板与 Codex 本地会话统计

Magua 只保留自有角色、自有图片/音效和 Magua 品牌。上游 `assets/**` 与 `icon.png` 不在 MIT
覆盖范围内，不能复制进本包；来源与替换说明见 [PROVENANCE.md](PROVENANCE.md)，上游固定版本见
[UPSTREAM.md](UPSTREAM.md)。

## Known Limitations and Deferred Work

- 余额显示的是模型账户（当前 DeepSeek）余额，不是 Magua 钱包；Magua 没有自己的充值与信用体系。
- 图表/账本 UI 仍沿用上游中文文案和 DSH 记账口径；后续按 Magua 产品语言收敛。
- 不复制上游美术/音频；当前使用 Magua 线稿和程序生成的提示音。
- 页面由 Host 以 `/magua-widget/widget.js` 注入，不是 React 组件；不要在 `@magua/ui` 再挂一个同名挂件。
