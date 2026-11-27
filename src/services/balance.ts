import { request } from './api/client.js'
import { activeProvider } from './providers.js'

/**
 * 账户余额：DeepSeek 开放平台提供 `GET /user/balance`（Bearer）。
 * 其他接入点没有统一口径，直接返回 unsupported 让界面显示「不提供」。
 */
export type BalanceInfo = {
  currency: string
  total: string
  granted?: string
  toppedUp?: string
}

export type BalanceResult =
  | { kind: 'ok'; available: boolean; infos: BalanceInfo[] }
  | { kind: 'unsupported' }
  | { kind: 'error'; message: string }

/** 只要 base 指向 DeepSeek 官方（含 /anthropic 前缀）就算支持余额查询 */
const isDeepSeek = (baseUrl: string) => /api\.deepseek\.com/i.test(baseUrl)

type RawBalance = {
  is_available?: boolean
  balance_infos?: {
    currency?: string
    total_balance?: string
    granted_balance?: string
    topped_up_balance?: string
  }[]
}

export const fetchBalance = async (apiKey: string, signal?: AbortSignal): Promise<BalanceResult> => {
  const provider = activeProvider()
  if (!isDeepSeek(provider.baseUrl)) {
    return { kind: 'unsupported' }
  }
  const key = provider.apiKey?.trim() || apiKey
  if (!key) {
    return { kind: 'error', message: 'no-key' }
  }
  const root = provider.modelsBaseUrl || provider.baseUrl
  const response = await request(`${root.replace(/\/+$/, '')}/user/balance`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' },
    signal,
  })
  if (!response.ok) {
    return { kind: 'error', message: `HTTP ${response.status}` }
  }
  const payload = (await response.json().catch(() => null)) as RawBalance | null
  const infos = (payload?.balance_infos ?? [])
    .filter((item) => typeof item?.currency === 'string')
    .map((item) => ({
      currency: item.currency ?? 'CNY',
      total: item.total_balance ?? '0',
      granted: item.granted_balance,
      toppedUp: item.topped_up_balance,
    }))
  return { kind: 'ok', available: payload?.is_available !== false, infos }
}

/** 金额展示：¥110.00 / $5.00 */
export const formatBalance = (info: BalanceInfo): string => {
  const symbol = info.currency === 'USD' ? '$' : info.currency === 'CNY' ? '¥' : `${info.currency} `
  const value = Number(info.total)
  return `${symbol}${Number.isFinite(value) ? value.toFixed(2) : info.total}`
}
