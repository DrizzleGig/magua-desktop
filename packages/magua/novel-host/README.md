# @magua/novel-host

## 分支、分线和工程协作

[TeamService](src/team-service.ts) 绑定工作区 preset 和本区任务目录。每次请求先记录进行中，最后保存完整报告或失败状态。一个 Host 同时只接受一项协作，限时 210 秒，最多四次模型请求。重启时发现未完成任务只提示用户，不自动重发。每个主题保留 16 条手动确认的记忆和三组完整结果，按修订号串行写临时文件，同步后替换。输入、勾选的记忆和工具摘录在本机明文保存。可单独清除协作记录。角色、工程和分支素材由当前渲染分区提供，没有允许模型指定磁盘路径的接口。

Magua 的小说 host 插件：提供唯一的 `novel` 服务和模型可用的读取/提议工具。

## 长篇选段服务

仅已配置固定书库和任务目录的 long-form 工作区提供 [SceneService](src/scene-service.ts)。它复查选段、修订和授权资料快照，限制为每个 Host 一个活动任务，支持按任务号停止。每个任务总限时 210 秒。试写最多 5 次模型请求，讨论与试读各最多 3 次，不自动重试。失败或取消不会提交部分试稿。用量写入本区既有任务记录，按已返回的文本计数，不含服务商的推理费用，不能用作消费硬上限。

[模型适配器](src/scene-model.ts) 通过 DSH 的模型服务传输原生工具声明、assistant 调用、提供商回放状态及 tool 回执。编辑的 recall_notes 只检索勾选的摘要，find_passages 另需作者授权。它从当前章之前最多 40 章中按原词查找，每次最多三段，每段最多 228 个 UTF-16 单元。总计最多两轮、四次查找。保留通用工具注册表的独立权限检查。

## 模型工具

- `novel_book_list`：列出作品。
- `novel_chapter_list`：列出章节树。
- `novel_chapter_read`：读一章正文，拿到 `baseRevision`。
- `novel_draft_propose`：提出候选稿，不写正文。
- `novel_revision_list`：查看修改历史。

**不提供 `apply` 工具。** 候选稿只能由作者在 UI 上确认后应用；Agent 不能自己把候选稿写进正文。

## 服务

`NovelService.watchDraftReviews` 为同一 Host 内的观察者转发书库变更。工具提案、正文提交及重放、候选决定、改名、删章和还原共用这一来源。切换书库时所有订阅重新读取，原库迟到的通知不会转给新库。观察期间只保留一次待发送的重读信号。工作区界面用 `HostDraftReviews` 复用同一书章的订阅，最后一位读者离开时关闭。外部进程直接改文件不触发本通知。

`readDraftReviews(bookId, chapterId)` 向所有者界面提供书库在锁内读取的审阅快照。Host 不缓存正文，也不从工具结果拼装原稿。待提交日志未处理时，审阅会失败。需要核对写入结果时再显式调用下方方法。

`settleChapter(bookId, chapterId)` 只在已打开的书库中核对正文，等待写入和日志恢复。失败时作者仍须保留编辑稿。模型读取工具继续使用普通 `readChapter`。

`NovelService` 同时给 UI 使用：`open(root)`、`createBook`、`createChapter`、`writeChapter`、`applyDraft`、`discardDraft`、`listDrafts`、`listRevisions`。作者采纳和丢弃时，服务将选定的书、候选、预期章、候选基线和作者审阅的候选全文一同交给已打开的书库校验。工具仅可提议候选。

`previewTextBook(path)` 只读并解析；`importTextBook(input)` 在预览哈希仍等于当前源字节 SHA-256 时才调用 `NovelLibrary.importTextBook`，并传入解码后的 `source.text` 与 `source.hash`/`source.fileName`，由书库在同一 staging 事务中写入 `OriginSnapshot`。预览后源文件变化会让导入在写入前以 `INVALID_INPUT` 拒绝；`getOriginSnapshot(bookId)` 只读包装书库查询，返回校验后的快照或 `null`，损坏/归属不符时抛 `INVALID_INPUT`。该文本只用于来源只读展示，不进入模型工具输入。

`NovelService` 只依赖 `@magua/novel-core`，不依赖 Cordis；Cordis 只在 `index.ts` 里做注册。

## 工作区 preset 锁定

`novel-host` 的 `config.workspacePreset` 由 Desktop 按工作区 manifest 写入（`long-form` / `fanfic` / `character-chat` / `creative`）。非空时，只有 effective preset 等于该值的工作区会话可以沿用正常工具范围：写作 preset 得到小说 prompt，`creative` / `character-chat` 继续隐藏并拒绝 `novel_*` 工具。其它 preset（如 `standard`、`null` 或未知值）会被隐藏全部继承工具，并在执行时被 guard 拒绝。`agent-preset/selected` 之后会按新的 effective preset 重算范围；空白会话切换 preset 不能留下旧 preset 的工具权限或 prompt。配置为空时保持旧行为（仅 `creative` / `character-chat` 隐藏小说工具），供单机兼容路径使用。

## 边界

- 一个书库一个 `NovelLibrary`；库目录由作者选择。
- 每次写入必须带 `baseRevision`；版本冲突拒绝。
- 小说模式默认不挂 shell/terminal/browser；工具能力由 preset 决定；工作区 preset 锁定由本包的 `workspacePreset` 配置和 Host 启动期 identity 校验共同约束。
