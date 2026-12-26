# 麻瓜 Magua iPhone 开发版

[English](README.md) | 中文

这是给作者自测的 Swift 与 WKWebView 工程。程序从安装包读取页面，四个工作区分别保存到 App 沙盒。需要 Mac、Xcode、iOS 16 及以上的 iPhone 或相应模拟器。工程不含证书、账号、真实书稿或服务密钥。测试版仅用虚构内容。

当前工程使用构建号 20012。长篇书架在本机最多保存 40 MiB，其他空间各 8 MiB。对比同号版本时请核对源码和页面资源的哈希。游客沿用原书架，登录后的账号按账号标识和工作区分开存放。常规应用可离线使用，公网登录尚未开放。只有模拟器联测会连接本机账号服务。未发草稿、待办、操作进度和模型密钥留在这台设备上。

## 从源码准备工程

已有 Magua.xcodeproj 时直接打开。需导出时，在 apps/mobile/ios 目录运行 `python3 prepare_device.py /path/to/new/Magua-iPhone`，指定尚不存在的路径。工程使用 public-ui、原生桥和 iPhone 布局适配。修改手机源码后，用本机 0.3.0-rc.4 依赖运行 `node refresh-ui.mjs /path/to/rc4 --write`，去掉 `--write` 可只核对资源。安装和恢复步骤见[真机检查单](TESTING-20010.md)。

## 在自己的手机上运行

1. 将整个工程目录放在 Mac 上。打开 Magua.xcodeproj，选左侧蓝色项目图标，再选 TARGETS 下的 Magua。
2. 在 Xcode 的 Settings → Apple Accounts 中登录自己的 Apple 账户。回到 Signing & Capabilities，勾选 Automatically manage signing，Team 选自己的 Personal Team。若标识已被占用，首次安装前改成自己独有的 Bundle Identifier，以后保持一致。不要把密码或验证码写进工程。
3. 连接并信任自己的 iPhone，按系统提示开启开发者模式。在 Xcode 顶部选这台手机，按 ⌘R。首次安装提示开发者信任时仅核对自己的账号。免费签名通常七天到期，届时用原账号、原标识重新运行。不要为了续期先卸载，卸载可能清除本机数据。
4. 先断网新建一部测试小说，写两句，等「已存本机」后退出重开。再在角色对话里加一个试读好友，发送合成消息后重开。不要输入真实模型密钥。免费个人签名只供本人测试，不能作为公众官网下载包。

## 从 Safari 带回合成稿件

浏览器、主屏幕和 App 分开存储。先回到写作时使用的入口，在长篇书架选「导入和备份」→「导出本区快照」，将 JSON 存到「文件」。在 App 同一工作区点「导入和备份」，选这份文件，核对预览后确认导入。重新打开核对书名、章节和文字，保留原件。好友资料需要另外备份。快照是明文，包含历史和草稿。切换标识、换机或卸载前都要导出并验证能读回。

## 模拟器自测

在导出目录运行 `bash verify-simulator.sh`。需要 Xcode、Python 3 和 iPhone 模拟器运行时。临时模拟器会在重开后检查合成章节和聊天。Mac 上有 Node 24 时可加 `--sync`，在另一台临时模拟器验证双章续写、自动同步和离线解锁。每次运行只移除自己创建的模拟器并保留日志。运行 `bash verify-device.sh` 可检查未签名 arm64 编译。个人签名、安装和续期需真机另测。
