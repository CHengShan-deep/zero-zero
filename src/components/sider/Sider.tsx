import clsx from 'clsx'
import { memo, useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { android } from '../../app/android.js'
import { useTranslate } from '../../i18n/index.js'
import {
  IconPanelLeftOutline16,
  IconSearchOutline16,
  IconSettingsOutline16,
  IconCloseOutline16,
  IconEllipsisOutline16,
  IconTrashOutline16,
  NewChatIcon,
} from '../base/icons.js'
import { setPinnedGroups, setPinnedSessions, setSiderCollapsed, useSettings } from '../../services/settings.js'
import { groupSessions } from '../../services/chat/sessionGroups.js'
import { newChat, removeSession, useChatStore } from '../../services/chat/store.js'
import type { SessionSummary } from '../../services/chat/types.js'
import { Button } from '../base/Button.js'
import { IconButton } from '../base/IconButton.js'
import { Modal } from '../base/Modal.js'
import { showToast } from '../base/toastState.js'
import { openSettings } from '../settings/settingsDialogState.js'
import {
  clearSessionGroups,
  createPinnedGroup,
  deletePinnedGroup,
  moveSessionToGroup,
  renamePinnedGroup,
} from '../../services/settings.js'
import { kvRead, kvWrite } from '../../services/storage/kv.js'
import { swallowNextClick } from '../../utils/swallowNextClick.js'
import { useGroupDragSort } from './useGroupDragSort.js'
import { closeMobileSider, useMobileSider } from './mobileSiderState.js'
import { SessionItem } from './SessionItem.js'
import { useSessionSearch } from './useSessionSearch.js'
import styles from './Sider.module.css'

/** 展开的侧边栏：名称与收起按钮、开启新对话、按时间分组的会话列表、底部设置；移动端放在抽屉里，收起按钮关闭抽屉 */
/** 会话行固定高度（与 CSS 对齐） */
const ITEM_HEIGHT = 40
/** 分组标题高度 */
const SECTION_HEIGHT = 30
/** 置顶表头与右上角多选按钮同高，视觉上平齐 */
const PINNED_HEIGHT = 44

const rowHeight = (row: { kind: string; group?: string }) =>
  row.kind === 'divider'
    ? DIVIDER_HEIGHT
    : row.kind === 'header'
      ? row.group === 'pinned'
        ? PINNED_HEIGHT
        : SECTION_HEIGHT
      : ITEM_HEIGHT
/** 上下各多渲染几行，滚动时不至于露白 */
const OVERSCAN = 8

const DIVIDER_HEIGHT = 17

export const Sider = memo(function Sider({ mobile = false }: { mobile?: boolean }) {
  const t = useTranslate()
  const sessions = useChatStore((state) => state.sessions)
  const activeId = useChatStore((state) => state.activeId)
  const pinnedIds = useSettings((state) => state.pinnedSessions)
  const nickname = useSettings((state) => state.nickname)
  const avatar = useSettings((state) => state.avatar)
  const androidDrawer = Boolean(mobile && android)
  const [query, setQuery] = useState('')
  const matches = useSessionSearch(query, sessions)
  const [now, setNow] = useState(Date.now)
  const [selecting, setSelecting] = useState(false)
  // 置顶太多时会挤压新会话的浏览空间，这里允许折叠置顶分组
  const pinnedGroups = useSettings((state) => state.pinnedGroups)
  const sessionGroup = useSettings((state) => state.sessionGroup)
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(() => new Set())
  const [pinnedCollapsed, setPinnedCollapsed] = useState(
    () => kvRead('replica:pinned-collapsed') === 'true'
  )
  const [checked, setChecked] = useState<Set<string>>(() => new Set())
  /** 置顶/取消置顶：官方是直接上浮，不弹确认 */
  const applyPin = useCallback(
    (ids: Set<string>, unpin: boolean) => {
      setPinnedSessions(
        unpin
          ? pinnedIds.filter((id) => !ids.has(id))
          : [...new Set([...pinnedIds, ...ids])]
      )
      if (unpin) {
        // 取消置顶就不再属于任何置顶分组，否则重新置顶时会"复活"到旧分组
        clearSessionGroups(ids)
      }
      showToast({
        key: unpin ? 'androidUnpinnedChats' : 'androidPinnedChats',
        params: { count: ids.size },
      })
      setSelecting(false)
      setChecked(new Set())
    },
    [pinnedIds]
  )
  const unpin = checked.size > 0 && [...checked].every((id) => pinnedIds.includes(id))
  const groups = useMemo(() => {
    if (!androidDrawer || pinnedIds.length === 0) {
      return groupSessions(matches, now, t)
    }
    const pinned = matches.filter((session) => pinnedIds.includes(session.id))
    const rest = groupSessions(
      matches.filter((session) => !pinnedIds.includes(session.id)),
      now,
      t
    )
    if (!pinned.length) {
      return rest
    }
    // 置顶内容允许再分子组：未分组的仍挂在「置顶」下面
    const known = new Set(pinnedGroups.map((group) => group.id))
    const buckets = new Map<string, SessionSummary[]>()
    const ungrouped: SessionSummary[] = []
    for (const session of pinned) {
      const groupId = sessionGroup[session.id]
      if (groupId && known.has(groupId)) {
        buckets.set(groupId, [...(buckets.get(groupId) ?? []), session])
      } else {
        ungrouped.push(session)
      }
    }
    const pinnedRows: { key: string; label: string; sessions: SessionSummary[]; sub: boolean }[] = [
      // 置顶表头本身不挂条目：分组在上，未分组的置顶项排在分组之后
      { key: 'pinned', label: t('androidPinned'), sessions: [], sub: false },
    ]
    for (const group of pinnedGroups) {
      const sessions = buckets.get(group.id)
      if (sessions?.length) {
        pinnedRows.push({ key: `sub:${group.id}`, label: group.name, sessions, sub: true })
      }
    }
    if (ungrouped.length) {
      pinnedRows.push({ key: 'pinned-rest', label: '', sessions: ungrouped, sub: false })
    }
    return [...pinnedRows, ...rest]
  }, [androidDrawer, matches, now, pinnedGroups, pinnedIds, sessionGroup, t])
  // 虚拟化：会话可能有上千条，全量挂载会让侧栏平移/预测性返回时整页重新栅格化
  const listRef = useRef<HTMLDivElement>(null)
  const [viewport, setViewport] = useState({ top: 0, height: 720 })
  const rows = useMemo(() => {
    const flat: (
      | { kind: 'header'; key: string; label: string; group: string }
      | { kind: 'item'; key: string; session: SessionSummary }
      | { kind: 'divider'; key: string }
    )[] = []
    let dividerDone = pinnedIds.length === 0
    for (const group of groups) {
      const isSub = group.key.startsWith('sub:')
      // 层级语义：置顶的 >/∨ 管「整个置顶区」（组标题 + 直属会话），
      // 组的 >/∨ 只管「本组内的会话」——收起置顶则全部收起。
      if (pinnedCollapsed && (group.key === 'pinned-rest' || isSub)) {
        continue
      }
      const collapsed = isSub && collapsedGroups.has(group.key.slice(4))
      // 置顶区与普通会话之间画一条分割线（官方就是这样分区的）
      if (!dividerDone && !group.key.startsWith('pinned') && !group.key.startsWith('sub:')) {
        dividerDone = true
        flat.push({ kind: 'divider', key: 'h:divider' })
      }
      if (group.label) {
        flat.push({ kind: 'header', key: `h:${group.key}`, label: group.label, group: group.key })
      }
      if (collapsed) {
        continue
      }
      for (const session of group.sessions) {
        flat.push({ kind: 'item', key: session.id, session })
      }
    }
    return flat
  }, [collapsedGroups, groups, pinnedCollapsed, pinnedIds.length])
  const layout = useMemo(() => {
    const tops: number[] = []
    let y = 0
    for (const row of rows) {
      tops.push(y)
      y += rowHeight(row)
    }
    return { tops, total: y }
  }, [rows])
  const visibleRows = useMemo(() => {
    const from = Math.max(0, viewport.top - OVERSCAN * ITEM_HEIGHT)
    const to = viewport.top + viewport.height + OVERSCAN * ITEM_HEIGHT
    const result: { row: (typeof rows)[number]; index: number }[] = []
    for (let index = 0; index < rows.length; index += 1) {
      const top = layout.tops[index]
      const height = rowHeight(rows[index])
      if (top + height < from) {
        continue
      }
      if (top > to) {
        break
      }
      result.push({ row: rows[index], index })
    }
    return result
  }, [layout.tops, rows, viewport])

  const [groupManager, setGroupManager] = useState(false)
  const [groupDraft, setGroupDraft] = useState<Record<string, string>>({})
  const pinnedPress = useRef(0)
  const pinnedLong = useRef(false)
  const [movingIds, setMovingIds] = useState<Set<string>>(() => new Set())
  const [unpinAsk, setUnpinAsk] = useState<string | null>(null)
  const [askMuted, setAskMuted] = useState(false)
  const [newGroupName, setNewGroupName] = useState('')
  const [deleting, setDeleting] = useState<SessionSummary[]>([])
  /** 移出分组：回到「置顶」直属；必要时问一次「还要不要置顶」（7 天内记住选择） */

  const removeFromGroup = useCallback(
    (ids: Iterable<string>) => {
      const targets = [...ids].filter((id) => sessionGroup[id])
      if (!targets.length) {
        return
      }
      for (const id of targets) {
        moveSessionToGroup(id, null)
      }
      const mutedUntil = Number(kvRead('replica:unpin-ask-until') ?? 0)
      const target = targets[0]
      if (mutedUntil > Date.now()) {
        // 7 天内不再询问：沿用上次的选择（维持置顶 / 取消置顶）
        if (kvRead('replica:unpin-ask-choice') === 'unpin') {
          setPinnedSessions(pinnedIds.filter((id) => !targets.includes(id)))
        }
        return
      }
      setAskMuted(false)
      setUnpinAsk(target)
    },
    [pinnedIds, sessionGroup]
  )
  const deleteOne = useCallback((session: SessionSummary) => setDeleting([session]), [])
  const [deletePending, setDeletePending] = useState(false)
  /** 分组拖拽排序：长按 300ms 起拖，其他行让位，松手提交 */
  const groupDrag = useGroupDragSort(
    pinnedGroups.map((group) => group.id),
    (order) => {
      const byId = new Map(pinnedGroups.map((group) => [group.id, group]))
      setPinnedGroups(order.flatMap((id) => (byId.get(id) ? [byId.get(id)!] : [])))
    }
  )
  const drawerOpen = useMobileSider((state) => state.open)
  const onListScroll = useCallback(() => {
    const element = listRef.current
    if (!element) {
      return
    }
    setViewport({ top: element.scrollTop, height: element.clientHeight })
  }, [])

  useEffect(() => {
    const element = listRef.current
    if (!element) {
      return
    }
    setViewport({ top: element.scrollTop, height: element.clientHeight })
  }, [rows.length])

  useEffect(() => {
    const element = listRef.current
    if (!element) {
      return
    }
    // 老 WebView / 测试环境可能没有 scrollTo
    if (typeof element.scrollTo === 'function') {
      element.scrollTo({ top: 0 })
    } else {
      element.scrollTop = 0
    }
  }, [query])

  const closeSelection = useCallback(() => {
    setSelecting(false)
    setChecked((previous) => (previous.size === 0 ? previous : new Set()))
  }, [])

  useEffect(() => {
    if (!drawerOpen) {
      closeSelection()
      // 抽屉被点遮罩/手势收起时，分组管理、转入分组这些弹层也要一起收掉，
      // 否则重新拉开侧栏会看到上次的弹层还开着（用户反馈过）。
      setGroupManager(false)
      setMovingIds(new Set())
    }
  }, [closeSelection, drawerOpen])

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const refresh = () => {
      clearTimeout(timer)
      const time = Date.now()
      setNow(time)
      const midnight = new Date(time).setHours(24, 0, 0, 0)
      timer = setTimeout(refresh, midnight - time)
    }
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        refresh()
      }
    }
    refresh()
    document.addEventListener('visibilitychange', onVisibilityChange)
    window.addEventListener('focus', refresh)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      window.removeEventListener('focus', refresh)
    }
  }, [])

  return (
    <div className={clsx(styles.sider, mobile && styles.mobile)}>
      {androidDrawer && selecting ? (
        <div className={styles.selectionHeader}>
          {checked.size
            ? t('androidSelectedChats', { count: checked.size })
            : t('androidSelectChats')}
        </div>
      ) : androidDrawer ? (
        <label className={styles.search}>
          <IconSearchOutline16 />
          <input
            type="search"
            placeholder={t('androidSearchChats')}
            aria-label={t('androidSearchChats')}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
      ) : (
        <>
          <div className={styles.top}>
            <div className={styles.appName}>{t('appName')}</div>
            <IconButton
              size="m"
              icon={<IconPanelLeftOutline16 />}
              tooltip={t('collapseSiderbarButton')}
              tooltipPlacement="bottom"
              onClick={() => (mobile ? closeMobileSider() : setSiderCollapsed(true))}
            />
          </div>
          <button
            type="button"
            className={styles.newChat}
            onClick={() => {
              newChat()
              closeMobileSider()
            }}
          >
            <span className={styles.newChatIcon}>
              <NewChatIcon />
            </span>
            {t('newChat')}
          </button>
        </>
      )}
      <div className={styles.listWrap}>
        {androidDrawer ? (
          <div className={styles.listAction}>
            {selecting ? (
              <IconButton
                tone="primary"
                icon={<IconCloseOutline16 />}
                aria-label={t('close')}
                onClick={closeSelection}
              />
            ) : (
              <IconButton
                icon={
                  <svg
                    width="18"
                    height="18"
                    viewBox="0 0 18 18"
                    fill="none"
                    stroke="currentColor"
                    aria-hidden="true"
                  >
                    <circle cx="4" cy="5" r="1.6" />
                    <circle cx="4" cy="13" r="1.6" />
                    <path d="M8 5h7M8 13h7" strokeWidth="1.2" />
                  </svg>
                }
                aria-label={t('androidSelectChats')}
                onClick={() => setSelecting(true)}
              />
            )}
          </div>
        ) : null}
        <div className={styles.list} ref={listRef} onScroll={onListScroll}>
          <div style={{ position: 'relative', height: layout.total }}>
            {visibleRows.map(({ row, index }) => (
              <div
                key={row.key}
                style={{
                  position: 'absolute',
                  top: layout.tops[index],
                  left: 0,
                  right: 0,
                  height: rowHeight(row),
                }}
              >
                {row.kind === 'divider' ? (
                  <div className={styles.listDivider} />
                ) : row.kind === 'header' ? (
                  row.group === 'pinned' || row.group.startsWith('sub:') ? (
                    <button
                      type="button"
                      className={styles.sectionHeader}
                      data-collapsible=""
                      data-sub={row.group.startsWith('sub:') ? '' : undefined}
                      data-pinned={row.group === 'pinned' ? '' : undefined}
                      aria-expanded={
                        row.group === 'pinned'
                          ? !pinnedCollapsed
                          : !collapsedGroups.has(row.group.slice(4))
                      }
                      onPointerDown={
                        row.group === 'pinned'
                          ? () => {
                              window.clearTimeout(pinnedPress.current)
                              pinnedPress.current = window.setTimeout(() => {
                                pinnedLong.current = true
                                setGroupManager(true)
                              }, 380)
                            }
                          : undefined
                      }
                      onPointerUp={() => window.clearTimeout(pinnedPress.current)}
                      onPointerCancel={() => window.clearTimeout(pinnedPress.current)}
                      onPointerLeave={() => window.clearTimeout(pinnedPress.current)}
                      onClick={() => {
                        if (row.group === 'pinned') {
                          if (pinnedLong.current) {
                            pinnedLong.current = false
                            return
                          }
                          const next = !pinnedCollapsed
                          setPinnedCollapsed(next)
                          kvWrite('replica:pinned-collapsed', String(next))
                          return
                        }
                        const id = row.group.slice(4)
                        setCollapsedGroups((previous) => {
                          const next = new Set(previous)
                          if (next.has(id)) {
                            next.delete(id)
                          } else {
                            next.add(id)
                          }
                          return next
                        })
                      }}
                    >
                      {row.label}
                      <svg
                        width="12"
                        height="12"
                        viewBox="0 0 12 12"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.4"
                        aria-hidden="true"
                        style={{
                          transform:
                            row.group === 'pinned'
                              ? pinnedCollapsed
                                ? 'rotate(-90deg)'
                                : 'none'
                              : collapsedGroups.has(row.group.slice(4))
                                ? 'rotate(-90deg)'
                                : 'none',
                        }}
                      >
                        <path d="m2.5 4.5 3.5 3.5 3.5-3.5" />
                      </svg>
                    </button>
                  ) : (
                    <div className={styles.sectionHeader}>{row.label}</div>
                  )
                ) : (
                  <SessionItem
                    session={row.session}
                    active={row.session.id === activeId}
                    onDelete={deleteOne}
                    selection={
                      selecting
                        ? {
                            checked: checked.has(row.session.id),
                            toggle: () => {
                              setChecked((previous) => {
                                const next = new Set(previous)
                                if (next.has(row.session.id)) {
                                  next.delete(row.session.id)
                                } else {
                                  next.add(row.session.id)
                                }
                                return next
                              })
                            },
                          }
                        : undefined
                    }
                    pinned={pinnedIds.includes(row.session.id)}
                    onTogglePin={() =>
                      applyPin(
                        new Set([row.session.id]),
                        pinnedIds.includes(row.session.id)
                      )
                    }
                    onEnterSelection={() => {
                      setSelecting(true)
                      setChecked(new Set([row.session.id]))
                    }}
                    onMoveToGroup={() => setMovingIds(new Set([row.session.id]))}
                    inGroup={Boolean(sessionGroup[row.session.id])}
                    onRemoveFromGroup={() => removeFromGroup([row.session.id])}
                  />
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
      {groupManager ? (
        <div className={styles.menuScrim} onClick={() => setGroupManager(false)}>
          <div
            className={styles.groupSheet}
            role="dialog"
            aria-modal="true"
            aria-label={t('androidGroupManage')}
            onClick={(event) => event.stopPropagation()}
          >
            <div className={styles.groupSheetTitle}>{t('androidGroupManage')}</div>
            {pinnedGroups.length ? (
              <div className={styles.groupList} ref={groupDrag.registerList}>
              {pinnedGroups.map((group, index) => (
                <div
                  key={group.id}
                  className={styles.groupManageRow}
                  ref={(node) => groupDrag.registerRow(group.id, node)}
                  data-lifted={groupDrag.draggingId === group.id ? '' : undefined}
                  data-target={
                    groupDrag.overIndex === index && groupDrag.draggingId !== group.id ? '' : undefined
                  }
                  style={{
                    transform:
                      groupDrag.draggingId && groupDrag.draggingId !== group.id
                        ? `translateY(${groupDrag.shiftOf(index)}px)`
                        : undefined,
                  }}
                  onPointerDown={(event) => groupDrag.onRowPointerDown(event, group.id)}
                >
                  <span
                    className={styles.groupHandle}
                    role="button"
                    aria-label={t('androidReorderGroup')}
                    onPointerDown={(event) => {
                      event.stopPropagation()
                      groupDrag.onRowPointerDown(event, group.id, true)
                    }}
                  >
                    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeLinecap="round" aria-hidden="true">
                      <path d="M3 4.5h10M3 8h10M3 11.5h10" />
                    </svg>
                  </span>
                  <input
                    value={groupDraft[group.id] ?? group.name}
                    aria-label={group.name}
                    onChange={(event) =>
                      setGroupDraft((previous) => ({ ...previous, [group.id]: event.target.value }))
                    }
                    onBlur={() => {
                      const value = groupDraft[group.id]
                      if (value !== undefined) {
                        renamePinnedGroup(group.id, value)
                        setGroupDraft((previous) =>
                          Object.fromEntries(
                            Object.entries(previous).filter(([key]) => key !== group.id)
                          )
                        )
                      }
                    }}
                  />
                  <button
                    type="button"
                    aria-label={t('androidDeleteGroup')}
                    onClick={() => deletePinnedGroup(group.id)}
                  >
                    ✕
                  </button>
                </div>
              ))}
              </div>
            ) : (
              <div className={styles.groupSheetEmpty}>{t('androidNoGroups')}</div>
            )}
            <div className={styles.groupSheetCreate}>
              <input
                value={newGroupName}
                placeholder={t('androidNewGroup')}
                aria-label={t('androidNewGroup')}
                onChange={(event) => setNewGroupName(event.target.value)}
              />
              <button
                type="button"
                disabled={!newGroupName.trim()}
                onClick={() => {
                  createPinnedGroup(newGroupName)
                  setNewGroupName('')
                }}
              >
                {t('androidCreate')}
              </button>
            </div>
          </div>
        </div>
      ) : null}
      {movingIds.size ? (
        <div className={styles.menuScrim} onClick={() => setMovingIds(new Set())}>
          <div
            className={styles.groupSheet}
            role="dialog"
            aria-modal="true"
            aria-label={t('androidMoveToGroup')}
            onClick={(event) => event.stopPropagation()}
          >
            <div className={styles.groupSheetTitle}>{t('androidMoveToGroup')}</div>
            {pinnedGroups.length ? (
              pinnedGroups.map((group) => (
                <button
                  key={group.id}
                  type="button"
                  className={styles.groupSheetRow}
                  data-active={
                    [...movingIds].every((id) => sessionGroup[id] === group.id) ? '' : undefined
                  }
                  onClick={() => {
                    const ids = [...movingIds]
                    setPinnedSessions([...new Set([...pinnedIds, ...ids])])
                    for (const id of ids) {
                      moveSessionToGroup(id, group.id)
                    }
                    setMovingIds(new Set())
                  }}
                >
                  {group.name}
                </button>
              ))
            ) : (
              <div className={styles.groupSheetEmpty}>{t('androidNoGroups')}</div>
            )}
            <div className={styles.groupSheetCreate}>
              <input
                value={newGroupName}
                placeholder={t('androidNewGroup')}
                aria-label={t('androidNewGroup')}
                onChange={(event) => setNewGroupName(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && newGroupName.trim() && movingIds.size) {
                    const group = createPinnedGroup(newGroupName)
                    const ids = [...movingIds]
                    setPinnedSessions([...new Set([...pinnedIds, ...ids])])
                    for (const id of ids) {
                      moveSessionToGroup(id, group.id)
                    }
                    setNewGroupName('')
                    setMovingIds(new Set())
                  }
                }}
              />
              <button
                type="button"
                disabled={!newGroupName.trim()}
                onClick={() => {
                  if (!movingIds.size) {
                    return
                  }
                  const group = createPinnedGroup(newGroupName)
                  const ids = [...movingIds]
                  setPinnedSessions([...new Set([...pinnedIds, ...ids])])
                  for (const id of ids) {
                    moveSessionToGroup(id, group.id)
                  }
                  setNewGroupName('')
                  setMovingIds(new Set())
                }}
              >
                {t('androidCreate')}
              </button>
            </div>
            {[...movingIds].some((id) => sessionGroup[id]) ? (
            <button
              type="button"
              className={styles.groupSheetRow}
              data-muted=""
              onClick={() => {
                // 收敛弹层：以前这里误写成 setMovingId(null)（变量根本不存在），
                // 点「移出分组」直接 ReferenceError。
                const ids = [...movingIds]
                setMovingIds(new Set())
                removeFromGroup(ids)
              }}
            >
              {t('androidRemoveFromGroup')}
            </button>
            ) : null}
          </div>
        </div>
      ) : null}
      <div className={styles.bottom}>
        {selecting ? (
          <div className={styles.selectionActions}>
            <button
              type="button"
              disabled={!checked.size}
              onClick={() => applyPin(checked, unpin)}
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 18 18"
                fill="none"
                stroke="currentColor"
                aria-hidden="true"
              >
                <path d="m6 7 4-4 3 3-4 4-1 3-2-2-3 3-1-1 3-3-2-2z" />
              </svg>
              {t(unpin ? 'androidUnpin' : 'androidPinned')}
            </button>
            <button
              type="button"
              disabled={!checked.size}
              onClick={() => setMovingIds(new Set(checked))}
            >
              <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeLinecap="round" aria-hidden="true">
                <path d="M2.5 5.5h5l1.5 2h6.5v7h-13z" />
                <path d="M2.5 5.5v-2h4l1.5 2" />
              </svg>
              {t('androidMoveToGroup')}
            </button>
            <button
              type="button"
              disabled={!checked.size}
              onClick={() => setDeleting(sessions.filter((session) => checked.has(session.id)))}
            >
              <IconTrashOutline16 />
              {t('delete')}
            </button>
          </div>
        ) : (
          androidDrawer ? (
            /*
             * 反例（不要改回这样）：
             *   onClick={() => openSettings('general')}   // 不关闭抽屉
             *
             * 看起来更"保真"——从抽屉进设置，返回时抽屉还开着。但实际会导致祖父悖论：
             * 设置页的上一页究竟是「抽屉打开的聊天」还是「聊天」？两种都说得通，
             * 于是返回落点与预览画面不一致（预览画的是抽屉，落点却是聊天）。
             *
             * 官方把"打开设置"算在聊天主区域的头上：设置永远盖在聊天之上，
             * 进入时收起抽屉，返回就是干净的聊天界面。所以这里必须 closeMobileSider()。
             */
            <div className={styles.userRow}>
              {/*
                统一入口：底栏只保留「进设置」一条路。
                头像/昵称不再直接跳账号管理，避免绕过设置页、也让返回的上一页语义一致。
              */}
              <button
                type="button"
                className={styles.userMain}
                aria-label={t('settings')}
                // 同上：设置属于聊天主区域，按下即收起抽屉并打开设置。
                onPointerDown={(event) => {
                  // 按下即响应：抽屉动画/点击延迟会让第一次 click 丢在遮罩上
                  event.preventDefault()
                  event.stopPropagation()
                  // 吞掉这次 pointerdown 之后可能到来的合成 click（防触控穿透），
                  // 但必须带超时：WebView 里那次 click 常常不会来，裸 once 会把用户下一次点击吃掉。
                  swallowNextClick()
                  openSettings('general')
                  closeMobileSider()
                }}
              >
                <span className={styles.userAvatar}>
                  {avatar ? (
                    <img src={avatar} alt="" />
                  ) : (
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                      <circle cx="12" cy="8" r="4.15" />
                      <path d="M3 23a9 7 0 0 1 18 0z" />
                    </svg>
                  )}
                </span>
                <span className={styles.userName}>{nickname}</span>
              </button>
              <button
                type="button"
                className={styles.userMore}
                aria-label={t('settings')}
                // 官方语义：打开设置记在「聊天主区域」头上，进入时立刻收起抽屉，
                // 返回落在收起态的聊天主界面，不会出现"从抽屉进、回到抽屉"的歧义。
                onClick={(event) => {
                  event.stopPropagation()
                }}
                onPointerDown={(event) => {
                  // 按下即响应：抽屉动画/点击延迟会让第一次 click 丢在遮罩上
                  event.preventDefault()
                  event.stopPropagation()
                  // 吞掉这次 pointerdown 之后可能到来的合成 click（防触控穿透），
                  // 但必须带超时：WebView 里那次 click 常常不会来，裸 once 会把用户下一次点击吃掉。
                  swallowNextClick()
                  openSettings('general')
                  closeMobileSider()
                }}
              >
                <IconEllipsisOutline16 />
              </button>
            </div>
          ) : (
            <button
              type="button"
              className={styles.settings}
              aria-label={t('settings')}
              onClick={() => openSettings('general')}
            >
              <span className={styles.settingsIcon}>
                <IconSettingsOutline16 />
              </span>
              <span className={styles.settingsLabel}>{t('settings')}</span>
            </button>
          )
        )}
      </div>
      {unpinAsk ? (
        <Modal
          title={t('androidAskUnpinTitle')}
          onClose={() => setUnpinAsk(null)}
          footer={
            <>
              <Button
                variant="outlined"
                onClick={() => {
                  if (askMuted) {
                    kvWrite('replica:unpin-ask-until', String(Date.now() + 7 * 86_400_000))
                    kvWrite('replica:unpin-ask-choice', 'keep')
                  }
                  setUnpinAsk(null)
                }}
              >
                {t('androidKeepPinned')}
              </Button>
              <Button
                onClick={() => {
                  setPinnedSessions(pinnedIds.filter((id) => id !== unpinAsk))
                  if (askMuted) {
                    kvWrite('replica:unpin-ask-until', String(Date.now() + 7 * 86_400_000))
                    kvWrite('replica:unpin-ask-choice', 'unpin')
                  }
                  setUnpinAsk(null)
                }}
              >
                {t('androidUnpin')}
              </Button>
            </>
          }
        >
          <label className={styles.askMute}>
            <input
              type="checkbox"
              checked={askMuted}
              onChange={(event) => setAskMuted(event.target.checked)}
            />
            {t('androidAskUnpinMute')}
          </label>
        </Modal>
      ) : null}
      {deleting.length ? (
        <Modal
          title={t('deleteSessionModalContentTitle')}
          onClose={() => {
            if (!deletePending) {
              setDeleting([])
            }
          }}
          footer={
            <>
              <Button variant="outlined" disabled={deletePending} onClick={() => setDeleting([])}>
                {t('cancel')}
              </Button>
              <Button
                variant="danger"
                disabled={deletePending}
                onClick={async () => {
                  setDeletePending(true)
                  try {
                    const remaining: SessionSummary[] = []
                    const deleted = new Set<string>()
                    for (const session of deleting) {
                      if (await removeSession(session.id)) {
                        deleted.add(session.id)
                      } else {
                        remaining.push(session)
                      }
                    }
                    setDeleting(remaining)
                    if (deleted.size) {
                      setPinnedSessions(pinnedIds.filter((id) => !deleted.has(id)))
                    }
                    if (remaining.length) {
                      showToast({ key: 'sessionDeleteFailed', type: 'error' })
                    } else {
                      closeSelection()
                    }
                  } finally {
                    setDeletePending(false)
                  }
                }}
              >
                {t('delete')}
              </Button>
            </>
          }
        >
          {t('deleteSessionWithFilesDescription')}
        </Modal>
      ) : null}
    </div>
  )
})

/** 移动端抽屉：浮在页面上方，点空白区域关闭。 */
export const MobileSider = memo(function MobileSider() {
  const open = useMobileSider((state) => state.open)
  const drawer = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (drawer.current) {
      drawer.current.inert = !open
    }
  }, [open])
  if (!android && !open) {
    return null
  }
  return (
    <>
      {open ? <div className={styles.drawerMask} onClick={closeMobileSider} /> : null}
      <div className={styles.drawer} ref={drawer} data-android-drawer={android ? '' : undefined}>
        <Sider mobile />
      </div>
    </>
  )
})
