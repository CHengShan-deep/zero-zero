import clsx from 'clsx'
import { memo, useEffect, useRef, useState, type PointerEvent } from 'react'
import { createPortal } from 'react-dom'
import { create } from 'zustand'
import { useTranslate } from '../../i18n/index.js'
import { IconEditOutline16, IconEllipsisOutline16, IconTrashOutline16 } from '../base/icons.js'
import { renameSession, selectSession } from '../../services/chat/store.js'
import type { SessionSummary } from '../../services/chat/types.js'
import { IconButton } from '../base/IconButton.js'
import { Menu } from '../base/Menu.js'
import { useSettings } from '../../services/settings.js'
import { closeMobileSider } from './mobileSiderState.js'
import styles from './SessionItem.module.css'

/** 同一时间只允许一个会话的长按菜单打开，避免误触到别的会话 */
const useSessionMenu = create<{ openId: string | null }>(() => ({ openId: null }))

export const SessionItem = memo(function SessionItem({
  session,
  active,
  onDelete,
  selection,
  pinned = false,
  onTogglePin,
  onEnterSelection,
  onMoveToGroup,
  inGroup = false,
  onRemoveFromGroup,
}: {
  session: SessionSummary
  active: boolean
  onDelete: (session: SessionSummary) => void
  selection?: { checked: boolean; toggle: () => void }
  pinned?: boolean
  onTogglePin?: () => void
  onEnterSelection?: () => void
  onMoveToGroup?: () => void
  /** 会话已在某个置顶分组里：菜单多一项「移出分组」 */
  inGroup?: boolean
  onRemoveFromGroup?: () => void
}) {
  const t = useTranslate()
  const locale = useSettings((state) => state.locale)
  const tr = (zh: string, en: string) => (locale === 'zh-CN' ? zh : en)
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const closeMenu = () => {
    // 这里必须真的收起菜单：早先误写成 closeMenu() 自调用，
    // 点菜单任意一项都会栈溢出（RangeError: Maximum call stack size exceeded）。
    setMenu(null)
    if (useSessionMenu.getState().openId === session.id) {
      useSessionMenu.setState({ openId: null })
    }
  }

  // 列表是虚拟化的：行被滚出窗口会直接卸载，这里必须释放互斥标记，
  // 否则「置顶一个会话后其它会话长按永久失效」。
  useEffect(() => {
    return () => {
      if (useSessionMenu.getState().openId === session.id) {
        useSessionMenu.setState({ openId: null })
      }
    }
  }, [session.id])
  const press = useRef<{ timer: number; x: number; y: number } | null>(null)
  const [editing, setEditing] = useState(false)
  const actionsRef = useRef<HTMLDivElement>(null)
  const displayTitle = session.title || t('untitledChat')

  if (selection) {
    return (
      <button
        className={styles.select}
        type="button"
        role="checkbox"
        aria-checked={selection.checked}
        onClick={selection.toggle}
      >
        <span aria-hidden="true" />
        <div className={styles.title}>{displayTitle}</div>
      </button>
    )
  }

  if (editing) {
    const finish = (title: string) => {
      setEditing(false)
      if (title.trim() && title.trim() !== displayTitle) {
        renameSession(session.id, title.trim())
      }
    }
    return (
      <input
        className={styles.renameInput}
        defaultValue={displayTitle}
        autoFocus
        onFocus={(event) => event.target.select()}
        onBlur={(event) => finish(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
            finish(event.currentTarget.value)
          } else if (event.key === 'Escape') {
            setEditing(false)
          }
        }}
      />
    )
  }

  const stopPress = () => {
    const current = press.current
    if (!current) {
      return
    }
    press.current = null
    window.clearTimeout(current.timer)
    window.removeEventListener('pointerup', stopPress, true)
    window.removeEventListener('pointercancel', stopPress, true)
    window.removeEventListener('pointermove', watchMove, true)
  }

  /** 位移超过阈值就放弃长按（抽屉手势会 setPointerCapture，项自己的 move 收不到，所以挂在 window 上） */
  const watchMove = (event: PointerEvent) => {
    const current = press.current
    if (!current) {
      return
    }
    if (Math.abs(event.clientX - current.x) > 10 || Math.abs(event.clientY - current.y) > 10) {
      stopPress()
    }
  }

  const startPress = (event: PointerEvent<HTMLDivElement>) => {
    if (selection || editing) {
      return
    }
    // 别的会话菜单开着时不响应长按，但点击仍要生效（否则会误判成"第一次点击无效"）
    const openId = useSessionMenu.getState().openId
    if (openId && openId !== session.id) {
      useSessionMenu.setState({ openId: null })
    }
    const { clientX, clientY } = event
    stopPress()
    press.current = {
      x: clientX,
      y: clientY,
      timer: window.setTimeout(() => {
        press.current = null
        window.removeEventListener('pointerup', stopPress, true)
        window.removeEventListener('pointercancel', stopPress, true)
        window.removeEventListener('pointermove', watchMove, true)
        useSessionMenu.setState({ openId: session.id })
        setMenu({ x: clientX, y: clientY })
      }, 380),
    }
    window.addEventListener('pointerup', stopPress, true)
    window.addEventListener('pointercancel', stopPress, true)
    window.addEventListener('pointermove', watchMove, true)
  }

  const movePress = (event: PointerEvent<HTMLDivElement>) => {
    const current = press.current
    if (!current) {
      return
    }
    if (Math.hypot(event.clientX - current.x, event.clientY - current.y) > 10) {
      window.clearTimeout(current.timer)
      press.current = null
    }
  }

  const endPress = () => {
    const current = press.current
    if (current) {
      window.clearTimeout(current.timer)
      press.current = null
    }
  }

  return (
    <div
      className={clsx(styles.item, active && styles.active)}
      onContextMenu={(event) => event.preventDefault()}
      onPointerDown={startPress}
      onPointerMove={movePress}
      onPointerUp={endPress}
      onPointerCancel={endPress}
      onClick={() => {
        if (menu) {
          return
        }
        selectSession(session.id)
        closeMobileSider()
      }}
    >
      <div className={styles.title}>{displayTitle}</div>
      {menu
        ? createPortal(
            <div
              className={styles.menuLayer}
              onPointerDown={(event) => {
                // 先吞掉这次点击：菜单卸载后 click 会落到下层会话上（触控穿透）
                const swallow = (click: MouseEvent) => {
                  click.preventDefault()
                  click.stopPropagation()
                  window.removeEventListener('click', swallow, true)
                }
                window.addEventListener('click', swallow, true)
                window.setTimeout(() => window.removeEventListener('click', swallow, true), 400)
                event.preventDefault()
                closeMenu()
              }}
              onClick={(event) => {
                event.preventDefault()
                event.stopPropagation()
              }}
            >
              <div
                className={styles.menuCard}
                onPointerDown={(event) => event.stopPropagation()}
                style={{
                  top: Math.max(64, Math.min(menu.y - 12, window.innerHeight - 240)),
                  left: Math.min(Math.max(12, menu.x - 40), Math.max(12, window.innerWidth - 208)),
                }}
                onClick={(event) => event.stopPropagation()}
              >
                <button
                  type="button"
                  onClick={() => {
                    closeMenu()
                    setEditing(true)
                  }}
                >
                  <IconEditOutline16 />
                  {t('sessionItemMenuRenameOption')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    closeMenu()
                    onTogglePin?.()
                  }}
                >
                  <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" aria-hidden="true">
                    <path d="m6 7 4-4 3 3-4 4-1 3-2-2-3 3-1-1 3-3-2-2z" />
                  </svg>
                  {pinned ? tr('取消置顶', 'Unpin') : tr('置顶', 'Pin')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    closeMenu()
                    onEnterSelection?.()
                  }}
                >
                  <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeLinecap="round" aria-hidden="true">
                    <path d="M3 5h6M3 9h12M3 13h6" />
                  </svg>
                  {tr('多选', 'Select')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    closeMenu()
                    onMoveToGroup?.()
                  }}
                >
                  <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeLinecap="round" aria-hidden="true">
                    <path d="M2.5 5.5h5l1.5 2h6.5v7h-13z" />
                    <path d="M2.5 5.5v-2h4l1.5 2" />
                  </svg>
                  {tr('转入分组', 'Move to group')}
                </button>
                {inGroup ? (
                  <button
                    type="button"
                    onClick={() => {
                      closeMenu()
                      onRemoveFromGroup?.()
                    }}
                  >
                    {/* 转入分组图标加一道斜杠，表示「移出」 */}
                    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeLinecap="round" aria-hidden="true">
                      <path d="M2.5 5.5h5l1.5 2h6.5v7h-13z" />
                      <path d="M2.5 5.5v-2h4l1.5 2" />
                      <path d="M3.5 15.5 15.5 3.5" />
                    </svg>
                    {tr('移出分组', 'Remove from group')}
                  </button>
                ) : null}
                <button
                  type="button"
                  data-danger=""
                  onClick={() => {
                    closeMenu()
                    onDelete(session)
                  }}
                >
                  <IconTrashOutline16 />
                  {t('delete')}
                </button>
              </div>
            </div>,
            document.body
          )
        : null}
      <div ref={actionsRef} className={styles.action} onClick={(event) => event.stopPropagation()}>
        <Menu
          options={[
            {
              key: 'rename',
              label: t('sessionItemMenuRenameOption'),
              icon: <IconEditOutline16 />,
              onSelect: () => setEditing(true),
            },
            {
              key: 'delete',
              label: t('delete'),
              icon: <IconTrashOutline16 />,
              danger: true,
              onSelect: () => onDelete(session),
            },
          ]}
        >
          {({ toggle }) => (
            <IconButton
              icon={<IconEllipsisOutline16 />}
              aria-label={t('more')}
              onClick={(event) => {
                event.stopPropagation()
                const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
                useSessionMenu.setState({ openId: session.id })
                setMenu({ x: rect.right - 8, y: rect.top })
                toggle()
              }}
            />
          )}
        </Menu>
      </div>
    </div>
  )
})
