# @magua/novel-core

## 中断后找回刚创建的章节

桌面接收书稿时可以给 `createChapter` 传入随机生成的 UUID v4 标记 `syncReceipt`。书库先校验格式，再把标记和新章一起写入同一文件。书库自行分配章节号，任何标记都不能选定文件、覆盖旧章或绕过正文版本校验。未传标记时沿用原有格式。

## 按角色协作

[collaborate](src/team-agent.ts) 用 MaguaRuntime 先后创建两个独立模型上下文。同人先核对人物动机，再给出续写。角色先校对已有约定，再扮演人物。创造先给出当前文件的完整候选，再由审阅者检查变更。第一个角色可对作者勾选的素材调用 search_sources。每次最多三处、每处 400 个 UTF-16 码元。第二个角色收到原始任务、上一步的公开结果和实际工具摘录，不提供工具。没有写入、执行和下载能力。

Magua 的小说领域核心：书、章、正文、候选稿、revision 历史。

## Magua Runtime 和选段协作

[MaguaRuntime](src/agent-runtime.ts) 负责独立角色上下文、有限的原生工具轮次和结果回传。每个角色使用全新的模型会话。模型只收到该角色的指令、明确传入的资料、上一轮调用的工具和对应结果。未注册工具、重复编号、无效参数、缺失答复和超出预算均停止本次协作，不自动重试。模型适配器由宿主提供。

[选段协作](src/scene-agent.ts) 只召回本书的非归档记忆、设定、过去两章中已保存的摘要和对应章节当前版本的已通过决定。材料和设定排除项由章节设置决定。正文选段与作者问题参与词项排序，作者确认的条目才可发送。查证、试写、试读和编辑汇总按顺序执行。两个写手互相看不到试稿，两个读者互相看不到评价。模型、工具和领域层均无权采用结果。

## 职责

- 一个书库目录一个 `NovelLibrary`；库目录由作者选择。
- `NovelLibrary` 是书库的唯一写入者。Agent 工具和 UI 都通过它读写，不直接改小说文件。
- `readDraftReviews(bookId, chapterId)` 在同一书库互斥区读取当前章、候选和可验证的历史正文。历史记录中的前稿摘要与快照内容都须匹配。缺少原稿时返回空缺，保留真正的空稿。待恢复的日志会阻止这次读取，查看卡片不会触发修复。
- 采纳沿用原有提交日志。候选的处理状态、`appliedRevision` 和版本记录中的 `draftId` 识别一次决定。已记录的采纳与待审副本矛盾时，拒绝继续处理并保留文件。撤销和重做生成新版本，`restoration` 说明当前正文来自哪一版，候选仍是已采纳。丢弃仅更新候选。
- 普通 `readChapter` 只读当前书表内的章节。核对写入结果用 `settleChapter`，在同一进程的书库写锁内先完成该书已有的提交日志，再读取目标章。孤立的章节文件原样保留，不能继续按 ID 向它保存。
- 修改已有作品前，先在书库写锁内恢复该书的未完成提交，然后读取最新状态。建章、改名、移章、移入或恢复回收站、候选决定与正文历史共用这一入口。恢复受阻时，本次操作失败，保留日志供重试。
- 新提交和恢复共用写入顺序。恢复版本 1 日志时，先核对书表、章节、版本记录、候选与快照。发现数据已分叉时保留两边的文件，停止自动重放。请先保全整个书库并人工核对，直接删除日志可能丢失尚未完成的正文提交。
- 每次写入必须带 `baseRevision`；版本不一致抛 `NovelConflictError`，不静默覆盖。
- Agent 生成正文只产生 `Draft`；作者确认后 `applyDraft` 才进入正文。`applyDraft` 与 `discardDraft` 在同一书库互斥区内核对书、选定章、候选 ID、待审状态、候选基线与作者审阅的完整候选正文。逐字比较后才允许写入，原记录无需迁移。采纳还要求当前正文版本等于基线。丢弃允许处理明确选中的过期候选，不改正文。
- 每次提交追加一条 revision 记录（内容 hash、来源、时间、可选 draft id）。
- `compileWritingContext()` 把硬约束、当前正文、canon、记忆、前情摘要、焦点与文风编译成带来源引用、预算和缺口的上下文包；旧摘要会标 `stale`，缺失依据进 `gaps`。
- `Draft.evidence` 是可选的生成来源快照：记录阶段、作者要求、实际解析的模型选择、上下文分节与引用统计、来源引用、缺口和截断标志。缺少该字段的候选仍能读取，采纳与丢弃取决于下文的原文核对。`applyDraft`、`discardDraft` 原样保留已有证据。`buildDraftEvidence` 负责冻结并限幅，存储前再次按 `DRAFT_EVIDENCE_LIMITS` 截断并只保留白名单字段（instruction 500、citations 24、gaps 20、gap 200、title 120、route 200 字符），不保存完整正文、完整 prompt、`matchTerms` 或凭据。备份选择包含候选时，`BackupDraft.evidence` 随候选保留。

## 备份中的候选版本

新提案在候选文件中保存章节 ID `baseChapterId`、基线版本 `baseRevision` 和逐字正文摘要 `baseContentHash`。章节绑定和摘要仅在书库及备份中使用，不增加工具和 Remote 的候选返回字段。单章和整库恢复先按来源章 ID、来源版本和正文或对应历史核对，再把确认过的基线映射到新章。完整历史的末条记录必须与备份正文一致。无历史时只能映射可核实的来源当前稿，空串从 r1 开始，其他内容逐字保留并生成 r2 导入记录。

升级后，无法核实原文的旧候选只读，包括无法区分的 r1、只有同号历史或时间顺序的候选，以及只有旧版恢复标记或旧版备份摘要的候选。它们在 `readDraftReviews` 中标为 `revisionScope: 'source'`，仍可查看全文和与当前正文的差异。请按现稿重新提案并确认。原文件不会因审阅而改写，再备份和恢复继续只读，不能用目标章的正文替旧候选补证。已采纳稿的来源版本不占用副本的本地版本。

未绑定来源章的旧本地候选若保存了匹配的正文摘要，仍可使用。若有当前正文引用，引用必须唯一，来源类型、章节和已记录的版本都要与本章基线一致。矛盾稿只供对照，再备份时不补写章绑定或摘要。已核实并映射到新章的候选保留原章引用。更早的无摘要候选须有唯一的当前正文引用，同时匹配原章 ID、版本和对应版本记录，且时间不矛盾。先前的备份可能按恢复后的正文推算摘要，因此不能把无章节绑定的备份摘要当作原始提案依据。核对通过的过期本地稿仍可明确丢弃。

查看候选、扫描预警及导出备份均不重放未决提交。书库在互斥区拒绝这类读取，等待原写入完成核对。提交候选、保存正文、移动、删除和还原等操作发布后，`onReviewChange` 只传书章标识，章节读者重读最新快照。观察失败不改变提交结果。

## 同人分支例外

`CanonException` 是可序列化的分支级作者决定：记录 `branchId`、canon `entryId`/`entryName`、finding 类型与 SHA-256 指纹、证据文本 SHA-256、可选 `chapterRevision`、`allow`/`deviation`、非空作者理由、`createdAt`/`updatedAt` 和记录 `revision`。`recordCanonException` 以分支与 finding 指纹去重，再次记录只更新同一条并增加记录版本；`revokeCanonException` 按 id 撤销一条；`filterCanonIssues` 接受 `CanonIssue[]` 或 `CanonCheckResult`，返回 `unexempted`、`exempted`（finding 与生效记录配对）、`applied` 与未匹配任何当前 finding 的 `unmatched`。所有操作都返回新数组，不修改传入 findings、记录或书稿/canon。匹配必须同一分支、同一 entry 身份、同一类别/严重度/消息/证据/章节：仅当记录显式保存正数 `chapterRevision` 且调用方在 `chapterRevisions` 中提供相同当前章节版本时才可判定版本过期；未固定的记录无法检测仅改版本而证据文本不变的情况。当前 `CanonIssue` 没有稳定 issue id 或章节版本；单章与整书检查都回填相同的 `chapterId`、`chapterTitle`、`chapterOrder`，因此同一 finding 可形成相同指纹，但判断固定 `chapterRevision` 是否过期仍需调用方传入当前章节版本。`allow` 与 `deviation` 在过滤中都会从待处理提醒移入带理由的已确认例外，但不等同于完整 OOC 检查或分支工作稿。

`NovelLibrary` 按书持久化这些记录到 `<root>/books/<bookId>/canon-exceptions.json`，内容为 `{ version: 1, bookId, exceptions: CanonException[] }`，不修改 `book.json`。`listCanonExceptions(bookId)` 在文件缺失时返回 `[]`；文件是损坏 JSON、未知版本、别的 `bookId` 或无效记录时抛 `INVALID_INPUT`，保留原文件不清空。`recordCanonException(bookId, input)` 返回 `RecordCanonExceptionResult`，`revokeCanonException(bookId, id)` 返回剩余记录数组；两者经书库写锁、先校验现有文件，再用临时文件加改名原子替换。旧书没有该文件时可直接首次写入。全量、按书/章选择性及增量备份把记录写入 `BackupBook.canonExceptions`（可选字段，不提升 `schemaVersion`），新备份同时在 `BackupChapter.sourceId` 与 `sourceRevision` 记录原章 id 与备份时 revision（缺省字段的旧备份仍可读取恢复），`restoreBackup` 会为恢复出的书写回该文件；旧备份没有 `canonExceptions` 字段时仍恢复为空列表。恢复时 canon 条目按备份顺序写回；写回例外前，先用恢复后的整书与各章 `checkCanon` findings 把新 id 反译回备份旧 id（`BackupCanonEntry.sourceId`、`BackupChapter.sourceId`），并按与 `filterCanonIssues` 相同的指纹和冻结字段比对。只有唯一命中同一原 finding 的记录才用新 finding 重建（新 id 与新 `issueFingerprint`，保留 `branchId`、decision、reason、`createdAt`/`updatedAt` 与记录 `revision`）。固定 `chapterRevision` 的记录仅在备份章 `sourceRevision` 等于该固定版本、且恢复章当前 revision 可读时改为固定到恢复章当前 revision；旧备份缺 `sourceRevision` 的固定记录、缺失或重复歧义的章 id、以及无法唯一匹配的记录一律原样保留为 `unmatched`，不放宽匹配。纯函数 `canonIssueFingerprint(issue)` 与 `remapRestoredCanonExceptions(input)` 可独立调用；单章 `restoreBackupChapter` 不写回例外。例外由写作台确认，经 Remote 传递给书库。

## 只读原文来源快照

`ImportTextBookInput.sourceText` 是可选的原始解码文本。只有调用方显式传入它时才捕获 `OriginSnapshot`：`version: 1`、`sourceName`、`sourceHash`（源字节 SHA-256，64 位小写十六进制）、`capturedAt`（导入事务的 ISO 时间）、`chars`（`text` 的非空白码点计数）、`textHash`（`text` 的 UTF-8 编码 SHA-256）与 `text`（`decodeNovelText` 当时的解码结果，已去 BOM、换行已规范为 `\n`）。传入 `sourceText` 时必须同时给出合法 `sourceHash` 与非空 `sourceName`，否则 `importTextBook` 在创建 staging 前抛 `INVALID_INPUT` 且不写任何文件；不传 `sourceText` 的旧调用仍可导入，但不会生成快照（旧书查询返回 `null`）。`sourceHash` 来自源字节，**不能**由 `text` 重算；`textHash` 只用于发现解码后文本被改动。Host 导入单文件上限为 32 MiB 源字节，GB18030 解码后的 UTF-8 文本可能更大；`NovelLibrary` 对快照文本另设 64 MiB UTF-8 字节上限，超限在 staging 前拒绝。

快照写在书目录的 `origin-snapshot.json`，位于同一次导入的 staging 目录 `<root>/.imports/<id>.tmp` 中，与章节文件和 `book.json` 一起在完成后才整体改名为 `books/<id>`；任何一步失败都会删除 staging，因此不会出现有书无快照或半份快照。`getOriginSnapshot(bookId)` 只读：书不存在抛 `BOOK_NOT_FOUND`；书存在但没有快照文件（旧书、手写书、未传 `sourceText` 的导入）返回 `null`；文件存在但不是有效 JSON、版本/字段集合不符、`textHash` 或 `chars` 与 `text` 不一致、或 `sourceName`/`sourceHash` 与 `book.json` 的来源记录不一致时抛 `INVALID_INPUT`，不回退到当前文件系统里的源文件，也不返回被改动的文本。没有公开的快照写入或覆盖方法；重复读取、`writeChapter` 与再次导入同一源（新书）都不改变已有书的快照，删除书会连同书目录一起删除。

快照不进入 canon、写作上下文、模型 prompt 或候选证据，`filterCanonIssues` 行为不变。备份的 `BackupBook.originSnapshot` 是可选字段，`schemaVersion` 仍为 2：`createBackup` 会为有快照的书写入完整 `OriginSnapshot`（备份体积随原文增长），`restoreBackup` 校验后把快照写回新书并恢复书上的 `sourceName`/`sourceHash`；旧备份没有该字段时照常恢复且快照为 `null`，被改动的备份快照会以 `INVALID_INPUT` 拒绝。

## 同人分支正文（FanficBranch）

`FanficBranch` 是独立分支正文的元数据：`schemaVersion: 1`、`id`、`bookId`、`name`、`parentBranchId`（`null` = 从主稿 fork）、`originSnapshotId`（书的 `OriginSnapshot.textHash`，无快照为 `null`）、`baseRevision`（fork 时父分支的 `draftRevision`，主稿为 0）、`forkAnchor`（可选 `{ chapterId, offset }`）、`createdAt`/`updatedAt`、`draftRevision`、`chapterCount`、`wordCount`。`FanficBranchFile` 是分支记录加它自己的 `Chapter[]` 拷贝；分支拷贝含完整正文与各自 `revision`，fork 时不改主稿，写分支也不改主稿或其它分支。

`NovelLibrary` 方法：`listFanficBranches(bookId)`（只读元数据，按创建时间序）、`readFanficBranch(bookId, branchId)`（记录 + 章拷贝）、`createFanficBranch(bookId, { name, parentBranchId?, forkAnchor?, at? })`（从主稿或同一本书的已有分支 fork，重名/保留名 `main`/非法锚点拒绝）、`writeFanficBranchChapter(bookId, branchId, chapterId, { content, baseRevision, at? })`（校验分支章节 revision，写后章 revision 与 `draftRevision` 各 +1，更新字数统计；冲突抛 `NovelConflictError`）、`renameFanficBranch`、`deleteFanficBranch`（有子分支时拒绝删除）。名称与文件结构校验在 `fanfic-branches.ts`；`isFanficBranchFile` 校验章数、总字数、章 id 唯一与 `bookId` 归属。`BRANCH_NOT_FOUND` 是新增的 not-found 错误码。

分支版本：`FanficBranchFile.revisions?: FanficBranchRevision[]` 是分支章节的完整正文快照历史（`chapterId`、`revision`、`content`、`wordCount`、`at`、`source: fork|author|restore`，旧文件缺省字段按空历史读取）。fork 时每章记录一条 `fork` 快照（分支初始 revision）；`writeFanficBranchChapter` 追加 `author` 快照；`listFanficBranchRevisions(bookId, branchId, chapterId?)` 按章 id、revision 升序返回；`restoreFanficBranchRevision(bookId, branchId, { chapterId, revision, baseRevision, at? })` 校验当前 revision 后把旧快照恢复为**新的 revision**（追加 `restore` 快照，旧内容仍留在历史里，可再恢复），并增加分支 `draftRevision`、更新字数。陈旧 `baseRevision` 抛 `REVISION_CONFLICT`；不存在的目标 revision 抛 `INVALID_INPUT`。备份/恢复会保留 revisions 并把其中的 `chapterId` 随章节 id 映射。分支内仍没有 drafts 草稿或 undo/redo 状态机。

备份/恢复：`BackupBook.branches?: FanficBranchFile[]` 是可选字段（全量备份、以及未指定 `chapterIds` 的按书备份携带；指定 `chapterIds` 的选择性备份不带分支）。`restoreBackup` 恢复书后重建分支：为每支分配新 `branchId`，按 `parentBranchId` 原分支 id→新 id 还原父子链，把分支章 id 与 `forkAnchor.chapterId` 通过备份章的 `sourceId → 新章 id` 映射（找不到映射时保留原 id），并写回新 `bookId`；分支的 `draftRevision`、`baseRevision`、时间戳与章节正文/revision 保持。旧备份没有 `branches` 仍照常恢复。含分支的书在增量备份中总会被包含（避免删除分支时漏掉变化）；损坏/不一致的分支文件使备份与恢复以 `INVALID_INPUT` 拒绝。

`checkFanficBranchCanon(bookId, branchId, chapterId?)` 用分支章节正文（而不是主稿）对同一本书的 canon 条目做单章或整分支检查，finding 的 `chapterId`/`chapterTitle`/`chapterOrder` 指向分支章节；整分支结果带 `fullBook`/`checkedChapters`/`truncated`，与 `checkCanon` 同形。它不套用 canon 例外（例外仍需调用方以 `filterCanonIssues` 按 `branchId` 与当前分支章节 revision 过滤）；未知分支 `BRANCH_NOT_FOUND`、未知分支章 `CHAPTER_NOT_FOUND`。

`checkCanon` 和 `checkFanficBranchCanon` 共享检查逻辑。返回的 `source` 绑定书、实际正文分支、单章或整书范围、章节版本、分支版本和内容摘要。提交 `recordCanonException` 时原样传回，并从中取出预警所属章的 `chapterRevision`。书库在写锁内重查，版本、目标或证据变化时拒写。历史查看不能直接生成新决定。

旧的逻辑标签仍可独立记录例外。在当前书库实例中，早期调用方直接交回同一预警对象时可查回来源，跨进程提交主线或实体支线决定必须显式携带来源。已删除的实体支线不能降级成逻辑标签。分支内仍未实现候选、撤销重做和分支合并。

## 目录

```
<root>/books/<bookId>/book.json
<root>/books/<bookId>/chapters/<chapterId>.json
<root>/books/<bookId>/drafts/<draftId>.json
<root>/books/<bookId>/revisions/<chapterId>.jsonl
<root>/books/<bookId>/assets/
<root>/books/<bookId>/canon-exceptions.json
<root>/books/<bookId>/origin-snapshot.json
<root>/books/<bookId>/branches/<branchId>.json
```

## 用法

```ts
import { NovelLibrary } from '@magua/novel-core'

const library = await NovelLibrary.open('D:/我的小说')
const book = await library.createBook({ title: '第一本书' })
const chapter = await library.createChapter(book.id, { title: '第一章' })
const draft = await library.proposeDraft(book.id, chapter.id, {
  content: '第一段。',
  baseRevision: chapter.revision,
})
const applied = await library.applyDraft(book.id, draft.id, chapter.id, draft.baseRevision, draft.content)
```

## 边界

- 这个包不依赖 Cordis，也不做 UI；它只负责数据与版本。
- `novel-host` 负责把它暴露成 Agent 工具；`ui` 负责把它呈现成工作台。
- 导入、检查、记忆、人设、canon、读者等能力后续在此包或独立包扩展。
