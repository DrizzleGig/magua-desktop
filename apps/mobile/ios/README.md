# Magua for iPhone

English | [中文](README.zh.md)

This Swift and WKWebView app is for personal testing. It loads bundled pages and keeps four separate workspaces in the app sandbox. Use a Mac with Xcode and either an iPhone running iOS 16 or later or a compatible simulator. The project contains no credentials, certificates or personal writing. Use fictional content.

## Prepare the project from source

If you have Magua.xcodeproj, skip to the next section. From apps/mobile/ios, run `python3 prepare_device.py /path/to/new/Magua-iPhone` with Python 3. Choose a new directory. From the Novel-gate root, `python mgapple2/apps/mobile/ios/prepare_device.py 新目录 --public-ui product/apps/official/try` selects the public interface. The script copies only the listed resources and retains the Apple entry point, storage bridge and network restrictions.

## Run on your iPhone

1. Copy the entire project folder to a Mac. Open Magua.xcodeproj and select the blue project icon, then Magua under TARGETS.
2. Sign in to your own Apple Account in Xcode under Settings → Apple Accounts. In Signing & Capabilities enable Automatically manage signing and select your Personal Team. If the bundle identifier is taken, choose a unique one before installation and keep it for future builds. Keep passwords and verification codes out of the project.
3. Connect and trust your iPhone. Enable Developer Mode when prompted. Choose the phone in Xcode and press ⌘R. Verify your own account before trusting a developer. Free personal provisioning usually expires after seven days. Run again with the same account and identifier. Uninstalling may erase your local data.
4. Go offline and write two sentences in a new test novel. Wait for the local save confirmation and reopen the app. Add a sample character, send a fictional message and reopen. Keep real API keys out of tests. A personal development build is for your own device and cannot be distributed publicly on the website.

## Import a sample from Safari

Safari, Home Screen apps and the iPhone app have separate storage. Open the original bookshelf and use 导入和备份 → 导出本区快照 to save the JSON snapshot in Files. Open the same workspace in the app, select 导入和备份, choose the file, check the preview and confirm. Reopen to verify the title, chapter and text. Keep the original. Back up friends separately. Snapshots include plaintext history and drafts. Test recovery before changing identifiers, switching phones or uninstalling.

## Test on a simulator

Run `bash verify-simulator.sh` in the exported folder with Xcode, Python 3 and an installed iPhone simulator runtime. The script creates a temporary simulator and checks that a fictional chapter and chat survive relaunch. It removes only the simulator it created and keeps the build folder and screenshots. Regular builds exclude the test script. Verify device installation, renewal and data retention separately.
