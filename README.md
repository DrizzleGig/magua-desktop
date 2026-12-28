# Magua 麻瓜

English | [中文](README.zh.md)

<p align="center"><a href="#downloads"><img src="packages/magua/widget/icon.png" width="96" alt="Magua"></a></p>

<p align="center"><b>An open-source agent for stories, character chat and phone tasks</b><br>Bring characters from two books into one chat. Write two endings for their reunion. Check the time in Tokyo or start a writing timer on Android.</p>

<p align="center">
  <a href="https://github.com/DrizzleGig/magua-desktop/releases/tag/v2.0.0-alpha.8"><img alt="Windows · alpha.8" src="https://img.shields.io/badge/Windows-alpha.8-78527F?style=flat-square&amp;labelColor=412440"></a>
  <a href="https://github.com/DrizzleGig/magua-desktop/releases/tag/v2.0.0-alpha.8"><img alt="Mac M · alpha.8" src="https://img.shields.io/badge/Mac%20M-alpha.8-955428?style=flat-square&amp;labelColor=412440"></a>
  <a href="https://github.com/DrizzleGig/magua-desktop/releases/tag/v2.0.0-alpha.8"><img alt="Mac Intel · alpha.8" src="https://img.shields.io/badge/Mac%20Intel-alpha.8-955428?style=flat-square&amp;labelColor=412440"></a>
  <a href="https://github.com/DrizzleGig/magua-desktop/releases/tag/v2.0.0-alpha.8"><img alt="Android · alpha.8" src="https://img.shields.io/badge/Android-alpha.8-286558?style=flat-square&amp;labelColor=412440"></a>
  <a href="https://github.com/DrizzleGig/magua-desktop/releases/tag/v2.0.0-alpha.8"><img alt="iPhone · 20019 IPA" src="https://img.shields.io/badge/iPhone-20019%20IPA-4D5C82?style=flat-square&amp;labelColor=412440"></a>
  <a href="LICENSE"><img alt="MIT" src="https://img.shields.io/badge/License-MIT-855181?style=flat-square&amp;labelColor=412440"></a>
</p>

<p align="center"><a href="#downloads"><b>Downloads and checksums</b></a> · <a href="#install">Installation</a> · <a href="#iphone-20019">iPhone signing</a> · <a href="#try-local">Try locally</a> · <a href="https://github.com/DrizzleGig/magua-desktop/issues/new?template=install.yml">Get install help</a></p>

**Watch a demo** · [Character chat](#demo-chat) · [Everyday Agent](#demo-agent) · [Cross-app search](#demo-boat) · [Clock and Calendar](#demo-phone) · [Writing Agent](#demo-book) · [Fan fiction and Create](#demo-studio) · [Novels](#demo-novel)

**[Public test release · alpha.8](https://github.com/DrizzleGig/magua-desktop/releases/tag/v2.0.0-alpha.8)**　Windows, both Mac architectures, Android 20038 and iPhone 20019 share `sync-novel-28` code. [Watch the Android APK](#demo-boat) · [Pick your download](#downloads). Export and check a readable backup before updating.

The brightness and Tokyo demos use the public Android APK, build 20038. The ferry, timer and calendar use test build 20037. Both ran on an emulator. Other demos use development screens in isolated browsers. Manuscripts and replies are offline samples.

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

**Tested with the public Android APK, build 20038.** Open Phone Assistant (手机助手). Choose screen brightness (查屏幕亮度) or world time (查世界时间). Magua read 83% from Settings, then searched Clock for Tokyo and returned 3:07 PM. It left the brightness and saved city list unchanged.

![Magua reads 83% from Android Display settings, looks up Tokyo in Clock and returns both results to the original tasks.](assets/magua-display-en.gif)

1. Read what the task will access and tap. To use guided actions, choose 管理无障碍权限 and enable **麻瓜 · 操作引导** in Android Accessibility settings. Writing and character chat work without it.
2. Return to Magua, review the steps and tap 同意并开始查找 to confirm this lookup. The service can read target screen elements, scroll, tap and enter specified text. It does not take screenshots or upload screen content.
3. Pause or stop from the floating bar. Handle any system permission prompts yourself and retry from Magua. Turn the service off in Settings when finished.

Only supported apps and screens work. A different system layout, app version or signing certificate may hide the option or stop the task. Keep [Android protections](https://support.google.com/android/answer/12623953) in place if access is restricted. This Android service is unavailable on iPhone.

<details>
<summary>Development demo · Searching another app for a departure</summary>


**When is the next ferry from North Bank Pier?** BoatLab supplied a simulated timetable on the test device. Magua searched, scrolled to the matching pier and returned 18:40. The public APK excludes BoatLab and has no live ferry data.

![Magua enters North Bank in BoatLab, scrolls to the matching pier and opens its details. Back in Magua, the next departure is also shown as 18:40.](assets/magua-boat-en.gif)

</details>

<a id="demo-phone"></a>

## Clock and Calendar

The public Android app can hand a timer to the system clock. This example from test build 20037 pairs a timer with a calendar draft.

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

Use Node.js 20 or later to try [Magua on npm](https://www.npmjs.com/package/magua-desktop) in your browser. For native apps, see [downloads](#downloads).

```sh
npx magua-desktop@2.0.0-alpha.8 --preview
```

Open the local URL printed in the terminal. Create a novel, write a few lines, refresh and reopen it from the shelf. Press Ctrl+C to stop.

The preview uses port 48321 on this computer. Browser data is separate from installed apps. Export before clearing site data. Local preview works while the website is offline.

<a id="downloads"></a>

## Downloads and checksums

**[One release, five installers](https://github.com/DrizzleGig/magua-desktop/releases/tag/v2.0.0-alpha.8)**　Desktop and Android report 2.0.0-alpha.8. iPhone keeps 2.0.0 with build number 20019 and requires personal signing.

| Device | Download | Release notes | Verify |
| --- | --- | --- | --- |
| Windows 10/11 x64 | [EXE · 352.0 MiB](https://github.com/DrizzleGig/magua-desktop/releases/download/v2.0.0-alpha.8/magua-2.0.0-alpha.8-win-x64-unsigned.exe) | [2.0.0-alpha.8](https://github.com/DrizzleGig/magua-desktop/releases/tag/v2.0.0-alpha.8) | [SHA-256](https://github.com/DrizzleGig/magua-desktop/releases/download/v2.0.0-alpha.8/SHA256SUMS.txt) |
| Mac · Apple Silicon | [DMG · 305.1 MiB](https://github.com/DrizzleGig/magua-desktop/releases/download/v2.0.0-alpha.8/magua-2.0.0-alpha.8-mac-arm64-unsigned.dmg) | [2.0.0-alpha.8](https://github.com/DrizzleGig/magua-desktop/releases/tag/v2.0.0-alpha.8) | [SHA-256](https://github.com/DrizzleGig/magua-desktop/releases/download/v2.0.0-alpha.8/SHA256SUMS.txt) |
| Mac · Intel | [DMG · 327.5 MiB](https://github.com/DrizzleGig/magua-desktop/releases/download/v2.0.0-alpha.8/magua-2.0.0-alpha.8-mac-x64-unsigned.dmg) | [2.0.0-alpha.8](https://github.com/DrizzleGig/magua-desktop/releases/tag/v2.0.0-alpha.8) | [SHA-256](https://github.com/DrizzleGig/magua-desktop/releases/download/v2.0.0-alpha.8/SHA256SUMS.txt) |
| Android 8.0+ | [APK · 2.0 MiB](https://github.com/DrizzleGig/magua-desktop/releases/download/v2.0.0-alpha.8/Magua-2.0.0-alpha.8-Android-public.apk) | [alpha.8 · 20038](https://github.com/DrizzleGig/magua-desktop/releases/tag/v2.0.0-alpha.8) | [SHA-256](https://github.com/DrizzleGig/magua-desktop/releases/download/v2.0.0-alpha.8/SHA256SUMS.txt) |
| iPhone · iOS 16+ | [IPA · 10.2 MiB](https://github.com/DrizzleGig/magua-desktop/releases/download/v2.0.0-alpha.8/Magua-2.0.0-20019-iPhone-unsigned.ipa) | [2.0.0 · 20019](https://github.com/DrizzleGig/magua-desktop/releases/tag/v2.0.0-alpha.8) | [SHA-256](https://github.com/DrizzleGig/magua-desktop/releases/download/v2.0.0-alpha.8/SHA256SUMS.txt) |

**Which Mac?** Open the Apple menu → About This Mac. Choose Apple Silicon for an Apple M-series chip or Intel for an Intel processor. Both require macOS 13 or newer.

Open SHA-256 in the same row and find the matching filename. Compare all 64 characters. Stop if any differ.

Open PowerShell on Windows or Terminal on Mac in your download folder. Substitute your actual filename in the example.

```powershell
Get-FileHash .\magua-2.0.0-alpha.8-win-x64-unsigned.exe -Algorithm SHA256
```

```sh
shasum -a 256 magua-2.0.0-alpha.8-mac-arm64-unsigned.dmg
```

Run `npx magua-desktop@2.0.0-alpha.8 --list` to list all five files. Replace `--list` with `--platform iphone` to download and verify the unsigned IPA.

<a id="install"></a>

### Install and open Magua

- **Windows** — Verify the EXE, open it and follow the installer. This preview is unsigned.
- **Mac** — Open the DMG and drag Magua to Applications. This preview has no Apple Developer ID signature or notarization.
- **Android** — Check the source before opening the APK. It uses the same public test certificate as 20007. We updated in place and reopened a saved chapter on an emulator. Keep the old app and its data if signatures conflict. [Guided actions](#demo-boat)
- **iPhone** — Follow the [personal signing guide](#iphone-20019) on a computer. The IPA cannot be installed directly from the phone browser.

If the system blocks installation, leave protections on and [report the problem](https://github.com/DrizzleGig/magua-desktop/issues/new?template=install.yml). For a first test, create a fictional story, write two lines, wait for the save and reopen the app. **Public account sync is unavailable.**

<a id="iphone-20018"></a>
<a id="iphone-20019"></a>

### Sign and install on iPhone · 20019

**iOS 16+ · Unsigned IPA for personal testing.** Build 20019 includes `sync-novel-28`. An in-place upgrade from 20018 and reopening saved data passed on the simulator. Signing, upgrades and renewal on physical devices remain unverified.

[Download Magua-2.0.0-20019-iPhone-unsigned.ipa](https://github.com/DrizzleGig/magua-desktop/releases/download/v2.0.0-alpha.8/Magua-2.0.0-20019-iPhone-unsigned.ipa) · Offline guides [中文](https://github.com/DrizzleGig/magua-desktop/releases/download/v2.0.0-alpha.8/Magua-20019-zh.html) / [English](https://github.com/DrizzleGig/magua-desktop/releases/download/v2.0.0-alpha.8/Magua-20019-en.html) · [Checksums](https://github.com/DrizzleGig/magua-desktop/releases/download/v2.0.0-alpha.8/SHA256SUMS.txt)

**Back up before updating.** Export your chapters, recovery drafts and character data. Check that the copies open. Keep the existing app, signing identity and signed bundle ID. Stop if uncertain or asked to uninstall, change the ID, revoke a certificate or install a second copy. Updates and renewal on physical iPhones remain unverified.

1. Download the IPA on Windows and leave it intact. In the download folder, run `Get-FileHash .\Magua-2.0.0-20019-iPhone-unsigned.ipa -Algorithm SHA256` in PowerShell. Stop if it differs from the hash below.
2. Follow the [iloader setup instructions](https://iloader.app/) for iTunes and [iloader desktop](https://github.com/nab138/iloader/releases). Connect the unlocked iPhone by USB, trust only your computer and select your device.
3. Review this third-party tool before signing in with your own Apple Account. In iloader, choose **Quick Install → Import IPA** and select `Magua-2.0.0-20019-iPhone-unsigned.ipa`. Keep passwords, verification codes and pairing files private.
4. If prompted, trust only your signing account under **Settings → General → VPN & Device Management**. If required, enable [Developer Mode](https://developer.apple.com/documentation/xcode/enabling-developer-mode-on-a-device) under **Settings → Privacy & Security**. Restart and confirm. This reduces some protections, so use a test device.
5. For a first install, write a sample chapter and reopen it after saving. After an update, check existing data first. [Free Personal Team profiles](https://developer.apple.com/help/account/basics/about-your-developer-account/) expire after seven days. Back up by day six and renew with the same account and signed bundle ID.

SHA-256 · `Magua-2.0.0-20019-iPhone-unsigned.ipa`

```text
cdbf32ec0f5c055585fa346083f62d2b5cea148f8678e96fb026508fcc7d2c13
```

## Manuscripts, backups and models

- **Back up before switching versions.** Export a snapshot from each desktop workspace and keep the plain-text backups private. Import development snapshots as copies in the matching workspace. Use fictional samples for testing and keep your original safe.
- **Write without a model.** AI features require a provider you configure. Selected passages and context may go to that provider and incur charges.

## Feedback and contributions

For downloads, installation or renewal, use the [installation form](https://github.com/DrizzleGig/magua-desktop/issues/new?template=install.yml). For other issues, describe the steps and share a fictional example in [GitHub Issues](https://github.com/DrizzleGig/magua-desktop/issues). Keep manuscripts, private chats and keys out of reports. See the [contributing guide](CONTRIBUTING.md).

## Source, license and credits

Build sources · [Windows](https://github.com/DrizzleGig/magua-desktop/tree/cada044325077331ef1ed9c27c81158500892043) · [Mac](https://github.com/DrizzleGig/magua-desktop/tree/3f0d9558c3a195c4f75622105656ffe5b763a0ea) · [iPhone](https://github.com/DrizzleGig/magua-desktop/tree/bff020cd1ea5888292faf1440f9541b85f101818) · [Android](https://github.com/DrizzleGig/magua-desktop/releases/download/v2.0.0-alpha.8/Magua-2.0.0-alpha.8-Android-source.zip)

The Android archive contains native sources, manifests and an unsigned build script. Apply it to the shared source commit specified inside. GitHub’s automatic source archive omits native build inputs. The [older build guide](MAGUA.md) covers a historical release.

[DrizzleGig](https://github.com/DrizzleGig) created, designed and maintains Magua. It builds on [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness). The root package version tracks the engine.

Thanks to [OpenAI Codex](https://openai.com/codex/) for assistance with architecture, implementation, interface design, testing and bug fixes. Thank you to everyone who writes with Magua, reports problems or contributes code.

[MIT license](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.md) · [Safety notes](SAFETY.md)
