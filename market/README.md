# Magua 官方插件市场索引

这是 Magua 官方市场的**唯一索引源**。客户端通过 `plugins.json` 读取；插件进入市场必须经过 PR 审核，由 Magua 团队独立合并。

## 当前状态：索引为空（预期）

Magua 还没有公开发布，**市场里没有任何条目**。此前收录的 6 个 `dsh-novel-*` 是 DSH 生态插件，不属于 Magua 市场；它们已从索引移除（相关截图等资产仍留在各自插件仓，不影响使用）。

Magua 市场化只收录**为 Magua 开发、命名为 `magua-<kebab-case>`** 的插件；软件发布后，作者通过 Issue 表单提交，经审核后进入索引。`plugins.json` 的 `plugins: []` 是合法状态：客户端显示 `全部 (0)`，不报错。

## 命名与 id

- 每条 `id` **必须**匹配 `magua-<kebab-case>`（小写字母、数字与连字符，例如 `magua-chapter-board`）。
- `dsh-*`、`dsh-novel-*` 等 DSH 生态包名会被 validator 拒绝。
- `npm` 字段可以指向实际发布的包名（不强制 `magua-` 前缀），但 `id` 始终是 Magua 市场的身份。

## 提交流程

0. 先在 [插件收录申请](../.github/ISSUE_TEMPLATE/plugin-submission.yml) 填写基本信息，或本地用 CLI 生成条目：
   ```powershell
   node market/submit.mjs --id magua-example --name "示例插件" --description "一句话说明" --version 0.1.0 --author "作者" --license MIT --repo https://github.com/owner/repo --npm magua-example --category 工具 --permission files:read
   ```
   默认 dry-run，只打印条目；加 `--write` 才追加并跑 validator。id 不是 `magua-` 前缀会直接拒绝。
1. 插件作者在 `plugins.json` 增加一条记录，提 PR。
2. CI 运行 `node market/validate.mjs`：id 唯一且是 `magua-` 前缀、semver、license、`magua` 版本范围、`permissions` 枚举、tarball/npm 至少一个、HTTPS `url`、`approved` 必须有 icon 与截图。
3. 人工审核按 [REVIEW.md](REVIEW.md)：权限是否必要、是否偷写正文、是否绕过拍板、是否含 shell/电脑/浏览器高风险能力、是否兼容当前 Magua。
4. 审核通过后用下面「手动合并」合并；客户端下次刷新索引即可看到。
5. 未合并的插件不会出现在客户端。

## 手动合并市场 PR

合并前先按 REVIEW.md 逐项看完。工具只做机械校验（目标分支、改动文件、CI），不替代人审：

```powershell
node market/merge-pr.mjs 123 --dry-run   # 只校验并打印
node market/merge-pr.mjs 123             # 校验通过后合并并删除分支
```

默认仓库 `DrizzleGig/magua-market`、目标分支 `main`、只允许改动 `plugins.json`、要求 CI 全绿；需要放宽时显式传 `--repo` / `--base` / `--allow-files a,b` / `--skip-checks`。`gh` 已登录才能用。

## 同步审核后的索引

`magua-market` 私有仓库合并审核后，由维护者同步到本仓的构建快照：

```powershell
node market/sync-from.mjs --from <magua-market 工作副本>\plugins.json
node market/sync-from.mjs --from <magua-market 工作副本>\plugins.json --write
```

默认 dry-run，只打印条目数；`--write` 才会替换 `market/plugins.json`，并在失败时恢复旧文件。同步后再跑 `node market/validate.mjs` 和构建。

应用内入口：Magua 左侧栏底部的「提交插件」打开该仓库的 Issue 表单；表单与 CLI 共用同一份索引格式。

## 自动检查 npm 最新版本

```powershell
node market/check-versions.mjs           # 报告：哪些条目的 version 落后于 npm
node market/check-versions.mjs --json    # 机器可读
node market/check-versions.mjs --check   # 落后或查询失败时退出码 1（适合定时任务）
node market/check-versions.mjs --write   # 把 version 更新到 npm 最新并重新校验
```

默认查 `https://registry.npmjs.org`，可用 `--registry`、`--timeout` 覆盖。`magua-market` 私有仓有每周定时任务跑 `--check`，落后时 Actions 变红提醒维护者。

## 审核看板与审核状态

```powershell
node market/review.mjs
node market/review.mjs --status pending
node market/review.mjs --json
```

审核仍然通过 PR 与 `REVIEW.md` 完成，合并后用 `sync-from.mjs --write` 同步。

## 记录格式

```json
{
  "id": "magua-chapter-board",
  "name": "章节看板",
  "description": "把全书章节铺成看板，按线索与状态筛选。",
  "version": "0.1.0",
  "author": "someone",
  "repo": "https://github.com/someone/magua-chapter-board",
  "npm": "magua-chapter-board",
  "permissions": ["files:read", "files:write"],
  "magua": ">=0.1.0 <1.0.0",
  "license": "MIT",
  "icon": "https://example.com/icon.svg",
  "screenshots": ["https://example.com/panel.png"],
  "category": ["写作工具"],
  "url": "https://github.com/someone/magua-chapter-board",
  "review": { "status": "pending", "reviewer": "", "date": "2026-12-10" }
}
```

- `permissions` 只能取：`files:read`、`files:write`、`network`、`shell`、`computer`、`browser`、`model`。
- 含 `shell`/`computer`/`browser` 的插件默认标记高风险，需要单独审核。
- `review.status`：`pending` / `approved` / `rejected` / `revoked`。
- `tarball` 与 `npm` 至少填一个；优先 npm 包。
- `url` 必填且 HTTPS（市场卡片读它）；`icon`、`screenshots` 可先留空，但 `approved` 前必须补齐。
- `category` 是数组；旧字段 `categories` 仅为兼容保留。

## CI

`.github/workflows/magua-market.yml` 在 PR 上运行：`node market/validate.mjs`、全部 market 测试（submit / validate / review / check-versions / merge-pr）、`node market/load-test.mjs`（用市场宿主真实加载本索引，空索引也算通过）。
