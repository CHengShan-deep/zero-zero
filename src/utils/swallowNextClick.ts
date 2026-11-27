/**
 * 吞掉「紧接着到来的那一次 click」。
 *
 * 使用场景：抽屉里的「设置」按钮在 pointerdown 就切页，紧随其后的合成 click
 * 会落到刚挂上来的设置页上（触控穿透），可能误触到某一项，所以要先吞掉。
 *
 * 踩坑记录：不能只靠 `{ once: true }`。WebView 里 pointerdown 被 preventDefault 之后，
 * 那次合成 click 经常根本不会来，监听于是一直挂着，把用户之后真正的一次点击吞掉。
 * 症状就是从抽屉进设置页后，第一次点任何按钮都没反应，第二次才生效。
 * 所以这里必须带超时自动摘除，并且只在点击落在设置页上时才吞。
 */
const GUARD_SELECTOR = '[data-ds-settings-page]'

export const swallowNextClick = (windowMs = 320) => {
  const swallow = (event: MouseEvent) => {
    const target = event.target instanceof Element ? event.target : null
    // 只拦落在设置页上的那一次（穿透才会误触），别的点击原样放行
    if (target && !target.closest(GUARD_SELECTOR)) {
      cleanup()
      return
    }
    event.preventDefault()
    event.stopPropagation()
    cleanup()
  }
  const cleanup = () => {
    window.clearTimeout(timer)
    window.removeEventListener('click', swallow, true)
  }
  window.addEventListener('click', swallow, true)
  const timer = window.setTimeout(cleanup, windowMs)
  return cleanup
}
