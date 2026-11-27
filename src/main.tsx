import { createRoot } from 'react-dom/client'
import { App } from './app/App.js'
import { android } from './app/android.js'
import { setupTheme } from './app/theme.js'
import {
  diagnosticsText,
  installDiagnostics,
  logDiagnostic,
  reloadDiagnostics,
  saveDiagnosticsFile,
} from './services/diagnostics.js'
import { ensureKatex } from './services/markdown/katex.js'
import { hydrateSettings } from './services/settings.js'
import { migrateFromLocalStorage, preloadKv } from './services/storage/kv.js'
import { copyText } from './utils/clipboard.js'
import './app/theme.css'
import './app/global.css'
import './app/android.css'

/**
 * 出错时直接把原文显示在屏幕上：WebView 里看不到控制台，
 * 一旦渲染抛异常整棵树会卸载、页面变成一片白，连返回都点不了。
 * 这层是纯 DOM，即使 React 已经崩掉也能弹出来。
 */
const showError = (title: string, detail: string) => {
  if (document.getElementById('ds-error-overlay')) {
    return
  }
  const host = document.createElement('div')
  host.id = 'ds-error-overlay'
  host.setAttribute('role', 'alert')
  host.style.cssText = [
    'position:fixed',
    'inset:0',
    'z-index:2147483647',
    'overflow:auto',
    'background:#fff',
    'color:#111',
    'padding:calc(var(--android-status-inset, 0px) + 16px) 16px 24px',
    'font:12px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace',
    'white-space:pre-wrap',
    'word-break:break-word',
  ].join(';')

  const head = document.createElement('div')
  head.textContent = title
  head.style.cssText = 'font-weight:600;font-size:14px;margin-bottom:8px'

  const body = document.createElement('div')
  body.textContent = detail

  const copy = document.createElement('button')
  copy.type = 'button'
  copy.textContent = '复制日志'
  copy.style.cssText =
    'margin-top:16px;margin-right:10px;padding:10px 16px;border:0;border-radius:10px;background:#e8e8e8;color:#111;font-size:14px'
  copy.addEventListener('click', () => {
    void copyText(`${detail}\n\n${diagnosticsText()}`)
  })

  const close = document.createElement('button')
  close.type = 'button'
  close.textContent = '关闭'
  close.style.cssText =
    'margin-top:16px;padding:10px 16px;border:0;border-radius:10px;background:#4d6bfe;color:#fff;font-size:14px'
  close.addEventListener('click', () => host.remove())

  // 出错时自动落盘一份，便于事后排查
  saveDiagnosticsFile()

  host.append(head, body, copy, close)
  document.body.append(host)
}

const describe = (value: unknown): string => {
  if (value instanceof Error) {
    return value.stack || value.message
  }
  if (typeof value === 'string') {
    return value
  }
  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}

installDiagnostics()
// 每次启动落一份日志到下载目录，省得排查时还得让用户手动点
window.setTimeout(() => saveDiagnosticsFile(), 1200)

window.addEventListener('error', (event) => {
  const detail = describe(event.error ?? event.message)
  logDiagnostic('error', '全局错误', detail)
  showError('页面脚本出错', detail)
})
window.addEventListener('unhandledrejection', (event) => {
  const detail = describe(event.reason)
  logDiagnostic('error', '未处理的异步异常', detail)
  showError('未处理的异步异常', detail)
})

ensureKatex()
if (android) {
  document.documentElement.dataset.android = ''
  document.documentElement.style.setProperty('--android-status-inset', `${android.statusInset()}px`)
}
setupTheme()

/**
 * 先把应用数据库里的键值读进内存，再把旧版 localStorage 的数据迁过来，
 * 最后让设置 store 用真实值替换掉启动时的默认值——这样首帧显示的就是用户数据。
 */
const boot = async () => {
  await preloadKv()
  await migrateFromLocalStorage()
  // 历史日志要等数据库载入后才能读到，否则落盘文件里只剩启动那一秒
  reloadDiagnostics()
  hydrateSettings()
  createRoot(document.getElementById('root') as HTMLElement).render(<App />)
}

void boot()
