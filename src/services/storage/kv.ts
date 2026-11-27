import { getDatabase } from '../chat/db.js'

/**
 * 应用自己的键值存储。
 *
 * 之前设置、账本、价目、接入点都放在 localStorage 里：容量小、清理得早，
 * 也被浏览器当成"可随时丢弃的缓存"。这里统一挪进 IndexedDB（App 自己的数据库）。
 *
 * 为了不给调用方引入异步，启动时先把所有键读进内存，之后读走内存、写同时落库。
 * 所有写入都排在同一条串行队列里，避免并发覆盖。
 */
const STORE = 'kv'

const cache = new Map<string, string>()
let queue: Promise<unknown> = Promise.resolve()
let loaded = false

/** 启动时调用：把库里的键值一次性读进内存 */
export const preloadKv = async () => {
  try {
    const db = await getDatabase()
    const keys = (await db.getAllKeys(STORE)) as string[]
    for (const key of keys) {
      const value = (await db.get(STORE, key)) as unknown
      if (typeof value === 'string') {
        cache.set(String(key), value)
      }
    }
  } catch {
    // 数据库打不开就退回空缓存（首次启动或存储异常）
  }
  loaded = true
}

export const kvLoaded = () => loaded

/** 同步读：启动时已载入内存 */
export const kvRead = (key: string): string | null => cache.get(key) ?? null

/** 写：先更新内存再排队落库，调用方无需 await */
export const kvWrite = (key: string, value: string | null) => {
  if (value === null) {
    cache.delete(key)
  } else {
    cache.set(key, value)
  }
  queue = queue
    .then(async () => {
      const db = await getDatabase()
      if (value === null) {
        await db.delete(STORE, key)
      } else {
        await db.put(STORE, value, key)
      }
    })
    .catch(() => {
      // 落库失败时保留内存值，下次写入会重试
    })
  return queue
}

/** 等待所有挂起写入落盘（诊断导出、卸载前用） */
export const flushKv = () => queue

/**
 * 首次启动迁移：把 localStorage 里的旧数据搬进数据库。
 * 只搬数据库里还没有的键，搬完清掉 localStorage，避免两份数据打架。
 */
export const migrateFromLocalStorage = async () => {
  try {
    const keys = Object.keys(window.localStorage)
    if (!keys.length) {
      return
    }
    for (const key of keys) {
      if (cache.has(key)) {
        continue
      }
      const value = window.localStorage.getItem(key)
      if (value !== null) {
        kvWrite(key, value)
        cache.set(key, value)
      }
    }
    await flushKv()
    for (const key of keys) {
      window.localStorage.removeItem(key)
    }
  } catch {
    // localStorage 不可用时跳过迁移
  }
}
