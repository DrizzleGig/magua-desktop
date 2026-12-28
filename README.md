# Magua 麻瓜

English | [中文](README.zh.md)

<p align="center"><a href="https://github.com/DrizzleGig/magua-desktop/releases/tag/v2.0.0-alpha.7"><img src="packages/magua/widget/icon.png" width="96" alt="Magua"></a></p>

<p align="center"><b>An open-source agent for stories, character chat and phone tasks</b><br>Bring characters from two books into one chat, try alternate endings and use Android apps with Magua.</p>

<p align="center">
  <a href="https://github.com/DrizzleGig/magua-desktop/releases/latest"><img alt="Windows · 2.0.0-alpha.6" src="https://img.shields.io/badge/Windows-2.0.0--alpha.6-855181?style=flat-square&amp;labelColor=412440"></a>
  <a href="https://github.com/DrizzleGig/magua-desktop/releases/latest"><img alt="Mac M + Intel · 2.0.0-alpha.5" src="https://img.shields.io/badge/Mac_M_%2B_Intel-2.0.0--alpha.5-99561B?style=flat-square&amp;labelColor=412440"></a>
  <a href="https://github.com/DrizzleGig/magua-desktop/releases/tag/v2.0.0-alpha.7"><img alt="Android · 2.0.0-alpha.7" src="https://img.shields.io/badge/Android-2.0.0--alpha.7-855181?style=flat-square&amp;labelColor=412440"></a>
  <a href="https://github.com/DrizzleGig/magua-desktop/releases/tag/iphone-2.0.0-20018"><img alt="iPhone · 20018 · unsigned" src="https://img.shields.io/badge/iPhone-20018%20unsigned-4D5C82?style=flat-square&amp;labelColor=412440"></a>
  <a href="LICENSE"><img alt="MIT" src="https://img.shields.io/badge/License-MIT-855181?style=flat-square&amp;labelColor=412440"></a>
</p>

<p align="center"><a href="#downloads"><b>Downloads and checksums</b></a> · <a href="#iphone-20018">iPhone setup</a> · <a href="https://www.npmjs.com/package/magua-desktop">Try locally</a> · <a href="https://github.com/DrizzleGig/magua-desktop/issues">Feedback</a></p>

[Character chat](#demo-chat) · [Everyday Agent](#demo-agent) · [Cross-app search](#demo-boat) · [Clock and Calendar](#demo-phone) · [Writing Agent](#demo-book) · [Fan fiction and Create](#demo-studio) · [Novels](#demo-novel)

**Development demos · `sync-novel-28`**. Public downloads differ. The cross-app search, clock and calendar demos run on an Android emulator with test build 20037. The other interfaces run in isolated browser sessions. All examples use fictional data and scripted replies. No online model was called.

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

**When is the next ferry from North Bank Pier?** Enable Magua’s accessibility service on Android, review the steps and confirm this lookup. Magua fills in the search field in another app, scrolls through the results, opens the matching stop and brings the departure time back. You can pause or stop the search.

![Magua enters North Bank in BoatLab, scrolls to the matching pier and opens its details. Back in Magua, the next departure is also shown as 18:40.](assets/magua-boat-en.gif)

BoatLab is a separate test app with a simulated timetable. Guided actions only support specific apps and tasks. This demo neither checks live transit data nor buys a ticket.

<a id="demo-phone"></a>

## Clock and Calendar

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

## Try writing on your computer

To try the public preview locally with Node.js 20+, run `npx magua-desktop@2.0.0-alpha.7 --preview` and open the printed address in a browser. Create a novel, write a few lines, refresh and reopen it from the shelf. Press Ctrl+C to stop.

The preview uses port 48321 on this computer. Browser data is separate from installed apps. Export before clearing site data. The website is temporarily offline.

<a id="downloads"></a>

## Download the public preview

| Platform | Release | Before you install |
| --- | --- | --- |
| Windows 10/11 x64 | [2.0.0-alpha.6](https://github.com/DrizzleGig/magua-desktop/releases/download/windows-2.0.0-alpha.6/magua-2.0.0-alpha.6-win-x64-unsigned.exe) | Full desktop app, unsigned. |
| Mac · Apple Silicon | [2.0.0-alpha.5](https://github.com/DrizzleGig/magua-desktop/releases/download/macos-2.0.0-alpha.5-arm64/magua-2.0.0-alpha.5-mac-arm64-unsigned.dmg) | macOS 13+, unnotarized. |
| Mac · Intel | [2.0.0-alpha.5](https://github.com/DrizzleGig/magua-desktop/releases/download/macos-2.0.0-alpha.5-x64/magua-2.0.0-alpha.5-mac-x64-unsigned.dmg) | macOS 13+, unnotarized. |
| Android 8.0+ | [2.0.0-alpha.7](https://github.com/DrizzleGig/magua-desktop/releases/download/v2.0.0-alpha.7/Magua-2.0.0-alpha.7-Android-public.apk) | APK with a test signature. |
| iPhone · iOS 16+ | [2.0.0 (20018) · IPA](https://github.com/DrizzleGig/magua-desktop/releases/download/iphone-2.0.0-20018/Magua-20018.ipa) | Unsigned. [Sign on a computer](#iphone-20018). [Release notes and checksums](https://github.com/DrizzleGig/magua-desktop/releases/tag/iphone-2.0.0-20018). |

On Windows or Android, write a few lines, quit and reopen your work. Try private chat memories, custom stickers and groups. **Public account sync is unavailable.** Keep your previous installation and backups.

For Windows, Mac and Android, check SHA-256 using the [download instructions](https://github.com/DrizzleGig/magua-desktop/releases/tag/v2.0.0-alpha.7). If your system blocks installation, keep its protections enabled and report the warning.

For desktop and Android installers, use Node.js 20+ and run `npx magua-desktop@latest` to [download and verify the installer via npm](https://www.npmjs.com/package/magua-desktop). The command saves it in your current directory without running it.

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

Describe the steps and share a fictional example in [GitHub Issues](https://github.com/DrizzleGig/magua-desktop/issues). Keep manuscripts, private chats and keys out of reports. See the [contributing guide](CONTRIBUTING.md).

## Source, license and credits

The [Android and shared core source overlay](https://github.com/DrizzleGig/magua-desktop/releases/download/v2.0.0-alpha.7/Magua-2.0.0-alpha.7-source.zip) includes recovery logic and tests. The published Windows installer still uses the [alpha.6 overlay](https://github.com/DrizzleGig/magua-desktop/releases/download/windows-2.0.0-alpha.6/Magua-2.0.0-alpha.6-Windows-source.zip). See each archive for dependencies. The automatic GitHub source archive omits native build inputs. The [older build guide](MAGUA.md) covers a historical version.

[DrizzleGig](https://github.com/DrizzleGig) created, designed and maintains Magua. It builds on [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness). The root package version tracks the engine.

Thanks to [OpenAI Codex](https://openai.com/codex/) for assistance with architecture, implementation, interface design, testing and bug fixes. Thank you to everyone who writes with Magua, reports problems or contributes code.

[MIT license](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.md) · [Safety notes](SAFETY.md)
