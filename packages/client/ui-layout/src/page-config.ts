/** 页面初始化携带的公开布局配置，不包含用户数据。 */
export const LAYOUT_CONFIG_GLOBAL = '__DSH_LAYOUT_CONFIG__'

/** 可由组合配置启用桌面收起状态的图标侧条；默认沿用平台行为。 */
export interface Config {
  /** 收起侧栏时保留图标条。 */
  keepSidebarRail?: boolean
}
