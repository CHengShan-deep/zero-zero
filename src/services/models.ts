import { request } from './api/client.js'
import { activeProvider, modelsUrl } from './providers.js'

/**
 * 通用「拉取模型」：请求 `{baseUrl}/models`（OpenAI 兼容风格），
 * 先试 `Authorization: Bearer`，不通过再用 `x-api-key` 重试（兼容 Anthropic 风格端点）。
 * 返回里既认 `{ data: [{ id }] }` 也认纯数组。
 */
export type RemoteModel = {
  id: string
  /** 上下文窗口，服务端有就给 */
  contextWindow?: number
  /** 单次输出上限 */
  maxOutput?: number
}

/** 默认取当前接入点的模型地址 */
export const defaultModelsUrl = (): string => modelsUrl(activeProvider())

const pickNumber = (...values: unknown[]): number | undefined => {
  for (const value of values) {
    if (typeof value === 'number' && Number.isFinite(value)) {
      return value
    }
  }
  return undefined
}

const normalize = (payload: unknown): RemoteModel[] => {
  const list = Array.isArray(payload)
    ? payload
    : ((payload as { data?: unknown; models?: unknown } | null)?.data ??
      (payload as { models?: unknown } | null)?.models)
  if (!Array.isArray(list)) {
    return []
  }
  const result: RemoteModel[] = []
  for (const item of list) {
    const record = item as Record<string, unknown> | null
    const id =
      typeof item === 'string'
        ? item
        : typeof record?.id === 'string'
          ? record.id
          : typeof record?.name === 'string'
            ? record.name
            : ''
    if (!id) {
      continue
    }
    result.push({
      id,
      contextWindow: pickNumber(record?.context_window, record?.contextWindow, record?.max_context_length),
      maxOutput: pickNumber(record?.max_output_tokens, record?.maxOutputTokens),
    })
  }
  // 同名去重，保持服务端顺序
  const seen = new Set<string>()
  return result.filter((model) => (seen.has(model.id) ? false : (seen.add(model.id), true)))
}

/** 拉取失败时抛 ApiError/http 错误，调用方按 status 给出可读提示 */
export const fetchModels = async (
  apiKey: string,
  url: string = defaultModelsUrl(),
  signal?: AbortSignal
): Promise<RemoteModel[]> => {
  const auths: Record<string, string>[] = [
    { Authorization: `Bearer ${apiKey}` },
    { 'x-api-key': apiKey },
  ]
  let lastError: unknown = null
  for (const headers of auths) {
    try {
      const response = await request(url, { method: 'GET', headers, signal })
      const payload: unknown = await response.json().catch(() => null)
      const models = normalize(payload)
      if (models.length > 0) {
        return models
      }
      lastError = new Error('空列表')
    } catch (error) {
      lastError = error
    }
  }
  throw lastError ?? new Error('拉取模型失败')
}
