# Magua v1.0.1 · Windows x64

## 旧候选稿的来源核对

修复了一种旧候选稿可能被错误采用的情况。如果恢复标记缺失，文件中的正文摘要与当前章相符，但正文引用仍指向另一章或另一版本，旧版可能允许把它写入当前章。

现在，这类稿件只供对照。你仍能在「更多操作 → 提案与比较」查看候选全文。需要继续使用时，请基于当前正文重新提案。再次备份和恢复不会把冲突稿标记为已核实。来源一致的旧稿和已经核实的恢复稿仍可正常采用。

更新不会自动改写既有正文或追溯已经采用的稿件。若担心先前采用过错误内容，请先备份，再核对章节版本历史。

## 安装与资料

本版为 Windows x64 未签名安装包，Windows 可能显示安全提示。请从 [GitHub Release](https://github.com/DrizzleGig/magua-desktop/releases/tag/v1.0.1) 下载，运行前用 PowerShell 的 Get-FileHash 核对同页公布的 SHA-256。更新前建议逐区导出快照，妥善保管明文备份。

长篇、同人、角色对话和创造分别管理资料。正式版不会自动迁入开发版或 DSH 的作品。手写无需配置模型。使用在线模型可能将所选文字和上下文发给服务商，并产生费用。

Magua 基于 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 开发，内置引擎版本仍为 0.2.3-alpha.3。详见[许可](https://github.com/DrizzleGig/magua-desktop/blob/v1.0.1/LICENSE)和[第三方声明](https://github.com/DrizzleGig/magua-desktop/blob/v1.0.1/THIRD_PARTY_NOTICES.md)。
