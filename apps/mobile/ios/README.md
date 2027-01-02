# Magua for iPhone

English | [中文](README.zh.md)

This Swift and WKWebView app is for personal testing. It loads bundled pages and keeps four separate workspaces in the app sandbox. Use a Mac with Xcode and either an iPhone running iOS 16 or later or a compatible simulator. The project contains no credentials, certificates or personal writing. Use fictional content.

The current project uses build number 20031. The isolated simulator allows one 30-second sign-in attempt. A late reply cannot unlock a shelf. When a local save loses its reply, the editor reads the same account and generation back before acknowledging the edit. An uncertain sync still needs review. Reading a segmented legacy chapter can update a separate local position without migrating the shelf. The first successful save retains the original shelf. Large chapters and their history reuse unchanged blocks. A recovery prompt lets you review, export, defer or adopt the saved edits. A recovery entry only covers recorded edits, up to a 1 MiB difference. If saving fails, export the entire chapter as text and verify its last line. Exporting does not commit the changes. The limit is 160 MiB per shelf, 40 MiB per chapter including history and drafts, and 8 MiB for each other workspace. Back up the entire directory. In a segmented editor, Select All selects only the displayed text. Check the source and web asset hashes before comparing builds with the same number. The app keeps the original guest shelf and separates each account and workspace. The regular app works offline. Public sign-in is closed. Only the simulator lab connects to a local account service. Unsent drafts, to-do items, task checkpoints and model credentials stay on this device. The simulator account can share a caret from the chapter tools. Scrolling alone retains the local reading position. The editor reads both single-edit and ranges-1 recovery records.

Scrolling up to reread a draft keeps your place when the candidate bar changes height but the text field stays the same size. The home prompt, assistant chat and friend chat expand to five lines when there is room. Extra lines scroll inside the field. When the keyboard leaves less space, the field shows fewer lines and keeps the active line clear of adjacent text. When you rotate the phone while choosing a candidate, the field scrolls to keep the marked line in view. Confirming a candidate brings the insertion point back into view. Finish choosing a candidate before tapping Send.

## Prepare the project from source

Open the exported Magua.xcodeproj directly. To export from apps/mobile/ios, run `python3 prepare_device.py /path/to/new/Magua-iPhone` with a fresh path. The project uses public-ui, the Apple bridge and iPhone layout overrides. After changes to the mobile sources, run `node refresh-ui.mjs /path/to/rc4 --write` with the local 0.3.0-rc.4 dependencies. Omit `--write` to check the generated files. See [device checks](TESTING-20010.md) for installation and recovery.

## Run on your iPhone

1. Copy the entire project folder to a Mac. Open Magua.xcodeproj and select the blue project icon, then Magua under TARGETS.
2. Sign in to your own Apple Account in Xcode under Settings → Apple Accounts. In Signing & Capabilities enable Automatically manage signing and select your Personal Team. If the bundle identifier is taken, choose a unique one before installation and keep it for future builds. Keep passwords and verification codes out of the project.
3. Connect and trust your iPhone. Enable Developer Mode when prompted. Choose the phone in Xcode and press ⌘R. Verify your own account before trusting a developer. Free personal provisioning usually expires after seven days. Run again with the same account and identifier. Uninstalling may erase your local data.
4. Go offline and write two sentences in a new test novel. Wait for the local save confirmation and reopen the app. Add a sample character, send a fictional message and reopen. Keep real API keys out of tests. A personal development build is for your own device and cannot be distributed publicly on the website.

## Import a sample from Safari

Safari, Home Screen apps and the iPhone app have separate storage. Open the original bookshelf and use 导入和备份 → 导出本区快照 to save the JSON snapshot in Files. Open the same workspace in the app, select 导入和备份, choose the file, check the preview and confirm. Reopen to verify the title, chapter and text. Keep the original. Back up friends separately. Snapshots include plaintext history and drafts. Test recovery before changing identifiers, switching phones or uninstalling.

## Test on a simulator

Run `bash verify-simulator.sh` in the exported folder with Xcode, Python 3 and an iPhone simulator runtime. A temporary simulator checks that a fictional chapter and chat survive relaunch. With Node 24 on the Mac, add `--sync` to test two chapters, automatic sync and offline unlock on a separate temporary simulator. Each run removes its own simulator and keeps logs. Run `bash verify-device.sh` for an unsigned arm64 build. Personal signing, installation and renewal require a separate device test.
