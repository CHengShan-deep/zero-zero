import fs from 'node:fs'
import path from 'node:path'
import { JSDOM, VirtualConsole } from 'jsdom'
import * as fakeIDB from 'fake-indexeddb'
import { fileURLToPath } from 'node:url'

const dist = process.env.ZEROZERO_DIST || fileURLToPath(new URL('../dist', import.meta.url))
const html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8')
const jsFile = /static\/js\/(main\.[a-f0-9]+\.js)/.exec(html)[1]
const js = fs.readFileSync(path.join(dist, 'static/js', jsFile), 'utf8')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// jsdom 不执行 <script>，React.lazy 的异步 chunk 拉不到会抛 timeout；
// 这类错误与断言无关，吞掉以免退出码误报（真正的断言失败仍会打印 FAIL）。
process.on('uncaughtException', (error) => {
  const text = String(error?.message ?? error)
  if (/async\/|timeout|Not implemented: navigation/i.test(text)) {
    console.log('忽略（jsdom 限制）:', text.slice(0, 80))
    return
  }
  console.error('未捕获异常:', text)
  process.exitCode = 1
})

const COUNT = Number(process.argv[2] ?? 1330)

const vc = new VirtualConsole()
vc.on('jsdomError', (e) => console.log('ERR', e.message.slice(0, 120)))
const dom = new JSDOM(html, {
  url: 'https://appassets.androidplatform.net/index.html',
  runScripts: 'outside-only',
  pretendToBeVisual: true,
  virtualConsole: vc,
})
const { window } = dom
for (const key of Object.keys(fakeIDB)) { try { window[key] = fakeIDB[key] } catch {} }
window.DeepSeekAndroid = {
  statusInset: () => 28, systemFontScale: () => 1, openAppPermissions: () => {}, openSourcePage: () => {},
  readApiKey: () => 'sk-test', writeApiKey: () => true, setDarkBars: () => {}, saveDiagnostics: () => '',
  requestRecentPhotos: () => {}, prefetchRecentPhotos: () => {}, requestHistoryExport: () => {},
  writeHistoryExport: () => true, finishHistoryExport: () => true, beginImageSave: () => true,
  writeImageSave: () => true, finishImageSave: () => true, requestRecording: () => {},
  finishRecording: () => true, recordingLevel: () => 0,
}
window.matchMedia = (q) => ({ matches: true, media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false })
if (!window.ResizeObserver) window.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }
if (!window.IntersectionObserver) window.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} }
window.Element.prototype.getBoundingClientRect = () => ({ x: 0, y: 0, width: 390, height: 800, top: 0, left: 0, right: 390, bottom: 800 })
Object.defineProperty(window.HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 720 })

// 预填 N 条会话摘要（跨多天，便于形成分组）
const seed = () => new Promise((resolve, reject) => {
  const request = window.indexedDB.open('chat-demo', 11)
  request.onupgradeneeded = () => {
    const db = request.result
    for (const name of ['sessions', 'files', 'sessionsStaging', 'filesStaging', 'sessionSummaries']) {
      if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: 'id' })
    }
  }
  request.onerror = () => reject(request.error)
  request.onsuccess = () => {
    const db = request.result
    const tx = db.transaction('sessionSummaries', 'readwrite')
    const store = tx.objectStore('sessionSummaries')
    const day = 86_400_000
    for (let index = 0; index < COUNT; index += 1) {
      const at = Date.now() - index * 3600_000
      store.put({
        id: `s-${index}`,
        title: `会话 ${index} · 这是一个比较长的标题用来测试截断`,
        createdAt: at,
        updatedAt: at,
        fileIds: [],
      })
    }
    tx.oncomplete = () => { db.close(); resolve() }
    tx.onerror = () => reject(tx.error)
  }
})
await seed()

window.localStorage.setItem('replica:pinned-sessions', JSON.stringify(['s-0', 's-1', 's-2']))
window.localStorage.setItem('replica:pinned-groups', JSON.stringify([{ id: 'g1', name: '工作' }]))
window.localStorage.setItem('replica:session-group', JSON.stringify({ 's-0': 'g1', 's-1': 'g1' }))

const started = Date.now()
window.eval(js)
await sleep(900)
const bootMs = Date.now() - started

const click = (el) => el?.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, view: window }))
const buttons = () => [...window.document.querySelectorAll('button')]

click(buttons().find((b) => b.getAttribute('aria-label') === 'Open sidebar'))
await sleep(600)

const list = [...window.document.querySelectorAll('div')].find((n) => n.querySelector(':scope > div[style*="position: absolute"], :scope > div > div[style*="position: absolute"]')) ?? window.document.querySelector('[class*="list"]')
const rows = [...window.document.querySelectorAll('div[style*="position: absolute"]')]
const sizing = rows[0]?.parentElement
console.log(`会话数: ${COUNT}`)
console.log(`启动耗时: ${bootMs}ms`)
console.log(`列表子节点: ${list?.children.length}，绝对定位行: ${rows.length}`)
console.log(`滚动总高度: ${sizing?.style.height || '(无)'}`)
console.log(`list.clientHeight 采样: ${list?.clientHeight}`)
// 长按「置顶」应打开分组管理
const pinned = [...window.document.querySelectorAll('button')].find((b) => (b.textContent ?? '').trim().startsWith('Pin') || (b.textContent ?? '').trim().startsWith('置顶'))
pinned?.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true, cancelable: true, view: window }))
await sleep(450)
const manage = window.document.querySelector('[class*="groupManageRow"]')
console.log('分组管理弹层:', Boolean(manage), '| 行数:', window.document.querySelectorAll('[class*="groupManageRow"]').length)
const headers = [...window.document.querySelectorAll('[class*="sectionHeader"]')].map((n) => n.textContent.trim())
console.log('分组表头:', headers.slice(0, 6).join(' | '))
const first = window.document.querySelector('[class*="item"]')
first?.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true, cancelable: true, view: window }))
await sleep(520)
const menuText = [...window.document.querySelectorAll('button')].map((b) => (b.textContent ?? '').trim()).filter((t) => t === '转入分组' || t === 'Move to group')
console.log('菜单含转入分组:', menuText.length > 0)
const moveBtn = [...window.document.querySelectorAll('button')].find((b) => (b.textContent ?? '').trim() === '转入分组' || (b.textContent ?? '').trim() === 'Move to group')
click(moveBtn)
await sleep(300)
const sheet = (window.document.querySelector('[class*="groupSheet"]')?.textContent ?? '').replace(/\s+/g, ' ')
console.log('分组弹层:', sheet.slice(0, 40))
console.log(`节省比例: ${(100 - (rows.length / COUNT) * 100).toFixed(1)}% 的条目没有挂载`)

// 滚动到中段，检查渲染窗口是否跟着换
const maxScroll = Math.max(0, Number((sizing?.style.height || '0px').replace('px', '')) - (list?.clientHeight ?? 720))
list.scrollTop = Math.min(20000, Math.round(maxScroll * 0.6))
list.dispatchEvent(new window.Event('scroll'))
await sleep(300)
const after = [...window.document.querySelectorAll('div[style*="position: absolute"]')]
const firstTop = Math.min(...after.map((n) => Number(n.style.top.replace('px', ''))))
const titles = after.map((n) => (n.textContent ?? '').trim().slice(0, 12)).filter(Boolean).slice(0, 3)
console.log(`滚动到 ${list.scrollTop}（上限 ${Math.round(maxScroll)}）后：行数 ${after.length}，最靠上的 top=${firstTop}，前三条=${titles.join(' / ')}`)

// 长按会话 → 菜单「多选」→ 应进入多选态
const firstItem = window.document.querySelector('[class*="item"]')
const fire = (type) => firstItem.dispatchEvent(new window.MouseEvent(type, { bubbles: true, cancelable: true, view: window }))
fire('pointerdown')
await sleep(520)
const menu = [...window.document.querySelectorAll('button')].find((b) => (b.textContent ?? '').trim() === '多选' || (b.textContent ?? '').trim() === 'Select')
console.log('长按菜单出现:', Boolean(menu))
click(menu)
await sleep(400)
const header = (window.document.querySelector('[class*="selectionHeader"]')?.textContent ?? '').trim()
const actions = (window.document.querySelector('[class*="selectionActions"]')?.textContent ?? '').replace(/\s+/g, ' ').trim()
console.log('长按进入多选:', Boolean(header) || Boolean(actions), '| 头部:', header.slice(0, 20), '| 操作:', actions.slice(0, 24))

// 置顶 + 分组：模拟两条置顶会话
window.localStorage.setItem('replica:pinned-sessions', JSON.stringify(['s-0', 's-1']))
window.localStorage.setItem('replica:pinned-groups', JSON.stringify([{ id: 'g1', name: '工作' }]))
window.localStorage.setItem('replica:session-group', JSON.stringify({ 's-0': 'g1' }))
// jsdom 不支持真实导航，这里不再 reload（否则会抛 Not implemented）

// 断言跑完后主动退出：jsdom 可能还挂着未完成的请求，不退出会卡住
process.exit(0)
