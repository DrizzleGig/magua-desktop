# Magua 麻瓜

[English](README.md) | 中文

<p align="center"><a href="https://github.com/DrizzleGig/magua-desktop/releases/tag/v2.0.0-alpha.7"><img src="packages/magua/widget/icon.png" width="96" alt="Magua"></a></p>

<p align="center"><b>陪你写故事、和角色聊天、操作手机的开源 Agent</b><br>把两本书里的人拉进同一个群，试写两个结局。还可以让麻瓜在 Android 上跨应用查找、开始计时、准备日程。</p>

<p align="center">
  <a href="https://github.com/DrizzleGig/magua-desktop/releases/latest"><img alt="Windows · 2.0.0-alpha.6" src="https://img.shields.io/badge/Windows-2.0.0--alpha.6-855181?style=flat-square&amp;labelColor=412440"></a>
  <a href="https://github.com/DrizzleGig/magua-desktop/releases/latest"><img alt="Mac M + Intel · 2.0.0-alpha.5" src="https://img.shields.io/badge/Mac_M_%2B_Intel-2.0.0--alpha.5-99561B?style=flat-square&amp;labelColor=412440"></a>
  <a href="https://github.com/DrizzleGig/magua-desktop/releases/tag/v2.0.0-alpha.7"><img alt="Android · 2.0.0-alpha.7" src="https://img.shields.io/badge/Android-2.0.0--alpha.7-855181?style=flat-square&amp;labelColor=412440"></a>
  <a href="https://github.com/DrizzleGig/magua-desktop/releases/tag/iphone-2.0.0-20018"><img alt="iPhone · 20018 · 未签名" src="https://img.shields.io/badge/iPhone-20018%20%E6%9C%AA%E7%AD%BE%E5%90%8D-4D5C82?style=flat-square&amp;labelColor=412440"></a>
  <a href="LICENSE"><img alt="MIT" src="https://img.shields.io/badge/License-MIT-855181?style=flat-square&amp;labelColor=412440"></a>
</p>

<p align="center"><a href="#downloads"><b>各平台下载与校验</b></a> · <a href="#iphone-20018">iPhone 安装教程</a> · <a href="https://www.npmjs.com/package/magua-desktop">在电脑上试写</a> · <a href="https://github.com/DrizzleGig/magua-desktop/issues">反馈</a></p>

[角色对话](#demo-chat) · [日常 Agent](#demo-agent) · [跨应用操作](#demo-boat) · [时钟和日历](#demo-phone) · [写作 Agent](#demo-book) · [同人和创造](#demo-studio) · [长篇小说](#demo-novel)

**开发版演示 · `sync-novel-28`**　公开下载版与下方演示有差异。跨应用查找、时钟和日历录自 Android 20037 测试版模拟器。其余界面在隔离浏览器里运行，使用虚构资料和预写回复，没有调用在线模型。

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

**北岸渡口，下一班几点？** 在 Android 开启「麻瓜 · 操作引导」无障碍服务，核对这次允许的操作，点「同意并开始查找」。麻瓜在另一个应用里填写岸名、翻页、打开匹配的站点，再把核对过的时间带回来。过程中可以暂停或停止。

![麻瓜在 BoatLab 自动输入北岸，翻页找到北岸渡口，打开详情。返回麻瓜后也显示下一班 18:40。](assets/magua-boat-zh.gif)

BoatLab 是独立的测试应用，班次为模拟数据。操作引导只支持指定应用和任务。这段演示没有查询真实交通信息或购票。

<a id="demo-phone"></a>

## 时钟和日历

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

## 在电脑上试写

要体验公开试写版，在装有 Node.js 20 或更新版本的电脑上运行 `npx magua-desktop@2.0.0-alpha.7 --preview`，用浏览器打开终端显示的本机地址。进入长篇，新建一本书，写两句再刷新，从书架重开。按 Ctrl+C 结束试写。

试写使用本机 48321 端口。资料只保存在当前浏览器，和安装版分开。清理站点数据前先导出。官网暂时关闭。

<a id="downloads"></a>

## 下载与安装 · 公开测试

| 平台 | 版本 | 安装前请留意 |
| --- | --- | --- |
| Windows 10/11 x64 | [2.0.0-alpha.6](https://github.com/DrizzleGig/magua-desktop/releases/download/windows-2.0.0-alpha.6/magua-2.0.0-alpha.6-win-x64-unsigned.exe) | 完整桌面版，未签名。 |
| Mac · Apple Silicon | [2.0.0-alpha.5](https://github.com/DrizzleGig/magua-desktop/releases/download/macos-2.0.0-alpha.5-arm64/magua-2.0.0-alpha.5-mac-arm64-unsigned.dmg) | macOS 13+，未公证。 |
| Mac · Intel | [2.0.0-alpha.5](https://github.com/DrizzleGig/magua-desktop/releases/download/macos-2.0.0-alpha.5-x64/magua-2.0.0-alpha.5-mac-x64-unsigned.dmg) | macOS 13+，未公证。 |
| Android 8.0+ | [2.0.0-alpha.7](https://github.com/DrizzleGig/magua-desktop/releases/download/v2.0.0-alpha.7/Magua-2.0.0-alpha.7-Android-public.apk) | APK，测试签名。 |
| iPhone · iOS 16+ | [2.0.0 (20018) · IPA](https://github.com/DrizzleGig/magua-desktop/releases/download/iphone-2.0.0-20018/Magua-20018.ipa) | 未签名，需电脑[个人签名安装](#iphone-20018)。[发行说明与校验](https://github.com/DrizzleGig/magua-desktop/releases/tag/iphone-2.0.0-20018)。 |

在 Windows 或安卓写几句，退出再打开。也可以添加角色好友，试试私聊记忆、自制表情和群聊。**公开账号同步尚未开放**，请保留旧版和备份。

Windows、Mac 和 Android 安装前请按[发行说明](https://github.com/DrizzleGig/magua-desktop/releases/tag/v2.0.0-alpha.7)核对 SHA-256。若系统拦截安装，请保留防护并反馈。

电脑和 Android 安装包也可以用 [npm 下载工具](https://www.npmjs.com/package/magua-desktop)。在 Node.js 20 或更新版本上运行 `npx magua-desktop@latest`，将对应的安装包下载到当前目录并校验 SHA-256。工具不会自动安装。

<a id="iphone-20018"></a>

### iPhone 个人签名安装 · 20018

**iOS 16 及以上 · 未签名 IPA · 个人试用。** 20018 基于 `sync-novel-24`，与首页演示的 `sync-novel-28` 有差异。书稿默认保存在本机，公网账号同步未开放。

[下载 Magua-20018.ipa](https://github.com/DrizzleGig/magua-desktop/releases/download/iphone-2.0.0-20018/Magua-20018.ipa) · 离线教程 [中文](https://github.com/DrizzleGig/magua-desktop/releases/download/iphone-2.0.0-20018/Magua-20018-zh.html) / [English](https://github.com/DrizzleGig/magua-desktop/releases/download/iphone-2.0.0-20018/Magua-20018-en.html) · [校验文件](https://github.com/DrizzleGig/magua-desktop/releases/download/iphone-2.0.0-20018/SHA256SUMS.txt)

**已有旧版先备份。** 导出并试读重要书稿、恢复稿和角色资料，保留原应用。沿用原签名身份和签名后的应用标识。若无法确认，或工具要求卸载、改标识、撤销证书或安装第二份，请取消。真机覆盖和续签尚未验证。

1. 在 Windows 下载 IPA，保持原文件。在下载目录打开 PowerShell，运行 `Get-FileHash .\Magua-20018.ipa -Algorithm SHA256`，与下方校验值逐位比对。不一致就停止。
2. 按 [iloader 官网](https://iloader.app/)说明准备 iTunes 和 [iloader 桌面版](https://github.com/nab138/iloader/releases)。用 USB 数据线连接并解锁 iPhone，只信任自己的电脑，在工具中核对设备。
3. iloader 是第三方签名工具。确认愿意使用后，在本机用自己的 Apple 账户登录，点「快捷安装 → 导入 IPA」，选择 `Magua-20018.ipa`。不要分享密码、验证码或配对文件。
4. 如有提示，在「设置 → 通用 → VPN 与设备管理」只信任自己的签名账户。按需在「设置 → 隐私与安全性」开启[开发者模式](https://developer.apple.com/documentation/xcode/enabling-developer-mode-on-a-device)，重启后确认。此模式会降低部分安全保护，仅在测试设备上使用。
5. 首次安装用虚构章节试写，等到「已存本机」，退出再打开核对。升级先检查原有资料。[免费个人签名](https://developer.apple.com/help/account/basics/about-your-developer-account/)的描述文件自签发起有效 7 天，建议第 6 天备份，再用同一账户和应用标识续签。

SHA-256 · `Magua-20018.ipa`

```text
f6bae860f7d0137f555d203280d48ec85fb517405d6bf30788a0b157cda02dd2
```

## 书稿、备份与模型

- **先备份。** 请先从原应用逐区导出快照。备份是明文，请妥善保管。从开发版迁入时，在对应工作区导入为副本。测试版请用虚构片段，保留原稿。
- **不接模型也能写。** 使用 AI 功能要自行配置模型服务。选段和相关上下文可能发送给服务商并产生费用。

## 反馈与参与

请到 [GitHub Issues](https://github.com/DrizzleGig/magua-desktop/issues) 说明遇到问题的步骤，附一段虚构示例。请勿公开私人书稿、聊天记录或密钥。参与开发请看[贡献指南](CONTRIBUTING.zh.md)。

## 源码、许可与致谢

本版 [Android 与共享核心源码增量](https://github.com/DrizzleGig/magua-desktop/releases/download/v2.0.0-alpha.7/Magua-2.0.0-alpha.7-source.zip) 包含客户端同步恢复及测试。桌面安装包仍使用 [Windows alpha.6 增量](https://github.com/DrizzleGig/magua-desktop/releases/download/windows-2.0.0-alpha.6/Magua-2.0.0-alpha.6-Windows-source.zip)。依赖和构建范围见附件。GitHub 自动生成的源码快照不包含完整原生工程。[旧版构建指南](MAGUA.md)仅供复现。

Magua 由 [DrizzleGig](https://github.com/DrizzleGig) 发起、设计并维护，基于 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 开发。根目录的包版本跟随引擎。

感谢 [OpenAI Codex](https://openai.com/codex/) 在架构讨论、代码实现、界面迭代、测试和问题修复中的协助。也谢谢每一位试写、反馈和贡献代码的朋友。

[MIT 许可证](LICENSE) · [第三方声明](THIRD_PARTY_NOTICES.md) · [安全说明](SAFETY.zh.md)
