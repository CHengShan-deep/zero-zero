/**
 * 品牌资源集中在这里：换图标只改这一处。
 * 图标沿用项目原有「鲸鱼线条」，替换 src/assets/zero-zero.png 即可整体换标。
 */
import logo from '../assets/zero-zero.png'

export const BRAND = {
  /** 显示名（应用名、关于页、README 标题） */
  name: 'Zero·Zero',
  /** 应用内展示的图形 logo */
  logo,
} as const
