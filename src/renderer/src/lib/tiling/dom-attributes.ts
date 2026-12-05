// Shared DOM attributes and selectors for tiling surface elements and preview queries.
// 平铺画布元素与预览查询共用的 DOM 属性和选择器常量。

export const TILING_PANEL_ID_ATTR = 'data-tiling-panel-id'
export const TILING_SASH_INDEX_ATTR = 'data-tiling-sash-index'
export const TILING_PANEL_SELECTOR = `[${TILING_PANEL_ID_ATTR}]`
export const TILING_PREVIEW_TARGET_SELECTOR = `:scope > :is([${TILING_PANEL_ID_ATTR}], [${TILING_SASH_INDEX_ATTR}])`
