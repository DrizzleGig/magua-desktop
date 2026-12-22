# Magua 麻瓜

[English](README.md) | 中文

<p align="center"><a href="https://maguanovel.com/"><img src="packages/magua/widget/icon.png" width="96" alt="Magua"></a></p>

<p align="center"><b>陪你推敲下一幕的开源小说创作 Agent</b><br>选中一段正文，翻回前文，试写两种走向。哪一句留在书里，由你决定。</p>

<p align="center">
  <a href="https://github.com/DrizzleGig/magua-desktop/releases/tag/v1.0.1"><img alt="Windows x64 · v1.0.1" src="https://img.shields.io/badge/Windows_x64-v1.0.1-855181?style=flat-square&amp;labelColor=412440"></a>
  <a href="https://github.com/DrizzleGig/magua-desktop/releases/tag/v2.0.0-alpha.1"><img alt="Windows + Android · 2.0.0-alpha.1" src="https://img.shields.io/badge/Windows_%2B_Android-2.0.0--alpha.1-99561B?style=flat-square&amp;labelColor=412440"></a>
  <a href="https://github.com/DrizzleGig/magua-desktop/releases/tag/macos-1.0.1-test.1"><img alt="Mac · Apple Silicon test" src="https://img.shields.io/badge/Mac-Apple_Silicon_test-99561B?style=flat-square&amp;labelColor=412440"></a>
  <a href="LICENSE"><img alt="MIT" src="https://img.shields.io/badge/License-MIT-855181?style=flat-square&amp;labelColor=412440"></a>
</p>

<p align="center"><a href="https://maguanovel.com/"><b>在线体验</b></a> · <a href="https://github.com/DrizzleGig/magua-desktop/releases/download/v1.0.1/magua-1.0.1-win-x64-unsigned.exe"><b>Windows 正式版下载</b></a> · <a href="https://github.com/DrizzleGig/magua-desktop/releases">各版本</a> · <a href="https://maguanovel.com/#feedback">反馈</a></p>

## 十年后，师父又把剑换到了左手

> 师徒重逢，别让他们和好。

第三章里，师父用右手比剑，换到左手就是在教他。到了第三招，师父总会故意露出破绽。十年后，徒弟还愿意接这一招吗？

**提前收剑。** “您教下一位吧。”　**也换左手。** “师父，您先请。”

[![官网演示中，对照师徒重逢的两份试稿，改写一句，采纳后再撤销。](assets/magua-zh.gif)](https://maguanovel.com/)

在[官网](https://maguanovel.com/)点 **体验创作演示**，展开 **查前文**，选一个走向。点 **换个走向** 看另一稿，自己改一句，试试 **采纳这一稿** 和 **撤销采纳**。演示使用预写片段，不调用模型，刷新即清空改动。

## 四个工作区

Windows 正式版把四种创作分开保存。同一场重逢，可以从四个角度来写。

| 工作区 | 可以试什么 |
| --- | --- |
| **长篇小说** | 记下第三章的伏笔，把两份试稿与正文对照，听听不同偏好的读者会怎样理解徒弟收剑的动作。 |
| **同人小说** | 保留只读原作，从重逢处分出另一条线，边读边写，标记故事从哪一句开始不同。 |
| **角色对话** | 不用先建书。扮演师父或徒弟，从同一句台词分岔，试一试谁会先开口。 |
| **创造模式** | 做一个检查伏笔的插件或 Skill。受支持的 JavaScript 工程可用样本隔离试跑，再决定是否试装或回滚。 |

## 下载与安装

| 平台 | 版本 | 安装前请留意 |
| --- | --- | --- |
| Windows x64 | [正式版 v1.0.1](https://github.com/DrizzleGig/magua-desktop/releases/tag/v1.0.1) | 日常写作首选。安装包未签名，手动更新。 [SHA-256](https://github.com/DrizzleGig/magua-desktop/releases/download/v1.0.1/magua-1.0.1-win-x64-unsigned.exe.sha256) |
| Windows 10/11 x64 | [2.0.0-alpha.1](https://github.com/DrizzleGig/magua-desktop/releases/tag/v2.0.0-alpha.1) | 公开测试，未签名。选择文件名以 `-Windows-x64-public.exe` 结尾的安装包。 |
| Android 8.0+ | [2.0.0-alpha.1](https://github.com/DrizzleGig/magua-desktop/releases/tag/v2.0.0-alpha.1) | 选择 `-Android-public.apk` 结尾的安装包。使用测试签名，尚待真机验证。 |
| Mac · Apple Silicon | [测试版 1.0.1](https://github.com/DrizzleGig/magua-desktop/releases/tag/macos-1.0.1-test.1) | 仅限 M 系列芯片。DMG 未经 Apple 开发者签名或公证。 |

**公开测试能试什么？** 在 Windows 或安卓写几句，退出再打开，看看文字还在不在。添加角色好友，试试单聊和群聊。数据只存在当前设备，账号登录、跨设备同步和配对暂未开放。iPhone 暂无安装包。

安装前请对照发行页校验文件，公开测试版见 [SHA256SUMS.txt](https://github.com/DrizzleGig/magua-desktop/releases/download/v2.0.0-alpha.1/SHA256SUMS.txt)。若系统拦截安装，请保留安全防护并反馈提示内容。

## 书稿、备份与模型

- **先备份。** Windows 正式版可逐区导出快照。备份是明文，请妥善保管。从开发版迁入时，在对应工作区导入为副本。测试版请用虚构片段，保留原稿。
- **不接模型也能写。** 使用 AI 功能要自行配置模型服务。选段和相关上下文可能发送给服务商并产生费用。正式版的需求社区和市场记录保存在本机。

## 反馈与参与

写到哪一步卡住了？在[官网反馈](https://maguanovel.com/#feedback)，或到 [GitHub Issues](https://github.com/DrizzleGig/magua-desktop/issues) 留下一段虚构示例。请勿公开私人书稿、聊天记录或密钥。复现问题、改进译文和提交代码请看[贡献指南](CONTRIBUTING.zh.md)。

## 源码、许可与致谢

从[桌面端](apps/desktop)、[小说模块](packages/magua)或 [Windows 构建指南](MAGUA.md)开始。公开测试版发行页自动附带的 Source code 是仓库快照，不包含完整的 2.0 测试版构建工程。

Magua 由 [DrizzleGig](https://github.com/DrizzleGig) 发起、设计并维护，基于 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 开发。Windows v1.0.1 使用 0.2.3-alpha.3 版引擎，根目录的包版本跟随引擎。

感谢 [OpenAI Codex](https://openai.com/codex/) 在架构讨论、代码实现、界面迭代、测试和问题修复中的协助。也谢谢每一位试写、反馈和贡献代码的朋友。

[MIT 许可证](LICENSE) · [第三方声明](THIRD_PARTY_NOTICES.md) · [安全说明](SAFETY.zh.md)
