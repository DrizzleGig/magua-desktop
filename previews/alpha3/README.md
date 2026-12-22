# Magua 2.0.0-alpha.3 公开体验与独立验证

这里保留 Windows、安卓和网页的本轮增量源码。桌面主程序在仓库根目录。两套工程的书架、构建输入和运行时版本分别管理。

- 官网上的观月支持好友备注、独立背景、六种表情、分组和私聊长期记忆。已发送的消息保存在当前书架。模型请求需自行配置密钥并逐次确认。
- 网页静态资源缓存限定在 /try/。未开启账号服务的包不会连接同步后端。原生签名资料、专用连接资料和开发机缓存均未收录。
- apps/companion/account 是隔离验证用的新协议。以 Node.js 24 在本目录执行 `node --test apps/companion/account/account.test.mjs apps/companion/friends.test.mjs apps/companion/stream.test.mjs`。仅使用合成数据。服务仅监听本机，默认禁止注册。未经验证的公网入口不能用于用户书稿。
- 移动界面构建需要 DeepSeek Harness 0.3.0-rc.4 对应的 packages、Magua UI 资源与 esbuild。完整桌面主机保留自己的运行时。stage-2 和 sign-2 是开发环境中的制包脚本，依赖本机工具及签名材料，这个子目录不能单独复现发行文件。
