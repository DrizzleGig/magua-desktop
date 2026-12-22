# Magua iPhone 本机开发版

[English](README.md) | 中文

这是给作者自测的 Swift 与 WKWebView 工程。程序从安装包读取页面，四个工作区分别保存到 App 沙盒。需要 Mac、Xcode、iOS 16 及以上的 iPhone 或相应模拟器。工程不含证书、账号、真实书稿或服务密钥。测试版仅用虚构内容。

## 从源码准备工程

已经拿到 Magua.xcodeproj 的人可以直接看下一节。源码仓库在 apps/mobile/ios 目录下用 Python 3 运行 `python3 prepare_device.py /path/to/new/Magua-iPhone`。目录须为新路径。在 Novel-gate 根目录可使用 `python mgapple2/apps/mobile/ios/prepare_device.py 新目录 --public-ui product/apps/official/try` 同步公开版界面。只复制清单列出的静态资源，沿用苹果本地页面入口、存储桥和网络限制。

## 在自己的手机上运行

1. 将整个工程目录放在 Mac 上。打开 Magua.xcodeproj，选左侧蓝色项目图标，再选 TARGETS 下的 Magua。
2. 在 Xcode 的 Settings → Apple Accounts 中登录自己的 Apple 账户。回到 Signing & Capabilities，勾选 Automatically manage signing，Team 选自己的 Personal Team。若标识已被占用，首次安装前改成自己独有的 Bundle Identifier，以后保持一致。不要把密码或验证码写进工程。
3. 连接并信任自己的 iPhone，按系统提示开启开发者模式。在 Xcode 顶部选这台手机，按 ⌘R。首次安装提示开发者信任时仅核对自己的账号。免费签名通常七天到期，届时用原账号、原标识重新运行。不要为了续期先卸载，卸载可能清除本机数据。
4. 先断网新建一部测试小说，写两句，等「已存本机」后退出重开。再在角色对话里加一个试读好友，发送合成消息后重开。不要输入真实模型密钥。免费个人签名只供本人测试，不能作为公众官网下载包。

## 从 Safari 带回合成稿件

浏览器、主屏幕和 App 分开存储。先回到写作时使用的入口，在长篇书架选「导入和备份」→「导出本区快照」，将 JSON 存到「文件」。在 App 同一工作区点「导入和备份」，选这份文件，核对预览后确认导入。重新打开核对书名、章节和文字，保留原件。好友资料需要另外备份。快照是明文，包含历史和草稿。切换标识、换机或卸载前都要导出并验证能读回。

## 模拟器自测

在导出目录的终端运行 `bash verify-simulator.sh`。需要完整 Xcode、Python 3 和 iPhone 模拟器运行时。脚本新建一台临时模拟器，验证合成聊天与章节两次启动后仍在，只移除本次新建的设备，保留构建目录和截图。正常 App 不包含测试脚本。真机安装、续签和数据保留另测。
