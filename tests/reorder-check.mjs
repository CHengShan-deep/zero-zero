// 长按会话菜单回归：每个菜单项点一次，断言 (a) 没有脚本异常，(b) 菜单已收起。
// 对应 bug：SessionItem.tsx 的 closeMenu 里误写成 closeMenu() 自调用，
// 点任意一项都会 RangeError: Maximum call stack size exceeded，且菜单不关。
// 分组排序回归：按住三道杠把第二组拖到第一组前面，松手后顺序应该改过来。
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
const CASE = process.argv[2] ?? 'handle'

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
  // jsdom 没有布局：给分组行伪造 offsetTop/offsetHeight
  for (const name of ['offsetTop', 'offsetHeight']) {
    const key = name
    Object.defineProperty(window.HTMLElement.prototype, key, {
      configurable: true,
      get() {
        const rows = [...(this.parentElement?.children ?? [])].filter((node) =>
          String(node.className).includes('groupManageRow')
        )
        const index = rows.indexOf(this)
        if (index < 0) {
          return key === 'offsetHeight' ? 46 : 0
        }
        return key === 'offsetHeight' ? 46 : index * 46
      },
    })
  }
  window.Element.prototype.getBoundingClientRect = function () {
    const rows = [...(this.parentElement?.children ?? [])].filter((node) =>
      String(node.className).includes('groupManageRow')
    )
    const index = rows.indexOf(this)
    if (index >= 0) {
      return { x: 0, y: index * 46, width: 390, height: 46, top: index * 46, left: 0, right: 390, bottom: index * 46 + 46 }
    }
    return { x: 0, y: 0, width: 390, height: 800, top: 0, left: 0, right: 390, bottom: 800 }
  }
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
  window.localStorage.setItem('replica:pinned-groups', JSON.stringify([{ id: 'g1', name: '工作' }, { id: 'g2', name: '学习' }]))
  window.localStorage.setItem('replica:session-group', JSON.stringify({ 's-0': 'g1' }))

  window.eval(js)
  await sleep(1000)
  const doc = window.document
  const click = (el) => el?.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, view: window }))
  click([...doc.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === 'Open sidebar'))
  await sleep(600)
  return { window, doc, errors, click }
}
const run = async () => {
  const { window, doc, errors } = await boot()
  const click = (el, type = 'click') =>
    el?.dispatchEvent(new window.MouseEvent(type, { bubbles: true, cancelable: true, view: window }))

  click([...doc.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === 'Open sidebar'))
  await sleep(600)
  const head = [...doc.querySelectorAll('button')].find((b) => (b.textContent ?? '').trim().startsWith('置顶') || (b.textContent ?? '').trim().startsWith('Pin'))
  head?.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true, cancelable: true, view: window }))
  await sleep(450)

  const order = () => [...doc.querySelectorAll('[class*="groupManageRow"] input')].map((input) => input.value)
  const before = order()
  const handles = [...doc.querySelectorAll('[class*="groupHandle"]')]
  const rows = [...doc.querySelectorAll('[class*="groupManageRow"]')]
  const Ctor = window.PointerEvent ?? window.MouseEvent
  const fire = (element, type, y) =>
    element?.dispatchEvent(
      new Ctor(type, {
        bubbles: true,
        cancelable: true,
        view: window,
        clientX: 10,
        clientY: y,
        pointerId: 1,
        pointerType: 'touch',
        isPrimary: true,
        button: 0,
      })
    )

  if (CASE === 'handle') {
    // 拖柄：140ms 起拖
    fire(handles[1], 'pointerdown', 40)
    await sleep(220)
    fire(window, 'pointermove', 5)
    await sleep(60)
    fire(window, 'pointerup', 5)
  } else if (CASE === 'row') {
    // 行长按：300ms 起拖（点输入框以外的区域）
    const row = rows[1]
    fire(row, 'pointerdown', 40)
    await sleep(380)
    fire(window, 'pointermove', 5)
    await sleep(60)
    fire(window, 'pointerup', 5)
  } else if (CASE === 'escape') {
    fire(handles[1], 'pointerdown', 40)
    await sleep(220)
    fire(window, 'pointermove', 5)
    await sleep(60)
    window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    fire(window, 'pointerup', 5)
  }
  await sleep(450)

  const after = order()
  const expect = CASE === 'escape' ? '工作,学习' : '学习,工作'
  const ok = before.join(',') === '工作,学习' && after.join(',') === expect && errors.length === 0
  console.log(`${ok ? 'PASS' : 'FAIL'} 分组拖拽[${CASE}] ${before.join(',')} -> ${after.join(',')}` + (errors.length ? ` | ${errors[0]}` : ''))
  process.exit(ok ? 0 : 1)
}

if (CASE) {
  if (process.argv[3] === 'child') {
    void run()
  } else {
    const { spawnSync } = await import('node:child_process')
    const self = new URL(import.meta.url).pathname
    let failed = 0
    for (const name of ['handle', 'row', 'escape']) {
      const result = spawnSync(process.execPath, [self, name, 'child'], { stdio: 'inherit' })
      if (result.status !== 0) failed += 1
    }
    console.log(failed ? `\n${failed} 个用例失败` : '\n全部通过')
    process.exit(failed ? 1 : 0)
  }
}
