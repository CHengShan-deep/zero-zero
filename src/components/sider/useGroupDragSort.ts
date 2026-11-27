import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react'

/**
 * 竖向列表的长按拖拽排序（触摸优先）。
 *
 * 交互约定：
 * - 长按约 300ms 起拖（拖柄上 140ms，手感更跟手）；起拖前移动超过 8px 视为滚动，不抢。
 * - 拖着的行浮起（CSS `[data-lifted]`：scale + 阴影 + z-index），跟手移动只写 transform，不触发 React 重渲染。
 * - 其它行按「让位」规则平滑上/下移：从上往下拖时，中间的行上移一格；反向同理。
 *   松手时才真正提交新顺序——预览位置即最终位置，所以提交瞬间不会跳。
 * - 靠近列表上/下边缘 56px 内自动滚动，速度与距离成正比。
 * - 松手位置在列表外（或按 Esc）则回弹归位。
 *
 * 只在触摸/手写笔下工作（本项目目标设备是手机，忽略键鼠需求）。
 */

/** 长按阈值 */
const LONG_PRESS_ROW = 300
const LONG_PRESS_HANDLE = 140
/** 起拖前允许的抖动 */
const SLOP = 8
/** 边缘自动滚动 */
const EDGE = 56
const MAX_SPEED = 14
/** 回弹/落位动画时长，与 CSS 保持一致 */
const SETTLE = 200

type Row = { id: string; top: number; height: number }

type Drag = {
  id: string
  index: number
  pointerId: number
  startY: number
  lastY: number
  deltaY: number
  /** 列表内容的原始布局（拖动期间不变，靠它算落点） */
  rows: Row[]
  active: boolean
  timer: number
  frame: number
}

export type GroupDragApi = {
  draggingId: string | null
  /** 当前悬停目标下标（-1 表示没有） */
  overIndex: number
  registerList: (node: HTMLDivElement | null) => void
  registerRow: (id: string, node: HTMLDivElement | null) => void
  onRowPointerDown: (event: ReactPointerEvent<HTMLElement>, id: string, fromHandle?: boolean) => void
  /** 非拖拽行的让位位移（px）；由调用方写进 style.transform */
  shiftOf: (index: number) => number
}

export const useGroupDragSort = (
  ids: string[],
  onCommit: (order: string[]) => void
): GroupDragApi => {
  const listRef = useRef<HTMLDivElement | null>(null)
  const rows = useRef(new Map<string, HTMLDivElement>())
  const drag = useRef<Drag | null>(null)
  const [draggingId, setDraggingId] = useState<string | null>(null)
  const [overIndex, setOverIndex] = useState(-1)
  const commitRef = useRef(onCommit)
  commitRef.current = onCommit
  const idsRef = useRef(ids)
  idsRef.current = ids

  const registerList = useCallback((node: HTMLDivElement | null) => {
    listRef.current = node
  }, [])
  const registerRow = useCallback((id: string, node: HTMLDivElement | null) => {
    if (node) {
      rows.current.set(id, node)
    } else {
      rows.current.delete(id)
    }
  }, [])

  /** 清掉所有行上的临时 transform/transition（提交后统一走这里） */
  const resetStyles = useCallback((settleId?: string) => {
    for (const [id, node] of rows.current) {
      if (id === settleId) {
        continue
      }
      node.style.transition = 'none'
      node.style.transform = ''
      node.style.zIndex = ''
    }
  }, [])

  const layout = useCallback((): Row[] => {
    return idsRef.current.flatMap((id) => {
      const node = rows.current.get(id)
      return node ? [{ id, top: node.offsetTop, height: node.offsetHeight }] : []
    })
  }, [])

  /** 指针落在第几行（用列表内容坐标，滚动/transform 都不影响） */
  const indexAt = useCallback((clientY: number): number => {
    const current = drag.current
    const list = listRef.current
    if (!current || !list) {
      return -1
    }
    const rect = list.getBoundingClientRect()
    const y = clientY - rect.top + list.scrollTop
    const rowsLayout = current.rows
    if (!rowsLayout.length) {
      return -1
    }
    if (y <= rowsLayout[0].top) {
      return 0
    }
    for (let index = rowsLayout.length - 1; index >= 0; index -= 1) {
      const row = rowsLayout[index]
      if (y >= row.top + row.height / 2) {
        return index
      }
    }
    return 0
  }, [])

  const apply = useCallback(() => {
    const current = drag.current
    if (!current) {
      return
    }
    const node = rows.current.get(current.id)
    if (!node) {
      return
    }
    node.style.transform = `translateY(${current.deltaY}px) scale(1.03)`
  }, [])

  /** 自适应滚动 + 让位重算 */
  const update = useCallback(() => {
    const current = drag.current
    if (!current || !current.active) {
      return
    }
    const next = indexAt(current.lastY)
    setOverIndex((previous) => (previous === next ? previous : next))
    apply()
  }, [apply, indexAt])

  const tick = useCallback(() => {
    const current = drag.current
    const list = listRef.current
    if (!current || !current.active || !list) {
      return
    }
    const rect = list.getBoundingClientRect()
    let delta = 0
    if (current.lastY < rect.top + EDGE) {
      delta = -Math.ceil(((rect.top + EDGE - current.lastY) / EDGE) * MAX_SPEED)
    } else if (current.lastY > rect.bottom - EDGE) {
      delta = Math.ceil(((current.lastY - (rect.bottom - EDGE)) / EDGE) * MAX_SPEED)
    }
    if (delta !== 0) {
      const before = list.scrollTop
      list.scrollTop = Math.max(0, Math.min(list.scrollHeight - list.clientHeight, before + delta))
      if (list.scrollTop !== before) {
        // 滚动后拖拽行相对内容的位置变了，位移也要跟着补，否则会飘
        current.deltaY += list.scrollTop - before
        update()
      }
    }
    current.frame = requestAnimationFrame(() => tick())
  }, [update])

  const finish = useCallback(
    (cancelled: boolean) => {
      const current = drag.current
      if (!current || !current.active) {
        return
      }
      const list = listRef.current
      const rect = list?.getBoundingClientRect()
      const outside =
        cancelled ||
        !rect ||
        current.lastY < rect.top - 24 ||
        current.lastY > rect.bottom + 24
      const node = rows.current.get(current.id)
      const target = outside ? current.index : indexAt(current.lastY)
      drag.current = null
      cancelAnimationFrame(current.frame)

      if (target !== current.index && !outside) {
        const order = idsRef.current.filter((id) => id !== current.id)
        order.splice(Math.min(target, order.length), 0, current.id)
        commitRef.current(order)
      }

      // 落位/回弹：先用「当前视觉位置」作为起点，再过渡回 0
      if (node) {
        node.style.transition = 'none'
        const base = node.offsetTop - current.rows[current.index].top
        node.style.transform = `translateY(${current.deltaY - base}px) scale(1.03)`
        void node.offsetHeight
        node.style.transition = `transform ${SETTLE}ms cubic-bezier(0.2, 0.72, 0.25, 1)`
        node.style.transform = 'translateY(0) scale(1)'
      }
      setDraggingId(null)
      setOverIndex(-1)
      window.setTimeout(() => {
        if (node) {
          node.style.transition = 'none'
          node.style.transform = ''
          node.style.zIndex = ''
        }
        resetStyles()
      }, SETTLE + 20)
    },
    [indexAt, resetStyles]
  )

  const onRowPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLElement>, id: string, fromHandle = false) => {
      // 输入框、删除按钮上不拖（要留给编辑/删除）；鼠标不参与
      const target = event.target as HTMLElement | null
      if (target?.closest('input, textarea, button[data-no-drag]')) {
        return
      }
      if (!event.isPrimary || event.pointerType === 'mouse') {
        return
      }
      const index = idsRef.current.indexOf(id)
      if (index < 0) {
        return
      }
      const list = listRef.current
      const node = rows.current.get(id)
      if (!list || !node) {
        return
      }

      const timer = window.setTimeout(() => {
        const current = drag.current
        if (!current || current.active) {
          return
        }
        current.active = true
        const layoutRows = layout()
        current.rows = layoutRows
        const startIndex = layoutRows.findIndex((row) => row.id === id)
        current.index = startIndex >= 0 ? startIndex : index
        current.deltaY = 0
        setDraggingId(id)
        setOverIndex(current.index)
        node.style.zIndex = '8'
        node.style.transition = 'none'
        apply()
        current.frame = requestAnimationFrame(() => tick())
      }, fromHandle ? LONG_PRESS_HANDLE : LONG_PRESS_ROW)

      drag.current = {
        id,
        index,
        pointerId: event.pointerId,
        startY: event.clientY,
        lastY: event.clientY,
        deltaY: 0,
        rows: [],
        active: false,
        timer,
        frame: 0,
      }

      const move = (moveEvent: PointerEvent) => {
        const current = drag.current
        if (!current || moveEvent.pointerId !== current.pointerId) {
          return
        }
        if (!current.active) {
          // 还没到长按时长就动了 → 当成滚动，放弃这次拖拽
          if (Math.abs(moveEvent.clientY - current.startY) > SLOP) {
            window.clearTimeout(current.timer)
            drag.current = null
          }
          return
        }
        current.lastY = moveEvent.clientY
        current.deltaY = moveEvent.clientY - current.startY
        update()
      }
      const up = () => {
        const current = drag.current
        window.removeEventListener('pointermove', move)
        window.removeEventListener('pointerup', up)
        window.removeEventListener('pointercancel', cancel)
        if (current && !current.active) {
          window.clearTimeout(current.timer)
          drag.current = null
          return
        }
        finish(false)
      }
      const cancel = () => {
        window.removeEventListener('pointermove', move)
        window.removeEventListener('pointerup', up)
        window.removeEventListener('pointercancel', cancel)
        if (drag.current && !drag.current.active) {
          window.clearTimeout(drag.current.timer)
          drag.current = null
          return
        }
        finish(true)
      }
      const onKey = (keyEvent: KeyboardEvent) => {
        if (keyEvent.key === 'Escape') {
          cancel()
        }
      }
      window.addEventListener('pointermove', move, { passive: true })
      window.addEventListener('pointerup', up)
      window.addEventListener('pointercancel', cancel)
      window.addEventListener('keydown', onKey)
      // 手势结束后清掉键盘监听（不依赖 finish 的时序）
      const cleanupKey = () => window.removeEventListener('keydown', onKey)
      window.setTimeout(() => {
        if (!drag.current) {
          cleanupKey()
        }
      }, 1000)
    },
    [apply, finish, layout, tick, update]
  )

  const shiftOf = useCallback(
    (index: number) => {
      const current = drag.current
      if (!current?.active || overIndex < 0 || overIndex === current.index) {
        return 0
      }
      const height = current.rows[current.index]?.height ?? 0
      if (current.index < overIndex && index > current.index && index <= overIndex) {
        return -height
      }
      if (current.index > overIndex && index >= overIndex && index < current.index) {
        return height
      }
      return 0
    },
    [overIndex]
  )

  // 提交后（顺序变了）清空其它行的位移，避免残留
  useLayoutEffect(() => {
    if (!draggingId) {
      resetStyles()
    }
  }, [draggingId, resetStyles])

  useEffect(() => {
    return () => {
      const current = drag.current
      if (current) {
        window.clearTimeout(current.timer)
        cancelAnimationFrame(current.frame)
      }
    }
  }, [])

  return { draggingId, overIndex, registerList, registerRow, onRowPointerDown, shiftOf }
}
