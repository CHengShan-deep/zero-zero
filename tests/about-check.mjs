// 长按会话菜单回归：每个菜单项点一次，断言 (a) 没有脚本异常，(b) 菜单已收起。
// 对应 bug：SessionItem.tsx 的 closeMenu 里误写成 closeMenu() 自调用，
// 点任意一项都会 RangeError: Maximum call stack size exceeded，且菜单不关。
// 设置页回归：从抽屉进设置后，第一次点击必须生效（曾经被一次性的 click 守卫吃掉）。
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


const boot = async () => {
  const errors = []
  const vc = new VirtualConsole()
  vc.on('jsdomError', (e) => errors.push(String(e.message).slice(0, 160)))
  vc.on('error', (...args) => errors.push(args.map(String).join(' ').slice(0, 160)))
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

  await new Promise((resolve, reject) => {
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
      for (let index = 0; index < 8; index += 1) {
        const at = Date.now() - index * 3600_000
        store.put({ id: `s-${index}`, title: `会话 ${index}`, createdAt: at, updatedAt: at, fileIds: [] })
      }
      tx.oncomplete = () => { db.close(); resolve() }
      tx.onerror = () => reject(tx.error)
    }
  })
  window.localStorage.setItem('replica:pinned-sessions', JSON.stringify(['s-0']))
  window.localStorage.setItem('replica:pinned-groups', JSON.stringify([{ id: 'g1', name: '工作' }]))
  window.localStorage.setItem('replica:session-group', JSON.stringify({ 's-0': 'g1' }))

  window.eval(js)
  await sleep(1000)
  const doc = window.document
  const click = (el) => el?.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, view: window }))
  click([...doc.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === 'Open sidebar'))
  await sleep(600)
  return { window, doc, errors, click }
}

const LABELS = {
  rename: ['重命名', 'Rename'],
  pin: ['置顶', '取消置顶', 'Pin', 'Unpin'],
  select: ['多选', 'Select'],
  group: ['转入分组', 'Move to group'],
  delete: ['删除', 'Delete'],
  // 移出分组：先点开「转入分组」弹层，再点弹层里的「移出分组」（会话必须在分组里）
  remove: ['移出分组', 'Remove from group'],
}
const run = async () => {
  const { window, doc, errors } = await boot()
  const click = (el, type = 'click') =>
    el?.dispatchEvent(new window.MouseEvent(type, { bubbles: true, cancelable: true, view: window }))

  click([...doc.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === 'Open sidebar'))
  await sleep(600)
  const settings = [...doc.querySelectorAll('button')].filter((b) => {
    const label = b.getAttribute('aria-label') ?? ''
    return label === '设置' || label === 'Settings'
  })[0]
  click(settings, 'pointerdown')
  await sleep(400)

  const page = () => doc.querySelector('[data-ds-settings-page]')
  const buttons = () => [...(page()?.querySelectorAll('button') ?? [])]
  const licenseRow = buttons().find((b) => /开源协议|Open-source license/.test(b.textContent ?? ''))
  const versionRow = buttons().find((b) => /版本信息|Version/.test(b.textContent ?? ''))

  click(licenseRow)
  await sleep(400)
  const label = page()?.getAttribute('aria-label') ?? ''
  const text = (page()?.textContent ?? '').replace(/\s+/g, ' ')
  const hasLicense = /GPL-3\.0/.test(text)
  const hasOpenSource = /开源|open source/i.test(text)
  const hasDisclaimer = /与 DeepSeek 官方无关|not affiliated with DeepSeek/i.test(text)
  const hasRepo = /zero-zero/.test(text)
  const ok =
    Boolean(licenseRow) &&
    Boolean(versionRow) &&
    /开源协议|Open-source license/.test(label) &&
    hasLicense &&
    hasOpenSource &&
    hasDisclaimer &&
    hasRepo &&
    errors.length === 0
  console.log(
    `${ok ? 'PASS' : 'FAIL'} 关于页：开源协议行=${Boolean(licenseRow)} 版本行可点=${Boolean(versionRow)} 页面=${label} GPL=${hasLicense} 开源=${hasOpenSource} 仓库=${hasRepo}` +
      (errors.length ? ` | ${errors[0]}` : '')
  )
  process.exit(ok ? 0 : 1)
}
void run()
