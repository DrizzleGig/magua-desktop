/**
 * Local demand board with seed posts.
 *
 * Votes are local-only and idempotent; every post exposes `scope: 'local'` so
 * the UI cannot present local numbers as community statistics. The board is one
 * JSON file under `$DSH_HOME/magua`, written atomically after each mutation.
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { resolveDshHome } from '@deepseek-ai/dsh-home-paths'

/** Demand category. */
export type DemandCategory = 'skill' | 'feature' | 'bug'

/** Demand lifecycle. */
export type DemandStatus = 'open' | 'planned' | 'done' | 'declined'

/** One local demand post. */
export interface DemandPost {
  readonly id: string
  readonly title: string
  readonly body: string
  readonly category: DemandCategory
  readonly status: DemandStatus
  readonly votes: number
  readonly voted: boolean
  readonly claimed: boolean
  readonly claimedAt?: string
  readonly scope: 'local'
  readonly createdAt: string
  readonly updatedAt: string
}

/** Filter accepted by the board. */
export interface DemandFilter {
  readonly category?: DemandCategory
  readonly status?: DemandStatus
}

/** New post input. */
export interface CreateDemandInput {
  readonly title: string
  readonly body: string
  readonly category: DemandCategory
}

interface DemandFile {
  readonly version: 1
  readonly posts: readonly Omit<DemandPost, 'voted' | 'scope'>[]
  readonly voted: readonly string[]
}

type StoredDemandPost = { -readonly [Key in keyof DemandPost]: DemandPost[Key] }

const SEED_POSTS: readonly CreateDemandInput[] = [
  {
    title: '按模式配置模型与提示词',
    body: '希望长篇、同人、角色对话、创造模式分别设置默认模型、温度和提示词，而不是共用一套。',
    category: 'feature',
  },
  {
    title: '同人 Canon 依据一键补全',
    body: '选择原作条目时，自动带出相关角色关系、时间线与 OOC 规则，减少手动翻资料。',
    category: 'skill',
  },
  {
    title: '角色对话里的长记忆检索',
    body: '角色对话超过几十轮后，希望按当前话题检索旧对话与角色资料，并明确标注引用来源。',
    category: 'feature',
  },
]

const TITLE_LIMIT = 120
const BODY_LIMIT = 2000
const MAX_POSTS = 200

function timestamp(): string {
  return new Date().toISOString()
}

function validCategory(value: unknown): value is DemandCategory {
  return value === 'skill' || value === 'feature' || value === 'bug'
}

function validStatus(value: unknown): value is DemandStatus {
  return value === 'open' || value === 'planned' || value === 'done' || value === 'declined'
}

/** Persistent local demand board. */
export class DemandBoardStore {
  readonly file: string
  private loaded = false
  private posts: StoredDemandPost[] = []
  private queue: Promise<unknown> = Promise.resolve()

  /**
   * @param file - board JSON path; defaults to `$DSH_HOME/magua/demand-board.json`.
   */
  constructor(file = join(resolveDshHome(), 'magua', 'demand-board.json')) {
    this.file = file
  }

  private serialize(): Promise<void> {
    const data: DemandFile = {
      version: 1,
      posts: this.posts.map(({ voted: _voted, scope: _scope, ...post }) => post),
      voted: this.posts.filter(post => post.voted).map(post => post.id),
    }
    const temp = `${this.file}.tmp`
    return (async () => {
      await mkdir(dirname(this.file), { recursive: true })
      await writeFile(temp, `${JSON.stringify(data, null, 2)}\n`, 'utf8')
      await rename(temp, this.file)
    })()
  }

  private async ensure(): Promise<void> {
    if (this.loaded) return
    try {
      const raw: unknown = JSON.parse(await readFile(this.file, 'utf8'))
      if (typeof raw !== 'object' || raw === null) throw new Error('需求板文件格式错误')
      const value = raw as Partial<DemandFile>
      if (value.version !== 1 || !Array.isArray(value.posts)) throw new Error('需求板文件版本错误')
      const voted = new Set(Array.isArray(value.voted) ? value.voted : [])
      this.posts = value.posts.flatMap((post) => {
        if (typeof post !== 'object' || post === null) return []
        const item = post as Partial<Omit<DemandPost, 'voted' | 'scope'>>
        if (typeof item.id !== 'string' || typeof item.title !== 'string' || typeof item.body !== 'string') return []
        if (!validCategory(item.category) || !validStatus(item.status)) return []
        if (typeof item.votes !== 'number' || !Number.isInteger(item.votes) || item.votes < 0) return []
        return [{
          id: item.id,
          title: item.title,
          body: item.body,
          category: item.category,
          status: item.status,
          votes: item.votes,
          voted: voted.has(item.id),
          claimed: item.claimed === true,
          ...(typeof item.claimedAt === 'string' ? { claimedAt: item.claimedAt } : {}),
          scope: 'local' as const,
          createdAt: typeof item.createdAt === 'string' ? item.createdAt : timestamp(),
          updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : timestamp(),
        }]
      })
      this.loaded = true
      return
    } catch {
      // Missing or corrupt file starts from seed posts; the corrupt file is not overwritten until a mutation.
    }
    const now = timestamp()
    this.posts = SEED_POSTS.map(input => ({
      id: `seed-${randomUUID()}`,
      title: input.title,
      body: input.body,
      category: input.category,
      status: 'open' as const,
      votes: 0,
      voted: false,
      claimed: false,
      scope: 'local' as const,
      createdAt: now,
      updatedAt: now,
    }))
    this.loaded = true
    await this.serialize()
  }

  private async mutate<T>(operation: () => T): Promise<T> {
    const next = this.queue.then(async () => {
      await this.ensure()
      const result = operation()
      await this.serialize()
      return result
    })
    this.queue = next.then(() => undefined, () => undefined)
    return next
  }

  /** @returns posts matching the filter, highest local votes first. */
  async list(filter: DemandFilter = {}): Promise<DemandPost[]> {
    await this.ensure()
    return this.posts
      .filter(post => filter.category === undefined || post.category === filter.category)
      .filter(post => filter.status === undefined || post.status === filter.status)
      .sort((left, right) => right.votes - left.votes || right.createdAt.localeCompare(left.createdAt))
      .map(post => ({ ...post, scope: 'local' as const }))
  }

  /**
   * Add one vote at most once.
   * @param id - post id.
   * @returns updated post.
   */
  async vote(id: string): Promise<DemandPost> {
    return this.mutate(() => {
      const post = this.posts.find(item => item.id === id)
      if (post === undefined) throw new Error('需求不存在')
      if (!post.voted) {
        post.votes += 1
        post.voted = true
        post.updatedAt = timestamp()
      }
      return { ...post, scope: 'local' as const }
    })
  }

  /**
   * Remove one local vote.
   * @param id - post id.
   * @returns updated post.
   */
  async unvote(id: string): Promise<DemandPost> {
    return this.mutate(() => {
      const post = this.posts.find(item => item.id === id)
      if (post === undefined) throw new Error('需求不存在')
      if (post.voted) {
        post.votes = Math.max(0, post.votes - 1)
        post.voted = false
        post.updatedAt = timestamp()
      }
      return { ...post, scope: 'local' as const }
    })
  }

  /**
   * Claim one local demand at most once.
   * @param id - post id.
   * @returns updated post.
   */
  async claim(id: string): Promise<DemandPost> {
    return this.mutate(() => {
      const post = this.posts.find(item => item.id === id)
      if (post === undefined) throw new Error('需求不存在')
      if (!post.claimed) {
        post.claimed = true
        post.claimedAt = timestamp()
        post.updatedAt = post.claimedAt
      }
      return { ...post, scope: 'local' as const }
    })
  }

  /**
   * Release one local demand claim.
   * @param id - post id.
   * @returns updated post.
   */
  async releaseClaim(id: string): Promise<DemandPost> {
    return this.mutate(() => {
      const post = this.posts.find(item => item.id === id)
      if (post === undefined) throw new Error('需求不存在')
      if (post.claimed) {
        post.claimed = false
        delete post.claimedAt
        post.updatedAt = timestamp()
      }
      return { ...post, scope: 'local' as const }
    })
  }

  /**
   * Set one local demand lifecycle status.
   * @param id - post id.
   * @param status - open, planned, done, or declined.
   * @returns updated post.
   */
  async setStatus(id: string, status: DemandStatus): Promise<DemandPost> {
    if (!validStatus(status)) throw new Error('需求状态无效')
    return this.mutate(() => {
      const post = this.posts.find(item => item.id === id)
      if (post === undefined) throw new Error('需求不存在')
      if (post.status !== status) {
        post.status = status
        post.updatedAt = timestamp()
      }
      return { ...post, scope: 'local' as const }
    })
  }

  /**
   * Create one local demand.
   * @param input - title, body, category.
   * @returns created post.
   */
  async create(input: CreateDemandInput): Promise<DemandPost> {
    const title = input.title.trim()
    const body = input.body.trim()
    if (title === '' || title.length > TITLE_LIMIT) throw new Error(`标题需为 1–${String(TITLE_LIMIT)} 字`)
    if (body === '' || body.length > BODY_LIMIT) throw new Error(`正文需为 1–${String(BODY_LIMIT)} 字`)
    if (!validCategory(input.category)) throw new Error('需求分类无效')
    return this.mutate(() => {
      if (this.posts.length >= MAX_POSTS) throw new Error(`需求板最多 ${String(MAX_POSTS)} 条`)
      const now = timestamp()
      const post: DemandPost = {
        id: `local-${randomUUID()}`,
        title,
        body,
        category: input.category,
        status: 'open',
        votes: 0,
        voted: false,
        claimed: false,
        scope: 'local',
        createdAt: now,
        updatedAt: now,
      }
      this.posts.push(post)
      return { ...post }
    })
  }
}
