import { create } from 'zustand'
import { useSettings } from '../../services/settings.js'
import { showToast } from '../base/toastState.js'

/** 设置弹窗的分组：通用设置 / 数据管理 */
export type SettingsSection = 'general' | 'data'

/** 设置弹窗：侧边栏底部、没有 API Key 时的操作与 401 提示都可以打开；section 为打开时选中的分组 */
export const useSettingsDialog = create(() => ({
  open: false,
  section: 'general' as SettingsSection,
}))

export const openSettings = (section: SettingsSection) =>
  useSettingsDialog.setState({ open: true, section })

export const closeSettings = () => useSettingsDialog.setState({ open: false })

/**
 * 发送前确认有 API Key。
 * 没有时只在底部提示，不再跳转到设置页——首屏允许「跳过」，跳过后每次发送都被弹走会没法用。
 */
export const ensureApiKey = () => {
  if (useSettings.getState().apiKey) {
    return true
  }
  showToast({ key: 'apiKeyRequired' })
  return false
}

/**
 * 返回只由 App 一处调度（单一状态机）：
 * 设置打开时 App 先问这里「要不要我处理」，由设置页驱动自己的预览与关闭。
 * 多个地方各自注册 android-back 会互相抢事件——这是之前预测性返回时灵时不灵的根因之一。
 */
let settingsBackHandler: (() => void) | null = null

export const setSettingsBackHandler = (handler: (() => void) | null) => {
  settingsBackHandler = handler
}

export const runSettingsBack = () => {
  if (!settingsBackHandler) {
    return false
  }
  settingsBackHandler()
  return true
}
