# @magua/api-novel

## 工作区协作

readTeam 只读当前主题，editTeam 按修订号维护记忆和清除历史。runTeam 接收本次获准的内容并选择连接，cancelTeam 按任务号停止。四个方法只允许所有者使用。非托管工作区与长篇 Host 不注册该执行器。

Magua 小说领域的 Remote 命名空间：产品客户端通过 `ctx.remote.novel` 调用，Host 的 `novel` 服务仍是唯一写入者。

## 选段协作

同一小说服务提供 previewScene、developScene 和 cancelScene。预览只读本书本地数据，确认时按相同选段重新计算资料摘要，变更即停止。所有工具权限交由 long-form Host 验证，其他工作区没有选段执行器。只返回完整的 SceneReport 供作者审阅，沿用已有正文写入接口。协作可能产生多次模型调用。

## 方法

- `status` / `openLibrary`：书库状态与作者选目录。
- `watchDraftReviews(bookId, chapterId, signal)` 是仅所有者可用的 Remote 流。首次连接、重连和书章变更时发出重读信号，信号本身不含正文。取消订阅会移除服务端观察者。
- `readDraftReviews(bookId, chapterId)` 仅向所有者提供 `DraftReviewSnapshot`。它包含作品名、章节、候选、可核对的基线正文和可选的恢复来源。聊天和写作台共用此只读方法。历史原稿缺失时界面必须标出改用当前正文比较。旧 `listDrafts` 保留。
- 仅所有者可用 `settleChapter(bookId, chapterId)` 核对未确认的写入。它可能完成已落盘的提交日志，返回该章当前版本和正文。核对失败时继续保留手稿并重试核对，不能假定原写入已撤销。
- `listBooks` / `getBook` / `createBook`。
- 桌面接收章节时，`createChapter` 可附带一次性的随机标记 `syncReceipt`。若进程在建章回执到达前退出，重开后可由 `settleChapter` 读回该标记。普通手动建章沿用原参数。标记仅供本机匹配，账号同步数据不携带它。
- `getOriginSnapshot`：只读查询一本书导入 TXT 时捕获的 `OriginSnapshot`（`version`、`sourceName`、`sourceHash`、`capturedAt`、`chars`、`textHash`、`text`）；无快照返回 `null`，书不存在或快照损坏/不属于该书时映射为 `novel/rejected`（`BOOK_NOT_FOUND` / `INVALID_INPUT`）。没有写入或更新快照的 Remote 方法；快照原文不进入任何模型 prompt 或候选证据。
- `listChapters` / `createChapter` / `readChapter` / `writeChapter`。
- `listDrafts` 读取候选。仅所有者可以调用 `applyDraft(bookId, draftId, chapterId, baseRevision, reviewedContent)` 或 `discardDraft(bookId, draftId, chapterId, baseRevision, reviewedContent)`。调用方从审阅界面取得选定章节、候选基线和未经裁剪的候选正文。书库在写入前逐字核对候选正文。客户端与 Host 需要配套更新。缺少正文的四参数请求和缺少目标的旧请求均被拒绝，需重新打开章节核对。遇到 `novel/conflict` 保留手稿和候选。回执不明时先重读章节、候选与历史，禁止自动重放。
- `listRevisions`。
- `listCanonExceptions` / `recordCanonException` / `revokeCanonException`。

## 独立生成请求的模型选择

`characterReply`、`analyzeMaterial`、`generateDraft`、`summarizeChapter` 接受可选的 `modelSelection`（`{ provider, model, reasoningEffort? }`）：`characterReply` 与 `analyzeMaterial` 把它放在输入对象中，`generateDraft` 与 `summarizeChapter` 把它作为末尾可选参数。显式选择在 Host 边界校验（provider/model 非空，出现 reasoningEffort 时须为非空字符串），通过后原样发送给 LLM，不读取、不修改 `agentDefaultModel`；省略时才回退到 `agentDefaultModel.currentSelection()`。非法的显式选择抛 `INVALID_INPUT`，不回退默认。产品客户端从当前会话 `modelSelection` 投影的 `next` 读取该值。

## 边界

- 只有 `applyDraft` 写正文；Agent 没有这个工具，只能 `proposeDraft`。
- 所有写入带 `baseRevision`；冲突转成 `novel/conflict` RemoteError。
- 这个包只做传输与错误映射，不直接写文件；数据在 `@magua/novel-core`。

## 生成

本包声明 `./typert` 与 `./remote`，由仓库的 Typert 生成器产出 `lib/typert.*`。客户端通过 `packages/api/remotes` 装配 `ctx.remote.novel`。

### 章节正文的完整发送上限

`generateDraft` 通过 `draft-prompt.ts` 的 `buildDraftChapterPrompt` 构造发送给模型的章节正文，导出的上限常量 `DRAFT_CHAPTER_CONTENT_MAX_CHARS` 与 `prompt-text.ts` 的 `PROMPT_SOURCE_TEXT_MAX_CHARS` 同为 12000，按 `content.trim().length` 计。空章或纯空白仍发送“请起草本章。”；trim 后未超过上限时原样发送完整正文（包括首尾空白）；超过上限时抛 `INVALID_INPUT`，先用 `writingTasks.record` 记录一条 `status: 'failed'`、`elapsedMs: 0`、`outputChars: 0`、对应 route 与上下文统计的任务证据，然后报错，不调用模型、不 `proposeDraft`、不改原稿，并提示作者分段处理、手动编辑正文或改用其他后续方式。章节正文不会被静默截断。

`analyzeMaterial` 与 `summarizeChapter` 通过 `requireWholePromptText` 复用同一 12000 字上限，按 `trim()` 后的长度计：空样章或空章仍分别报“样章不能为空”“本章还没有正文”；未超过上限时原样发送完整样章或正文（包括首尾空白）；超过上限时在解析模型选择前抛 `INVALID_INPUT`，说明原文本长度与上限，不调用模型、不返回分析档案或摘要、不改章节或样章、不写入记忆，也不记录写作任务，并提示分段处理或手动精简后重试。错误文案不透出原文内容，两个请求都不会向模型发送截断文本。

### 候选稿来源证据

`generateDraft` 在生成成功并调用 `proposeDraft` 时附带可选 `evidence`：`stage`、`instruction`、实际解析后发给模型的 `provider`/`model`/`reasoningEffort`，以及 `writingContext` 的 `sectionKinds`/`sectionCount`/`citationCount`、引用、缺口和 `textTruncated`。引用只冻结 `section`、`sourceKind`、`sourceId`、可选 `revision`/`chapterId`/`freshness` 与从素材、设定或章节标题解析出的 `title`，不保存 `matchTerms`、上下文正文或完整 prompt；紧凑文本上限由 `@magua/novel-core` 的 `DRAFT_EVIDENCE_LIMITS` 约束。读取、预算不足、输入被拒绝或生成失败时不产生候选，也不产生带证据的候选。

### 同人分支例外类型

`checkCanon` 和 `checkFanficBranchCanon` 的 `source` 随 `RecordCanonExceptionInput` 原样提交。主线和实体分支的 Remote 写入缺少该信息会被拒绝。请重新检查后再确认，不能改填点击时的新版本或新分支。

本包导出与 `@magua/novel-core` 对齐的 `CanonException`、`CanonExceptionDecision`、过滤/记录输入输出类型。实际纯函数、按书 JSON 持久化与备份/恢复字段在 `@magua/novel-core` 的 `NovelLibrary`。

`listCanonExceptions(bookId)`、`recordCanonException(bookId, input)` 与 `revokeCanonException(bookId, id)` 委托 `NovelService` → `NovelLibrary`：只接受 `bookId`、记录/撤销 id 与记录输入，不接收路径。`bookId` 由 store 的标识符校验约束在书库目录内，不存在的书报 `BOOK_NOT_FOUND`；损坏或非法归属的例外文件报 `INVALID_INPUT` 且不改原文件。`recordCanonException` 的输入经 Typert 运行时 schema 反序列化后，由 library 的纯校验检查非空 `branchId`、`decision`（`allow`/`deviation`）、非空 `reason`、entry 身份、`chapterRevision` 正整数与 `issue.chapterId` 的搭配及可解析的 `at` 时间，再经 store 读回校验与写锁原子落盘；同分支同 finding 重记录更新原记录并递增 `revision`。`revokeCanonException` 不存在的 id 返回当前记录列表且不改文件。参数错误由 `run()` 映射为 `novel/rejected`（`details.code` 为 `INVALID_INPUT`、`BOOK_NOT_FOUND` 等），不会回退到 `gateway/internal`。

## 工作台咨询

`novel.consult` 接收一个章节、同人、文件解释或文件修改请求。仅所有者可调用。每次使用调用方选定的模型或 Host 默认模型，不读取作品、不调用工具、不登记候选，也不保存对话或修改工程文件。参考文本、问题和可选的上一轮问答分别限制为 12000、2000 和 6000 个 UTF-16 单元。模型必须正常结束，空回复、截断、超长或结束后的额外事件均不产生可采纳内容。章节续写和改写继续使用 `novel.generateDraft` 及既有审阅流程。
