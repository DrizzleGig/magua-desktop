# Magua 麻瓜

[English](README.md) | 中文

<p align="center"><a href="https://github.com/DrizzleGig/magua-desktop/releases/tag/v2.0.0-alpha.7"><img src="packages/magua/widget/icon.png" width="96" alt="Magua"></a></p>

<p align="center"><b>陪你推敲下一幕的开源小说创作 Agent</b><br>选中一段正文，翻回前文，试写两种走向。哪一句留在书里，由你决定。</p>

<p align="center">
  <a href="https://github.com/DrizzleGig/magua-desktop/releases/latest"><img alt="Windows · 2.0.0-alpha.6" src="https://img.shields.io/badge/Windows-2.0.0--alpha.6-855181?style=flat-square&amp;labelColor=412440"></a>
  <a href="https://github.com/DrizzleGig/magua-desktop/releases/latest"><img alt="Mac M + Intel · 2.0.0-alpha.5" src="https://img.shields.io/badge/Mac_M_%2B_Intel-2.0.0--alpha.5-99561B?style=flat-square&amp;labelColor=412440"></a>
  <a href="https://github.com/DrizzleGig/magua-desktop/releases/tag/v2.0.0-alpha.7"><img alt="Android · 2.0.0-alpha.7" src="https://img.shields.io/badge/Android-2.0.0--alpha.7-855181?style=flat-square&amp;labelColor=412440"></a>
  <a href="LICENSE"><img alt="MIT" src="https://img.shields.io/badge/License-MIT-855181?style=flat-square&amp;labelColor=412440"></a>
</p>

<p align="center"><a href="https://github.com/DrizzleGig/magua-desktop/releases/tag/v2.0.0-alpha.7"><b>各平台下载与校验</b></a> · <a href="https://www.npmjs.com/package/magua-desktop">在电脑上试写</a> · <a href="https://github.com/DrizzleGig/magua-desktop/issues">反馈</a></p>

## 十年后，师父又把剑换到了左手

> 师徒重逢，别让他们和好。

第三章里，师父用右手比剑，换到左手就是在教他。到了第三招，师父总会故意露出破绽。十年后，徒弟还愿意接这一招吗？

**提前收剑。** “您教下一位吧。”　**也换左手。** “师父，您先请。”

![桌面端搜“左手”找回第三章的伏笔。Android 上，徒弟也换了左手。iPhone 上，作者从历史恢复了徒弟收剑的原稿。](assets/magua-zh.gif)

**开发版演示 · `sync-novel-28`**。桌面、Android 和 iPhone 界面在浏览器中分别运行，各用一份相同的示例书稿。演示未使用跨设备同步，公开下载版与图中版本有差异。

要体验公开试写版，在装有 Node.js 20 或更新版本的电脑上运行 `npx magua-desktop@2.0.0-alpha.7 --preview`，用浏览器打开终端显示的本机地址。进入长篇，新建一本书，写两句再刷新，从书架重开。按 Ctrl+C 结束试写。

试写使用本机 48321 端口。资料只保存在当前浏览器，和安装版分开。清理站点数据前先导出。官网暂时关闭。

## 四个工作区

完整桌面测试版把四种创作分开保存。同一场重逢，可以从四个角度来写。

| 工作区 | 可以试什么 |
| --- | --- |
| **长篇小说** | 记下第三章的伏笔，把两份试稿与正文对照，听听不同偏好的读者会怎样理解徒弟收剑的动作。 |
| **同人小说** | 保留只读原作，从重逢处分出另一条线，边读边写，标记故事从哪一句开始不同。 |
| **角色对话** | 不用先建书。扮演师父或徒弟，从同一句台词分岔，试一试谁会先开口。 |
| **创造模式** | 做一个检查伏笔的插件或 Skill。受支持的 JavaScript 工程可用样本隔离试跑，再决定是否试装或回滚。 |

## 下载与安装 · 公开测试

| 平台 | 版本 | 安装前请留意 |
| --- | --- | --- |
| Windows 10/11 x64 | [2.0.0-alpha.6](https://github.com/DrizzleGig/magua-desktop/releases/download/windows-2.0.0-alpha.6/magua-2.0.0-alpha.6-win-x64-unsigned.exe) | 完整桌面版，未签名。 |
| Mac · Apple Silicon | [2.0.0-alpha.5](https://github.com/DrizzleGig/magua-desktop/releases/download/macos-2.0.0-alpha.5-arm64/magua-2.0.0-alpha.5-mac-arm64-unsigned.dmg) | macOS 13+，未公证。 |
| Mac · Intel | [2.0.0-alpha.5](https://github.com/DrizzleGig/magua-desktop/releases/download/macos-2.0.0-alpha.5-x64/magua-2.0.0-alpha.5-mac-x64-unsigned.dmg) | macOS 13+，未公证。 |
| Android 8.0+ | [2.0.0-alpha.7](https://github.com/DrizzleGig/magua-desktop/releases/download/v2.0.0-alpha.7/Magua-2.0.0-alpha.7-Android-public.apk) | APK，测试签名。 |
| iPhone | 暂无公开安装包 | 网页试写暂停，保留已有资料。 |

在 Windows 或安卓写几句，退出再打开。也可以添加角色好友，试试私聊记忆、自制表情和群聊。**公开账号同步尚未开放**，请保留旧版和备份。

安装前请按[发行说明](https://github.com/DrizzleGig/magua-desktop/releases/tag/v2.0.0-alpha.7)核对 SHA-256。若系统拦截安装，请保留防护并反馈。

也可以用 [npm 下载工具](https://www.npmjs.com/package/magua-desktop)。在 Node.js 20 或更新版本上运行 `npx magua-desktop@latest`，将对应的安装包下载到当前目录并校验 SHA-256。工具不会自动安装。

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
