import { kvRead, kvWrite } from './storage/kv.js'
/**
 * 供应商（接入点）配置。
 *
 * 每个接入点 = 一个 baseUrl + 一套协议 + 一把 Key。协议只有两种：
 * - `anthropic`：`{base}/v1/messages`，鉴权 `x-api-key`
 * - `openai`：`{base}/chat/completions`，鉴权 `Authorization: Bearer`
 * 模型列表统一走 `{modelsBase ?? base}/models`。
 *
 * 内置三个：DeepSeek 官方（Anthropic 形态，默认）、DeepSeek 官方（OpenAI 兼容）、OpenCode Go。
 */
const PROVIDERS_KEY = 'replica:providers'
const ACTIVE_KEY = 'replica:active-provider'

export type Protocol = 'anthropic' | 'openai'

export type Provider = {
  id: string
  name: string
  protocol: Protocol
  /** 聊天与模型列表的根地址 */
  baseUrl: string
  /** 模型列表单独用别的根地址时填这里（比如 DeepSeek 的 /anthropic 前缀） */
  modelsBaseUrl?: string
  /** 该接入点自己的 Key；留空则回落到账户里的 API Key */
  apiKey?: string
  /** 该接入点建议的模型（切过去时若当前模型为空才使用） */
  model?: string
  /** 内置项不可删除 */
  builtin?: boolean
}

export const DEFAULT_PROVIDERS: Provider[] = [
  {
    id: 'deepseek',
    name: 'DeepSeek 官方',
    protocol: 'anthropic',
    baseUrl: 'https://api.deepseek.com/anthropic',
    modelsBaseUrl: 'https://api.deepseek.com',
    model: 'deepseek-flash',
    builtin: true,
  },
  {
    id: 'deepseek-openai',
    name: 'DeepSeek 官方（OpenAI 兼容）',
    protocol: 'openai',
    baseUrl: 'https://api.deepseek.com',
    model: 'deepseek-flash',
    builtin: true,
  },
  {
    id: 'opencode-go',
    name: 'OpenCode Go',
    protocol: 'openai',
    baseUrl: 'https://opencode.ai/zen/go/v1',
    builtin: true,
  },
]

const isProvider = (value: unknown): value is Provider => {
  if (typeof value !== 'object' || value === null) {
    return false
  }
  const item = value as Record<string, unknown>
  return (
    typeof item.id === 'string' &&
    typeof item.name === 'string' &&
    (item.protocol === 'anthropic' || item.protocol === 'openai') &&
    typeof item.baseUrl === 'string'
  )
}

/** 读供应商列表：内置项 + 用户覆盖/新增（同 id 覆盖内置） */
export const readProviders = (): Provider[] => {
  const merged = new Map(DEFAULT_PROVIDERS.map((item) => [item.id, { ...item }]))
  try {
    const raw = kvRead(PROVIDERS_KEY)
    const parsed: unknown = raw ? JSON.parse(raw) : null
    if (Array.isArray(parsed)) {
      for (const item of parsed.filter(isProvider)) {
        const builtin = merged.get(item.id)
        merged.set(item.id, { ...(builtin ?? {}), ...item, builtin: builtin?.builtin })
      }
    }
  } catch {
    // 读不出来就用默认
  }
  return [...merged.values()]
}

export const writeProviders = (providers: Provider[]) => {
  try {
    // 只存与内置不同的部分和自定义项，避免把内置默认值固化进存储
    const custom = providers.filter((item) => !item.builtin)
    const overridden = providers.filter((item) => {
      if (!item.builtin) {
        return false
      }
      const base = DEFAULT_PROVIDERS.find((preset) => preset.id === item.id)
      return (
        !base ||
        base.name !== item.name ||
        base.protocol !== item.protocol ||
        base.baseUrl !== item.baseUrl ||
        (base.modelsBaseUrl ?? '') !== (item.modelsBaseUrl ?? '') ||
        (item.apiKey ?? '') !== '' ||
        (base.model ?? '') !== (item.model ?? '')
      )
    })
    kvWrite(PROVIDERS_KEY, JSON.stringify([...overridden, ...custom]))
  } catch {
    // 忽略
  }
}

export const readActiveProviderId = (): string => {
  try {
    return kvRead(ACTIVE_KEY) || DEFAULT_PROVIDERS[0].id
  } catch {
    return DEFAULT_PROVIDERS[0].id
  }
}

export const writeActiveProviderId = (id: string) => {
  try {
    kvWrite(ACTIVE_KEY, id)
  } catch {
    // 忽略
  }
}

export const activeProvider = (): Provider => {
  const id = readActiveProviderId()
  return readProviders().find((item) => item.id === id) ?? readProviders()[0] ?? DEFAULT_PROVIDERS[0]
}

/** 去掉末尾斜杠，拼接时不会出现 `//` */
const trim = (base: string) => base.replace(/\/+$/, '')

/** 聊天端点 */
export const chatUrl = (provider: Provider): string =>
  provider.protocol === 'anthropic'
    ? `${trim(provider.baseUrl)}/v1/messages`
    : `${trim(provider.baseUrl)}/chat/completions`

/** 模型列表端点 */
export const modelsUrl = (provider: Provider): string =>
  `${trim(provider.modelsBaseUrl || provider.baseUrl)}/models`
