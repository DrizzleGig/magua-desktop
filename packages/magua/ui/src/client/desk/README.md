# 长篇正文搜索与桌面恢复

作者可以在「章节目录」输入书中的一段话，点击「搜正文」。输入时仍按章名筛选，确认搜索后只查当前书。每页显示 20 个位置，选择后打开章节并选中文字。离开前保留原来的保存和恢复检查。若书稿已变化，重新搜索后再选择。书架摘要只取末尾两行，编辑页预览只取一行，不改变正文。

在 Windows 长篇正文里按 Ctrl+F 会聚焦章节目录的搜索框。输入法选字期间和长按回车都不会提交。按一次回车与点「搜正文」走同一条保存检查。同章结果直接定位，跨章时核对书、章节和版本后再选中。

## Windows 浏览与同步

切章、定位和移动光标只改变本机进度。正文、标题、章节、批注等有变化时，沿用现有整书同步，带上最新位置。只想把进度带到另一台设备时，在首页点账号里的「立即同步」。当前服务仍需要一次整书传输。

- 自动检查只在本次 Windows 长篇账号视图复用已确认的书目和版本，最长一分钟。首轮、新书目、真实保存、手动同步、接收未完成、超时或重开时重新核对。初次检查并行读取书目和索引，仍在检查点确认后才读取各章。
- 本机确认只有位置发生变化前要比对全部其他字段。自动只读分支不能上传，不能提交新回执或清除上次上传证据。服务端有新版时继续通过原来的解密、合并、保存和冲突恢复路径处理。离开编辑区前不替换在写的正文。
- `windowsCheck` 和 `windowsAutomatic` 仅用于 Windows 桌面内部。服务端仍使用现有的版本查询与加密整书协议。8 MiB 边界按加密前实际投影的 UTF-8 字节数计算，包含书名、章节和批注。

## Windows 和 Mac 同步索引

`book-sync.ts` 继续使用当前账号、当前长篇工作区的 `magua.author.sync.v1`。Windows 和 Mac 桌面在同一存储分区增加 IndexedDB 严格持久化检查点。检查点沿用原索引中的章节映射、版本、批注及接收标记，不保存正文副本、聊天、密码或票据。切换账号和工作区不能复用该分区。

- 首次打开兼容已有索引。浏览器的旧存储晚于检查点时，先导入较新的版本。相同版本优先使用已提交的检查点，其中可能有创建章节的接收标记。
- 创建章节或发起依赖索引的交换前，等待事务完成。另一个窗口已改变检查点、存储不可用或事务未提交时中断本轮，保留本地稿件。下一次同步重新读取。
- 服务器版本与丢失回执仍由原有账号同步逻辑核对。只有本机上传证据匹配且后续编辑满足条件时才能视为续写。旧版缺少证据、同章在另一端有实质修改时保留分歧稿。不要按标题、前缀或字数合并。

## 回归

从源码根目录运行。使用独立开发环境与合成数据。

```powershell
node --import tsx/esm --test apps/desktop/tests/windows-navigation.test.mjs apps/desktop/tests/windows-ack-recovery.test.mjs
node node_modules/vitest/vitest.mjs run packages/magua/ui/tests/windowsBookSync.client.spec.tsx
node node_modules/vitest/vitest.mjs run packages/magua/ui/tests/macSyncIndex.client.spec.ts packages/magua/ui/tests/windowsSyncIndex.client.spec.ts packages/magua/ui/tests/desktopBookTextSearch.client.spec.tsx
```

另在完整桌面切换章节两次，等待服务端接收正文后截断回执，结束 Electron 主进程。断网重开、续写，另一端撤销登录。原端重登后检查上传前的只读请求、第二端的章节数和两章全文。单独用两端同改一章验证分歧稿。
