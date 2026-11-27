import { useEffect, useRef, type PointerEvent as ReactPointerEvent, type RefObject } from 'react'
import { android } from './android.js'
import { logDiagnostic } from '../services/diagnostics.js'

/**
 * 预测性返回。
 *
 * 主路径（Android 14+，手势导航）：系统在手势进行中通过 BackProgress 把进度转给网页，
 * 网页用同一个进度实时画「上一页」预览；是否真的返回由系统判定，判定返回时再走
 * 原来的 android-back 事件链路。
 *
 * 兜底（3 键导航等没有系统返回手势的情况）：自己在左缘接管横向拖动，按双判据决定，
 * 满足任意一条即返回（「或」逻辑）：
 * - 位置阈值：拖动进度达到 positionThreshold（默认 0.28 屏宽）
 * - 速度阈值：松手横向速度达到 velocityThreshold（默认 0.45 px/ms）
 *
 * 进度写在容器元素的 --pb 变量上（0..1），动画交给 CSS，拖动过程不触发 React 重渲染。
 */

const clamp = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, value))

/** 速度采样窗口，最近这一段位移决定松手速度 */
const velocityWindow = 80
/** 采样停顿超过这个时间视为手指已经停住 */
const maxSamplePause = 60
/** 起始判定阈值，过滤轻微抖动 */
const touchSlop = 6
/** 拖动多远算走完一屏（progress 到 1） */
const travelRatio = 0.55
type Sample = { x: number; time: number }

type Drag = {
  id: number
  startX: number
  startY: number
  width: number
  dragging: boolean
  cancelled: boolean
  samples: Sample[]
}

const recordSample = (samples: Sample[], x: number, time: number) => {
  if (time <= samples[samples.length - 1].time) {
    return
  }
  samples.push({ x, time })
  while (samples.length > 1 && time - samples[0].time > velocityWindow) {
    samples.shift()
  }
}

/** 最近一段的横向速度，单位 px/ms；手指已停住时返回 0 */
const releaseVelocity = (samples: Sample[], time: number): number => {
  const first = samples[0]
  const last = samples[samples.length - 1]
  if (first === last || time - last.time > maxSamplePause) {
    return 0
  }
  const span = last.time - first.time
  return span > 0 ? (last.x - first.x) / span : 0
}

export type PredictiveBackOptions = {
  /** 返回预览的容器，进度写在它的 --pb 上 */
  surface: RefObject<HTMLElement | null>
  /** 关闭时既不挂系统监听也不接管指针（比如弹层打开、正在执行异步操作） */
  enabled: boolean
  /** 手势开始，用于挂载上一页预览层 */
  onStart?: () => void
  /** 手势结束（无论是否返回），用于卸载预览层 */
  onEnd?: () => void
  /** 指针兜底手势判定为返回时执行（系统手势走 finish） */
  onCommit?: () => void
  /** 位置阈值：拖动进度占屏宽比例 */
  positionThreshold?: number
  /** 速度阈值：px/ms */
  velocityThreshold?: number
  /** 左缘起始区宽度（px） */
  edgeSize?: number
}

export type PredictiveBack = {
  /** 指针手势兜底：只在没有系统返回手势的设备上生效 */
  handlers: {
    onPointerDownCapture: (event: ReactPointerEvent<HTMLElement>) => void
    onPointerMoveCapture: (event: ReactPointerEvent<HTMLElement>) => void
    onPointerUpCapture: (event: ReactPointerEvent<HTMLElement>) => void
    onPointerCancelCapture: (event: ReactPointerEvent<HTMLElement>) => void
  }
  /** 需要返回时调用：有系统手势预览就先补完动画再返回，否则直接返回 */
  finish: (commit: () => void) => void
}

export const usePredictiveBack = ({
  surface,
  enabled,
  onStart,
  onEnd,
  onCommit,
  positionThreshold = 0.28,
  velocityThreshold = 0.45,
  edgeSize = 34,
}: PredictiveBackOptions): PredictiveBack => {
  const drag = useRef<Drag | null>(null)
  const timers = useRef<Set<ReturnType<typeof setTimeout>>>(new Set())
  const callbacks = useRef({ onStart, onEnd, onCommit, enabled })
  callbacks.current = { onStart, onEnd, onCommit, enabled }
  /** 系统手势累积到的进度；非 0 表示系统预览正在进行 */
  const system = useRef(0)

  const api = useRef<{
    begin: () => void
    write: (value: number, animate: boolean) => void
    settle: (value: number, duration: number, done: () => void) => void
  } | null>(null)

  const later = (action: () => void, delay: number) => {
    const timer = setTimeout(() => {
      timers.current.delete(timer)
      action()
    }, delay)
    timers.current.add(timer)
  }

  const write = (value: number, animate: boolean) => {
    const element = surface.current
    if (!element) {
      return
    }
    element.style.transition = animate ? '' : 'none'
    element.style.setProperty('--pb', String(clamp(value)))
    if (!animate) {
      // 拖动期间强制同步，避免浏览器把这一帧合并掉
      element.getBoundingClientRect()
    }
  }

  const begin = () => {
    const element = surface.current
    if (!element) {
      return
    }
    element.setAttribute('data-pb-active', '')
    element.setAttribute('data-pb-drag', '')
    write(0, false)
    callbacks.current.onStart?.()
  }

  const release = (animate: boolean) => {
    const element = surface.current
    element?.removeAttribute('data-pb-drag')
    if (!animate) {
      element?.removeAttribute('data-pb-active')
    }
  }

  const settle = (value: number, duration: number, done: () => void) => {
    const element = surface.current
    release(true)
    write(value, true)
    later(() => {
      done()
      callbacks.current.onEnd?.()
      release(false)
      // 复位时不要过渡，否则新页面会从预览位置滑进来
      if (element) {
        element.style.transition = 'none'
        element.style.setProperty('--pb', '0')
        later(() => element.style.removeProperty('transition'), 32)
      }
      system.current = 0
    }, duration)
  }

  // 系统手势事件（由 BackProgress 通过 evaluateJavascript 调用）
  useEffect(() => {
    if (!android) {
      return
    }
    const host = window as unknown as Record<string, unknown>
    host.__dsBackStart = () => {
      if (!callbacks.current.enabled) {
        return
      }
      system.current = 0.001
      logDiagnostic('log', 'back: start')
      api.current?.begin()
    }
    host.__dsBackProgress = (progress: number) => {
      if (!system.current) {
        return
      }
      const next = clamp(Number(progress) || 0)
      logDiagnostic('log', 'back: progress', next.toFixed(3))
      system.current = Math.max(system.current, next)
      api.current?.write(next, false)
    }
    host.__dsBackCancel = () => {
      if (!system.current) {
        return
      }
      logDiagnostic('log', 'back: cancel')
      api.current?.settle(0, 220, () => {})
    }
    const pending = timers.current
    return () => {
      delete host.__dsBackStart
      delete host.__dsBackProgress
      delete host.__dsBackCancel
      for (const timer of pending) {
        clearTimeout(timer)
      }
      pending.clear()
    }
  }, [])

  const finish = (commit: () => void) => {
    if (system.current > 0) {
      // 系统手势已经抬手：补一段很短的收尾动画再真正返回
      settle(1, 120, commit)
      return
    }
    commit()
  }

  const onPointerDownCapture = (event: ReactPointerEvent<HTMLElement>) => {
    if (!enabled || !android || !event.isPrimary || event.pointerType === 'mouse') {
      return
    }
    if (system.current > 0 || drag.current) {
      return
    }
    if (document.documentElement.hasAttribute('data-keyboard')) {
      return
    }
    if (event.clientX > edgeSize) {
      return
    }
    const target = event.target instanceof Element ? event.target : null
    if (target?.closest('input, textarea, [data-predictive-back-ignore]')) {
      return
    }
    drag.current = {
      id: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      width: event.currentTarget.clientWidth || window.innerWidth,
      dragging: false,
      cancelled: false,
      samples: [{ x: event.clientX, time: event.timeStamp }],
    }
  }

  const onPointerMoveCapture = (event: ReactPointerEvent<HTMLElement>) => {
    const current = drag.current
    if (!current || current.id !== event.pointerId || current.cancelled) {
      return
    }
    const dx = event.clientX - current.startX
    const dy = Math.abs(event.clientY - current.startY)
    for (const sample of event.nativeEvent.getCoalescedEvents?.() ?? []) {
      recordSample(current.samples, sample.clientX, sample.timeStamp)
    }
    recordSample(current.samples, event.clientX, event.timeStamp)
    if (!current.dragging) {
      if (dy > touchSlop && dy > Math.abs(dx)) {
        drag.current = null
        return
      }
      if (dx <= touchSlop) {
        return
      }
      current.dragging = true
      event.currentTarget.setPointerCapture(event.pointerId)
      begin()
    }
    write(dx / (current.width * travelRatio), false)
  }

  const settleDrag = (event: ReactPointerEvent<HTMLElement>, cancelled: boolean) => {
    const current = drag.current
    if (!current || current.id !== event.pointerId) {
      return
    }
    drag.current = null
    if (!current.dragging) {
      return
    }
    const dx = event.clientX - current.startX
    const progress = clamp(dx / (current.width * travelRatio))
    const velocity = releaseVelocity(current.samples, event.timeStamp)
    // 双判据取「或」：位置够远，或者甩得够快，都算返回
    const commit = !cancelled && (progress >= positionThreshold || velocity >= velocityThreshold)
    if (commit) {
      settle(1, 150, () => callbacks.current.onCommit?.())
    } else {
      logDiagnostic('log', 'back: cancel')
      api.current?.settle(0, 220, () => {})
    }
  }

  api.current = { begin, write, settle }

  return {
    handlers: {
      onPointerDownCapture,
      onPointerMoveCapture,
      onPointerUpCapture: (event) => settleDrag(event, false),
      onPointerCancelCapture: (event) => settleDrag(event, true),
    },
    finish,
  }
}
