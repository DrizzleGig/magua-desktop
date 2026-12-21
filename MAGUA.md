# 从源码构建 Magua v1.0.0

[Windows 版发行说明](apps/desktop/MAGUA-1.0.0.zh-CN.md) · [English overview](README.md) · [中文介绍](README.zh.md)

## Windows x64

使用 Git、符合根目录 `package.json` 要求的 Node.js（推荐 24.22.3 或以上的 24.x 版本）及 pnpm 11.28.5。准备好 Python、Visual Studio C++ 构建工具和 Windows SDK。首次构建需要下载依赖和平台资源。请使用较短的工作路径，并为构建和解压预留空间。

```powershell
git clone --branch v1.0.0 --depth 1 https://github.com/DrizzleGig/magua-desktop.git
Set-Location magua-desktop
pnpm install --frozen-lockfile
pnpm run package:desktop:win:x64:unsigned
```

命令从源码构建本机未签名安装包。脚本会执行构建检查，准备运行时并调用 Electron Builder。产品信息见 [桌面清单](apps/desktop/package.json)，Windows 打包入口见 [package-target.ts](apps/desktop/scripts/package-target.ts)。

## 发行源码对应关系

本次 GitHub 快照取自通过安装验收的 v1.0.0 候选包 3。产品版本为 1.0.0，内置 DeepSeek Harness 引擎基线为 0.2.3-alpha.3。包内记录的是构建时的上游工作副本标识。公开仓库从首版快照开始记录历史，使用独立的提交号。

发布整理只涉及根目录说明、双语校验记录以及移除旧开发截图和内部记录。以下标识可在检出后用 `git rev-parse HEAD:apps` 等命令核对。源文件一致不保证不同构建环境生成相同的二进制文件。

| 构建输入 | 标识 |
|---|---|
| 桌面及其他应用 `apps` | `152e8bc22d163361a6fe4a619d9eaea221400315` |
| 模块 `packages` | `a5ce010a102effa8628eb0dcedcadd1a6afd8ad4` |
| 构建脚本 `scripts` | `d5e0174e519c07dcc95dfd70997fcc262b0caa98` |
| `pnpm-lock.yaml` SHA-256 | `7a62090ca8271ec886698433ed0081f1f9685734d80e4a1c6927dc18ac9a5e02` |

## 安装包核对

[下载 v1.0.0](https://github.com/DrizzleGig/magua-desktop/releases/tag/v1.0.0) 后，在下载目录中运行以下命令。

```powershell
Get-FileHash -Algorithm SHA256 -LiteralPath .\magua-1.0.0-win-x64-unsigned.exe
```

本版的 SHA-256 为 `0a050286c9b543503d353911cd02a2b69e1785ba8f0e7fdd8584f06d1cd24e5b`。如果与下载文件不一致，请停止安装。程序没有 Authenticode 签名，文件摘要只能帮助检查下载内容是否一致。

Magua 沿用 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 的部分运行时、工具和文档。继承的上游开发资料和自动化脚本可能使用上游项目名称。安装 Magua 时请以本仓库的 GitHub Release 为准。许可与来源见 [LICENSE](LICENSE)、[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)、[市场组件](packages/magua/market/PROVENANCE.md)和[桌面挂件](packages/magua/widget/PROVENANCE.md)。
