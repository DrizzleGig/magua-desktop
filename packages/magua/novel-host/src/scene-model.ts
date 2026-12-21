/** DSH provider bridge. Each role retains its own assistant and tool messages, including replay signatures. */
import { BlockAssembler, createToolResultMessage, ReasoningEffortId } from '@deepseek-ai/dsh-llm'
import type { LlmRuntime, RequestMessage, ToolCallBlock } from '@deepseek-ai/dsh-llm'
import { NovelError, type AgentModel } from '@magua/novel-core'
import type { WritingTaskModel } from './writing-tasks.ts'

function refuse(message: string): never {
  throw new NovelError('INVALID_INPUT', message)
}

/** @param llm - configured transport. @param route - validated route.
 * @returns A stateful adapter factory with no implicit tool registry. */
export function sceneModel(llm: Pick<LlmRuntime, 'stream'>, route: WritingTaskModel): AgentModel {
  const { model, provider, reasoningEffort } = route
  return {
    open(spec) {
      const messages: RequestMessage[] = [{ role: 'user', content: [{ type: 'text', text: spec.input }] }]
      let pending: ToolCallBlock[] = []
      return {
        async next(tools, results, signal) {
          if (pending.length !== results.length) refuse('工具回执不完整。')
          results.forEach(({ id, result }, index) => {
            const call = pending[index]
            if (!call || id !== call.id) refuse('工具回执不匹配。')
            messages.push(createToolResultMessage({ callId: call.id, isError: false, content: [{ type: 'text', text: result }] }))
          })
          const assembled = new BlockAssembler()
          let terminal = false
          let length = 0
          const stream = llm.stream({
            model, provider, ...(reasoningEffort && { reasoningEffort: ReasoningEffortId(reasoningEffort) }),
            signal, system: spec.system, messages: [...messages], maxTokens: spec.maxTokens,
            ...(tools.length && { tools: tools.map(tool => ({ ...tool, parameters: {
              type: 'object', properties: { query: { type: 'string', minLength: 1, maxLength: 48 } },
              required: ['query'], additionalProperties: false,
            } })) }),
          })
          for await (const chunk of stream) {
            signal.throwIfAborted()
            if (terminal) refuse('模型在结束后继续返回数据。')
            if (chunk.type === 'finish') terminal = true
            length += JSON.stringify(chunk).length
            if (length > 2_000_000) refuse('模型回复过长，请缩短选段。')
            assembled.push(chunk)
          }
          const reason = assembled.finish.kind
          if (!terminal || (reason !== 'tool-calls' && reason !== 'stop')) refuse('模型未正常结束，请检查连接或缩短选段。')
          const message = assembled.message({ provider, model, replayState: assembled.replayState })
          pending = message.content.filter((b): b is ToolCallBlock => b.type === 'tool-call')
          if ((pending.length > 0) !== (reason === 'tool-calls')) refuse('工具调用与模型结束状态不一致。')
          messages.push(message)
          return {
            calls: pending.map(({ id, name, arguments: args }) => ({ id, name, arguments: args })),
            text: message.content.map(b => b.type === 'text' ? b.text : '').join(''),
          }
        },
      }
    },
  }
}
