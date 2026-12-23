"use client";

/**
 * 保留组件导出以兼容现有页面引用。
 * 全屏现在只由「设置 → 全屏显示」开关在用户主动操作时控制，
 * 此组件不再监听点击，也不会主动请求全屏。
 */
export function AndroidFullscreen() {
  return null;
}
