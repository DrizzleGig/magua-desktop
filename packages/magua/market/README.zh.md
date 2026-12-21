# Magua 插件市场

Magua 内置插件市场：浏览、搜索、查看权限、安装、更新、停用和卸载为 Magua
开发的插件。

本包是 Magua 内部产品包，基于 [`dsh-market`](https://github.com/dsh-market/dsh-market)
1.85.1（MIT）的 Magua 品牌构建。上游许可证与归属保留在 [`LICENSE`](LICENSE)
和 [`PROVENANCE.md`](PROVENANCE.md)；上游包名和内部实现标识继续保留以便维护，
用户看到的产品名是 **Magua 插件市场**。

## 索引

默认索引是随包内置、经过审核的 `plugins.json`，只收录 Magua 插件，包含分类、
权限、兼容 Magua 版本、许可证和审核状态。默认不再使用
`awesome-dsh-plugin.com` 公共索引。

可编辑索引源在仓库的 `market/`：

- [`market/plugins.json`](../../../market/plugins.json)
- [`market/validate.mjs`](../../../market/validate.mjs)
- [`market/REVIEW.md`](../../../market/REVIEW.md)
- [`market/PULL_REQUEST_TEMPLATE.md`](../../../market/PULL_REQUEST_TEMPLATE.md)

## 提交插件

插件必须通过审核后的 PR 修改 `market/plugins.json` 才会进入市场。提交者：

1. 增加一条记录，`review.status` 保持 `"pending"`；
2. 运行 `node market/validate.mjs`；
3. 按 `market/REVIEW.md` 自查权限、数据边界、高风险能力与兼容性；
4. 使用 `market/PULL_REQUEST_TEMPLATE.md` 提 PR。

Magua 团队审核合并；未审核的条目不进入客户端。应用内提交和自动收录是后续
开发项；当前以 PR 流程为准。

## 状态

- UI 壳：上游客户端 vendored，Magua 品牌与本地索引。
- 索引：6 个 Magua 插件，人工审核。
- 应用内提交、审核看板、tarball 托管与下架尚未完成。
- 未公开发布；只随 Magua 出厂。

## 许可证

MIT。见 [`LICENSE`](LICENSE) 与 [`THIRD_PARTY_NOTICES.md`](../../../THIRD_PARTY_NOTICES.md)。
