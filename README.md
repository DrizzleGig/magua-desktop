# Magua 麻瓜

English | [中文](README.zh.md)

开源小说创作 Agent · [下载 Windows x64 安装包](https://github.com/DrizzleGig/magua-desktop/releases/download/v1.0.0/magua-1.0.0-win-x64-unsigned.exe) · [官网](https://maguanovel.com)

Magua is an open-source writing app for Windows. Select a passage, discuss how a scene could unfold, compare two drafts and ask readers with different preferences for feedback. You choose what goes into the manuscript and can undo an accepted change.

## Four workspaces

- **Novel** — Write chapters, keep notes and compare alternative scenes against the current text.
- **Fan fiction** — Keep the original text alongside a separate branch and track where the stories diverge.
- **Character chat** — Start a standalone conversation, write either side and revisit earlier branches.
- **Create** — Build plugins and Skills. Run supported JavaScript projects against samples in an isolated environment, then try or roll back a tool.

## Install on Windows

[Windows x64 installer](https://github.com/DrizzleGig/magua-desktop/releases/download/v1.0.0/magua-1.0.0-win-x64-unsigned.exe) · [SHA-256](https://github.com/DrizzleGig/magua-desktop/releases/download/v1.0.0/magua-1.0.0-win-x64-unsigned.exe.sha256) · [v1.0.0 release notes](https://github.com/DrizzleGig/magua-desktop/releases/tag/v1.0.0)

The installer is **unsigned**. Windows may display a warning. Check the download against the published SHA-256 before running it. Updates are manual.

Workspaces keep separate data on this PC. Export a snapshot in each workspace before changing versions. Backups are plain text. To bring work from a development build, import a snapshot as a copy in the matching workspace.

You can write without a model. Model features require your own provider and may send the selected text and context to that provider and incur charges. Community requests and marketplace entries are local in this release.

## Source

See the [build guide](MAGUA.md), [desktop](apps/desktop), [writing modules](packages/magua) and [safety notes](SAFETY.md).

Magua builds on [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness). Magua v1.0.0 uses engine version 0.2.3-alpha.3. The root package version tracks the engine. See the [MIT license](LICENSE) and [third-party notices](THIRD_PARTY_NOTICES.md).
