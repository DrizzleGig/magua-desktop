# Magua 麻瓜

[English](README.md) | 中文

<p align="center"><a href="#downloads"><img src="packages/magua/widget/icon.png" width="96" alt="Magua"></a></p>

<p align="center"><b>陪你写故事、和角色聊天、操作手机的开源 Agent</b><br>让两本书里的角色在群聊中相遇，为同一次重逢写两个结局。写作前，也可以请麻瓜查世界时间、开计时器。</p>

<p align="center">
  <a href="https://github.com/DrizzleGig/magua-desktop/releases/tag/v2.0.0-alpha.8"><img alt="Windows · alpha.8" src="https://img.shields.io/badge/Windows-alpha.8-78527F?style=flat-square&amp;labelColor=412440"></a>
  <a href="https://github.com/DrizzleGig/magua-desktop/releases/tag/v2.0.0-alpha.8"><img alt="Mac M · alpha.8" src="https://img.shields.io/badge/Mac%20M-alpha.8-955428?style=flat-square&amp;labelColor=412440"></a>
  <a href="https://github.com/DrizzleGig/magua-desktop/releases/tag/v2.0.0-alpha.8"><img alt="Mac Intel · alpha.8" src="https://img.shields.io/badge/Mac%20Intel-alpha.8-955428?style=flat-square&amp;labelColor=412440"></a>
  <a href="https://github.com/DrizzleGig/magua-desktop/releases/tag/v2.0.0-alpha.8"><img alt="Android · alpha.8" src="https://img.shields.io/badge/Android-alpha.8-286558?style=flat-square&amp;labelColor=412440"></a>
  <a href="https://github.com/DrizzleGig/magua-desktop/releases/tag/v2.0.0-alpha.8"><img alt="iPhone · 20019 IPA" src="https://img.shields.io/badge/iPhone-20019%20IPA-4D5C82?style=flat-square&amp;labelColor=412440"></a>
  <a href="LICENSE"><img alt="MIT" src="https://img.shields.io/badge/License-MIT-855181?style=flat-square&amp;labelColor=412440"></a>
</p>

<p align="center"><a href="#downloads"><b>下载与校验</b></a> · <a href="#install">安装指南</a> · <a href="#iphone-20019">iPhone 签名</a> · <a href="#try-local">电脑试写</a> · <a href="https://github.com/DrizzleGig/magua-desktop/issues/new?template=install.yml">安装反馈</a></p>

**先看演示**　[角色对话](#demo-chat) · [日常 Agent](#demo-agent) · [跨应用操作](#demo-boat) · [时钟和日历](#demo-phone) · [写作 Agent](#demo-book) · [同人和创造](#demo-studio) · [长篇小说](#demo-novel)

**[四端公开测试版 · alpha.8](https://github.com/DrizzleGig/magua-desktop/releases/tag/v2.0.0-alpha.8)**　Windows、Mac 双架构、Android 20038 和 iPhone 20019 采用同一批 `sync-novel-28` 共享代码。[看 Android 实测](#demo-boat) · [按设备下载](#downloads)。升级前请先导出并试读备份。

屏幕亮度和东京时间录自 Android 20038 公开包。渡口、计时与日历录自 20037 测试包，均在模拟器上操作。其余画面来自隔离浏览器里的开发版。书稿和回复为离线样例。

<a id="demo-chat"></a>

## 角色对话

> “末班船还等我吗？”<br>
> “看见岸上那盏灯了吗？灯没灭，我就没走。”

从《灯火渡》第一章认识裴舟，告诉他船票藏在哪儿，点「记住这句话」。引用他许下的承诺，再把另一本书里的岑夏也请进群。船上只剩一个位置，谁会先走？

![从书里添加裴舟为好友，标记私聊记忆，引用回复，邀请岑夏轮流接话，最后重开私聊。](assets/magua-chat-zh.gif)

这轮群聊里，麻瓜请两人分别接话时，都没带上那句私聊。回到裴舟的对话，船票那句仍标着「已记住」。也可以不建书，直接写人设或导入角色卡。

<a id="demo-agent"></a>

## 日常 Agent

赶船前问麻瓜要一份出门清单。翻回对话记录，挑出最要紧的一项，在首页输入「添加待办 出门前检查停航通知」。确认保存后，办完就能打勾。待办保存在本机。

![麻瓜列出行前清单。用户重开对话，再单独添加一条待办，勾选完成并重新打开核对。](assets/magua-agent-zh.gif)

<a id="demo-boat"></a>

## 跨应用操作

**Android 20038 公开包实测。** 打开「手机助手」，选「查屏幕亮度」或「查世界时间」。麻瓜从系统设置读到 83%，再去时钟里翻页、搜索 Tokyo，带回下午 3:07。两次查找都没有更改系统设置或添加城市。

![安卓公开包从显示设置读到亮度 83%，再在系统时钟里查东京时间，回到麻瓜核对结果。](assets/magua-display-zh.gif)

1. 先看任务会读取什么、点哪里。需要跨应用引导时，点「管理无障碍权限」，在系统设置里自行开启「麻瓜 · 操作引导」。写作和角色对话不需要它。
2. 返回麻瓜，核对目标和步骤，点「同意并开始查找」。服务可读取目标页面元素、滚动、点击和输入指定内容。引导过程不截图、不上传页面内容。
3. 可在浮条暂停或停止。遇到系统权限弹窗请自行处理，再从麻瓜重试。用完可在系统设置里关闭服务。

只支持已适配的应用和页面。厂商改版、目标应用版本或签名不匹配时，入口可能隐藏或任务会停止。若系统[限制敏感设置](https://support.google.com/android/answer/12623953)，请保留防护。iPhone 不提供这项 Android 服务。

<details>
<summary>开发演示 · 在另一个应用翻页查班次</summary>


**北岸渡口，下一班几点？** 测试机上的 BoatLab 提供模拟班次。麻瓜填写岸名、翻页、核对站点，返回后显示 18:40。公开包不含 BoatLab，也不提供真实船期。

![麻瓜在 BoatLab 自动输入北岸，翻页找到北岸渡口，打开详情。返回麻瓜后也显示下一班 18:40。](assets/magua-boat-zh.gif)

</details>

<a id="demo-phone"></a>

## 时钟和日历

公开 Android 版可以把计时交给系统时钟。下图是 20037 测试版的计时和日历联动示例。

选「写作计时 · 约改稿」，先确认 25 分钟，交给系统时钟。回到麻瓜，再核对明晚 8 点的日程。每一步都可以停下来。

![系统时钟开始倒计时。用户返回麻瓜，核对时间，打开日历中的“改稿”草稿。](assets/magua-phone-zh.gif)

模拟器里的倒计时已经开始，系统拦截了时钟通知，未验证到点提醒。日历已填好「改稿」和时间，停在保存前，未设提醒。

<a id="demo-book"></a>

## 写作 Agent

「带我操作」会在麻瓜里标出下一步，由你点击。写下「裴舟还在等她」，再和麻瓜讨论，要求**删掉“等”字，用一个动作收尾**。发送前可以检查上下文，收到候选后可以保留、追加、替换或放弃。

![跟随引导新建作品，提出改写要求，核对待发送材料，对照候选与原文，选择替换后才写入本章。](assets/magua-book-zh.gif)

<a id="demo-studio"></a>

## 同人和创造

原作里裴舟吹灭了灯。同人分支里，他把灯挂得更高。再开一条分支，让撑伞的人回来。原作一直只读。

切到创造模式，把「这一笔兑现了哪句承诺？」写进 Skill。拿刚才的句子试跑，看看填好样本的指令。本次只在本地展开模板。

![保留只读原作，在两条分支写不同的结尾，再用新句子试跑一个检查伏笔的 Skill 模板。](assets/magua-studio-zh.gif)

<a id="demo-novel"></a>

## 长篇小说

> 师徒重逢，别让他们和好。

十年后，师父又把剑换到了左手。桌面端搜「左手」，翻回第三章才知道，他用右手比剑，换到左手就是在教人。徒弟还愿意接这一招吗？

**Android 上试一稿**　徒弟也换左手。「师父，您先请。」<br>
**iPhone 上恢复原稿**　徒弟提前收剑。「您教下一位吧。」

![桌面端检索前文，Android 对照两个版本，iPhone 从历史恢复原稿并重开。](assets/magua-zh.gif)

三个界面各用一份相同的示例书稿，演示未使用跨设备同步。

<a id="try-local"></a>

## 在电脑上试写

在电脑上安装 Node.js 20 或更新版本，即可用 [npm 版麻瓜](https://www.npmjs.com/package/magua-desktop) 本机试写。原生应用见[四端下载](#downloads)。

```sh
npx magua-desktop@2.0.0-alpha.8 --preview
```

用浏览器打开终端显示的本机地址。新建一本长篇，写两句再刷新，从书架重开。按 Ctrl+C 结束试写。

试写使用本机 48321 端口。资料只保存在当前浏览器，和安装版分开。清理站点数据前先导出。官网暂停期间仍可在本机试写。

<a id="downloads"></a>

## 下载与校验

**[一次发布，五个安装文件](https://github.com/DrizzleGig/magua-desktop/releases/tag/v2.0.0-alpha.8)**　电脑端和 Android 显示 2.0.0-alpha.8。iPhone 沿用 2.0.0，内部版本号为 20019，需要个人签名。

| 设备 | 下载 | 版本与说明 | 校验 |
| --- | --- | --- | --- |
| Windows 10/11 x64 | [EXE · 352.0 MiB](https://github.com/DrizzleGig/magua-desktop/releases/download/v2.0.0-alpha.8/magua-2.0.0-alpha.8-win-x64-unsigned.exe) | [2.0.0-alpha.8](https://github.com/DrizzleGig/magua-desktop/releases/tag/v2.0.0-alpha.8) | [SHA-256](https://github.com/DrizzleGig/magua-desktop/releases/download/v2.0.0-alpha.8/SHA256SUMS.txt) |
| Mac · Apple Silicon | [DMG · 305.1 MiB](https://github.com/DrizzleGig/magua-desktop/releases/download/v2.0.0-alpha.8/magua-2.0.0-alpha.8-mac-arm64-unsigned.dmg) | [2.0.0-alpha.8](https://github.com/DrizzleGig/magua-desktop/releases/tag/v2.0.0-alpha.8) | [SHA-256](https://github.com/DrizzleGig/magua-desktop/releases/download/v2.0.0-alpha.8/SHA256SUMS.txt) |
| Mac · Intel | [DMG · 327.5 MiB](https://github.com/DrizzleGig/magua-desktop/releases/download/v2.0.0-alpha.8/magua-2.0.0-alpha.8-mac-x64-unsigned.dmg) | [2.0.0-alpha.8](https://github.com/DrizzleGig/magua-desktop/releases/tag/v2.0.0-alpha.8) | [SHA-256](https://github.com/DrizzleGig/magua-desktop/releases/download/v2.0.0-alpha.8/SHA256SUMS.txt) |
| Android 8.0+ | [APK · 2.0 MiB](https://github.com/DrizzleGig/magua-desktop/releases/download/v2.0.0-alpha.8/Magua-2.0.0-alpha.8-Android-public.apk) | [alpha.8 · 20038](https://github.com/DrizzleGig/magua-desktop/releases/tag/v2.0.0-alpha.8) | [SHA-256](https://github.com/DrizzleGig/magua-desktop/releases/download/v2.0.0-alpha.8/SHA256SUMS.txt) |
| iPhone · iOS 16+ | [IPA · 10.2 MiB](https://github.com/DrizzleGig/magua-desktop/releases/download/v2.0.0-alpha.8/Magua-2.0.0-20019-iPhone-unsigned.ipa) | [2.0.0 · 20019](https://github.com/DrizzleGig/magua-desktop/releases/tag/v2.0.0-alpha.8) | [SHA-256](https://github.com/DrizzleGig/magua-desktop/releases/download/v2.0.0-alpha.8/SHA256SUMS.txt) |

**Mac 选哪一个？** 点苹果菜单 → 关于本机。看到 Apple M 系列芯片就选 Apple Silicon，看到 Intel 处理器就选 Intel。两种都需要 macOS 13 或更新版本。

点表格中同一行的 SHA-256，找到与下载文件同名的一行。对比完整的 64 位校验值，任何一位不同都先停下。

在下载目录中，Windows 用 PowerShell，Mac 用终端。把示例文件名换成你下载的文件名。

```powershell
Get-FileHash .\magua-2.0.0-alpha.8-win-x64-unsigned.exe -Algorithm SHA256
```

```sh
shasum -a 256 magua-2.0.0-alpha.8-mac-arm64-unsigned.dmg
```

也可以运行 `npx magua-desktop@2.0.0-alpha.8 --list` 查看这五个文件。把 `--list` 换成 `--platform iphone` 即可下载并校验未签名 IPA。

<a id="install"></a>

### 安装与首次打开

- **Windows**　核对文件后，打开 EXE，按向导安装。这个测试包未签名。
- **Mac**　打开 DMG，把麻瓜拖到「应用程序」。测试版未使用 Apple Developer ID 签名，也未公证。
- **Android**　核对来源后打开 APK。公开测试签名与 20007 相同。模拟器已验证覆盖安装并重开原章节。若提示签名冲突，保留旧应用和数据。[操作引导设置](#demo-boat)
- **iPhone**　按[下方教程](#iphone-20019)在电脑上签名，不能在手机浏览器里直接点开安装。

系统拦截时请保留防护，先[反馈安装问题](https://github.com/DrizzleGig/magua-desktop/issues/new?template=install.yml)。首次试用时，新建一本虚构作品，写两句，等待保存，完全退出再打开。**公开账号同步尚未开放。**

<a id="iphone-20018"></a>
<a id="iphone-20019"></a>

### iPhone 个人签名安装 · 20019

**iOS 16 及以上 · 未签名 IPA · 个人试用。** 20019 已接入 `sync-novel-28`。模拟器已验证从 20018 覆盖升级和重开。真机签名、升级与续签仍需自行验证。

[下载 Magua-2.0.0-20019-iPhone-unsigned.ipa](https://github.com/DrizzleGig/magua-desktop/releases/download/v2.0.0-alpha.8/Magua-2.0.0-20019-iPhone-unsigned.ipa) · 离线教程 [中文](https://github.com/DrizzleGig/magua-desktop/releases/download/v2.0.0-alpha.8/Magua-20019-zh.html) / [English](https://github.com/DrizzleGig/magua-desktop/releases/download/v2.0.0-alpha.8/Magua-20019-en.html) · [校验文件](https://github.com/DrizzleGig/magua-desktop/releases/download/v2.0.0-alpha.8/SHA256SUMS.txt)

**已有旧版先备份。** 导出并试读重要书稿、恢复稿和角色资料，保留原应用。沿用原签名身份和签名后的应用标识。若无法确认，或工具要求卸载、改标识、撤销证书或安装第二份，请取消。真机覆盖和续签尚未验证。

1. 在 Windows 下载 IPA，保持原文件。在下载目录打开 PowerShell，运行 `Get-FileHash .\Magua-2.0.0-20019-iPhone-unsigned.ipa -Algorithm SHA256`，与下方校验值逐位比对。不一致就停止。
2. 按 [iloader 官网](https://iloader.app/)说明准备 iTunes 和 [iloader 桌面版](https://github.com/nab138/iloader/releases)。用 USB 数据线连接并解锁 iPhone，只信任自己的电脑，在工具中核对设备。
3. iloader 是第三方签名工具。确认愿意使用后，在本机用自己的 Apple 账户登录，点「快捷安装 → 导入 IPA」，选择 `Magua-2.0.0-20019-iPhone-unsigned.ipa`。不要分享密码、验证码或配对文件。
4. 如有提示，在「设置 → 通用 → VPN 与设备管理」只信任自己的签名账户。按需在「设置 → 隐私与安全性」开启[开发者模式](https://developer.apple.com/documentation/xcode/enabling-developer-mode-on-a-device)，重启后确认。此模式会降低部分安全保护，仅在测试设备上使用。
5. 首次安装用虚构章节试写，等到「已存本机」，退出再打开核对。升级先检查原有资料。[免费个人签名](https://developer.apple.com/help/account/basics/about-your-developer-account/)的描述文件自签发起有效 7 天，建议第 6 天备份，再用同一账户和应用标识续签。

SHA-256 · `Magua-2.0.0-20019-iPhone-unsigned.ipa`

```text
cdbf32ec0f5c055585fa346083f62d2b5cea148f8678e96fb026508fcc7d2c13
```

## 书稿、备份与模型

- **先备份。** 请先从原应用逐区导出快照。备份是明文，请妥善保管。从开发版迁入时，在对应工作区导入为副本。测试版请用虚构片段，保留原稿。
- **不接模型也能写。** 使用 AI 功能要自行配置模型服务。选段和相关上下文可能发送给服务商并产生费用。

## 反馈与参与

下载、安装或续签时遇到问题，请用[安装反馈表](https://github.com/DrizzleGig/magua-desktop/issues/new?template=install.yml)。其他问题请到 [GitHub Issues](https://github.com/DrizzleGig/magua-desktop/issues) 说明遇到问题的步骤，附一段虚构示例。请勿公开私人书稿、聊天记录或密钥。参与开发请看[贡献指南](CONTRIBUTING.zh.md)。

## 源码、许可与致谢

本次构建源码 · [Windows](https://github.com/DrizzleGig/magua-desktop/tree/cada044325077331ef1ed9c27c81158500892043) · [Mac](https://github.com/DrizzleGig/magua-desktop/tree/3f0d9558c3a195c4f75622105656ffe5b763a0ea) · [iPhone](https://github.com/DrizzleGig/magua-desktop/tree/bff020cd1ea5888292faf1440f9541b85f101818) · [Android](https://github.com/DrizzleGig/magua-desktop/releases/download/v2.0.0-alpha.8/Magua-2.0.0-alpha.8-Android-source.zip)

Android 附件提供本版原生代码、清单和构建脚本，按包内说明叠加到指定的共享源码提交。GitHub 自动生成的源码压缩包不含全部原生工程。[早期构建指南](MAGUA.md)仅供复现旧版本。

Magua 由 [DrizzleGig](https://github.com/DrizzleGig) 发起、设计并维护，基于 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 开发。根目录的包版本跟随引擎。

感谢 [OpenAI Codex](https://openai.com/codex/) 在架构讨论、代码实现、界面迭代、测试和问题修复中的协助。也谢谢每一位试写、反馈和贡献代码的朋友。

[MIT 许可证](LICENSE) · [第三方声明](THIRD_PARTY_NOTICES.md) · [安全说明](SAFETY.zh.md)
