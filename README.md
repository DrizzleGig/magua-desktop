# Magua 麻瓜

English | [中文](README.zh.md)

<p align="center"><a href="#downloads"><img src="packages/magua/widget/icon.png" width="96" alt="Magua"></a></p>

<p align="center"><b>An open-source agent for fiction, character chat and phone tasks</b><br>Bring characters from two books into one chat. Write two endings to the same reunion. Ask Magua for a checklist or start a timer on Android.</p>

<p align="center">
  <a href="https://github.com/DrizzleGig/magua-desktop/releases/tag/windows-2.0.0-alpha.6"><img alt="Windows · alpha.6" src="https://img.shields.io/badge/Windows-alpha.6-78527F?style=flat-square&amp;labelColor=412440"></a>
  <a href="https://github.com/DrizzleGig/magua-desktop/releases/tag/macos-2.0.0-alpha.5-arm64"><img alt="Mac M · alpha.5" src="https://img.shields.io/badge/Mac%20M-alpha.5-955428?style=flat-square&amp;labelColor=412440"></a>
  <a href="https://github.com/DrizzleGig/magua-desktop/releases/tag/macos-2.0.0-alpha.5-x64"><img alt="Mac Intel · alpha.5" src="https://img.shields.io/badge/Mac%20Intel-alpha.5-955428?style=flat-square&amp;labelColor=412440"></a>
  <a href="https://github.com/DrizzleGig/magua-desktop/releases/tag/v2.0.0-alpha.7"><img alt="Android · alpha.7" src="https://img.shields.io/badge/Android-alpha.7-286558?style=flat-square&amp;labelColor=412440"></a>
  <a href="https://github.com/DrizzleGig/magua-desktop/releases/tag/iphone-2.0.0-20018"><img alt="iPhone · 20018 IPA" src="https://img.shields.io/badge/iPhone-20018%20IPA-4D5C82?style=flat-square&amp;labelColor=412440"></a>
  <a href="LICENSE"><img alt="MIT" src="https://img.shields.io/badge/License-MIT-855181?style=flat-square&amp;labelColor=412440"></a>
</p>

<p align="center"><a href="#downloads"><b>Downloads and checksums</b></a> · <a href="#install">Installation</a> · <a href="#iphone-20018">iPhone signing</a> · <a href="#try-local">Try locally</a> · <a href="https://github.com/DrizzleGig/magua-desktop/issues/new?template=install.yml">Get install help</a></p>

**Watch a demo** · [Character chat](#demo-chat) · [Everyday Agent](#demo-agent) · [Cross-app search](#demo-boat) · [Clock and Calendar](#demo-phone) · [Writing Agent](#demo-book) · [Fan fiction and Create](#demo-studio) · [Novels](#demo-novel)

The demos show development build `sync-novel-28`. The cross-app search, clock and calendar run on an Android emulator with test build 20037. Other screens run in isolated browsers. All manuscripts and replies are offline samples. No online model was called.

<a id="demo-chat"></a>

## Character chat

> “Will the last ferry wait for me?”<br>
> “See that light on the pier? If it’s on, I’m still here.”

Meet Pei Zhou in chapter one of *Ferry Lights*. Tell him where the ticket is hidden and pin the message. Quote his promise, then invite Cen Xia from another story into a group chat. There’s only one seat left. Who gets on the boat?

![Add Pei Zhou from a book, pin a private message, quote a reply, invite Cen Xia to a group and let each character take a turn.](assets/magua-chat-en.gif)

Neither group reply request included the private line about the ticket. Reopen the chat with Pei Zhou and the line is still marked. You can also start without a book by writing a character profile or importing a character card.

<a id="demo-agent"></a>

## Everyday Agent

Ask Magua for a packing list. Reopen the conversation and pick one thing to remember. Back on the home screen, ask to add “Check ferry cancellations” as a task. Save it on this device and check it off when you’re done.

![Magua suggests a list. The user returns to the conversation, adds a separate task and reopens the list to check that it is still marked as done.](assets/magua-agent-en.gif)

<a id="demo-boat"></a>

## Cross-app search

> **Android test build only.** The public APK (alpha.7, build 20007) does not register this accessibility service. BoatLab is a separate test app with a simulated timetable.

**When is the next ferry from North Bank Pier?** Enable Magua’s accessibility service on Android, review the steps and confirm this lookup. Magua fills in the search field in another app, scrolls through the results, opens the matching stop and brings the departure time back. You can pause or stop the search.

![Magua enters North Bank in BoatLab, scrolls to the matching pier and opens its details. Back in Magua, the next departure is also shown as 18:40.](assets/magua-boat-en.gif)

<a id="demo-phone"></a>

## Clock and Calendar

The public Android app can hand a timer to the system clock. This development demo combines a timer and a calendar draft.

Choose the writing preset and confirm a 25-minute timer. Watch the countdown start in Android’s Clock app. Return to Magua, check the time for tomorrow’s edit and open the calendar draft. You can stop between steps.

![The Android clock counts down. The user returns to Magua and opens a calendar draft for an editing session at 8 pm.](assets/magua-phone-en.gif)

The emulator blocked clock notifications, so the final alert is unverified. The calendar opened with the title and time filled in. The event was left unsaved with no reminder.

<a id="demo-book"></a>

## Writing Agent

The in-app guide highlights where to tap as you start a book. Write “Pei Zhou was still waiting for her.” Ask Magua to **cut the word “waiting” and end with an action**. Check the context before sending. Compare the draft with the original, then keep it separately, append it, replace the passage or discard it.

![Follow the guide, ask for a revision, review the context and compare both versions. The chapter changes only after the author accepts the replacement.](assets/magua-book-en.gif)

<a id="demo-studio"></a>

## Fan fiction and Create

In the original, Pei Zhou puts out the light. In the first branch, he hangs the lamp higher. Start another branch and let the woman with the umbrella return. The source stays read-only.

Switch to Create and turn “Which promise does this action keep?” into a Skill. Try the revised line as a sample. The local preview shows the expanded prompt.

![Keep the source read-only, write two branches and test a Skill template for clues using a line from the new ending.](assets/magua-studio-en.gif)

<a id="demo-novel"></a>

## Novels

> The swordsman meets his master again. Don’t let them reconcile.

Ten years later, the master switches hands again. Search for “left hand” on desktop. Chapter three explains that he fought with his right hand and taught with his left. Will his student still take the lesson?

**Try a draft on Android.** The student switches hands too. “After you, Master.”<br>
**Restore the original on iPhone.** He sheathes his sword early. “Teach someone else.”

![Search earlier chapters on desktop, compare two drafts on Android and restore the original from history on iPhone.](assets/magua-en.gif)

Each interface uses its own copy of the same sample chapter. The demo uses no live sync.

<a id="try-local"></a>

## Try writing on your computer

Use Node.js 20 or newer on your computer.

```sh
npx magua-desktop@2.0.0-alpha.7 --preview
```

Open the local URL printed in the terminal. Create a novel, write a few lines, refresh and reopen it from the shelf. Press Ctrl+C to stop.

The preview uses port 48321 on this computer. Browser data is separate from installed apps. Export before clearing site data. Local preview works while the website is offline.

<a id="downloads"></a>

## Downloads and checksums

**Choose your device.** Windows, Mac and Android ship on separate schedules. The unsigned iPhone IPA requires a computer for signing. Export your work and check that your backup opens before updating.

| Device | Download | Release notes | Verify |
| --- | --- | --- | --- |
| Windows 10/11 x64 | [EXE · 327.7 MiB](https://github.com/DrizzleGig/magua-desktop/releases/download/windows-2.0.0-alpha.6/magua-2.0.0-alpha.6-win-x64-unsigned.exe) | [2.0.0-alpha.6](https://github.com/DrizzleGig/magua-desktop/releases/tag/windows-2.0.0-alpha.6) | [SHA-256](https://github.com/DrizzleGig/magua-desktop/releases/download/windows-2.0.0-alpha.6/SHA256SUMS.txt) |
| Mac · Apple Silicon | [DMG · 299.4 MiB](https://github.com/DrizzleGig/magua-desktop/releases/download/macos-2.0.0-alpha.5-arm64/magua-2.0.0-alpha.5-mac-arm64-unsigned.dmg) | [2.0.0-alpha.5](https://github.com/DrizzleGig/magua-desktop/releases/tag/macos-2.0.0-alpha.5-arm64) | [SHA-256](https://github.com/DrizzleGig/magua-desktop/releases/download/macos-2.0.0-alpha.5-arm64/SHA256SUMS.txt) |
| Mac · Intel | [DMG · 321.7 MiB](https://github.com/DrizzleGig/magua-desktop/releases/download/macos-2.0.0-alpha.5-x64/magua-2.0.0-alpha.5-mac-x64-unsigned.dmg) | [2.0.0-alpha.5](https://github.com/DrizzleGig/magua-desktop/releases/tag/macos-2.0.0-alpha.5-x64) | [SHA-256](https://github.com/DrizzleGig/magua-desktop/releases/download/macos-2.0.0-alpha.5-x64/SHA256SUMS.txt) |
| Android 8.0+ | [APK · 9.4 MiB](https://github.com/DrizzleGig/magua-desktop/releases/download/v2.0.0-alpha.7/Magua-2.0.0-alpha.7-Android-public.apk) | [2.0.0-alpha.7](https://github.com/DrizzleGig/magua-desktop/releases/tag/v2.0.0-alpha.7) | [SHA-256](https://github.com/DrizzleGig/magua-desktop/releases/download/v2.0.0-alpha.7/SHA256SUMS.txt) |
| iPhone · iOS 16+ | [IPA · 10.2 MiB](https://github.com/DrizzleGig/magua-desktop/releases/download/iphone-2.0.0-20018/Magua-20018.ipa) | [2.0.0 (20018)](https://github.com/DrizzleGig/magua-desktop/releases/tag/iphone-2.0.0-20018) | [SHA-256](https://github.com/DrizzleGig/magua-desktop/releases/download/iphone-2.0.0-20018/SHA256SUMS.txt) |

**Which Mac?** Open the Apple menu → About This Mac. Choose Apple Silicon for an Apple M-series chip or Intel for an Intel processor. Both require macOS 13 or newer.

Open SHA-256 in the same row and find the matching filename. Compare all 64 characters. Stop if any differ.

Open PowerShell on Windows or Terminal on Mac in your download folder. Substitute your actual filename in the example.

```powershell
Get-FileHash .\magua-2.0.0-alpha.6-win-x64-unsigned.exe -Algorithm SHA256
```

```sh
shasum -a 256 magua-2.0.0-alpha.5-mac-arm64-unsigned.dmg
```

The [npm downloader](https://www.npmjs.com/package/magua-desktop) lists supported targets with `npx magua-desktop@2.0.0-alpha.7 --list`. The command below downloads and verifies the Android package on your computer. For iPhone, use the IPA above.

```sh
npx magua-desktop@2.0.0-alpha.7 --platform android --output ./downloads
```

<a id="install"></a>

### Install and open Magua

- **Windows** — Verify the EXE, open it and follow the installer. This preview is unsigned.
- **Mac** — Open the DMG and drag Magua to Applications. This preview has no Apple Developer ID signature or notarization.
- **Android** — Open the APK on your phone. Confirm the app name and source, then follow the system prompts. It uses a test certificate. If signatures conflict, keep the old app and its data.
- **iPhone** — Follow the [personal signing guide](#iphone-20018) on a computer. The IPA cannot be installed directly from the phone browser.

If the system blocks installation, leave protections on and [report the problem](https://github.com/DrizzleGig/magua-desktop/issues/new?template=install.yml). For a first test, create a fictional story, write two lines, wait for the save and reopen the app. **Public account sync is unavailable.**

<a id="iphone-20018"></a>

### Sign and install on iPhone · 20018

**iOS 16+ · Unsigned IPA for personal testing.** Build 20018 uses `sync-novel-24`. The README demos show `sync-novel-28`. Manuscripts stay on this device by default. Public account sync is unavailable.

[Download Magua-20018.ipa](https://github.com/DrizzleGig/magua-desktop/releases/download/iphone-2.0.0-20018/Magua-20018.ipa) · Offline guides [中文](https://github.com/DrizzleGig/magua-desktop/releases/download/iphone-2.0.0-20018/Magua-20018-zh.html) / [English](https://github.com/DrizzleGig/magua-desktop/releases/download/iphone-2.0.0-20018/Magua-20018-en.html) · [Checksums](https://github.com/DrizzleGig/magua-desktop/releases/download/iphone-2.0.0-20018/SHA256SUMS.txt)

**Back up before updating.** Export your chapters, recovery drafts and character data. Check that the copies open. Keep the existing app, signing identity and signed bundle ID. Stop if uncertain or asked to uninstall, change the ID, revoke a certificate or install a second copy. Updates and renewal on physical iPhones remain unverified.

1. Download the IPA on Windows and leave it intact. In the download folder, run `Get-FileHash .\Magua-20018.ipa -Algorithm SHA256` in PowerShell. Stop if it differs from the hash below.
2. Follow the [iloader setup instructions](https://iloader.app/) for iTunes and [iloader desktop](https://github.com/nab138/iloader/releases). Connect the unlocked iPhone by USB, trust only your computer and select your device.
3. Review this third-party tool before signing in with your own Apple Account. In iloader, choose **Quick Install → Import IPA** and select `Magua-20018.ipa`. Keep passwords, verification codes and pairing files private.
4. If prompted, trust only your signing account under **Settings → General → VPN & Device Management**. If required, enable [Developer Mode](https://developer.apple.com/documentation/xcode/enabling-developer-mode-on-a-device) under **Settings → Privacy & Security**. Restart and confirm. This reduces some protections, so use a test device.
5. For a first install, write a sample chapter and reopen it after saving. After an update, check existing data first. [Free Personal Team profiles](https://developer.apple.com/help/account/basics/about-your-developer-account/) expire after seven days. Back up by day six and renew with the same account and signed bundle ID.

SHA-256 · `Magua-20018.ipa`

```text
f6bae860f7d0137f555d203280d48ec85fb517405d6bf30788a0b157cda02dd2
```

## Manuscripts, backups and models

- **Back up before switching versions.** Export a snapshot from each desktop workspace and keep the plain-text backups private. Import development snapshots as copies in the matching workspace. Use fictional samples for testing and keep your original safe.
- **Write without a model.** AI features require a provider you configure. Selected passages and context may go to that provider and incur charges.

## Feedback and contributions

For downloads, installation or renewal, use the [installation form](https://github.com/DrizzleGig/magua-desktop/issues/new?template=install.yml). For other issues, describe the steps and share a fictional example in [GitHub Issues](https://github.com/DrizzleGig/magua-desktop/issues). Keep manuscripts, private chats and keys out of reports. See the [contributing guide](CONTRIBUTING.md).

## Source, license and credits

The [Android and shared core source overlay](https://github.com/DrizzleGig/magua-desktop/releases/download/v2.0.0-alpha.7/Magua-2.0.0-alpha.7-source.zip) includes recovery logic and tests. The published Windows installer still uses the [alpha.6 overlay](https://github.com/DrizzleGig/magua-desktop/releases/download/windows-2.0.0-alpha.6/Magua-2.0.0-alpha.6-Windows-source.zip). See each archive for dependencies. The automatic GitHub source archive omits native build inputs. The [older build guide](MAGUA.md) covers a historical version.

[DrizzleGig](https://github.com/DrizzleGig) created, designed and maintains Magua. It builds on [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness). The root package version tracks the engine.

Thanks to [OpenAI Codex](https://openai.com/codex/) for assistance with architecture, implementation, interface design, testing and bug fixes. Thank you to everyone who writes with Magua, reports problems or contributes code.

[MIT license](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.md) · [Safety notes](SAFETY.md)
