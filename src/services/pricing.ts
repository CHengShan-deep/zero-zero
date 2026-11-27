import { kvRead, kvWrite } from './storage/kv.js'
/**
 * 价目表与成本估算。
 *
 * 价格口径来自 DeepSeek 官方价目页（元 / 百万 token）：
 * - `deepseek-flash`（DeepSeek-V4.1-Flash-1017）：缓存命中 0.04、未命中 2、输出 8
 * - `deepseek-v4-pro`：缓存命中 0.30、未命中 9、输出 27
 * 以上为**高峰价**；空闲时段为高峰价的一半。
 * 高峰：北京时间周一至周五 9:00-12:00、14:00-18:00（不含法定节假日）。
 *
 * 模型名按**逐字节精确匹配**；表里没有就是「未计价」，用户可以在设置里自行加行。
 */
const STORAGE_KEY = 'replica:pricing'

/** 单模型三档价格（元 / 百万 token，高峰价） */
export type ModelPrice = {
  /** 输入，缓存未命中 */
  input: number
  /** 输入，缓存命中 */
  cachedInput: number
  /** 输出 */
  output: number
}

export type PriceTable = Record<string, ModelPrice>

/** 空闲时段相对高峰的倍率 */
export const OFF_PEAK_FACTOR = 0.5

export const DEFAULT_PRICES: PriceTable = {
  'deepseek-flash': { input: 2, cachedInput: 0.04, output: 8 },
  'deepseek-v4-pro': { input: 9, cachedInput: 0.3, output: 27 },
}

const isPrice = (value: unknown): value is ModelPrice => {
  if (typeof value !== 'object' || value === null) {
    return false
  }
  const price = value as Record<string, unknown>
  return (
    typeof price.input === 'number' &&
    typeof price.cachedInput === 'number' &&
    typeof price.output === 'number'
  )
}

/** 读取价目表：默认值 + 用户覆盖（同名模型整行替换） */
export const readPrices = (): PriceTable => {
  const table: PriceTable = { ...DEFAULT_PRICES }
  try {
    const raw = kvRead(STORAGE_KEY)
    if (!raw) {
      return table
    }
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null) {
      return table
    }
    for (const [model, price] of Object.entries(parsed)) {
      if (isPrice(price)) {
        table[model] = {
          input: price.input,
          cachedInput: price.cachedInput,
          output: price.output,
        }
      }
    }
  } catch {
    // 读不出来就用默认表
  }
  return table
}

export const writePrices = (table: PriceTable) => {
  try {
    kvWrite(STORAGE_KEY, JSON.stringify(table))
  } catch {
    // 存储不可用时只在内存里生效
  }
}

/** 是否高峰时段：北京时间周一至周五 9-12、14-18 */
export const isPeakHour = (at = Date.now()): boolean => {
  // 用 Asia/Shanghai 取本地时间，避免设备时区影响判断
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Shanghai',
    hour12: false,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(new Date(at))
  const pick = (type: string) => parts.find((part) => part.type === type)?.value ?? ''
  const weekday = pick('weekday')
  if (weekday === 'Sat' || weekday === 'Sun') {
    return false
  }
  const hour = Number(pick('hour'))
  if (Number.isNaN(hour)) {
    return true
  }
  return (hour >= 9 && hour < 12) || (hour >= 14 && hour < 18)
}

export type CostBreakdown = {
  /** 总费用（元） */
  cost: number
  /** 本次用的是高峰还是空闲价 */
  peak: boolean
  /** 命中的单价 */
  price: ModelPrice
}

/**
 * 估算一次请求的费用；模型不在表里返回 null（UI 显示「未计价」）。
 * cache_creation 按「未命中输入」计价，与官方口径一致。
 */
export const estimateCost = (
  model: string,
  usage: { input: number; cached: number; output: number },
  at = Date.now()
): CostBreakdown | null => {
  const price = readPrices()[model]
  if (!price) {
    return null
  }
  const peak = isPeakHour(at)
  const factor = peak ? 1 : OFF_PEAK_FACTOR
  const million = 1_000_000
  const cost =
    ((usage.input * price.input + usage.cached * price.cachedInput + usage.output * price.output) /
      million) *
    factor
  return {
    cost,
    peak,
    price: peak
      ? price
      : {
          input: price.input * factor,
          cachedInput: price.cachedInput * factor,
          output: price.output * factor,
        },
  }
}

/** 金额展示：小于 0.01 元时保留 4 位，避免显示成 ¥0.00 */
export const formatMoney = (value: number): string => {
  if (!Number.isFinite(value) || value <= 0) {
    return '¥0'
  }
  if (value < 0.01) {
    return `¥${value.toFixed(4)}`
  }
  if (value < 1) {
    return `¥${value.toFixed(3)}`
  }
  return `¥${value.toFixed(2)}`
}
