import { useEffect, useRef } from 'react'
import { android } from './android.js'
import { logDiagnostic } from '../services/diagnostics.js'

/**
 * 全局预测性返回。
 *
 * 设计要点（都是踩过的坑）：
 * - 进度不再只走 CSS 变量：变量挂在祖先上会让整棵子树重算样式，实测长任务 80~180ms。
 *   界面可以提供 `render(progress)` 直接写图层 transform，一帧只改两个元素。
 * - 松手确认时用 `exit()` 播放「向右滑出」的退场动画，而不是把旧页直接抽掉。
 * - 回调放 ref、依赖只看元素，避免手势中途的重渲染把进行中的预览打断。
 */
const clamp = (value: number) => Math.min(1, Math.max(0, value))
/** 取消回弹 / 退场动画时长 */
const SETTLE = 200

type Preview = {
  /** 直接给元素，或用 resolve 延迟解析（首次渲染时 ref 往往还没挂） */
  element?: HTMLElement | null
  resolve?: () => HTMLElement | null
  /** 手势开始（用于预挂预览层等） */
  onStart?: () => void
  /** 手势结束（不论结果），用于清理临时状态 */
  onEnd?: () => void
  /** 逐帧渲染进度 */
  render?: (progress: number) => void
  /** 确认返回时的退场动画，结束后调用 done */
  exit?: (done: () => void) => void
}

const stack: Preview[] = []
let active: Preview | null = null
let timer: ReturnType<typeof setTimeout> | null = null
let frame = 0
let installed = false
/** 手势序号：回弹动画不能覆盖新手势写进来的进度 */
let generation = 0
/** 最近一次渲染的进度，取消时从这里回弹 */
let lastProgress = 0
/** 上次记录进度的档位，避免每帧都写日志 */
let logged = 0

const writeVar = (element: HTMLElement, value: number, animate: boolean) => {
  element.style.transition = animate ? `--pb ${SETTLE}ms cubic-bezier(0.2, 0.72, 0.25, 1)` : 'none'
  element.style.setProperty('--pb', String(clamp(value)))
}

const draw = (preview: Preview, progress: number) => {
  const value = clamp(progress)
  lastProgress = value
  if (preview.render) {
    preview.render(value)
    return
  }
  const node = previewElement(preview)
  if (node) {
    writeVar(node, value, false)
  }
}

/** 用 rAF 补间：取消回弹时把进度缓动回 0 */
const tween = (preview: Preview, from: number, done: () => void) => {
  cancelAnimationFrame(frame)
  const mine = generation
  const start = performance.now()
  const step = (now: number) => {
    if (mine !== generation) {
      return
    }
    const ratio = Math.min(1, (now - start) / SETTLE)
    const eased = 1 - (1 - ratio) * (1 - ratio)
    draw(preview, from * (1 - eased))
    if (ratio < 1) {
      frame = requestAnimationFrame(step)
    } else {
      done()
    }
  }
  frame = requestAnimationFrame(step)
}

/** 兼容 null：主界面滑动时栈里可能没有任何可用目标 */
const previewElement = (preview: Preview | null | undefined): HTMLElement | null => {
  if (!preview) {
    return null
  }
  try {
    return preview.resolve ? preview.resolve() : (preview.element ?? null)
  } catch {
    return null
  }
}

const topPreview = (): Preview | null => {
  for (let index = stack.length - 1; index >= 0; index -= 1) {
    if (previewElement(stack[index])?.isConnected) {
      return stack[index]
    }
  }
  return null
}

export const registerBackPreview = (preview: Preview) => {
  stack.push(preview)
  return () => {
    const index = stack.indexOf(preview)
    if (index >= 0) {
      stack.splice(index, 1)
    }
  }
}

export const installBackPreview = () => {
  if (installed || !android) {
    return
  }
  installed = true
  const host = window as unknown as Record<string, unknown>
  host.__dsBackDebug = () => ({
    registered: stack.length,
    active: Boolean(active),
    progress: lastProgress,
  })

  host.__dsBackStart = () => {
    const preview = topPreview()
    // 记录注册情况：能定位「设置页有时不触发」到底是没注册还是没目标
    logDiagnostic(
      'debug',
      `back: start 注册${stack.length}个`,
      previewElement(preview)
        ? `${previewElement(preview)?.className?.toString().slice(0, 24) || previewElement(preview)?.tagName}`
        : '无目标'
    )
    if (!preview || !previewElement(preview)) {
      return
    }
    generation += 1
    active = preview
    lastProgress = 0
    logged = 0
    draw(preview, 0)
    preview.onStart?.()
  }

  host.__dsBackProgress = (progress: number) => {
    generation += 1
    if (!active) {
      return
    }
    const value = Number(progress) || 0
    // 每跨过 25% 记一条，取消时就知道用户到底拖到了多少
    if (value - logged >= 0.25) {
      logged = value
      logDiagnostic('debug', 'back: progress', value.toFixed(2))
    }
    draw(active, value)
  }

  host.__dsBackCancel = () => {
    const preview = active
    active = null
    if (!preview) {
      return
    }
    cancelAnimationFrame(frame)
    logDiagnostic('debug', 'back: cancel 于', lastProgress.toFixed(2))
    tween(preview, lastProgress, () => {
      preview.onEnd?.()
      if (!preview.render && preview.element) {
        preview.element.style.removeProperty('--pb')
        preview.element.style.removeProperty('transition')
      }
    })
  }
}

export const hasBackPreview = () => Boolean(active)

/** 当前系统手势已经画到的进度（0 表示还没真正开始动） */
export const backProgressNow = () => lastProgress

/**
 * 松手确认返回：先播退场动画（界面自己实现），再执行真正的返回逻辑。
 * 返回 true 表示已接手。
 */
export const finishWithPreview = (run: () => void): boolean => {
  const preview = active
  if (!preview) {
    return false
  }
  active = null
  if (timer !== null) {
    clearTimeout(timer)
    timer = null
  }
  cancelAnimationFrame(frame)
  const finish = () => {
    preview.onEnd?.()
    run()
    if (!preview.render && previewElement(preview)) {
      const node = previewElement(preview)
      node?.style.removeProperty('--pb')
      node?.style.removeProperty('transition')
    }
  }
  if (preview.exit) {
    preview.exit(finish)
    return true
  }
  draw(preview, 1)
  timer = setTimeout(finish, Math.round(SETTLE * 0.6))
  return true
}

export const useBackPreview = (preview: Preview) => {
  const callbacks = useRef(preview)
  callbacks.current = preview
  const { element, resolve } = preview
  // 用 resolve 时元素在系统手势到来时才解析，注册本身不依赖 ref 何时挂上
  const lazy = Boolean(resolve)

  useEffect(() => {
    if (!android) {
      return
    }
    if (!lazy && !element) {
      return
    }
    const unregister = registerBackPreview({
      ...(lazy ? { resolve } : { element }),
      onStart: () => callbacks.current.onStart?.(),
      onEnd: () => callbacks.current.onEnd?.(),
      render: (progress) => callbacks.current.render?.(progress),
      exit: (done) => callbacks.current.exit?.(done),
    })
    return () => unregister()
  }, [element, lazy, resolve])
}
