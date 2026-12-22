# 历史构建说明 · Magua v1.0.1

当前测试版请看[下载和源码说明](README.zh.md)。以下步骤仅用于复现旧版。

[Windows 版发行说明](apps/desktop/MAGUA-1.0.1.zh-CN.md) · [English overview](README.md) · [中文介绍](README.zh.md)

## Windows x64

使用 Git、符合根目录 `package.json` 要求的 Node.js（推荐 24.22.3 或以上的 24.x 版本）及 pnpm 11.28.5。准备好 Python、Visual Studio C++ 构建工具和 Windows SDK。首次构建需要下载依赖和平台资源。请使用较短的工作路径，并为构建和解压预留空间。

```powershell
git clone --branch v1.0.1 --depth 1 https://github.com/DrizzleGig/magua-desktop.git
Set-Location magua-desktop
pnpm install --frozen-lockfile
pnpm run package:desktop:win:x64:unsigned
```

命令从源码构建本机未签名安装包。脚本会执行构建检查，准备运行时并调用 Electron Builder。产品信息见 [桌面清单](apps/desktop/package.json)，Windows 打包入口见 [package-target.ts](apps/desktop/scripts/package-target.ts)。

## 来源与校验

[发行标签](https://github.com/DrizzleGig/magua-desktop/tree/v1.0.1) 对应 Windows 桌面版本 1.0.1，内置 DeepSeek Harness 引擎 0.2.3-alpha.3。根目录的包版本跟随引擎。可用以下命令查看本地源码标识并核对从 [GitHub Release](https://github.com/DrizzleGig/magua-desktop/releases/tag/v1.0.1) 下载的安装包。

```powershell
git rev-parse HEAD
Get-FileHash -Algorithm SHA256 -LiteralPath .\magua-1.0.1-win-x64-unsigned.exe
```

请把下载文件的摘要与发布页的 SHA-256 和随附的校验文件对照。此版本未签名。构建时间和环境可能导致自行构建的二进制文件与发行包不同。

Magua 沿用 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 的部分运行时、工具和文档。继承的上游开发资料和自动化脚本可能使用上游项目名称。安装 Magua 时请以本仓库的 GitHub Release 为准。许可与来源见 [LICENSE](LICENSE)、[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)、[市场组件](packages/magua/market/PROVENANCE.md)和[桌面挂件](packages/magua/widget/PROVENANCE.md)。
