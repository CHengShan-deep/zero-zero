import { ApiError, request } from './client.js'
import { readServerSentEvents } from './sse.js'
import type {
  CreateMessageRequest,
  MessageStreamEvent,
  MessageUsage,
  StopReason,
} from './types.js'

/**
 * OpenAI 兼容协议的流式适配器：把 `POST {base}/chat/completions` 的 SSE
 * 映射成应用内部统一的 MessageStreamEvent，从而复用渲染、用量与计费逻辑。
 *
 * 覆盖：文本增量、推理增量（`reasoning_content`，部分兼容实现用它输出思考）、
 * 结束原因、用量（含缓存命中 token）。工具调用不在本轮范围内。
 */
type OpenAiDelta = {
  content?: string | null
  reasoning_content?: string | null
  reasoning?: string | null
}

type OpenAiChunk = {
  error?: { message?: string }
  choices?: {
    delta?: OpenAiDelta
    finish_reason?: string | null
  }[]
  usage?: {
    prompt_tokens?: number
    completion_tokens?: number
    prompt_tokens_details?: { cached_tokens?: number }
  } | null
}

const toStopReason = (reason: string | null | undefined): StopReason => {
  switch (reason) {
    case 'length':
      return 'max_tokens'
    case 'tool_calls':
    case 'function_call':
      return 'tool_use'
    case 'content_filter':
      return 'refusal'
    default:
      return 'end_turn'
  }
}

/** 把 Anthropic 形状的请求体转成 chat/completions 形状 */
const toOpenAiBody = (body: CreateMessageRequest) => {
  type OpenAiMessage = {
    role: 'system' | 'user' | 'assistant'
    content: string | { type: 'text' | 'image_url'; text?: string; image_url?: { url: string } }[]
  }
  const messages: OpenAiMessage[] = []
  if (body.system) {
    messages.push({ role: 'system', content: body.system })
  }
  for (const message of body.messages) {
    if (message.role === 'latest_reminder') {
      // OpenAI 兼容端点没有这个角色，作为系统提示附在后面
      const text =
        typeof message.content === 'string'
          ? message.content
          : message.content.map((block) => ('text' in block ? block.text : '')).join('\n')
      messages.push({ role: 'system', content: text })
      continue
    }
    const role = message.role === 'assistant' ? 'assistant' : 'user'
    if (typeof message.content === 'string') {
      messages.push({ role, content: message.content })
      continue
    }
    const parts: { type: 'text' | 'image_url'; text?: string; image_url?: { url: string } }[] = []
    for (const block of message.content) {
      if (block.type === 'text') {
        parts.push({ type: 'text', text: block.text })
      } else if (block.type === 'image' && block.source.type === 'base64') {
        parts.push({
          type: 'image_url',
          image_url: { url: `data:${block.source.media_type};base64,${block.source.data}` },
        })
      }
      // document 等类型 OpenAI 兼容端点无法原样表达，直接跳过
    }
    messages.push({ role, content: parts.length ? parts : '' })
  }
  return {
    model: body.model,
    messages,
    stream: true,
    stream_options: { include_usage: true },
  }
}

const readError = async (response: Response): Promise<ApiError> => {
  const text = await response.text().catch(() => '')
  try {
    const body: unknown = JSON.parse(text)
    const message = (body as { error?: { message?: string } })?.error?.message
    if (typeof message === 'string') {
      return new ApiError('http', message, response.status)
    }
  } catch {
    // 响应不是 JSON，直接用原文
  }
  return new ApiError('http', text || response.statusText, response.status)
}

export async function* streamOpenAiMessage(
  apiKey: string,
  url: string,
  body: CreateMessageRequest,
  signal: AbortSignal
): AsyncGenerator<MessageStreamEvent> {
  const response = await request(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
    },
    body: JSON.stringify(toOpenAiBody(body)),
    signal,
  })
  const contentType = response.headers.get('Content-Type') ?? ''
  if (!response.ok || !response.body || !contentType.includes('text/event-stream')) {
    throw await readError(response)
  }

  yield { type: 'message_start', message: { id: '', model: body.model } }

  /** 当前打开的内容块索引：-1 表示还没有块 */
  let index = -1
  let kind: 'text' | 'thinking' | null = null
  let stopReason: StopReason | null = null
  let usage: MessageUsage | undefined

  const closeBlock = (): MessageStreamEvent[] => {
    if (index < 0 || !kind) {
      return []
    }
    const event: MessageStreamEvent = { type: 'content_block_stop', index }
    kind = null
    return [event]
  }

  for await (const { data } of readServerSentEvents(response.body, signal)) {
    if (data === '[DONE]') {
      break
    }
    let chunk: OpenAiChunk
    try {
      chunk = JSON.parse(data) as OpenAiChunk
    } catch {
      continue
    }
    if (chunk.error) {
      throw new ApiError('stream', chunk.error.message ?? data)
    }
    const choice = chunk.choices?.[0]
    const delta = choice?.delta ?? {}
    const thinkingText = delta.reasoning_content ?? delta.reasoning
    if (typeof thinkingText === 'string' && thinkingText.length > 0) {
      if (kind !== 'thinking') {
        for (const event of closeBlock()) {
          yield event
        }
        index += 1
        kind = 'thinking'
        yield { type: 'content_block_start', index, content_block: { type: 'thinking', thinking: '' } }
      }
      yield { type: 'content_block_delta', index, delta: { type: 'thinking_delta', thinking: thinkingText } }
    }
    if (typeof delta.content === 'string' && delta.content.length > 0) {
      if (kind !== 'text') {
        for (const event of closeBlock()) {
          yield event
        }
        index += 1
        kind = 'text'
        yield { type: 'content_block_start', index, content_block: { type: 'text', text: '' } }
      }
      yield { type: 'content_block_delta', index, delta: { type: 'text_delta', text: delta.content } }
    }
    if (choice?.finish_reason) {
      stopReason = toStopReason(choice.finish_reason)
    }
    if (chunk.usage) {
      const cached = chunk.usage.prompt_tokens_details?.cached_tokens ?? 0
      const prompt = chunk.usage.prompt_tokens ?? 0
      usage = {
        input_tokens: Math.max(0, prompt - cached),
        cache_creation_input_tokens: 0,
        cache_read_input_tokens: Math.max(0, cached),
        output_tokens: chunk.usage.completion_tokens ?? 0,
      }
    }
  }

  for (const event of closeBlock()) {
    yield event
  }
  yield {
    type: 'message_delta',
    delta: { stop_reason: stopReason ?? 'end_turn', stop_sequence: null },
    usage,
  }
  yield { type: 'message_stop' }
}
