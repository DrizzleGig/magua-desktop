# 麻瓜 Magua 2.0.0-alpha.7

[GitHub 下载和校验](https://github.com/DrizzleGig/magua-desktop/releases/tag/v2.0.0-alpha.7) · [反馈](https://github.com/DrizzleGig/magua-desktop/issues)

## 在电脑上试写

需要 Node.js 20 或更新版本。运行下列命令，在本机浏览器打开终端显示的地址。

~~~sh
npx magua-desktop@2.0.0-alpha.7 --preview
~~~

试着新建一部长篇，写几句，刷新页面后从书架重开。也可以进入同人、角色对话或创造。本机试写只监听 127.0.0.1 的 48321 端口。按 Ctrl+C 退出。若端口已占用，请先检查之前的试写进程。不会换到新端口另建书架。

**用虚构片段试写。** 浏览器资料与原生应用、其他浏览器各自独立。再次使用请保持同一浏览器配置和本机地址。清除站点数据、使用无痕窗口或浏览器回收空间可能导致记录消失。请先导出备份。公开账号与跨设备自动同步尚未开放。手写无需模型。使用模型时，请核对将发送的内容和服务商费用。

## 获取原生安装包

~~~sh
npx magua-desktop@2.0.0-alpha.7 --list
npx magua-desktop@2.0.0-alpha.7 --platform android --output ./downloads
~~~

不带参数时按当前平台选择安装包。Windows x64 用 windows-x64，Android 用 android，Mac 用 mac-arm64 或 mac-x64。Android 公开测试包更新至 alpha.7，Windows 沿用 alpha.6，Mac 沿用 alpha.5。本版没有 iPhone 原生安装包。无需 npm 也可从上面的 GitHub 链接直接下载。

下载工具按清单校验长度与 SHA-256，保留已有文件，不会自动安装。请选择支持硬链接的本机目录。Windows 未签名，Mac 未公证，Android 使用测试签名。若系统拦截，保留保护并停止安装。升级前从旧版导出资料。遇到签名或安装冲突，不要卸载清库。

## English

Run the first command with Node.js 20+ to try the bundled writing workspace locally. Open the printed address in your browser. Press Ctrl+C to stop the server. Use the same browser profile and address to return to a draft. Export before clearing site data. Local browser storage is separate from the native apps. Public account sync is unavailable. Model calls are optional and may incur charges.

The download commands verify the file size and SHA-256 on a local volume with hard links. They never run an installer. The Android update uses a test signing certificate. Windows builds are unsigned and Mac builds are not notarized. If blocked, stop and keep your protections enabled.
