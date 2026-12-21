/** Magua's bounded model/tool turn. No desktop, provider or filesystem imports. */
import { NovelError } from './errors.ts'

/** A single delegated role with a fresh conversation. */
export interface AgentSpec {
  role: string
  system: string
  input: string
  maxTokens: number
}

export interface AgentReply {
  text: string
  calls: { id: string; name: string; arguments: string }[]
}

export interface ToolOutput {
  id: string
  result: string
}

/** One model adapter per task. A new conversation owns all provider-specific replay state. */
export interface AgentModel {
  open(spec: AgentSpec): {
    next(tools: readonly { name: string; description: string }[], results: readonly ToolOutput[],
      signal: AbortSignal): Promise<AgentReply>
  }
}

/** Read-only, single-query tools. The executor itself receives only the granted resources. */
export interface MaguaTool {
  name: string
  description: string
  search(query: string, signal: AbortSignal): Promise<string>
}

function invalid(message: string): never {
  throw new NovelError('INVALID_INPUT', message)
}

// Adapted from DeepSeek Harness dsh-v0.3.0-rc.4, llm-deepseek/translate.ts.
// Validate the entire object before dispatch, without echoing provider arguments.
function queryFrom(raw: string): string {
  if (raw.length > 512) invalid('工具参数过长，已停止本轮。')
  let args: unknown
  try { args = JSON.parse(raw) }
  catch (_badJson) { return invalid('工具参数不是完整的 JSON，已停止本轮。') }
  if (!args || typeof args !== 'object' || Array.isArray(args) || Object.keys(args).length !== 1
    || !('query' in args) || typeof args.query !== 'string' || !args.query.trim()
    || args.query.length > 48 || /[\r\n\0]/u.test(args.query)) invalid('工具只接受一个 1 至 48 字的查找词。')
  return args.query.trim()
}

/** Per-run request ledger and tool loop. Never starts a retry or a new task implicitly. */
export class MaguaRuntime {
  private used = 0
  private calls = 0
  private chars = 0

  /** @param model - provider adapter for one route. @param signal - task cancellation.
   * @param limit - approved maximum model requests. @param remaining - remaining output allowance. */
  constructor(private readonly model: AgentModel, private readonly signal: AbortSignal,
    private readonly limit: number, private readonly remaining: number) {}

  get hasRequestLeft(): boolean { return this.used < this.limit && this.chars < this.remaining }
  get requests(): number { return this.used }
  get outputChars(): number { return this.chars }

  /**
   * Give one independent role at most two tool rounds, leaving the last request for its answer.
   * @param spec - explicit instructions and context.
   * @param grants - the only executable capabilities for this role.
   * @returns A complete, nonempty answer.
   */
  async delegate(spec: AgentSpec, grants: readonly MaguaTool[] = []): Promise<string> {
    const session = this.model.open(grants.length ? { ...spec,
      system: spec.system + '\n本轮查找总共最多四次，只查尚未提供且确有必要的材料。优先合并同义查找。'
    } : spec)
    const seen = new Set<string>()
    let results: ToolOutput[] = []
    for (let step = 0; step < 3; ++step) {
      this.signal.throwIfAborted()
      if (this.used >= this.limit) invalid('本轮已达到请求上限。')
      if (this.chars >= this.remaining) invalid('本轮已用完今天的输出预算。')
      const tools = step < 2 && this.calls < 4 ? grants : []
      this.used++
      const reply = await session.next(tools.map(({ name, description }) => ({ name, description })), results, this.signal)
      this.chars += reply.text.length
      this.signal.throwIfAborted()
      if (this.chars > this.remaining) invalid('本轮超出今天的输出预算，未采用结果。')
      if (reply.text.length > 12000) invalid('返回过长，请缩小选段。')
      if (!reply.calls.length) {
        if (!reply.text.trim()) invalid('没有收到完整答复，请检查模型。')
        return reply.text.trim()
      }
      // Providers can issue multiple calls in a single answer. Validate all of them
      // before doing any work, then respond to every ID without expanding the grant.
      if (reply.calls.length > 16) invalid('本次返回的查找请求过多，已停止本轮。')
      const batch = reply.calls.map(call => {
        const tool = tools.find(t => t.name === call.name)
        if (!tool || !call.id || call.id.length > 200 || seen.has(call.id)) invalid('已拒绝未授权或重复的工具调用。')
        seen.add(call.id)
        return { id: call.id, tool, query: queryFrom(call.arguments) }
      })
      results = []
      for (const { id, tool, query } of batch) {
        this.signal.throwIfAborted()
        if (this.calls >= 4) {
          results.push({ id, result: JSON.stringify({ skipped: '查找额度已用完，此项未执行。请依据已有材料回答。' }) })
          continue
        }
        this.calls++
        const result = await tool.search(query, this.signal)
        if (result.length > 4096) invalid('查找结果过长，请缩小范围。')
        results.push({ id, result })
      }
    }
    return invalid('本轮仍需更多查找，已停止。')
  }
}
