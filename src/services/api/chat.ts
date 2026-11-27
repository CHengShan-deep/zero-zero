import { activeProvider, chatUrl } from '../providers.js'
import { streamMessage } from './client.js'
import { streamOpenAiMessage } from './openai.js'
import type { CreateMessageRequest, MessageStreamEvent } from './types.js'

/**
 * 按当前接入点的协议选择流式实现：
 * - anthropic：原 `/v1/messages` 路径（DeepSeek 官方默认）
 * - openai：`/chat/completions` 适配器，事件模型保持不变
 * 接入点自己的 Key 优先，没填才用账户里的。
 */
export async function* streamChat(
  apiKey: string,
  body: CreateMessageRequest,
  signal: AbortSignal
): AsyncGenerator<MessageStreamEvent> {
  const provider = activeProvider()
  const key = provider.apiKey?.trim() || apiKey
  if (provider.protocol === 'openai') {
    yield* streamOpenAiMessage(key, chatUrl(provider), body, signal)
    return
  }
  yield* streamMessage(key, body, signal, chatUrl(provider))
}
