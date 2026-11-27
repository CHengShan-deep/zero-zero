import { kvRead, kvWrite } from './storage/kv.js'
/**
 * 环形诊断日志：WebView 里拿不到 logcat，出问题时至少能在应用内看到最近发生的事。
 *
 * - 捕获 console.log / warn / error、全局 error、unhandledrejection
 * - 记录长任务（> 50ms），用来量化「卡顿」
 * - 只保留最近若干条，写应用数据库，重启后还在
 * - 设置 → 关于 → 诊断日志 可查看 / 复制 / 清空
 */
import { android } from '../app/android.js'

const STORAGE_KEY = 'replica:diagnostic-log'
/** 环形缓冲区上限（字节），超出后从最旧的开始丢 */
const MAX_BYTES = 5 * 1024 * 1024
/** 条数兜底，避免全是极短日志时条数爆炸 */
const LIMIT = 20000
/** 单条最长字符数，避免把整棵消息树塞进来 */
const MAX_TEXT = 600
/** 长任务阈值（毫秒） */
const LONG_TASK = 50

export type DiagnosticLevel = 'log' | 'warn' | 'error' | 'perf' | 'debug'

export type DiagnosticEntry = {
  at: number
  level: DiagnosticLevel
  text: string
}

const buffer: DiagnosticEntry[] = []
let bufferBytes = 0
let installed = false
/** 开发阶段默认开启；正式发版可改成 false 或让用户在设置里关 */
const ENABLED_KEY = 'replica:diag-enabled'

export const isDiagnosticsEnabled = (): boolean => {
  try {
    // 正式包默认关闭：只有用户显式打开过才记录
    return kvRead(ENABLED_KEY) === '1'
  } catch {
    return true
  }
}

export const setDiagnosticsEnabled = (enabled: boolean) => {
  try {
    kvWrite(ENABLED_KEY, enabled ? '1' : '0')
  } catch {
    // 忽略
  }
  logDiagnostic('log', enabled ? '日志已开启' : '日志已关闭')
}
let writeTimer: ReturnType<typeof setTimeout> | null = null

const isEntry = (value: unknown): value is DiagnosticEntry => {
  if (typeof value !== 'object' || value === null) {
    return false
  }
  const entry = value as Record<string, unknown>
  return (
    typeof entry.at === 'number' &&
    typeof entry.level === 'string' &&
    typeof entry.text === 'string'
  )
}

/**
 * preloadKv 之后重新载入历史日志。
 * 拿到库里的旧记录后放到当前内存日志**前面**（时间顺序），再一起落盘，
 * 否则每次启动写出的文件里只有刚启动那一秒的内容，之前的手势/告警全丢。
 */
export const reloadDiagnostics = () => {
  try {
    const raw = kvRead(STORAGE_KEY)
    if (!raw) {
      return
    }
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) {
      return
    }
    const stored = parsed.filter(isEntry)
    if (!stored.length) {
      return
    }
    buffer.unshift(...stored)
    for (const entry of stored) {
      bufferBytes += entry.text.length + 24
    }
    while (buffer.length > 1 && (bufferBytes > MAX_BYTES || buffer.length > LIMIT)) {
      const dropped = buffer.pop()
      bufferBytes -= (dropped?.text.length ?? 0) + 24
    }
  } catch {
    // 读不出来就保持现状
  }
}

const load = () => {
  try {
    const raw = kvRead(STORAGE_KEY)
    if (!raw) {
      return
    }
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) {
      return
    }
    for (const entry of parsed.filter(isEntry)) {
      buffer.push(entry)
      bufferBytes += entry.text.length + 24
    }
    while (buffer.length > 1 && (bufferBytes > MAX_BYTES || buffer.length > LIMIT)) {
      const dropped = buffer.shift()
      bufferBytes -= (dropped?.text.length ?? 0) + 24
    }
  } catch {
    // 读不出来就从空日志开始
  }
}

const persist = () => {
  if (writeTimer !== null) {
    return
  }
  // 流式输出时 console 会被高频调用，攒一下再写
  writeTimer = setTimeout(() => {
    writeTimer = null
    try {
      kvWrite(STORAGE_KEY, JSON.stringify(buffer))
    } catch {
      // 存储不可用时只保留内存日志
    }
  }, 800)
}

const describe = (value: unknown): string => {
  if (value instanceof Error) {
    return `${value.name}: ${value.message}${value.stack ? `\n${value.stack}` : ''}`
  }
  if (typeof value === 'string') {
    return value
  }
  if (typeof value === 'number' || typeof value === 'boolean' || value === null || value === undefined) {
    return String(value)
  }
  try {
    return JSON.stringify(value)
  } catch {
    return Object.prototype.toString.call(value)
  }
}

export const logDiagnostic = (level: DiagnosticLevel, ...parts: unknown[]) => {
  if (!isDiagnosticsEnabled()) {
    return
  }
  const text = parts.map(describe).join(' ').slice(0, MAX_TEXT)
  const entry: DiagnosticEntry = { at: Date.now(), level, text }
  buffer.push(entry)
  // 时间戳 + 级别约占 24 字节，粗算即可
  bufferBytes += text.length + 24
  while (buffer.length > 1 && (bufferBytes > MAX_BYTES || buffer.length > LIMIT)) {
    const dropped = buffer.shift()
    bufferBytes -= (dropped?.text.length ?? 0) + 24
  }
  persist()
}

export const readDiagnostics = (): DiagnosticEntry[] => [...buffer]

export const clearDiagnostics = () => {
  buffer.length = 0
  bufferBytes = 0
  try {
    kvWrite(STORAGE_KEY, null)
  } catch {
    // 忽略
  }
}

const pad = (value: number, length = 2) => String(value).padStart(length, '0')

/** 格式化成可以直接粘贴回来的纯文本 */
export const diagnosticsText = (): string => {
  if (buffer.length === 0) {
    return '(日志为空)'
  }
  return buffer
    .map((entry) => {
      const date = new Date(entry.at)
      const time = `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)}`
      return `[${time}] ${entry.level.toUpperCase()} ${entry.text}`
    })
    .join('\n')
}

const installLongTask = () => {
  const Observer = (window as unknown as { PerformanceObserver?: typeof PerformanceObserver })
    .PerformanceObserver
  if (!Observer) {
    return
  }
  try {
    const observer = new Observer((list) => {
      for (const entry of list.getEntries()) {
        const duration = Math.round(entry.duration)
        if (duration >= LONG_TASK) {
          logDiagnostic('perf', `长任务 ${duration}ms`)
        }
      }
    })
    observer.observe({ entryTypes: ['longtask'] })
  } catch {
    // 不支持 longtask 就跳过
  }
}

export const installDiagnostics = () => {
  // 切后台/离开时立刻落盘：只靠启动时写文件的话，本次会话的手势、告警会全部丢掉
  window.addEventListener('pagehide', () => {
    saveDiagnosticsFile()
  })
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      saveDiagnosticsFile()
    }
  })
  if (installed) {
    return
  }
  installed = true
  load()
  installLongTask()

  const levels: { level: DiagnosticLevel; method: 'log' | 'warn' | 'error' }[] = [
    { level: 'log', method: 'log' },
    { level: 'warn', method: 'warn' },
    { level: 'error', method: 'error' },
  ]
  for (const { level, method } of levels) {
    const original = console[method].bind(console)
    console[method] = (...args: unknown[]) => {
      logDiagnostic(level, ...args)
      original(...args)
    }
  }

  window.addEventListener('error', (event) => {
    logDiagnostic('error', 'window.onerror', event.error ?? event.message)
  })
  window.addEventListener('unhandledrejection', (event) => {
    logDiagnostic('error', 'unhandledrejection', event.reason)
  })
  logDiagnostic('log', '应用启动', navigator.userAgent.slice(0, 120))
}

/** 写到「下载/ZeroZero/diag」，返回可读路径；失败返回空串 */
export const saveDiagnosticsFile = (): string => {
  const device = android
  if (!device?.saveDiagnostics) {
    return ''
  }
  try {
    return device.saveDiagnostics(diagnosticsText())
  } catch {
    return ''
  }
}
