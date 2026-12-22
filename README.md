# Magua 麻瓜

English | [中文](README.zh.md)

<p align="center"><a href="https://maguanovel.com/"><img src="packages/magua/widget/icon.png" width="96" alt="Magua"></a></p>

<p align="center"><b>An open-source writing agent for fiction</b><br>Select a passage, revisit an earlier chapter and try two ways forward. You decide what stays on the page.</p>

<p align="center">
  <a href="https://github.com/DrizzleGig/magua-desktop/releases/tag/v1.0.1"><img alt="Windows x64 · v1.0.1" src="https://img.shields.io/badge/Windows_x64-v1.0.1-855181?style=flat-square&amp;labelColor=412440"></a>
  <a href="https://github.com/DrizzleGig/magua-desktop/releases/tag/v2.0.0-alpha.1"><img alt="Windows + Android · 2.0.0-alpha.1" src="https://img.shields.io/badge/Windows_%2B_Android-2.0.0--alpha.1-99561B?style=flat-square&amp;labelColor=412440"></a>
  <a href="https://github.com/DrizzleGig/magua-desktop/releases/tag/macos-1.0.1-test.1"><img alt="Mac · Apple Silicon test" src="https://img.shields.io/badge/Mac-Apple_Silicon_test-99561B?style=flat-square&amp;labelColor=412440"></a>
  <a href="LICENSE"><img alt="MIT" src="https://img.shields.io/badge/License-MIT-855181?style=flat-square&amp;labelColor=412440"></a>
</p>

<p align="center"><a href="https://maguanovel.com/"><b>Web demo</b></a> · <a href="https://github.com/DrizzleGig/magua-desktop/releases/download/v1.0.1/magua-1.0.1-win-x64-unsigned.exe"><b>Windows download</b></a> · <a href="https://github.com/DrizzleGig/magua-desktop/releases">All releases</a> · <a href="https://maguanovel.com/#feedback">Feedback</a></p>

## Ten years later, the master switches hands again

> The swordsman meets his master again. Don’t let them reconcile.

In chapter three, the master fought with his right hand and taught with his left. On the third stroke, he always left an opening. Ten years on, will his student still take the lesson?

**Sheathe the sword early.** “Teach someone else.”　**Switch hands too.** “After you, Master.”

[![Web demo showing the two drafts, an edit and how to undo an accepted change.](assets/magua-en.gif)](https://maguanovel.com/)

On the [Chinese demo site](https://maguanovel.com/), click **体验创作演示**, expand **查前文** and pick an ending. Select **换个走向** to see the alternative. Edit a line, accept it with **采纳这一稿** and undo with **撤销采纳**. The demo uses prewritten text and makes no model calls. Refreshing clears your edits.

## Four workspaces

The stable Windows app keeps each workspace separate. Here are four ways to explore the same reunion.

| Workspace | Try it with this scene |
| --- | --- |
| **Novel** | Note the clue in chapter three, compare drafts with the manuscript and ask how different readers would interpret the student putting his sword away. |
| **Fan fiction** | Keep the original read-only. Write a branch beside it and mark the line where the reunion takes a different turn. |
| **Character chat** | Start without a book. Write either part, branch from a line of dialogue and see who breaks the silence first. |
| **Create** | Build a plugin or Skill to check foreshadowing. Test supported JavaScript projects on samples in isolation, then try an installation or roll it back. |

## Downloads and installation

| Platform | Release | Before you install |
| --- | --- | --- |
| Windows x64 | [Stable v1.0.1](https://github.com/DrizzleGig/magua-desktop/releases/tag/v1.0.1) | Recommended for daily writing. Unsigned installer, manual updates. [SHA-256](https://github.com/DrizzleGig/magua-desktop/releases/download/v1.0.1/magua-1.0.1-win-x64-unsigned.exe.sha256) |
| Windows 10/11 x64 | [2.0.0-alpha.1](https://github.com/DrizzleGig/magua-desktop/releases/tag/v2.0.0-alpha.1) | Public test. Choose the unsigned installer ending in `-Windows-x64-public.exe`. |
| Android 8.0+ | [2.0.0-alpha.1](https://github.com/DrizzleGig/magua-desktop/releases/tag/v2.0.0-alpha.1) | Choose the file ending in `-Android-public.apk`. Test signature, physical device verification pending. |
| Mac · Apple Silicon | [Test 1.0.1](https://github.com/DrizzleGig/magua-desktop/releases/tag/macos-1.0.1-test.1) | M-series chips only. The DMG lacks Apple Developer signing and notarization. |

**What can I try in the public alpha?** On Windows or Android, write a few lines, quit and reopen the app to check your work. Add a character and try a direct or group chat. Data stays on each device. Sign-in, sync and pairing are unavailable. There is no iPhone build to install yet.

Verify downloads against the release checksums. For the public alpha, use [SHA256SUMS.txt](https://github.com/DrizzleGig/magua-desktop/releases/download/v2.0.0-alpha.1/SHA256SUMS.txt). If your system blocks installation, keep its protections enabled and report the warning.

## Manuscripts, backups and models

- **Back up before switching versions.** Export a snapshot from each stable Windows workspace and keep the plain-text backups private. Import development snapshots as copies in the matching workspace. Use fictional samples for testing and keep your original safe.
- **Write without a model.** AI features require a provider you configure. Selected passages and context may go to that provider and incur charges. Community requests and marketplace entries stay local in the stable release.

## Feedback and contributions

Where did your writing session stall? [Send feedback](https://maguanovel.com/#feedback) or share a fictional example in [GitHub Issues](https://github.com/DrizzleGig/magua-desktop/issues). Keep manuscripts, private chats and keys out of reports. See the [contributing guide](CONTRIBUTING.md) for reproductions, translations and code changes.

## Source, license and credits

Explore the [desktop app](apps/desktop), [writing modules](packages/magua) or [Windows build guide in Chinese](MAGUA.md). GitHub’s automatic source archives on the alpha release contain a repository snapshot. They lack the full 2.0 alpha build project.

[DrizzleGig](https://github.com/DrizzleGig) created, designed and maintains Magua. It builds on [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness). Windows v1.0.1 uses engine 0.2.3-alpha.3. The root package version tracks the engine.

Thanks to [OpenAI Codex](https://openai.com/codex/) for assistance with architecture, implementation, interface design, testing and bug fixes. Thank you to everyone who writes with Magua, reports problems or contributes code.

[MIT license](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.md) · [Safety notes](SAFETY.md)
