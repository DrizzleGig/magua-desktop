# Magua 麻瓜

[English](README.md) | 中文

[体验创作演示](https://maguanovel.com/) · [Windows x64 下载与校验](https://github.com/DrizzleGig/magua-desktop/releases/tag/v1.0.1) · [MIT 许可证](LICENSE)

**Magua 麻瓜是一款开源的桌面小说创作 Agent。** 选中一段正文，和麻瓜讨论下一场戏，对照不同写法，听听偏好不同的模拟读者怎么想。哪句话进正文，由你决定。采纳之后，也可以撤回。

## 同一个伏笔，两种写法

十年后师徒重逢，师父把剑换到了左手。第三章里，右手是比试，换左手是要教他。这次，徒弟会收剑拒绝，还是也把剑换到左手？

[![徒弟可以提前收剑，也可以反过来给师父喂招。演示展示了换个走向、改写、采纳与撤销。](assets/magua-zh.gif)](https://maguanovel.com/)

在[官网](https://maguanovel.com/)点**体验创作演示**，查第三章的前文，选一个走向。点**换个走向**对照另一稿，改好后点**采纳这一稿**，再试试**撤销采纳**。网页用预写片段演示流程，不调用模型，刷新后清空改动。

## 四个工作区

- **长篇小说**　写章节，记下人物和伏笔，把不同走向的试稿与原文放在一起比较。
- **同人小说**　原作与分支并排阅读，在分支里改写，记录故事从哪里开始不同。
- **角色对话**　独立创建角色与场景，亲自写下任一方的台词，从先前的对话分岔。
- **创造模式**　开发插件与 Skill，用样本隔离试跑受支持的 JavaScript 工程，确认后试装或回滚。

## 在 Windows 上安装

[Windows x64 安装包](https://github.com/DrizzleGig/magua-desktop/releases/download/v1.0.1/magua-1.0.1-win-x64-unsigned.exe) · [SHA-256 校验值](https://github.com/DrizzleGig/magua-desktop/releases/download/v1.0.1/magua-1.0.1-win-x64-unsigned.exe.sha256) · [v1.0.1 发行说明](https://github.com/DrizzleGig/magua-desktop/releases/tag/v1.0.1)

本版安装包**未签名**，Windows 可能显示安全提示。运行前请核对下载来源和公布的 SHA-256。更新需手动下载。

四个工作区各自在本机保存资料。换版本前，建议逐区导出快照并妥善保存明文备份。从开发版迁移时，请在新版本的对应工作区导入为副本。

不接模型也能写作。使用模型时需自行配置服务商，所选文字和上下文可能会发送给服务商并产生费用。本版的需求社区和市场记录保存在本机。

## 源码

查看[构建指南](MAGUA.md)、[桌面端](apps/desktop)、[小说创作模块](packages/magua)和[安全说明](SAFETY.zh.md)。

Magua 基于 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 开发。Magua v1.0.1 使用 0.2.3-alpha.3 版引擎，根目录的包版本指向引擎。详见 [MIT 许可证](LICENSE)及[第三方声明](THIRD_PARTY_NOTICES.md)。
