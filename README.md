# Magua 麻瓜

English | [中文](README.zh.md)

<p align="center"><a href="https://maguanovel.com/"><img src="packages/magua/widget/icon.png" width="96" alt="Magua"></a></p>

<p align="center"><b>An open-source writing agent for fiction</b><br>Select a passage, revisit an earlier chapter and try two ways forward. You decide what stays on the page.</p>

<p align="center">
  <a href="https://github.com/DrizzleGig/magua-desktop/releases/latest"><img alt="Windows + Android · 2.0.0-alpha.6" src="https://img.shields.io/badge/Windows_%2B_Android-2.0.0--alpha.6-855181?style=flat-square&amp;labelColor=412440"></a>
  <a href="https://github.com/DrizzleGig/magua-desktop/releases/latest"><img alt="Mac M + Intel · 2.0.0-alpha.5" src="https://img.shields.io/badge/Mac_M_%2B_Intel-2.0.0--alpha.5-99561B?style=flat-square&amp;labelColor=412440"></a>
  <a href="https://maguanovel.com/try/"><img alt="iPhone · Web" src="https://img.shields.io/badge/iPhone-Web-855181?style=flat-square&amp;labelColor=412440"></a>
  <a href="LICENSE"><img alt="MIT" src="https://img.shields.io/badge/License-MIT-855181?style=flat-square&amp;labelColor=412440"></a>
</p>

<p align="center"><a href="https://maguanovel.com/"><b>Web demo</b></a> · <a href="https://github.com/DrizzleGig/magua-desktop/releases/download/windows-2.0.0-alpha.6/magua-2.0.0-alpha.6-win-x64-unsigned.exe"><b>Windows preview</b></a> · <a href="https://maguanovel.com/#download">All platforms</a> · <a href="https://maguanovel.com/#feedback">Feedback</a></p>

## Ten years later, the master switches hands again

> The swordsman meets his master again. Don’t let them reconcile.

In chapter three, the master fought with his right hand and taught with his left. On the third stroke, he always left an opening. Ten years on, will his student still take the lesson?

**Sheathe the sword early.** “Teach someone else.”　**Switch hands too.** “After you, Master.”

[![Web demo showing the two drafts, an edit and how to undo an accepted change.](assets/magua-en.gif)](https://maguanovel.com/)

On the [Chinese demo site](https://maguanovel.com/), click **体验创作演示**, expand **查前文** and pick an ending. Select **换个走向** to see the alternative. Edit a line, accept it with **采纳这一稿** and undo with **撤销采纳**. The demo uses prewritten text and makes no model calls. Refreshing clears your edits.

## Four workspaces

The desktop preview keeps each workspace separate. Here are four ways to explore the same reunion.

| Workspace | Try it with this scene |
| --- | --- |
| **Novel** | Note the clue in chapter three, compare drafts with the manuscript and ask how different readers would interpret the student putting his sword away. |
| **Fan fiction** | Keep the original read-only. Write a branch beside it and mark the line where the reunion takes a different turn. |
| **Character chat** | Start without a book. Write either part, branch from a line of dialogue and see who breaks the silence first. |
| **Create** | Build a plugin or Skill to check foreshadowing. Test supported JavaScript projects on samples in isolation, then try an installation or roll it back. |

## Download the public preview

| Platform | Release | Before you install |
| --- | --- | --- |
| Windows 10/11 x64 | [2.0.0-alpha.6](https://github.com/DrizzleGig/magua-desktop/releases/download/windows-2.0.0-alpha.6/magua-2.0.0-alpha.6-win-x64-unsigned.exe) | Full desktop app, unsigned. |
| Mac · Apple Silicon | [2.0.0-alpha.5](https://github.com/DrizzleGig/magua-desktop/releases/download/macos-2.0.0-alpha.5-arm64/magua-2.0.0-alpha.5-mac-arm64-unsigned.dmg) | macOS 13+, unnotarized. |
| Mac · Intel | [2.0.0-alpha.5](https://github.com/DrizzleGig/magua-desktop/releases/download/macos-2.0.0-alpha.5-x64/magua-2.0.0-alpha.5-mac-x64-unsigned.dmg) | macOS 13+, unnotarized. |
| Android 8.0+ | [2.0.0-alpha.6](https://github.com/DrizzleGig/magua-desktop/releases/download/android-2.0.0-alpha.6/Magua-2.0.0-alpha.6-Android-public.apk) | APK with a test signature. |
| iPhone | [Web preview](https://maguanovel.com/try/) | Open in Safari and add to the Home Screen. |

On Windows or Android, write a few lines, quit and reopen your work. Try private chat memories, custom stickers and groups. **Public account sync is unavailable.** Keep your previous installation and backups.

Check SHA-256 using the [download instructions](https://maguanovel.com/#download). If your system blocks installation, keep its protections enabled and report the warning.

With Node.js 20+, run `npx magua-desktop@latest` to [download and verify the installer via npm](https://www.npmjs.com/package/magua-desktop). The command saves it in your current directory without running it.

## Manuscripts, backups and models

- **Back up before switching versions.** Export a snapshot from each desktop workspace and keep the plain-text backups private. Import development snapshots as copies in the matching workspace. Use fictional samples for testing and keep your original safe.
- **Write without a model.** AI features require a provider you configure. Selected passages and context may go to that provider and incur charges.

## Feedback and contributions

Where did your writing session stall? [Send feedback](https://maguanovel.com/#feedback) or share a fictional example in [GitHub Issues](https://github.com/DrizzleGig/magua-desktop/issues). Keep manuscripts, private chats and keys out of reports. See the [contributing guide](CONTRIBUTING.md) for reproductions, translations and code changes.

## Source, license and credits

Review the [Windows overlay](https://github.com/DrizzleGig/magua-desktop/releases/download/windows-2.0.0-alpha.6/Magua-2.0.0-alpha.6-Windows-source.zip) for DeepSeek Harness 0.3.0-rc.4 and the [Android changes](https://github.com/DrizzleGig/magua-desktop/releases/download/android-2.0.0-alpha.6/Magua-2.0.0-alpha.6-Android-source.zip). See the archives for base versions. Automatic GitHub source archives are repository snapshots and lack the full preview build project. The [legacy Windows build guide](MAGUA.md) covers the older desktop version.

[DrizzleGig](https://github.com/DrizzleGig) created, designed and maintains Magua. It builds on [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness). The root package version tracks the engine.

Thanks to [OpenAI Codex](https://openai.com/codex/) for assistance with architecture, implementation, interface design, testing and bug fixes. Thank you to everyone who writes with Magua, reports problems or contributes code.

[MIT license](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.md) · [Safety notes](SAFETY.md)
