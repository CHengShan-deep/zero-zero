import { create } from 'zustand'
import { kvRead, kvWrite } from './storage/kv.js'
import type { MessageUsage } from './api/types.js'
import { estimateCost } from './pricing.js'

/**
 * 本机用量账本：每次请求结束把服务端返回的 usage 追加到应用数据库，
 * 只记录 token 计数与模型，不含任何对话内容。
 * 设置里的「用量统计」读取这份账本聚合展示。
 */
const STORAGE_KEY = 'replica:usage-log'
/** 滚动保留的请求条数，超出后丢弃最早的记录 */
const LIMIT = 3000
/** 服务端没回模型名时的兜底标签 */
const MODEL_FALLBACK = 'deepseek-chat'

export type UsageEntry = {
  /** 记录时间（毫秒时间戳） */
  at: number
  /** 服务端返回的模型名 */
  model: string
  /** 未命中缓存的输入 token */
  input: number
  /** 缓存命中与缓存写入的输入 token */
  cached: number
  /** 输出 token */
  output: number
  /** 服务端联网搜索次数 */
  search: number
  /** 当次费用（元）；模型未登记价目时为 undefined */
  cost?: number
  /** 发起该请求的会话；早期记录没有这个字段 */
  sessionId?: string
}

const isEntry = (value: unknown): value is UsageEntry => {
  if (typeof value !== 'object' || value === null) {
    return false
  }
  const entry = value as Record<string, unknown>
  return (
    typeof entry.at === 'number' &&
    typeof entry.model === 'string' &&
    typeof entry.input === 'number' &&
    typeof entry.cached === 'number' &&
    typeof entry.output === 'number' &&
    typeof entry.search === 'number'
  )
}

const read = (): UsageEntry[] => {
  try {
    const raw = kvRead(STORAGE_KEY)
    if (!raw) {
      return []
    }
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter(isEntry) : []
  } catch {
    return []
  }
}

const write = (entries: UsageEntry[]) => {
  try {
    kvWrite(STORAGE_KEY, JSON.stringify(entries))
  } catch {
    // 存储不可用时只在内存中生效
  }
}

export const useUsage = create<{ entries: UsageEntry[] }>(() => ({ entries: read() }))

const push = (entry: UsageEntry) => {
  const entries = [...useUsage.getState().entries, entry].slice(-LIMIT)
  useUsage.setState({ entries })
  write(entries)
}

/** 记录一次请求的用量；没有 usage 或全为 0 时忽略 */
export const recordReplyUsage = (
  reply: { model?: string | null; usage?: MessageUsage },
  sessionId?: string
): void => {
  const usage = reply.usage
  if (!usage) {
    return
  }
  const raw: UsageEntry = {
    at: Date.now(),
    model: reply.model?.trim() || MODEL_FALLBACK,
    input: Math.max(0, usage.input_tokens || 0),
    cached: Math.max(
      0,
      (usage.cache_read_input_tokens || 0) + (usage.cache_creation_input_tokens || 0)
    ),
    output: Math.max(0, usage.output_tokens || 0),
    search: Math.max(0, usage.server_tool_use?.web_search_requests || 0),
    ...(sessionId ? { sessionId } : {}),
  }
  if (raw.input + raw.cached + raw.output <= 0) {
    return
  }
  // 按请求发生时刻的时段档位计价；模型不在价目表里就不写 cost
  const priced = estimateCost(raw.model, raw, raw.at)
  push(priced ? { ...raw, cost: priced.cost } : raw)
}

export const clearUsage = (): void => {
  useUsage.setState({ entries: [] })
  write([])
}

export type UsageTotals = {
  requests: number
  input: number
  cached: number
  output: number
  tokens: number
  search: number
  /** 费用合计（元） */
  cost: number
  /** 未登记价目的请求数 */
  unpriced: number
}

export type UsageModel = UsageTotals & { model: string }

export type UsageSession = UsageTotals & { sessionId: string; lastAt: number }

export type UsageDay = UsageTotals & { key: string; start: number }

export type UsageSummary = {
  all: UsageTotals
  today: UsageTotals
  week: UsageTotals
  /** 近 N 天，按时间从早到晚 */
  days: UsageDay[]
  models: UsageModel[]
  /** 按会话汇总，最近活跃的在前 */
  sessions: UsageSession[]
  /** 缓存命中占总输入的比例（0..1） */
  cacheRate: number
}

const zero = (): UsageTotals => ({
  requests: 0,
  input: 0,
  cached: 0,
  output: 0,
  tokens: 0,
  search: 0,
  cost: 0,
  unpriced: 0,
})

const add = (totals: UsageTotals, entry: UsageEntry) => {
  totals.requests += 1
  totals.input += entry.input
  totals.cached += entry.cached
  totals.output += entry.output
  totals.tokens = totals.input + totals.cached + totals.output
  totals.search += entry.search
  // 老记录没有 cost 字段，按记录发生时刻补算
  const cost = entry.cost ?? estimateCost(entry.model, entry, entry.at)?.cost
  if (typeof cost === 'number') {
    totals.cost += cost
  } else {
    totals.unpriced += 1
  }
}

const dayStart = (time: number): number => {
  const date = new Date(time)
  date.setHours(0, 0, 0, 0)
  return date.getTime()
}

const dayKey = (time: number): string => {
  const date = new Date(time)
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** 聚合账本：总量、今日、近 7 天、按天与按模型的分布 */
export const summarize = (entries: UsageEntry[], now = Date.now()): UsageSummary => {
  const all = zero()
  const today = zero()
  const week = zero()
  const todayStart = dayStart(now)
  const weekStart = todayStart - 6 * 24 * 60 * 60 * 1000
  const days: UsageDay[] = []
  const byDay = new Map<number, UsageDay>()
  for (let index = 6; index >= 0; index -= 1) {
    const start = todayStart - index * 24 * 60 * 60 * 1000
    const day: UsageDay = { key: dayKey(start), start, ...zero() }
    days.push(day)
    byDay.set(start, day)
  }
  const models = new Map<string, UsageModel>()
  const sessions = new Map<string, UsageSession>()
  for (const entry of entries) {
    add(all, entry)
    if (entry.at >= todayStart) {
      add(today, entry)
    }
    if (entry.at >= weekStart) {
      add(week, entry)
    }
    const day = byDay.get(dayStart(entry.at))
    if (day) {
      add(day, entry)
    }
    const model = models.get(entry.model) ?? { model: entry.model, ...zero() }
    add(model, entry)
    models.set(entry.model, model)
    const key = entry.sessionId ?? ''
    if (key) {
      const session = sessions.get(key) ?? { sessionId: key, lastAt: 0, ...zero() }
      add(session, entry)
      session.lastAt = Math.max(session.lastAt, entry.at)
      sessions.set(key, session)
    }
  }
  const inputTotal = all.input + all.cached
  return {
    all,
    today,
    week,
    days,
    models: [...models.values()].sort((left, right) => right.tokens - left.tokens),
    sessions: [...sessions.values()].sort((left, right) => right.lastAt - left.lastAt),
    cacheRate: inputTotal > 0 ? all.cached / inputTotal : 0,
  }
}

/** 大数字缩写：12345 → 1.2万 */
export const formatTokens = (value: number): string => {
  if (value >= 100000000) {
    return `${(value / 100000000).toFixed(1)}亿`
  }
  if (value >= 10000) {
    return `${(value / 10000).toFixed(value >= 100000 ? 0 : 1)}万`
  }
  return String(value)
}
