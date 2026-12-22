# 麻瓜 2.0.0-alpha.4 公开测试版

这份增量对应 Windows 与安卓的随身书架。桌面主书库独立保存。安装说明见 [Windows](https://maguanovel.com/windows/) 和[安卓](https://maguanovel.com/android/)。

账号客户端只在用户点击「登录与同步」时访问预设的 HTTPS 地址。状态检查只发送操作名。登录与注册使用独立书架。服务未开通时可继续在本机写作并导出备份。账号服务是本机验证实现，默认仅监听回环并关闭注册。登录服务处理密码，请勿当成端到端加密。生产接入须另外确认域名、HTTPS、隐私和备份恢复。

在此目录用 Node.js 24 运行 `node --test apps/companion/account/account.test.mjs apps/companion/friends.test.mjs apps/companion/stream.test.mjs apps/mobile/tests/book.test.cjs`。测试使用合成材料。客户端构建另需 Magua 的图片资源、DSH 0.3.0-rc.4 的对应包、esbuild 和各平台构建工具。此目录未收录本机配置、签名材料或配对资源。
