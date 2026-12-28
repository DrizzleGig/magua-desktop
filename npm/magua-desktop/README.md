# 麻瓜 Magua · 2.0.0-alpha.8

在电脑浏览器里写一章小说、给同人故事开一条分支，或和书中角色聊天。这个 npm 包也能从 GitHub 下载并校验四端公开测试版。

[四端下载](https://github.com/DrizzleGig/magua-desktop/releases/tag/v2.0.0-alpha.8) · [角色对话演示](https://github.com/DrizzleGig/magua-desktop/blob/main/README.zh.md#demo-chat) · [Android 跨应用实测](https://github.com/DrizzleGig/magua-desktop/blob/main/README.zh.md#demo-boat) · [iPhone 签名教程](https://github.com/DrizzleGig/magua-desktop/blob/main/README.zh.md#iphone-20019) · [English](#english)

## 电脑本机试写

安装 Node.js 20 或更新版本，运行下面的命令，在浏览器里打开终端显示的地址。

~~~sh
npx magua-desktop@2.0.0-alpha.8 --preview
~~~

用虚构片段新建一部长篇，写几句，等页面显示已保存，再刷新页面从书架重开。也可以试试同人、角色对话和创造模式。手写无需模型。调用模型前请核对发送的内容和服务商费用。

试写只监听 `127.0.0.1:48321`。按 Ctrl+C 停止，端口占用时请先检查已启动的进程。请用同一浏览器配置和地址重开。书稿和角色资料保存在当前浏览器，与原生应用分开。**升级或清除站点数据前，先导出并试读备份。** 无痕窗口或浏览器回收空间可能使资料消失。公开账号和跨设备自动同步尚未开放。

## 下载原生应用

本次四端对应 `sync-novel-28`。先列出全部文件，再选择需要的平台。示例将 iPhone 文件保存到当前目录下的 `downloads` 文件夹。

~~~sh
npx magua-desktop@2.0.0-alpha.8 --list
npx magua-desktop@2.0.0-alpha.8 --platform iphone --output ./downloads
~~~

| 设备 | `--platform` 参数 | 文件与安装要求 |
| --- | --- | --- |
| Windows 10 / 11 x64 | `windows-x64` | 未签名 EXE |
| macOS 13+ · Apple Silicon | `mac-arm64` | DMG，未使用 Developer ID 签名，未公证 |
| macOS 13+ · Intel | `mac-x64` | DMG，未使用 Developer ID 签名，未公证 |
| Android 8+ | `android` | 20038，公开测试签名 APK |
| iPhone · iOS 16+ | `iphone` 或 `ios` | 2.0.0（20019），未签名 IPA，须在电脑上自行签名 |

不指定平台时，工具按当前电脑的系统和架构选择支持的安装包。默认保存到当前目录。请选择支持硬链接的本机目录。工具校验文件大小和 SHA-256，复用校验通过的已有文件，不覆盖同名文件，不自动安装。校验失败请停止安装，保留原文件，换空目录重试。遇到系统拦截或签名冲突，请保留防护、原应用和资料。

**Android 手机助手** 需要本人开启操作引导并确认任务，才可在已适配的应用中查世界时间或屏幕亮度。可暂停或停止。普通写作和聊天无需该权限。浏览器和 iPhone 不提供这项 Android 服务。

[各平台安装说明](https://github.com/DrizzleGig/magua-desktop/blob/main/README.zh.md#install) · [公开 SHA-256 清单](https://github.com/DrizzleGig/magua-desktop/releases/download/v2.0.0-alpha.8/SHA256SUMS.txt) · [安装反馈](https://github.com/DrizzleGig/magua-desktop/issues/new?template=install.yml)

## English

Use Node.js 20+ and run `npx magua-desktop@2.0.0-alpha.8 --preview` to try local writing and character chat. Open the printed address, save a sample chapter, then reload it from the bookshelf. Press Ctrl+C to stop. Keep the same browser profile and address. Export and check backups before upgrading or clearing site data. Browser and native storage are separate. Public account sync is unavailable. Optional model calls can incur charges.

Run `npx magua-desktop@2.0.0-alpha.8 --list` for all five files. Select `--platform windows-x64`, `mac-arm64`, `mac-x64`, `android` or `iphone`. The downloader checks size and SHA-256 on a volume with hard links. It never overwrites files or launches installers.

Windows is unsigned. Neither Mac build uses Developer ID signing or notarization. Android 20038 uses a test certificate and offers optional, user-confirmed cross-app actions. The unsigned iPhone 20019 IPA requires [personal signing](https://github.com/DrizzleGig/magua-desktop#iphone-20019). If installation is blocked, keep your protections and existing data in place. [Installation guide](https://github.com/DrizzleGig/magua-desktop#install)
