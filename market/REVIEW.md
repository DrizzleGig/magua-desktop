# Magua 市场审核清单

每个 PR 按下面逐项检查，全部通过才能合并。合并用 `node market/merge-pr.mjs <pr>`（机械校验）加人工判断；工具不替代人审。

## 基本信息

- [ ] `id` **必须是** `magua-<kebab-case>`，唯一；`dsh-*` 等 DSH 生态包名一律拒绝。
- [ ] `name`、`description` 是作者可读的中文/英文，不堆关键词。
- [ ] `version` 是合法 semver，与 npm/tarball 实际版本一致（可用 `node market/check-versions.mjs` 核对）。
- [ ] `license` 是 SPDX 标识，仓库有 LICENSE。
- [ ] `repo` 可访问；`npm`/`tarball` 至少一个可安装。
- [ ] `url` 是 HTTPS 且可打开（市场卡片读它）。
- [ ] `magua` 版本范围与当前 Magua 主版本兼容。

## 权限与数据

- [ ] `permissions` 与实际行为一致，没有多报/少报。
- [ ] 不偷写作者正文；写文件必须走 Magua 的保存/确认路径。
- [ ] 不绕过拍板、不替作者做不可逆决定。
- [ ] 不把作者正文/API Key/凭据上传到第三方。
- [ ] 含 `shell`/`computer`/`browser` 的插件：说明用途、默认关闭、逐次授权。

## 质量

- [ ] 有 README：安装、权限、卸载、已知限制。
- [ ] 有基本测试或可复现的手动验收步骤。
- [ ] 不依赖未声明的全局状态/端口/路径。
- [ ] 卸载后不残留后台进程/计划任务。

## 风险

- [ ] 含 `postinstall` 或自动更新：单独审查，说明下载源与校验。
- [ ] 含网络请求：说明域名与用途。
- [ ] 含模型调用：说明 provider/费用归属，不假装有余额。

## 合并

- [ ] CI 全绿（validator + market 测试 + load-test）。
- [ ] 至少一名 Magua 团队成员 review 并确认本清单。
- [ ] 审核通过前补齐 `icon` 与至少一张 `screenshots`（validator 会拒绝无图的 `approved`）。
- [ ] 用 `node market/merge-pr.mjs <pr>` 合并（默认只允许改 `plugins.json`，目标 `main`，CI 全绿；放宽需显式参数）。
- [ ] 合并后把索引同步进构建仓（`node market/sync-from.mjs --from <私有仓>\plugins.json --write`），再跑 validator 与构建。
- [ ] 被拒绝/下架的记录用 `revoked`，不要静默删除。
