import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { android, saveAndroidHistory } from '../../app/android.js'
import { openAndroidPage } from '../../app/openAndroidPage.js'
import { finishWithPreview, useBackPreview } from '../../app/backGesture.js'
import { useTranslate, type LinkedMessage } from '../../i18n/index.js'
import type { TtsVoice } from '../../services/api/speech.js'
import {
  BackupError,
  clearHistory,
  exportHistory,
  importHistory,
} from '../../services/chat/backup.js'
import { useChatStore } from '../../services/chat/store.js'
import {
  setApiKey,
  setFoldThinking,
  setFontSize,
  setLocale,
  setThemePreference,
  DEFAULT_MODEL,
  setAvatar,
  setModel,
  setNickname,
  setModelList,
  setTtsVoice,
  useSettings,
  type LocalePreference,
  type ThemePreference,
} from '../../services/settings.js'
import {
  clearDiagnostics,
  diagnosticsText,
  isDiagnosticsEnabled,
  logDiagnostic,
  readDiagnostics,
  saveDiagnosticsFile,
  setDiagnosticsEnabled,
} from '../../services/diagnostics.js'
import { fetchBalance, formatBalance, type BalanceResult } from '../../services/balance.js'
import { fetchModels } from '../../services/models.js'
import {
  DEFAULT_PROVIDERS,
  readActiveProviderId,
  readProviders,
  writeActiveProviderId,
  writeProviders,
  type Provider,
  type Protocol,
} from '../../services/providers.js'
import {
  DEFAULT_PRICES,
  formatMoney,
  isPeakHour,
  readPrices,
  writePrices,
  type PriceTable,
} from '../../services/pricing.js'
import { clearUsage, formatTokens, summarize, useUsage } from '../../services/usage.js'
import { copyText } from '../../utils/clipboard.js'
import { AndroidSound } from '../base/AndroidIcons.js'
import {
  IconChevronRightOutline14,
  IconCloseOutline16,
  IconDataOutline16,
  IconGlobeLanguageOutline14,
  IconLightOutline16,
  IconLinkOutline16,
} from '../base/icons.js'
import { showToast } from '../base/toastState.js'
import { ApiKeyConfirm, ApiKeyField, useApiKeyEditor } from './ApiKeyField.js'
import { closeSettings, setSettingsBackHandler, useSettingsDialog } from './settingsDialogState.js'
import styles from './AndroidSettings.module.css'

const appVersion = document.querySelector<HTMLMetaElement>(
  'meta[name="application-version"]'
)?.content
const policiesUrl = 'https://cdn.deepseek.com/policies'
const chinesePoliciesUrl = `${policiesUrl}/zh-CN`
const faqUrl = 'https://static.deepseek.com/faq/index.html'
/** 开源仓库（只分发 APK） */
const repoUrl = 'https://github.com/CHengShan-deep/zero-zero'

type Page =
  | 'root'
  | 'account'
  | 'data'
  | 'export'
  | 'font'
  | 'personalization'
  | 'agreements'
  | 'license'
  | 'usage'
  | 'diagnostics'
  | 'models'
  | 'pricing'
  | 'providers'
  | 'avatarHistory'
type Popup = 'locale' | 'theme' | 'voice' | 'logout' | 'delete' | 'import' | 'usageClear'

const Profile = () => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
  >
    <circle cx="12" cy="8" r="4" />
    <path d="M4.5 21a7.5 6 0 0 1 15 0" />
  </svg>
)

const UsageGlyph = () => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
  >
    <path d="M4 20V10" />
    <path d="M10 20V4" />
    <path d="M16 20v-6" />
    <path d="M22 20H2" />
  </svg>
)

/** 漩涡棒棒糖：给「个性化」用，避免和「设置」的齿轮混淆 */
const LollipopGlyph = () => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.6"
    strokeLinecap="round"
  >
    <circle cx="9.2" cy="9.2" r="6.6" />
    <path d="M9.2 4.9a4.3 4.3 0 1 1-3.5 6.8" />
    <path d="M9.2 7.6a1.7 1.7 0 1 0 1.5 1" />
    <path d="m14.1 14.1 5.6 5.6" />
  </svg>
)

/** 神经网络节点：三层节点 + 连线，用来区分「模型」与「用量」 */
const ModelGlyph = () => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.6"
    strokeLinecap="round"
  >
    <circle cx="4.5" cy="12" r="2" />
    <circle cx="12" cy="5.5" r="2" />
    <circle cx="12" cy="18.5" r="2" />
    <circle cx="19.5" cy="12" r="2" />
    <path d="M6.3 11.1 10.2 6.7M6.3 12.9l3.9 4.4M13.8 6.7l3.9 4.4M13.8 17.3l3.9-4.4" />
  </svg>
)

const Info = ({ glyph = 'i' }: { glyph?: string }) => <span className={styles.info}>{glyph}</span>

const Group = ({
  label,
  children,
  spaced,
}: {
  label?: string
  children: ReactNode
  spaced?: boolean
}) => (
  <section className={styles.group} data-spaced={spaced ? '' : undefined}>
    {label ? <h2>{label}</h2> : null}
    <div className={styles.card}>{children}</div>
  </section>
)

const Row = ({
  label,
  icon,
  value,
  onClick,
  href,
  control,
  danger = false,
  disabled = false,
  arrow = Boolean(onClick || href),
}: {
  label: string
  icon?: ReactNode
  value?: string
  onClick?: () => void
  href?: string
  control?: ReactNode
  danger?: boolean
  disabled?: boolean
  arrow?: boolean
}) => {
  const contents = (
    <>
      {icon ? <span className={styles.icon}>{icon}</span> : null}
      <span className={styles.rowLabel}>{label}</span>
      {value ? <span className={styles.value}>{value}</span> : null}
      {control}
      {arrow ? (
        <span className={styles.arrow}>
          <IconChevronRightOutline14 />
        </span>
      ) : null}
    </>
  )
  if (href) {
    return (
      <a className={styles.row} href={href}>
        {contents}
      </a>
    )
  }
  if (onClick) {
    return (
      <button
        type="button"
        className={styles.row}
        data-danger={danger}
        disabled={disabled}
        onClick={onClick}
      >
        {contents}
      </button>
    )
  }
  return <div className={styles.row}>{contents}</div>
}

const Switch = ({
  label,
  checked,
  toggle,
}: {
  label: string
  checked: boolean
  toggle?: () => void
}) => (
  <button
    type="button"
    className={styles.switch}
    role="switch"
    aria-label={label}
    aria-checked={checked}
    disabled={!toggle}
    onClick={toggle}
  >
    <span />
  </button>
)

const Choice = <T extends string>({
  title,
  icon,
  value,
  fields,
  confirm,
  dismiss,
}: {
  title: string
  icon?: ReactNode
  value: T
  fields: ReadonlyArray<{ id: T; label: string }>
  confirm: (value: T) => void
  dismiss: () => void
}) => {
  const t = useTranslate()
  const [next, setNext] = useState(value)
  return (
    <div
      className={styles.overlay}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          dismiss()
        }
      }}
    >
      <section className={styles.choice} role="dialog" aria-modal="true" aria-label={title}>
        <header>
          {icon}
          {title}
        </header>
        <div className={styles.options} role="radiogroup" aria-label={title}>
          {fields.map((field) => (
            <button
              key={field.id}
              type="button"
              role="radio"
              aria-checked={next === field.id}
              onClick={() => setNext(field.id)}
            >
              {field.label}
            </button>
          ))}
        </div>
        <button type="button" className={styles.confirm} onClick={() => confirm(next)}>
          {t('confirm')}
        </button>
      </section>
    </div>
  )
}

/** 正式包不包含诊断页；本地排查时用 SHOW_DIAGNOSTICS=1 构建 */
declare const __SHOW_DIAGNOSTICS__: boolean
const showDiagnostics = typeof __SHOW_DIAGNOSTICS__ === 'boolean' ? __SHOW_DIAGNOSTICS__ : false

export const AndroidSettings = () => {
  const open = useSettingsDialog((state) => state.open)
  const section = useSettingsDialog((state) => state.section)
  return open ? <Settings start={section === 'data' ? 'account' : 'root'} key={section} /> : null
}

const Settings = ({ start }: { start: Page }) => {
  const t = useTranslate()
  const { locale, localePreference, themePreference, fontSize, foldThinking, ttsVoice } =
    useSettings()
  const tr = (chinese: string, english: string) => (locale === 'zh-CN' ? chinese : english)
  // 页面栈：栈顶是当前页，猜返回时把下一层当作预览画在下面
  const [stack, setStack] = useState<Page[]>(() => [start])
  const page = stack[stack.length - 1]
  const [preview, setPreview] = useState<Page | null>(null)
  const surface = useRef<HTMLElement>(null)
  const [popup, setPopup] = useState<Popup | null>(null)
  const [tone, setTone] = useState(ttsVoice)
  const [busy, setBusy] = useState(false)
  const [file, setFile] = useState<File | null>(null)
  const [importStatus, setImportStatus] = useState<LinkedMessage | null>(null)
  const [archive, setArchive] = useState<Awaited<ReturnType<typeof exportHistory>> | null>(null)
  const importInput = useRef<HTMLInputElement>(null)
  const sessions = useChatStore((state) => state.sessions.length)
  const editor = useApiKeyEditor()
  const usageEntries = useUsage((state) => state.entries)
  const sessionSummaries = useChatStore((state) => state.sessions)
  const [logs, setLogs] = useState<ReturnType<typeof readDiagnostics>>([])
  const [logEnabled, setLogEnabled] = useState(isDiagnosticsEnabled)
  const [balance, setBalance] = useState<BalanceResult | null>(null)
  const [sessionQuery, setSessionQuery] = useState('')
  const [sessionPage, setSessionPage] = useState(1)
  const model = useSettings((state) => state.model)
  const modelList = useSettings((state) => state.modelList)
  const [fetching, setFetching] = useState(false)
  const [fetchError, setFetchError] = useState<string | null>(null)
  const [prices, setPrices] = useState<PriceTable>(readPrices)
  const [draft, setDraft] = useState({ model: '', input: '', cachedInput: '', output: '' })
  const nickname = useSettings((state) => state.nickname)
  const avatar = useSettings((state) => state.avatar)
  const avatarHistory = useSettings((state) => state.avatarHistory)
  const [avatarSheet, setAvatarSheet] = useState(false)
  const [viewing, setViewing] = useState<string | null>(null)
  const [editingNickname, setEditingNickname] = useState(false)
  const [nicknameDraft, setNicknameDraft] = useState('')
  const avatarInput = useRef<HTMLInputElement>(null)
  const [providers, setProviders] = useState<Provider[]>(readProviders)
  const [activeProviderId, setActiveProviderId] = useState<string>(readActiveProviderId)
  const activeProvider = providers.find((item) => item.id === activeProviderId) ?? providers[0]

  const updateProvider = (patch: Partial<Provider>) => {
    if (!activeProvider) {
      return
    }
    const next = providers.map((item) =>
      item.id === activeProvider.id ? { ...item, ...patch } : item
    )
    setProviders(next)
    writeProviders(next)
  }
  // 点空白处让输入框失焦（WebView 里点非焦点区域不一定自动收起键盘）
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null
      if (target?.closest('input, textarea, select')) {
        return
      }
      const active = document.activeElement
      if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) {
        active.blur()
      }
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    return () => document.removeEventListener('pointerdown', onPointerDown, true)
  }, [])

  useEffect(() => {
    if (page !== 'account') {
      return
    }
    const controller = new AbortController()
    void fetchBalance(useSettings.getState().apiKey ?? '', controller.signal)
      .then((result) => setBalance(result))
      .catch(() => setBalance({ kind: 'error', message: 'network' }))
    return () => controller.abort()
  }, [page])

  useEffect(() => {
    if (page !== 'diagnostics') {
      return
    }
    const read = () => setLogs(readDiagnostics())
    read()
    const timer = setInterval(read, 1000)
    return () => clearInterval(timer)
  }, [page])
  const summary = useMemo(() => summarize(usageEntries), [usageEntries])
  const untitledSession = tr('未命名会话', 'Untitled')
  const sessionRows = useMemo(() => {
    const titles = new Map(sessionSummaries.map((item) => [item.id, item.title]))
    const keyword = sessionQuery.trim().toLowerCase()
    return summary.sessions
      .map((item) => {
        const title = titles.get(item.sessionId) || untitledSession
        return { ...item, title }
      })
      .filter((item) => (!keyword ? true : item.title.toLowerCase().includes(keyword)))
  }, [sessionSummaries, sessionQuery, summary.sessions, untitledSession])

  const sessionPageRows = useMemo(() => {
    const perPage = 5
    const total = Math.max(1, Math.ceil(sessionRows.length / perPage))
    const page = Math.min(Math.max(1, sessionPage), total)
    return sessionRows.slice((page - 1) * perPage, page * perPage)
  }, [sessionPage, sessionRows])

  const chartMax = useMemo(
    () => Math.max(1, ...summary.days.map((day) => day.tokens)),
    [summary.days]
  )

  /** 头像压到 256px 的 JPEG，避免 localStorage 被大图撑爆 */
  const fileToAvatar = (file: File) =>
    new Promise<string>((resolve) => {
      const url = URL.createObjectURL(file)
      const image = new Image()
      image.onload = () => {
        const size = 256
        const canvas = document.createElement('canvas')
        canvas.width = size
        canvas.height = size
        const context = canvas.getContext('2d')
        if (!context) {
          URL.revokeObjectURL(url)
          resolve('')
          return
        }
        const scale = Math.max(size / image.width, size / image.height)
        const width = image.width * scale
        const height = image.height * scale
        context.drawImage(image, (size - width) / 2, (size - height) / 2, width, height)
        URL.revokeObjectURL(url)
        resolve(canvas.toDataURL('image/jpeg', 0.82))
      }
      image.onerror = () => {
        URL.revokeObjectURL(url)
        resolve('')
      }
      image.src = url
    })

  const commitNickname = () => {
    if (!editingNickname) {
      return
    }
    setEditingNickname(false)
    setNickname(nicknameDraft)
  }

  const push = (next: Page) => setStack((current) => [...current, next])
  const pop = () => setStack((current) => (current.length > 1 ? current.slice(0, -1) : current))

  const labels: Record<Page, string> = {
    root: t('settings'),
    account: tr('账号管理', 'Account management'),
    data: tr('数据管理', 'Data management'),
    export: t('exportAllLabel'),
    font: tr('字体大小', 'Text size'),
    personalization: tr('个性化', 'Personalization'),
    agreements: tr('服务协议', 'Service agreement'),
    license: tr('开源协议', 'Open-source license'),
    usage: tr('用量统计', 'Usage'),
    diagnostics: tr('诊断日志', 'Diagnostics'),
    models: tr('模型', 'Model'),
    pricing: tr('价目表', 'Price list'),
    providers: tr('自定义接入点', 'Providers'),
    avatarHistory: tr('历史头像', 'Avatar history'),
  }
  const language = tr('语言', 'Language')
  const appearance = tr('外观', 'Appearance')
  const voice = tr('朗读音色', 'Read-aloud voice')
  const autoFold = tr('思考内容自动折叠', 'Collapse thinking automatically')
  const follow = tr('跟随系统', 'Follow system')
  const logout = tr('退出登录', 'Sign out')
  const clear = tr('删除所有历史对话', 'Delete all conversations')
  const themes: { id: ThemePreference; label: string }[] = [
    { id: 'system', label: tr('系统', 'System') },
    { id: 'light', label: tr('浅色', 'Light') },
    { id: 'dark', label: tr('深色', 'Dark') },
  ]
  const languages: { id: LocalePreference; label: string }[] = [
    { id: 'system', label: tr('系统', 'System') },
    { id: 'zh-CN', label: '中文（简体中文）' },
    { id: 'en-US', label: 'English' },
  ]
  const tones: { id: TtsVoice; label: string; description: string }[] = [
    {
      id: 'stella',
      label: t('settingsTtsVoiceStella'),
      description: tr('清晰明亮', 'Clear and bright'),
    },
    {
      id: 'tide',
      label: t('settingsTtsVoiceTide'),
      description: tr('沉稳自然', 'Calm and natural'),
    },
  ]
  const currentTone = tones.find((item) => item.id === tone) ?? tones[0]
  const languageLabel = languages.find((item) => item.id === locale)?.label
  const themeLabel = themes.find((item) => item.id === themePreference)?.label
  const localizedPoliciesUrl = `${policiesUrl}/${locale}`

  const back = () => {
    if (busy) {
      return
    }
    if (editingNickname) {
      commitNickname()
      return
    }
    if (avatarSheet) {
      setAvatarSheet(false)
      return
    }
    if (popup) {
      setPopup(null)
      setFile(null)
    } else if (stack.length > 1) {
      pop()
    } else if (page !== 'root') {
      setStack(['root'])
    } else {
      closeSettings()
    }
  }

  // 预测性返回：系统手势（Android 14+）驱动预览；3 键导航时退化为左缘横拖，
  // 位置或速度任一超过阈值即返回（「或」逻辑）。
  // 返回预览：弹层打开时预览弹层，否则预览当前页（二级页会露出上一页）
  const overlayRef = useRef<HTMLDivElement>(null)
  const frontRef = useRef<HTMLDivElement>(null)
  const backRef = useRef<HTMLDivElement>(null)
  /** 预览层内容：手势中显示正在预览的上一页；平时也预挂一份（隐藏），避免手势第一帧才渲染 */
  const backPage = preview ?? (stack.length > 1 ? stack[stack.length - 2] : null)
  const progressRef = useRef(0)

  /** 只做 translateX：合成器动画，不引起重排/重绘，帧率才稳得住 */
  const painted = useRef(false)
  const paint = (progress: number) => {
    if (!painted.current) {
      painted.current = true
      logDiagnostic(
        'debug',
        'back: paint 开始',
        `front=${Boolean(frontRef.current)} back=${Boolean(backRef.current)} p=${progress.toFixed(2)}`
      )
    }
    progressRef.current = progress
    const front = frontRef.current
    const back = backRef.current
    if (progress > 0) {
      back?.removeAttribute('data-idle')
    }
    if (front) {
      front.style.transform = `translateX(${progress * 100}%)`
    }
    if (back) {
      back.style.transform = `translateX(${(progress - 1) * 25}%)`
    }
  }

  /** 退场：从当前位置继续向右滑到屏幕外，不淡出、不回弹 */
  const slideOut = (done: () => void) => {
    const front = frontRef.current
    const back = backRef.current
    const from = Math.max(progressRef.current, 0.02)
    const start = performance.now()
    const duration = 220
    const step = (now: number) => {
      const ratio = Math.min(1, (now - start) / duration)
      const eased = 1 - (1 - ratio) * (1 - ratio)
      const value = from + (1 - from) * eased
      if (front) {
        front.style.transform = `translateX(${value * 100}%)`
      }
      if (back) {
        back.style.transform = `translateX(${(value - 1) * 25}%)`
      }
      if (ratio < 1) {
        requestAnimationFrame(step)
      } else {
        done()
      }
    }
    requestAnimationFrame(step)
  }

  useBackPreview({
    // 延迟解析：首帧 ref 可能还没挂、也可能被 React 重新创建，
    // 用选择器兜底最稳（设置面板永远挂在 .page 上）
    resolve: () =>
      (popup || avatarSheet || viewing ? overlayRef.current : surface.current) ??
      (document.querySelector('[data-ds-settings-page]') as HTMLElement | null),
    onStart: () => {
      if (!popup && !avatarSheet && !viewing) {
        setPreview(stack.length > 1 ? stack[stack.length - 2] : null)
      }
      paint(0)
    },
    onEnd: () => {
      setPreview(null)
      // 等新页面已经挂上去，下一帧再复位，避免旧页弹回原位造成闪烁
      requestAnimationFrame(() => paint(0))
    },
    render: paint,
    exit: slideOut,
  })
  // 只注册处理器，不自己监听：返回事件统一由 App 调度（避免多消费者抢手势）
  const backHandlerRef = useRef(back)
  backHandlerRef.current = back
  useEffect(() => {
    setSettingsBackHandler(() => {
      if (finishWithPreview(() => backHandlerRef.current())) {
        return
      }
      backHandlerRef.current()
    })
    return () => setSettingsBackHandler(null)
  }, [])

  const runExportAction = async (action: () => Promise<void>) => {
    setBusy(true)
    try {
      await action()
    } catch (error) {
      showToast({
        key: 'historyExportFailed',
        params: { message: error instanceof Error ? error.message : String(error) },
        type: 'error',
      })
    } finally {
      setBusy(false)
    }
  }

  const confirmAction = async () => {
    if (busy) {
      return
    }
    if (popup === 'logout') {
      if (setApiKey(null)) {
        closeSettings()
      } else {
        showToast({ key: 'apiKeyStorageFailed' })
      }
      return
    }
    if (popup === 'usageClear') {
      clearUsage()
      setPopup(null)
      showToast({ key: 'usageCleared' })
      return
    }
    setBusy(true)
    try {
      if (popup === 'import' && file) {
        setPopup(null)
        setFile(null)
        setImportStatus({ key: 'historyImporting' })
        const count = await importHistory(file)
        setImportStatus({
          key: count === 1 ? 'historyImportedOne' : 'historyImported',
          params: { count },
        })
      } else if (popup === 'delete') {
        await clearHistory()
        showToast({ key: 'historyDeleted' })
        setPopup(null)
      }
    } catch (error) {
      if (popup === 'import') {
        setImportStatus({
          key: error instanceof BackupError ? error.key : 'historyImportFailed',
          type: 'error',
        })
      } else {
        showToast({ key: 'historyDeleteFailed', type: 'error' })
      }
    } finally {
      setBusy(false)
    }
  }

  /** 单页内容：标题栏 + 滚动区（字体页另有底部滑杆） */
  const renderPage = (current: Page) => (
    <>
      <header className={styles.header}>
        <button
          type="button"
          className={styles.back}
          aria-label={tr('返回', 'Back')}
          onClick={back}
        >
          <IconChevronRightOutline14 />
        </button>
        <h1>{labels[current]}</h1>
      </header>
      <div className={styles.scroll} key={current}>
        {current === 'root' ? (
          <>
            <Group label={tr('账户', 'Account')}>
              <Row
                label={labels.account}
                value={tr('用户', 'User')}
                icon={<Profile />}
                onClick={() => push('account')}
              />
              <Row
                label={labels.data}
                icon={<IconDataOutline16 />}
                onClick={() => push('data')}
              />
              <Row
                label={labels.providers}
                value={activeProvider?.name ?? ''}
                icon={<Profile />}
                onClick={() => push('providers')}
              />
              <Row
                label={labels.models}
                value={model}
                icon={<ModelGlyph />}
                onClick={() => push('models')}
              />
              <Row
                label={labels.usage}
                icon={<UsageGlyph />}
                onClick={() => push('usage')}
              />
            </Group>
            <Group label={tr('应用', 'App')}>
              <Row
                label={language}
                value={languageLabel}
                icon={<IconGlobeLanguageOutline14 />}
                onClick={() => setPopup('locale')}
              />
              <Row
                label={appearance}
                value={themeLabel}
                icon={<IconLightOutline16 />}
                onClick={() => setPopup('theme')}
              />
              <Row
                label={labels.font}
                icon={<span className={styles.fontIcon}>ᴀA</span>}
                onClick={() => push('font')}
              />
              <Row
                label={labels.personalization}
                icon={<LollipopGlyph />}
                onClick={() => push('personalization')}
              />
            </Group>
            <Group label={tr('语音', 'Voice')}>
              <Row
                label={voice}
                icon={<AndroidSound muted={false} />}
                arrow={false}
                onClick={() => {
                  setTone(ttsVoice)
                  setPopup('voice')
                }}
              />
            </Group>
            <Group label={tr('关于', 'About')}>
              {/* 点版本号直接去仓库：按下时 value 会变蓝（见 .row:active .value） */}
              <Row
                label={tr('版本信息', 'Version')}
                value={appVersion}
                icon={<Info />}
                onClick={() => openAndroidPage(repoUrl, { showBrowserAction: false })}
              />
              {showDiagnostics ? (
                <Row
                  label={labels.diagnostics}
                  icon={<Info glyph="!" />}
                  onClick={() => push('diagnostics')}
                />
              ) : null}
              <Row
                label={labels.agreements}
                icon={<IconLinkOutline16 />}
                onClick={() => push('agreements')}
              />
              <Row
                label={labels.license}
                icon={<IconLinkOutline16 />}
                onClick={() => push('license')}
              />
            </Group>
            <Group spaced>
              <Row
                label={tr('帮助与反馈', 'Help & Feedback')}
                icon={<Info glyph="?" />}
                onClick={() => openAndroidPage(faqUrl, { showBrowserAction: false })}
              />
            </Group>
            <Group spaced>
              <Row label={logout} danger arrow={false} onClick={() => setPopup('logout')} />
            </Group>
          </>
        ) : null}
        {current === 'account' ? (
          <>
            <div className={styles.profileRow}>
              <button
                type="button"
                className={styles.avatarButton}
                aria-label={tr('头像', 'Avatar')}
                onClick={() => setAvatarSheet(true)}
              >
                {avatar ? (
                  <img className={styles.avatarImage} src={avatar} alt="" />
                ) : (
                  <Profile />
                )}
              </button>
              <div className={styles.profileMain}>
                <span className={styles.profileLabel}>{tr('昵称', 'Nickname')}</span>
                {editingNickname ? (
                  <input
                    className={styles.nicknameInput}
                    value={nicknameDraft}
                    autoFocus
                    onChange={(event) => setNicknameDraft(event.target.value)}
                    onBlur={commitNickname}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                        commitNickname()
                      }
                    }}
                    aria-label={tr('昵称', 'Nickname')}
                  />
                ) : (
                  <button
                    type="button"
                    className={styles.nicknameButton}
                    onClick={() => {
                      setNicknameDraft(nickname)
                      setEditingNickname(true)
                    }}
                  >
                    {nickname}
                  </button>
                )}
              </div>
              <input
                ref={avatarInput}
                hidden
                type="file"
                accept="image/*"
                onChange={(event) => {
                  const file = event.target.files?.[0]
                  event.target.value = ''
                  if (!file) {
                    return
                  }
                  void fileToAvatar(file).then((data) => {
                    if (data) {
                      setAvatar(data)
                    }
                  })
                }}
              />
            </div>
          <Group label={tr('账户', 'Account')}>
            <Row
              label={tr('余额', 'Balance')}
              value={
                balance === null
                  ? tr('查询中…', 'Loading…')
                  : balance.kind === 'ok'
                    ? balance.infos.length
                      ? balance.infos.map(formatBalance).join(' / ')
                      : tr('无数据', 'No data')
                    : balance.kind === 'unsupported'
                      ? tr('当前接入点不提供', 'Not provided')
                      : tr('读取失败', 'Unavailable')
              }
              arrow={false}
            />
            <Row
              label="DeepSeek API Key"
              icon={<Profile />}
              value="••••••••"
              onClick={() => editor.setEditing(true)}
            />
            {editor.editing ? (
              <div className={styles.credentials}>
                <ApiKeyField editor={editor} />
                <ApiKeyConfirm editor={editor} />
              </div>
            ) : null}
            <Row
              label={tr('开放平台', 'Open platform')}
              href="https://platform.deepseek.com/api_keys"
            />
            <Row
              label={tr('开放平台帮助', 'API help')}
              href="https://api-docs.deepseek.com/zh-cn/"
            />
          </Group>
          </>
        ) : null}

        {current === 'avatarHistory' ? (
          avatarHistory.length === 0 ? (
            <p className={styles.caption}>{tr('还没有换过头像', 'No previous avatars yet')}</p>
          ) : (
            <div className={styles.avatarGrid}>
              {avatarHistory.map((item, index) => (
                <button
                  key={`${item.slice(-16)}-${index}`}
                  type="button"
                  className={styles.avatarGridItem}
                  onClick={() => {
                    setAvatar(item)
                    setViewing(null)
                  }}
                >
                  <img src={item} alt="" />
                </button>
              ))}
            </div>
          )
        ) : null}
        {current === 'data' ? (
          <>
            <p className={styles.caption}>
              {tr(
                '历史对话保存在此设备。API 数据处理适用 ',
                'Chat history is stored on this device. API usage is subject to the '
              )}
              <a href={`${chinesePoliciesUrl}/deepseek-open-platform-privacy-policy.html`}>
                {tr('DeepSeek 开放平台隐私政策', 'DeepSeek Open Platform Privacy Policy')}
              </a>
              {tr('。', '.')}
            </p>
            <Group>
              <Row label={labels.export} disabled={busy} onClick={() => push('export')} />
            </Group>
            <Group>
              <Row
                label={clear}
                danger
                arrow={false}
                disabled={busy}
                onClick={() => setPopup('delete')}
              />
            </Group>
            <Group>
              <Row
                label={t('historyImport')}
                arrow={false}
                disabled={busy}
                onClick={() => importInput.current?.click()}
              />
              <input
                ref={importInput}
                hidden
                type="file"
                accept=".zip,application/zip"
                onChange={(event) => {
                  const selected = event.target.files?.[0]
                  event.target.value = ''
                  if (selected) {
                    setFile(selected)
                    setPopup('import')
                  }
                }}
              />
            </Group>
            {importStatus ? (
              <p
                className={styles.caption}
                role={importStatus.type === 'error' ? 'alert' : 'status'}
              >
                {t(importStatus.key, importStatus.params)}
              </p>
            ) : null}
          </>
        ) : null}
        {current === 'export' ? (
          <>
            <Group>
              <Row
                label={archive ? tr('重新导出', 'Export again') : tr('导出', 'Export')}
                arrow={false}
                disabled={busy || !sessions}
                onClick={() =>
                  void runExportAction(async () => {
                    setArchive(await exportHistory())
                  })
                }
              />
            </Group>
            {archive ? (
              <Group>
                <Row
                  label={tr('保存到设备', 'Save to device')}
                  arrow={false}
                  disabled={busy}
                  onClick={() =>
                    void runExportAction(() => saveAndroidHistory(archive.name, archive.blob))
                  }
                />
              </Group>
            ) : null}
            <p className={styles.caption} role="status">
              {busy
                ? tr('正在处理归档…', 'Working on the archive…')
                : (archive?.name ?? t(sessions ? 'historyExportDescription' : 'androidNoChats'))}
            </p>
          </>
        ) : null}
        {current === 'font' ? (
          <div
            className={styles.preview}
            style={{
              fontSize: `${16 * (fontSize === null ? (android?.systemFontScale() ?? 1) : 1 + (fontSize - 3) * 0.09)}px`,
            }}
          >
            <span>{tr('预览文字大小', 'Preview text size')}</span>
            <p>
              {tr('你可以拖动滑块来调整字体大小。', 'Drag the slider to adjust the text size.')}
            </p>
            <p>
              {tr(
                '如果在使用过程中存在问题或建议，可反馈给 DeepSeek 团队。',
                'You can share questions or suggestions with DeepSeek.'
              )}
            </p>
          </div>
        ) : null}
        {current === 'personalization' ? (
          <>
            <Group>
              <Row
                label={autoFold}
                control={
                  <Switch
                    label={autoFold}
                    checked={foldThinking}
                    toggle={() => setFoldThinking(!foldThinking)}
                  />
                }
              />
            </Group>
            <p className={styles.caption}>
              {tr(
                '开启后，思考结束后将自动折叠思考内容',
                'Collapse thinking once an answer is ready.'
              )}
            </p>
          </>
        ) : null}
        {current === 'agreements' ? (
          <Group>
            <Row
              label={tr('用户协议', 'Terms of Use')}
              onClick={() => openAndroidPage(`${localizedPoliciesUrl}/deepseek-terms-of-use.html`)}
            />
            <Row
              label={tr('隐私政策', 'Privacy Policy')}
              onClick={() =>
                openAndroidPage(`${localizedPoliciesUrl}/deepseek-privacy-policy.html`)
              }
            />
            <Row
              label={tr('第三方信息共享清单', 'SDK Sharing List')}
              onClick={() =>
                openAndroidPage(`${chinesePoliciesUrl}/third-party-info-sharing-list.html`)
              }
            />
            <Row
              label={tr('个人信息收集清单', 'Collected Personal Information')}
              onClick={() =>
                openAndroidPage(`${chinesePoliciesUrl}/collected-personal-information.html`)
              }
            />
            <Row
              label={tr('应用权限', 'App Permissions')}
              onClick={() => android?.openAppPermissions()}
            />
          </Group>
        ) : null}
        {current === 'license' ? (
          <>
            <Group>
              <Row
                label={tr('授权协议', 'License')}
                value="GPL-3.0-or-later"
                arrow={false}
                onClick={() => openAndroidPage(`${repoUrl}/blob/main/LICENSING.md`, { showBrowserAction: false })}
              />
              <Row
                label={tr('源码仓库', 'Source repository')}
                value="zero-zero"
                onClick={() => openAndroidPage(repoUrl, { showBrowserAction: false })}
              />
            </Group>
            <p className={styles.caption}>
              {tr(
                '本项目基于开源项目 deepseek-app-replica（GPL-3.0-or-later）构建，交互参考 DeepSeek 官方 chat-demo（MIT）。',
                'Built on the open-source project deepseek-app-replica (GPL-3.0-or-later); interaction inspired by DeepSeek chat-demo (MIT).'
              )}
            </p>
            <p className={styles.caption}>
              {tr(
                '界面与衍生部分以 GPL-3.0-or-later 开源；原创核心模块版权归作者所有，当前随本仓库以 GPL 分发，作者保留另行许可的权利。详见仓库 LICENSING.md。仅供学习与研究使用，本项目与 DeepSeek 官方无关。',
                'UI and derivative parts are open source under GPL-3.0-or-later; original core modules remain copyright of their authors and are distributed under the GPL as part of this repository, with separate licensing reserved. See LICENSING.md. For study and research only. Not affiliated with DeepSeek.'
              )}
            </p>
          </>
        ) : null}
        {current === 'providers' ? (
          <>
            <Group label={tr('选择接入点', 'Active provider')}>
              {providers.map((item) => (
                <Row
                  key={item.id}
                  label={item.name}
                  value={item.id === activeProviderId ? tr('使用中', 'Active') : item.protocol}
                  arrow={false}
                  onClick={() => {
                    setActiveProviderId(item.id)
                    writeActiveProviderId(item.id)
                  }}
                />
              ))}
            </Group>
            {activeProvider ? (
              <>
                <Group label={tr('编辑当前接入点', 'Edit provider')}>
                  <div className={styles.priceRow}>
                    <span className={styles.priceName}>{tr('名称', 'Name')}</span>
                    <input
                      className={styles.priceNameInput}
                      value={activeProvider.name}
                      onChange={(event) => updateProvider({ name: event.target.value })}
                    />
                  </div>
                  <div className={styles.priceRow}>
                    <span className={styles.priceName}>Base URL</span>
                    <input
                      className={styles.priceNameInput}
                      value={activeProvider.baseUrl}
                      onChange={(event) => updateProvider({ baseUrl: event.target.value })}
                    />
                  </div>
                  <div className={styles.priceRow}>
                    <span className={styles.priceName}>{tr('协议', 'Protocol')}</span>
                    <select
                      className={styles.priceNameInput}
                      value={activeProvider.protocol}
                      onChange={(event) =>
                        updateProvider({ protocol: event.target.value as Protocol })
                      }
                    >
                      <option value="anthropic">anthropic</option>
                      <option value="openai">openai</option>
                    </select>
                  </div>
                  <div className={styles.priceRow}>
                    <span className={styles.priceName}>API Key</span>
                    <input
                      className={styles.priceNameInput}
                      type="password"
                      placeholder={tr('留空则用账户 Key', 'empty = account key')}
                      value={activeProvider.apiKey ?? ''}
                      onChange={(event) => updateProvider({ apiKey: event.target.value })}
                    />
                  </div>
                </Group>
                <Group label={tr('操作', 'Actions')}>
                  <Row
                    label={tr('拉取该接入点的模型', 'Fetch its models')}
                    arrow={false}
                    disabled={fetching}
                    onClick={() => {
                      setFetchError(null)
                      setFetching(true)
                      void fetchModels(activeProvider.apiKey?.trim() || useSettings.getState().apiKey || '')
                        .then((models) => setModelList(models.map((item) => item.id)))
                        .catch((error: unknown) =>
                          setFetchError(
                            tr(
                              `拉取失败：${error instanceof Error ? error.message : String(error)}`,
                              `Failed: ${error instanceof Error ? error.message : String(error)}`
                            )
                          )
                        )
                        .finally(() => setFetching(false))
                    }}
                  />
                  {activeProvider.builtin ? (
                    <Row
                      label={tr('恢复该接入点默认值', 'Reset to default')}
                      arrow={false}
                      onClick={() => {
                        const base = DEFAULT_PROVIDERS.find((item) => item.id === activeProvider.id)
                        if (!base) {
                          return
                        }
                        const next = providers.map((item) =>
                          item.id === base.id ? { ...base } : item
                        )
                        setProviders(next)
                        writeProviders(next)
                      }}
                    />
                  ) : (
                    <Row
                      label={tr('删除这个接入点', 'Delete provider')}
                      danger
                      arrow={false}
                      onClick={() => {
                        const next = providers.filter((item) => item.id !== activeProvider.id)
                        setProviders(next)
                        writeProviders(next)
                        const fallback = next[0]?.id ?? DEFAULT_PROVIDERS[0].id
                        setActiveProviderId(fallback)
                        writeActiveProviderId(fallback)
                      }}
                    />
                  )}
                </Group>
              </>
            ) : null}
            <Group spaced>
              <Row
                label={tr('新增提供商', 'Add provider')}
                arrow={false}
                onClick={() => {
                  const id = `custom-${Date.now().toString(36)}`
                  const next: Provider[] = [
                    ...providers,
                    {
                      id,
                      name: tr('新提供商', 'New provider'),
                      protocol: 'openai',
                      baseUrl: '',
                    },
                  ]
                  setProviders(next)
                  writeProviders(next)
                  setActiveProviderId(id)
                  writeActiveProviderId(id)
                }}
              />
            </Group>
            {fetchError ? (
              <p className={styles.caption} role="alert">
                {fetchError}
              </p>
            ) : null}
          </>
        ) : null}
        {current === 'models' ? (
          <>
            <Group label={tr('当前模型', 'Current model')}>
              <Row label={model} value={model === DEFAULT_MODEL ? tr('默认', 'Default') : ''} arrow={false} />
              <Row
                label={fetching ? tr('拉取中…', 'Fetching…') : tr('拉取模型', 'Fetch models')}
                arrow={false}
                disabled={fetching}
                onClick={() => {
                  setFetchError(null)
                  setFetching(true)
                  void fetchModels(useSettings.getState().apiKey ?? '')
                    .then((models) => {
                      setModelList(models.map((item) => item.id))
                      if (models.length === 0) {
                        setFetchError(tr('服务端没有返回模型', 'Server returned no models'))
                      }
                    })
                    .catch((error: unknown) => {
                      const status = (error as { status?: number }).status
                      setFetchError(
                        status === 401 || status === 403
                          ? tr('鉴权失败，请检查 API Key', 'Auth failed, check the API key')
                          : status === 404
                            ? tr('该端点没有 /models 接口', 'No /models endpoint')
                            : tr(
                                `拉取失败：${error instanceof Error ? error.message : String(error)}`,
                                `Failed: ${error instanceof Error ? error.message : String(error)}`
                              )
                      )
                    })
                    .finally(() => setFetching(false))
                }}
              />
              <Row label={tr('价目表', 'Price list')} onClick={() => push('pricing')} />
            </Group>
            {fetchError ? (
              <p className={styles.caption} role="alert">
                {fetchError}
              </p>
            ) : null}
            <Group label={tr('可选模型', 'Available')}>
              {modelList.length === 0 ? (
                <Row label={tr('先点「拉取模型」', 'Tap “Fetch models” first')} arrow={false} />
              ) : (
                modelList.map((item) => (
                  <Row
                    key={item}
                    label={item}
                    value={item === model ? tr('使用中', 'Active') : ''}
                    arrow={false}
                    onClick={() => setModel(item)}
                  />
                ))
              )}
            </Group>
            <p className={styles.caption}>
              {tr(
                '点“拉取模型”可获取该接入点支持的模型',
                'Tap “Fetch models” to load the models this provider supports'
              )}
            </p>
          </>
        ) : null}
        {current === 'pricing' ? (
          <>
            <p className={styles.caption}>
              {tr(
                '单位：元 / 百万 token，填写高峰价；空闲时段自动按半价。',
                'CNY per million tokens at peak rates; off-peak is half.'
              )}
            </p>
            <div className={styles.tableWrap}>
              <table className={styles.priceTable}>
                <thead>
                  <tr>
                    <th>{tr('模型', 'Model')}</th>
                    <th>in</th>
                    <th>hit</th>
                    <th>out</th>
                    <th aria-label={tr('操作', 'Actions')} />
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(prices).map(([name, price]) => (
                    <tr key={name}>
                      <td className={styles.priceModelCell}>{name}</td>
                      {(['input', 'cachedInput', 'output'] as const).map((field) => (
                        <td key={field}>
                          <input
                            className={styles.cellInput}
                            type="number"
                            inputMode="decimal"
                            step="0.01"
                            min="0"
                            aria-label={`${name} ${field}`}
                            value={price[field]}
                            onChange={(event) => {
                              const next: PriceTable = {
                                ...prices,
                                [name]: { ...price, [field]: Number(event.target.value) },
                              }
                              setPrices(next)
                              writePrices(next)
                            }}
                          />
                        </td>
                      ))}
                      <td>
                        <button
                          type="button"
                          className={styles.cellRemove}
                          aria-label={tr('删除', 'Remove')}
                          onClick={() => {
                            const next: PriceTable = Object.fromEntries(
                              Object.entries(prices).filter(([key]) => key !== name)
                            )
                            setPrices(next)
                            writePrices(next)
                          }}
                        >
                          ✕
                        </button>
                      </td>
                    </tr>
                  ))}
                  <tr>
                    <td>
                      <input
                        className={styles.cellInput}
                        placeholder={tr('新模型名', 'new model')}
                        value={draft.model}
                        onChange={(event) => setDraft({ ...draft, model: event.target.value })}
                      />
                    </td>
                    {(['input', 'cachedInput', 'output'] as const).map((field) => (
                      <td key={field}>
                        <input
                          className={styles.cellInput}
                          type="number"
                          inputMode="decimal"
                          step="0.01"
                          min="0"
                          placeholder={field === 'input' ? 'in' : field === 'cachedInput' ? 'hit' : 'out'}
                          value={draft[field]}
                          onChange={(event) => setDraft({ ...draft, [field]: event.target.value })}
                        />
                      </td>
                    ))}
                    <td>
                      <button
                        type="button"
                        className={styles.cellAdd}
                        aria-label={tr('添加', 'Add')}
                        onClick={() => {
                          const name = draft.model
                          if (!name) {
                            return
                          }
                          const next: PriceTable = {
                            ...prices,
                            [name]: {
                              input: Number(draft.input) || 0,
                              cachedInput: Number(draft.cachedInput) || 0,
                              output: Number(draft.output) || 0,
                            },
                          }
                          setPrices(next)
                          writePrices(next)
                          setDraft({ model: '', input: '', cachedInput: '', output: '' })
                        }}
                      >
                        +
                      </button>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <Group>
              <Row
                label={tr('恢复默认价目', 'Restore defaults')}
                arrow={false}
                onClick={() => {
                  setPrices(DEFAULT_PRICES)
                  writePrices(DEFAULT_PRICES)
                }}
              />
            </Group>
          </>
        ) : null}
        {current === 'diagnostics' ? (
          <>
            <Group>
              <Row
                label={tr('日志开关', 'Logging')}
                control={
                  <Switch
                    label={tr('日志开关', 'Logging')}
                    checked={logEnabled}
                    toggle={() => {
                      const next = !logEnabled
                      setLogEnabled(next)
                      setDiagnosticsEnabled(next)
                    }}
                  />
                }
              />
            </Group>
            <p className={styles.caption}>
              {tr('只保存在本机，最多 5MB', 'Stored on this device only, up to 5MB')}
            </p>
            <div className={styles.diagnostics}>
              <pre>{logs.length ? diagnosticsText() : tr('暂无日志', 'No logs yet')}</pre>
            </div>
            <Group>
              <Row
                label={tr('保存到下载目录', 'Save to Downloads')}
                arrow={false}
                onClick={() => {
                  const path = saveDiagnosticsFile()
                  showToast({ key: path ? 'diagnosticsSaved' : 'historyExportFailed', params: { message: path || '-' } })
                }}
              />
              <Row
                label={tr('复制全部', 'Copy all')}
                arrow={false}
                onClick={() => {
                  void copyText(diagnosticsText()).then((ok) => {
                    showToast({ key: ok ? 'diagnosticsCopied' : 'apiKeyStorageFailed' })
                  })
                }}
              />
              <Row
                label={tr('清空日志', 'Clear logs')}
                danger
                arrow={false}
                onClick={() => {
                  clearDiagnostics()
                  setLogs([])
                }}
              />
            </Group>
          </>
        ) : null}
        {current === 'usage' ? (
          <>
            <div className={styles.usageHero}>
              <span>{tr('共消耗', 'Total used')}</span>
              <strong>
                {formatTokens(summary.all.tokens)}
                <em className={styles.usageUnit}>{tr('Tokens', 'Tokens')}</em>
              </strong>
              <small>
                {tr(
                  `≈ ${formatMoney(summary.all.cost)} · ${summary.all.requests} 次请求`,
                  `≈ ${formatMoney(summary.all.cost)} · ${summary.all.requests} requests`
                )}
              </small>
            </div>
            <div className={styles.usageGrid}>
              <div className={styles.usageCell}>
                <small>{tr('今日', 'Today')}</small>
                <strong>{formatTokens(summary.today.tokens)}</strong>
              </div>
              <div className={styles.usageCell}>
                <small>{tr('近 7 天', 'Last 7 days')}</small>
                <strong>{formatTokens(summary.week.tokens)}</strong>
              </div>
              <div className={styles.usageCell}>
                <small>{tr('今日费用', 'Today')}</small>
                <strong>{formatMoney(summary.today.cost)}</strong>
              </div>
              <div className={styles.usageCell}>
                <small>{tr('近 7 天费用', 'Last 7 days')}</small>
                <strong>{formatMoney(summary.week.cost)}</strong>
              </div>
              <div className={styles.usageCell}>
                <small>{tr('输入 / 输出', 'Input / output')}</small>
                <strong>
                  {formatTokens(summary.all.input + summary.all.cached)} /{' '}
                  {formatTokens(summary.all.output)}
                </strong>
              </div>
              <div className={styles.usageCell}>
                <small>{tr('缓存命中率', 'Cache hit rate')}</small>
                <strong>{Math.round(summary.cacheRate * 100)}%</strong>
              </div>
            </div>
            <Group label={tr('近 7 天', 'Last 7 days')}>
              <div className={styles.chart} role="img" aria-label={tr('近 7 天用量', 'Last 7 days usage')}>
                {summary.days.map((day) => (
                  <div className={styles.chartColumn} key={day.key}>
                    <div className={styles.chartTrack}>
                      <div
                        className={styles.chartBar}
                        style={{ height: `${Math.max(3, (day.tokens / chartMax) * 100)}%` }}
                      />
                    </div>
                    <small>{day.key.slice(5).replace('-', '/')}</small>
                  </div>
                ))}
              </div>
            </Group>
            <Group label={tr('按模型', 'By model')}>
              {summary.models.length ? (
                summary.models.map((item) => (
                  <Row
                    key={item.model}
                    label={item.model}
                    value={
                      item.unpriced === item.requests
                        ? tr(
                            `${formatTokens(item.tokens)} · 未计价`,
                            `${formatTokens(item.tokens)} · unpriced`
                          )
                        : tr(
                            `${formatTokens(item.tokens)} · ${formatMoney(item.cost)}`,
                            `${formatTokens(item.tokens)} · ${formatMoney(item.cost)}`
                          )
                    }
                    arrow={false}
                  />
                ))
              ) : (
                <Row label={tr('暂无记录', 'No usage yet')} arrow={false} />
              )}
            </Group>
            <Group label={tr('按会话', 'By conversation')}>
              <div className={styles.sessionToolbar}>
                <input
                  className={styles.sessionSearch}
                  type="search"
                  placeholder={tr('搜索会话', 'Search conversations')}
                  value={sessionQuery}
                  onChange={(event) => {
                    setSessionQuery(event.target.value)
                    setSessionPage(1)
                  }}
                />
                <div className={styles.sessionPager}>
                  <button
                    type="button"
                    aria-label={tr('上一页', 'Previous')}
                    disabled={sessionPage <= 1}
                    onClick={() => setSessionPage((value) => Math.max(1, value - 1))}
                  >
                    ‹
                  </button>
                  <input
                    className={styles.pageInput}
                    type="number"
                    min="1"
                    max={Math.max(1, Math.ceil(sessionRows.length / 5))}
                    value={sessionPage}
                    onChange={(event) => setSessionPage(Math.max(1, Number(event.target.value) || 1))}
                    aria-label={tr('页码', 'Page')}
                  />
                  <span>/ {Math.max(1, Math.ceil(sessionRows.length / 5))}</span>
                  <button
                    type="button"
                    aria-label={tr('下一页', 'Next')}
                    disabled={sessionPage >= Math.ceil(sessionRows.length / 5)}
                    onClick={() =>
                      setSessionPage((value) =>
                        Math.min(Math.max(1, Math.ceil(sessionRows.length / 5)), value + 1)
                      )
                    }
                  >
                    ›
                  </button>
                </div>
              </div>
              {sessionRows.length === 0 ? (
                <Row label={tr('暂无记录', 'No usage yet')} arrow={false} />
              ) : (
                sessionPageRows.map((item) => (
                  <Row
                    key={item.sessionId}
                    label={item.title}
                    value={tr(
                      `${formatTokens(item.tokens)} · ${formatMoney(item.cost)}`,
                      `${formatTokens(item.tokens)} · ${formatMoney(item.cost)}`
                    )}
                    arrow={false}
                  />
                ))
              )}
            </Group>
            <p className={styles.caption}>
              {tr(
                `当前为${isPeakHour() ? '高峰' : '空闲'}时段计价`,
                `Priced at ${isPeakHour() ? 'peak' : 'off-peak'} rates`
              )}
              {summary.all.unpriced
                ? tr(
                    `　${summary.all.unpriced} 次请求无价目信息`,
                    ` ${summary.all.unpriced} requests have no price info`
                  )
                : ''}
            </p>
            <Group spaced>
              <Row
                label={tr('清空用量记录', 'Clear usage data')}
                danger
                arrow={false}
                onClick={() => setPopup('usageClear')}
              />
            </Group>
          </>
        ) : null}
      </div>
      {current === 'font' ? (
        <div className={styles.fontPanel}>
          <Row
            label={follow}
            control={
              <Switch
                label={follow}
                checked={fontSize === null}
                toggle={() => setFontSize(fontSize === null ? 3 : null)}
              />
            }
          />
          <div className={styles.fontLabels}>
            <small>A</small>
            <span>{tr('标准', 'Standard')}</span>
            <strong>A</strong>
          </div>
          <input
            type="range"
            aria-label={labels.font}
            min="0"
            max="6"
            step="1"
            value={fontSize ?? 3}
            disabled={fontSize === null}
            onChange={(event) => setFontSize(event.target.valueAsNumber)}
          />
        </div>
      ) : null}
    </>
  )

  return (
    <section
      className={styles.page}
      role="region"
      aria-label={labels[page]}
      ref={surface}
      data-ds-settings-page=""
    >
      {/*
        预览层提前挂好（返回上一页的那一页），别等手势开始才 React 渲染——
        实测这个渲染会占用一个 100~180ms 的长任务，正好卡在手势第一帧。
      */}
      {backPage ? (
        <div
          ref={backRef}
          className={styles.layer}
          data-pb="back"
          data-idle={preview ? undefined : ''}
          aria-hidden="true"
        >
          {renderPage(backPage)}
        </div>
      ) : (
        <div className={styles.layer} data-pb="empty" aria-hidden="true" />
      )}
      <div ref={frontRef} className={styles.layer} data-pb="front">
        {renderPage(page)}
      </div>
      {avatarSheet ? (
        <div className={styles.overlay} ref={overlayRef} data-sheet="" onClick={() => setAvatarSheet(false)}>
          <section
            className={styles.voiceSheet}
            role="dialog"
            aria-modal="true"
            aria-label={tr('头像', 'Avatar')}
            onClick={(event) => event.stopPropagation()}
          >
            <header>
              {tr('头像', 'Avatar')}
              <button type="button" aria-label={t('close')} onClick={() => setAvatarSheet(false)}>
                <IconCloseOutline16 />
              </button>
            </header>
            <div className={styles.avatarSheetBody}>
              <button
                type="button"
                className={styles.avatarSheetRow}
                onClick={() => {
                  avatarInput.current?.removeAttribute('capture')
                  avatarInput.current?.click()
                  setAvatarSheet(false)
                }}
              >
                {tr('从相册更换', 'Choose from gallery')}
              </button>
              <button
                type="button"
                className={styles.avatarSheetRow}
                onClick={() => {
                  avatarInput.current?.setAttribute('capture', 'environment')
                  avatarInput.current?.click()
                  setAvatarSheet(false)
                }}
              >
                {tr('拍照更换', 'Take a photo')}
              </button>
              <button
                type="button"
                className={styles.avatarSheetRow}
                disabled={!avatar}
                onClick={() => {
                  setAvatarSheet(false)
                  setViewing(avatar)
                }}
              >
                {tr('查看头像', 'View avatar')}
              </button>
              <button
                type="button"
                className={styles.avatarSheetRow}
                onClick={() => {
                  setAvatarSheet(false)
                  push('avatarHistory')
                }}
              >
                {tr('历史头像', 'Avatar history')}
              </button>
              {avatar ? (
                <button
                  type="button"
                  className={styles.avatarSheetRow}
                  data-danger=""
                  onClick={() => {
                    setAvatar('')
                    setAvatarSheet(false)
                  }}
                >
                  {tr('移除头像', 'Remove avatar')}
                </button>
              ) : null}
            </div>
          </section>
        </div>
      ) : null}
      {viewing ? (
        <div className={styles.overlay} ref={overlayRef} onClick={() => setViewing(null)}>
          <img className={styles.avatarPreview} src={viewing} alt="" />
        </div>
      ) : null}
      {popup === 'locale' ? (
        <Choice
          title={language}
          icon={<IconGlobeLanguageOutline14 />}
          value={localePreference}
          fields={languages}
          confirm={(value) => {
            setLocale(value)
            setPopup(null)
          }}
          dismiss={back}
        />
      ) : null}
      {popup === 'theme' ? (
        <Choice
          title={appearance}
          value={themePreference}
          fields={themes}
          confirm={(value) => {
            setThemePreference(value)
            setPopup(null)
          }}
          dismiss={back}
        />
      ) : null}
      {popup === 'voice' ? (
        <div className={styles.overlay} ref={overlayRef} data-sheet="">
          <section className={styles.voiceSheet} role="dialog" aria-modal="true" aria-label={voice}>
            <header>
              {voice}
              <button type="button" aria-label={t('close')} onClick={back}>
                <IconCloseOutline16 />
              </button>
            </header>
            <div
              className={styles.voiceBody}
              onTouchStart={(event) => {
                event.currentTarget.dataset.swipeX = String(event.touches[0].clientX)
              }}
              onTouchEnd={(event) => {
                const dx =
                  event.changedTouches[0].clientX - Number(event.currentTarget.dataset.swipeX)
                if (Math.abs(dx) > 32) {
                  setTone(dx > 0 ? 'stella' : 'tide')
                }
              }}
            >
              <div className={styles.voiceArt} data-tone={tone} aria-hidden="true" />
              <div>{currentTone.label}</div>
              <small>{currentTone.description}</small>
              <div className={styles.dots} role="radiogroup" aria-label={voice}>
                {tones.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="radio"
                    aria-label={item.label}
                    aria-checked={tone === item.id}
                    onClick={() => setTone(item.id)}
                  />
                ))}
              </div>
            </div>
            <button
              className={styles.primary}
              type="button"
              onClick={() => {
                setTtsVoice(tone)
                setPopup(null)
              }}
            >
              {t('confirm')}
            </button>
          </section>
        </div>
      ) : null}
      {popup === 'logout' ||
      popup === 'delete' ||
      popup === 'import' ||
      popup === 'usageClear' ? (
        <div className={styles.overlay} ref={overlayRef}>
          <section className={styles.choice} role="dialog" aria-modal="true">
            <header>
              {popup === 'logout'
                ? logout
                : popup === 'delete'
                  ? clear
                  : popup === 'usageClear'
                    ? tr('清空用量记录？', 'Clear usage data?')
                    : t('historyImportConfirmTitle')}
            </header>
            <p className={styles.message}>
              {popup === 'logout'
                ? tr('确认退出当前 API Key？', 'Sign out of this API Key?')
                : popup === 'delete'
                  ? t('deleteAllSessionsModalDescription')
                  : popup === 'usageClear'
                    ? tr(
                        '只删除本机的用量统计，不影响历史对话。',
                        'Only the usage numbers on this device are deleted.'
                      )
                    : t('historyImportConfirmDescription')}
            </p>
            <div className={styles.confirmActions}>
              <button className={styles.confirm} disabled={busy} onClick={back}>
                {t('cancel')}
              </button>
              <button
                className={styles.confirm}
                disabled={busy}
                data-danger={popup !== 'import' && popup !== 'usageClear'}
                onClick={() => void confirmAction()}
              >
                {t(popup === 'import' ? 'historyImportConfirm' : 'confirm')}
              </button>
            </div>
          </section>
        </div>
      ) : null}
    </section>
  )
}
