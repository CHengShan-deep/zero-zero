import { create } from 'zustand'
import { kvRead, kvWrite } from './storage/kv.js'
import { android } from '../app/android.js'
import type { TtsVoice } from './api/speech.js'
import { normalizeLocation, type UserLocation } from './location.js'

export type Locale = 'zh-CN' | 'en-US'
export type LocalePreference = Locale | 'system'

/** 主题偏好；默认跟随系统 */
export type ThemePreference = 'light' | 'dark' | 'system'

/** 本机设置，存在应用数据库（IndexedDB）里：API Key、语言、主题、位置、朗读音色、深度思考与智能搜索开关、侧边栏收起状态 */
type Settings = {
  apiKey: string | null
  locale: Locale
  localePreference: LocalePreference
  themePreference: ThemePreference
  location: UserLocation | null
  ttsVoice: TtsVoice
  autoRead: boolean
  thinking: boolean
  search: boolean
  siderCollapsed: boolean
  fontSize: number | null
  foldThinking: boolean
  pinnedSessions: string[]
  /** 当前使用的模型名 */
  model: string
  /** 「拉取模型」拿到的候选列表 */
  modelList: string[]
  /** 首屏点了「跳过」，暂时不填 API Key */
  skippedApiKey: boolean
  /** 昵称，默认「用户」 */
  nickname: string
  /** 头像（压缩后的 dataURL），空表示使用默认头像 */
  avatar: string
  /** 最近用过的头像，最新在前 */
  avatarHistory: string[]
  /** 置顶区里的子分组，按用户看到的顺序排列 */
  pinnedGroups: PinnedGroup[]
  /** 会话所属的置顶子分组；没有记录表示未分组 */
  sessionGroup: Record<string, string>
}

export type PinnedGroup = { id: string; name: string }

const KEYS = {
  apiKey: 'chat-demo:api-key',
  locale: 'chat-demo:locale',
  location: 'chat-demo:location',
  themePreference: 'chat-demo:theme-preference',
  ttsVoice: 'chat-demo:tts-voice',
  autoRead: 'replica:auto-read',
  thinking: 'chat-demo:thinking',
  search: 'chat-demo:search',
  siderCollapsed: 'chat-demo:sider-collapsed',
  fontSize: 'replica:font-size',
  foldThinking: 'replica:fold-thinking',
  pinnedSessions: 'replica:pinned-sessions',
  model: 'replica:model',
  modelList: 'replica:model-list',
  skippedApiKey: 'replica:skip-api-key',
  nickname: 'replica:nickname',
  avatar: 'replica:avatar',
  avatarHistory: 'replica:avatar-history',
  pinnedGroups: 'replica:pinned-groups',
  sessionGroup: 'replica:session-group',
} as const

const read = (key: string) => {
  try {
    return kvRead(key)
  } catch {
    return null
  }
}

const write = (key: string, value: string | null) => {
  try {
    if (value === null) {
      kvWrite(key, null)
    } else {
      kvWrite(key, value)
    }
  } catch {
    // 存储不可用时只在内存中生效
  }
}

/** 位置选择模式跟随浏览器语言，与应用内选择的界面语言无关。 */
export const isChineseBrowser = (): boolean =>
  (typeof navigator === 'undefined' ? 'zh' : navigator.language).toLowerCase().startsWith('zh')

const initialLocalePreference = (): LocalePreference => {
  const saved = read(KEYS.locale)
  if (saved === 'zh-CN' || saved === 'en-US') {
    return saved
  }
  return 'system'
}

const resolveLocale = (preference: LocalePreference): Locale =>
  preference === 'system' ? (isChineseBrowser() ? 'zh-CN' : 'en-US') : preference

const initialFontSize = () => {
  const saved = read(KEYS.fontSize)
  if (saved === 'system') {
    return null
  }
  return saved !== null && /^[0-6]$/.test(saved) ? Number(saved) : 3
}

const initialPinnedSessions = (): string[] => {
  try {
    const value: unknown = JSON.parse(read(KEYS.pinnedSessions) ?? '[]')
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : []
  } catch {
    return []
  }
}

/** 默认模型：DeepSeek V4.1 Flash（服务端模型名为 deepseek-flash） */
export const DEFAULT_MODEL = 'deepseek-flash'

export const DEFAULT_NICKNAME = '用户'

const initialNickname = (): string => read(KEYS.nickname)?.trim() || DEFAULT_NICKNAME

const initialAvatarHistory = (): string[] => {
  try {
    const value: unknown = JSON.parse(read(KEYS.avatarHistory) ?? '[]')
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
  } catch {
    return []
  }
}

const initialPinnedGroups = (): PinnedGroup[] => {
  try {
    const value: unknown = JSON.parse(read(KEYS.pinnedGroups) ?? '[]')
    if (!Array.isArray(value)) {
      return []
    }
    return value.flatMap((item) => {
      if (!item || typeof item !== 'object') {
        return []
      }
      const { id, name } = item as { id?: unknown; name?: unknown }
      return typeof id === 'string' && typeof name === 'string' ? [{ id, name }] : []
    })
  } catch {
    return []
  }
}

const initialSessionGroup = (): Record<string, string> => {
  try {
    const value: unknown = JSON.parse(read(KEYS.sessionGroup) ?? '{}')
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return {}
    }
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).filter(
        (entry): entry is [string, string] => typeof entry[1] === 'string'
      )
    )
  } catch {
    return {}
  }
}

const initialModel = (): string => read(KEYS.model)?.trim() || DEFAULT_MODEL

const initialModelList = (): string[] => {
  try {
    const value: unknown = JSON.parse(read(KEYS.modelList) ?? '[]')
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : []
  } catch {
    return []
  }
}

const initialLocation = (): UserLocation | null => {
  try {
    const location = normalizeLocation(JSON.parse(read(KEYS.location) ?? 'null'))
    if (!location) {
      return null
    }
    return isChineseBrowser()
      ? location.region === 'CN' && location.province
        ? location
        : null
      : { region: location.region }
  } catch {
    return null
  }
}

/** 未保存过时跟随系统 */
const initialThemePreference = (): ThemePreference => {
  const saved = read(KEYS.themePreference)
  return saved === 'light' || saved === 'dark' ? saved : 'system'
}

/** 未保存过时使用服务端默认音色 stella（海星） */
const initialTtsVoice = (): TtsVoice => (read(KEYS.ttsVoice) === 'tide' ? 'tide' : 'stella')

export const useSettings = create<Settings>(() => ({
  apiKey: android ? android.readApiKey() : read(KEYS.apiKey),
  locale: resolveLocale(initialLocalePreference()),
  localePreference: initialLocalePreference(),
  location: initialLocation(),
  themePreference: initialThemePreference(),
  ttsVoice: initialTtsVoice(),
  autoRead: read(KEYS.autoRead) === 'true',
  thinking: read(KEYS.thinking) === 'true',
  search: (read(KEYS.search) ?? (android ? 'true' : 'false')) === 'true',
  siderCollapsed: read(KEYS.siderCollapsed) === 'true',
  fontSize: initialFontSize(),
  foldThinking: read(KEYS.foldThinking) !== 'false',
  pinnedSessions: initialPinnedSessions(),
  model: initialModel(),
  modelList: initialModelList(),
  skippedApiKey: read(KEYS.skippedApiKey) === 'true',
  nickname: initialNickname(),
  avatar: read(KEYS.avatar) ?? '',
  avatarHistory: initialAvatarHistory(),
  pinnedGroups: initialPinnedGroups(),
  sessionGroup: initialSessionGroup(),
}))

export const setPinnedGroups = (groups: PinnedGroup[]) => {
  write(KEYS.pinnedGroups, JSON.stringify(groups))
  useSettings.setState({ pinnedGroups: groups })
}

/** 把会话移入某个置顶分组；groupId 为 null 表示移出分组 */
export const moveSessionToGroup = (sessionId: string, groupId: string | null) => {
  const current = useSettings.getState().sessionGroup
  const next: Record<string, string> = groupId
    ? { ...current, [sessionId]: groupId }
    : Object.fromEntries(Object.entries(current).filter(([key]) => key !== sessionId))
  write(KEYS.sessionGroup, JSON.stringify(next))
  useSettings.setState({ sessionGroup: next })
}

export const renamePinnedGroup = (id: string, name: string) => {
  const next = useSettings
    .getState()
    .pinnedGroups.map((group) => (group.id === id ? { ...group, name: name.trim() || group.name } : group))
  setPinnedGroups(next)
}

/** 删除分组：组内会话自动回到「置顶」直属（不解除置顶） */
export const deletePinnedGroup = (id: string) => {
  setPinnedGroups(useSettings.getState().pinnedGroups.filter((group) => group.id !== id))
  const current = useSettings.getState().sessionGroup
  const next = Object.fromEntries(Object.entries(current).filter(([, value]) => value !== id))
  write(KEYS.sessionGroup, JSON.stringify(next))
  useSettings.setState({ sessionGroup: next })
}

/** 一次性把若干会话移出分组（避免循环里多次 setState） */
export const clearSessionGroups = (ids: Iterable<string>) => {
  const drop = new Set(ids)
  const current = useSettings.getState().sessionGroup
  const next = Object.fromEntries(
    Object.entries(current).filter(([key]) => !drop.has(key))
  )
  write(KEYS.sessionGroup, JSON.stringify(next))
  useSettings.setState({ sessionGroup: next })
}

/** 新建置顶分组，返回新分组 */
export const createPinnedGroup = (name: string): PinnedGroup => {
  const group: PinnedGroup = { id: `g-${Date.now().toString(36)}`, name: name.trim() || '新分组' }
  setPinnedGroups([...useSettings.getState().pinnedGroups, group])
  return group
}

export const setNickname = (nickname: string) => {
  const next = nickname.trim() || DEFAULT_NICKNAME
  write(KEYS.nickname, next)
  useSettings.setState({ nickname: next })
}

/** 换头像：写入当前头像，并把新的记进历史（最多 12 张） */
export const setAvatar = (avatar: string) => {
  const current = useSettings.getState()
  const history = avatar
    ? [avatar, ...current.avatarHistory.filter((item) => item !== avatar)].slice(0, 12)
    : current.avatarHistory
  write(KEYS.avatar, avatar)
  write(KEYS.avatarHistory, JSON.stringify(history))
  useSettings.setState({ avatar, avatarHistory: history })
}

export const setSkippedApiKey = (skipped: boolean) => {
  write(KEYS.skippedApiKey, skipped ? 'true' : 'false')
  useSettings.setState({ skippedApiKey: skipped })
}

export const setModel = (model: string) => {
  const next = model.trim() || DEFAULT_MODEL
  write(KEYS.model, next)
  useSettings.setState({ model: next })
}

export const setModelList = (modelList: string[]) => {
  write(KEYS.modelList, JSON.stringify(modelList))
  useSettings.setState({ modelList })
}

export const setPinnedSessions = (pinnedSessions: string[]) => {
  write(KEYS.pinnedSessions, JSON.stringify(pinnedSessions))
  useSettings.setState({ pinnedSessions })
}
export const setLocale = (localePreference: LocalePreference) => {
  write(KEYS.locale, localePreference)
  useSettings.setState({ localePreference, locale: resolveLocale(localePreference) })
}

export const setFontSize = (fontSize: number | null) => {
  write(KEYS.fontSize, fontSize?.toString() ?? 'system')
  useSettings.setState({ fontSize })
}

export const setFoldThinking = (foldThinking: boolean) => {
  write(KEYS.foldThinking, String(foldThinking))
  useSettings.setState({ foldThinking })
}
export const setLocation = (value: UserLocation | null) => {
  const location = normalizeLocation(value)
  write(KEYS.location, location ? JSON.stringify(location) : null)
  useSettings.setState({ location })
}

export const setThemePreference = (themePreference: ThemePreference) => {
  write(KEYS.themePreference, themePreference)
  useSettings.setState({ themePreference })
}

export const setTtsVoice = (ttsVoice: TtsVoice) => {
  write(KEYS.ttsVoice, ttsVoice)
  useSettings.setState({ ttsVoice })
}

export const setAutoRead = (autoRead: boolean) => {
  write(KEYS.autoRead, String(autoRead))
  useSettings.setState({ autoRead })
}

export const setApiKey = (apiKey: string | null) => {
  if (android) {
    if (!android.writeApiKey(apiKey)) {
      return false
    }
  } else {
    write(KEYS.apiKey, apiKey)
  }
  useSettings.setState({ apiKey })
  return true
}

export const setThinking = (thinking: boolean) => {
  write(KEYS.thinking, String(thinking))
  useSettings.setState({ thinking })
}

export const setSearch = (search: boolean) => {
  write(KEYS.search, String(search))
  useSettings.setState({ search })
}

export const setSiderCollapsed = (siderCollapsed: boolean) => {
  write(KEYS.siderCollapsed, String(siderCollapsed))
  useSettings.setState({ siderCollapsed })
}

/**
 * 数据库里的值载入后再刷新一次 store。
 * 模块加载时先给默认值，preloadKv 之后用真实值覆盖，避免首帧闪一下默认值。
 */
export const hydrateSettings = () => {
  useSettings.setState({
    apiKey: android ? android.readApiKey() : read(KEYS.apiKey),
    // 注意：KEYS 里没有 localePreference 这个键（语言偏好存在 KEYS.locale），
    // 以前这里读的是 undefined，每次启动都会退回系统语言。
    locale: resolveLocale(initialLocalePreference()),
    localePreference: initialLocalePreference(),
    location: initialLocation(),
    themePreference: initialThemePreference(),
    ttsVoice: read(KEYS.ttsVoice) === 'tide' ? 'tide' : 'stella',
    autoRead: read(KEYS.autoRead) === 'true',
    thinking: read(KEYS.thinking) === 'true',
    search: read(KEYS.search) === 'true',
    siderCollapsed: read(KEYS.siderCollapsed) === 'true',
    fontSize: initialFontSize(),
    foldThinking: read(KEYS.foldThinking) !== 'false',
    pinnedSessions: initialPinnedSessions(),
    model: initialModel(),
    modelList: initialModelList(),
    skippedApiKey: read(KEYS.skippedApiKey) === 'true',
    nickname: initialNickname(),
    avatar: read(KEYS.avatar) ?? '',
    avatarHistory: initialAvatarHistory(),
    pinnedGroups: initialPinnedGroups(),
    sessionGroup: initialSessionGroup(),
  })
}
