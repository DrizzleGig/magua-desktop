# Magua 麻瓜

[English](README.md) | 中文

开源小说创作 Agent · [下载 Windows x64 安装包](https://github.com/DrizzleGig/magua-desktop/releases/download/v1.0.1/magua-1.0.1-win-x64-unsigned.exe) · [官网](https://maguanovel.com)

Magua 是一款开源小说创作桌面应用。选中一段正文，和麻瓜讨论这一幕可以怎么写，对照两份试稿，再听听偏好不同的读者怎么想。是否采用由你决定，采用后也可以撤回。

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
