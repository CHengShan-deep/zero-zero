import { useEffect } from 'react'
import { android } from './android.js'

/**
 * 边缘拖拽兜底。
 *
 * WebView 里系统的手势返回经常在进度 0.8 左右被判定取消（触摸同时被页面滚动/WebView 消费），
 * 官方是 Compose 原生界面，没有这层竞争。这里自己实现一条同样的手势：
 * 从左侧边缘横向拖动 → 实时回调进度；松手按距离/速度判定返回。
 *
 * 与系统手势共存：systemActive() 为真时（系统已经在驱动预览）直接让路。
 */
type Options = {
  /** 手势生效的元素 */
  target: HTMLElement | null
  /** 系统手势正在起作用时返回 true，兜底让路 */
  systemActive: () => boolean
  /** 逐帧进度，0~1 */
  onProgress: (progress: number) => void
  /** 松手确认返回 */
  onCommit: () => void
  /** 起手，用于挂出预览层 */
  onStart: () => void
  /** 结束（无论是否返回） */
  onEnd: () => void
  /** 边缘宽度 */
  edge?: number
}

const clamp = (value: number) => Math.min(1, Math.max(0, value))

export const useBackDragFallback = (options: Options) => {
  const { target, systemActive, onProgress, onCommit, onStart, onEnd, edge = 36 } = options

  useEffect(() => {
    if (!android || !target) {
      return
    }
    const width = () => target.clientWidth || window.innerWidth
    /** 拖过屏幕宽度的百分比就视为"拉满" */
    const travel = () => Math.min(320, width() * 0.72)

    let active = false
    let decided = false
    let startX = 0
    let startY = 0
    let progress = 0
    let lastX = 0
    let lastAt = 0
    let velocity = 0

    const reset = () => {
      active = false
      decided = false
      progress = 0
    }

    const onPointerDown = (event: PointerEvent) => {
      if (!event.isPrimary || event.button !== 0) {
        return
      }
      if (event.clientX > edge) {
        return
      }
      if (systemActive()) {
        return
      }
      active = true
      decided = false
      startX = event.clientX
      startY = event.clientY
      lastX = event.clientX
      lastAt = event.timeStamp
      progress = 0
    }

    const onPointerMove = (event: PointerEvent) => {
      if (!active || !event.isPrimary) {
        return
      }
      const dx = event.clientX - startX
      const dy = event.clientY - startY
      if (!decided) {
        // 先看方向：竖向明显偏移就当作滚动，不抢
        if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) {
          reset()
          return
        }
        if (dx < 6) {
          return
        }
        decided = true
        onStart()
      }
      const now = event.timeStamp
      if (now - lastAt > 0) {
        velocity = (event.clientX - lastX) / (now - lastAt)
      }
      lastX = event.clientX
      lastAt = now
      progress = clamp(dx / travel())
      onProgress(progress)
      event.preventDefault()
    }

    const finish = (cancelled: boolean) => {
      if (!active) {
        return
      }
      const shouldBack = !cancelled && (progress >= 0.3 || velocity > 0.5)
      reset()
      if (shouldBack) {
        onCommit()
      } else {
        onProgress(0)
        onEnd()
      }
    }

    const onPointerUp = () => finish(false)
    const onPointerCancel = () => finish(true)

    target.addEventListener('pointerdown', onPointerDown, { passive: true })
    window.addEventListener('pointermove', onPointerMove, { passive: false })
    window.addEventListener('pointerup', onPointerUp)
    window.addEventListener('pointercancel', onPointerCancel)
    return () => {
      target.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
      window.removeEventListener('pointercancel', onPointerCancel)
    }
  }, [target, systemActive, onProgress, onCommit, onStart, onEnd, edge])
}
