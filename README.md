# Magua 麻瓜

English | [中文](README.zh.md)

[Try the web demo](https://maguanovel.com/) · [Windows x64 download and checksum](https://github.com/DrizzleGig/magua-desktop/releases/tag/v1.0.1) · [MIT license](LICENSE)

**Magua is an open-source desktop app for writing fiction.** Select a passage, discuss the next scene with a writing agent, compare drafts and ask for feedback from different reader perspectives. You decide which words enter the manuscript. You can undo an accepted change.

## One gesture, two endings

A swordsman meets his master after ten years. His master switches the sword to his left hand. In chapter three, that gesture meant a lesson. This time, does the student put his sword away or switch hands too?

[![Two drafts of the reunion. The student can decline the lesson or challenge the master. The demo lets you edit, accept and undo a draft.](assets/magua-en.gif)](https://maguanovel.com/)

On the [website](https://maguanovel.com/), select **体验创作演示** to start the Chinese-language demo. Open the chapter three reference and choose an ending. Use **换个走向** to compare the other one, **采纳这一稿** to accept a draft and **撤销采纳** to undo it. The demo uses prewritten text and makes no model calls. Refreshing clears your edits.

## Four workspaces

- **Novel** — Write chapters, keep notes and compare alternative scenes against the current text.
- **Fan fiction** — Keep the original text alongside a separate branch and track where the stories diverge.
- **Character chat** — Start a standalone conversation, write either side and revisit earlier branches.
- **Create** — Build plugins and Skills. Run supported JavaScript projects against samples in an isolated environment, then try or roll back a tool.

## Install on Windows

[Windows x64 installer](https://github.com/DrizzleGig/magua-desktop/releases/download/v1.0.1/magua-1.0.1-win-x64-unsigned.exe) · [SHA-256](https://github.com/DrizzleGig/magua-desktop/releases/download/v1.0.1/magua-1.0.1-win-x64-unsigned.exe.sha256) · [v1.0.1 release notes](https://github.com/DrizzleGig/magua-desktop/releases/tag/v1.0.1)

The installer is **unsigned**. Windows may display a warning. Check the download against the published SHA-256 before running it. Updates are manual.

Workspaces keep separate data on this PC. Export a snapshot in each workspace before changing versions. Backups are plain text. To bring work from a development build, import a snapshot as a copy in the matching workspace.

You can write without a model. Model features require your own provider and may send the selected text and context to that provider and incur charges. Community requests and marketplace entries are local in this release.

## Source

See the [build guide](MAGUA.md), [desktop](apps/desktop), [writing modules](packages/magua) and [safety notes](SAFETY.md).

Magua builds on [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness). Magua v1.0.1 uses engine version 0.2.3-alpha.3. The root package version tracks the engine. See the [MIT license](LICENSE) and [third-party notices](THIRD_PARTY_NOTICES.md).
