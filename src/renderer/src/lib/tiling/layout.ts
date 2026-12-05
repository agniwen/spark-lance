export type TilingAxis = 'x' | 'y'
export type TilingSide = 'left' | 'right' | 'top' | 'bottom'

export interface TilingPanel {
  readonly type: 'panel'
  readonly id: string
}

interface TilingTrack {
  readonly node: TilingNode
  readonly weight: number
}

interface TilingSplit {
  readonly type: 'split'
  readonly axis: TilingAxis
  readonly tracks: ReadonlyArray<TilingTrack>
}

export type TilingNode = TilingPanel | TilingSplit

export interface TilingRect {
  readonly left: number
  readonly top: number
  readonly width: number
  readonly height: number
}

export interface TilingViewport {
  readonly width: number
  readonly height: number
  readonly minWidth: number
  readonly minHeight: number
  readonly gap: number
}

export interface TilingSash {
  readonly path: ReadonlyArray<number>
  readonly index: number
  readonly axis: TilingAxis
  readonly rect: TilingRect
  readonly size: number
  readonly min: number
  readonly max: number
}

interface TilingSize {
  readonly width: number
  readonly height: number
}

interface MeasuredSplit {
  readonly sizes: ReadonlyArray<number>
  readonly gap: number
}

export interface TilingLayout {
  readonly root: TilingNode
  readonly viewport: TilingViewport
  readonly panels: ReadonlyMap<string, TilingRect>
  readonly sashes: ReadonlyArray<TilingSash>
  readonly splits: ReadonlyMap<TilingSplit, MeasuredSplit>
}

export function createTilingPanel(id: string): TilingPanel {
  return { type: 'panel', id }
}

function axisSize(rect: TilingRect, axis: TilingAxis): number {
  return axis === 'x' ? rect.width : rect.height
}

function axisRect(rect: TilingRect, axis: TilingAxis, offset: number, size: number): TilingRect {
  return axis === 'x'
    ? { ...rect, left: rect.left + offset, width: size }
    : { ...rect, top: rect.top + offset, height: size }
}

function sum(values: ReadonlyArray<number>): number {
  return values.reduce((total, value) => total + value, 0)
}

function allocate(
  weights: ReadonlyArray<number>,
  minimums: ReadonlyArray<number>,
  available: number
): Array<number> {
  const minTotal = sum(minimums)
  // Scale down proportionally when the viewport is smaller than the combined minimums so panes never overflow.
  // 当视口小于各轨道最小尺寸之和时按比例缩放，确保面板不会溢出容器。
  if (available <= minTotal && minTotal > 0) {
    return minimums.map((minimum) => (available * minimum) / minTotal)
  }

  // Freeze undersized tracks at their minimum, then share the rest by weight.
  // 先将不足最小值的轨道锁定在最小尺寸，再按权重分配剩余空间。
  const sizes = weights.map(() => 0)
  let flexible = weights.map((_, index) => index)
  let remaining = available
  while (flexible.length > 0) {
    const totalWeight = sum(flexible.map((index) => weights[index]))
    const share = (index: number): number =>
      totalWeight > 0 ? (remaining * weights[index]) / totalWeight : remaining / flexible.length
    const clamped = flexible.filter((index) => share(index) < minimums[index])
    if (clamped.length === 0) {
      for (const index of flexible) {
        sizes[index] = share(index)
      }
      break
    }
    const frozen = new Set(clamped)
    for (const index of clamped) {
      sizes[index] = minimums[index]
      remaining -= sizes[index]
    }
    flexible = flexible.filter((index) => !frozen.has(index))
  }
  return sizes
}

export function measureTilingLayout(root: TilingNode, viewport: TilingViewport): TilingLayout {
  const panels = new Map<string, TilingRect>()
  const sashes: Array<TilingSash> = []
  const splits = new Map<TilingSplit, MeasuredSplit>()
  const minimums = new Map<TilingNode, TilingSize>()

  const getMinimum = (node: TilingNode): TilingSize => {
    const cached = minimums.get(node)
    if (cached) {
      return cached
    }
    if (node.type === 'panel') {
      return { width: viewport.minWidth, height: viewport.minHeight }
    }
    const children = node.tracks.map(({ node: child }) => getMinimum(child))
    const widths = children.map(({ width }) => width)
    const heights = children.map(({ height }) => height)
    const gaps = viewport.gap * (children.length - 1)
    const minimum =
      node.axis === 'x'
        ? { width: sum(widths) + gaps, height: Math.max(...heights) }
        : { width: Math.max(...widths), height: sum(heights) + gaps }
    minimums.set(node, minimum)
    return minimum
  }

  const walk = (node: TilingNode, rect: TilingRect, path: ReadonlyArray<number>): void => {
    if (node.type === 'panel') {
      panels.set(node.id, rect)
      return
    }

    const extent = axisSize(rect, node.axis)
    const gap = Math.min(viewport.gap, extent / node.tracks.length)
    const mins = node.tracks.map(({ node: child }) => {
      const minimum = getMinimum(child)
      return node.axis === 'x' ? minimum.width : minimum.height
    })
    const sizes = allocate(
      node.tracks.map(({ weight }) => weight),
      mins,
      extent - gap * (node.tracks.length - 1)
    )
    splits.set(node, { sizes, gap })
    let offset = 0
    for (const [index, track] of node.tracks.entries()) {
      const size = sizes[index]
      walk(track.node, axisRect(rect, node.axis, offset, size), [...path, index])
      offset += size
      if (index + 1 < node.tracks.length) {
        sashes.push({
          path,
          index,
          axis: node.axis,
          rect: axisRect(rect, node.axis, offset, gap),
          size,
          min: Math.min(size, mins[index]),
          max: Math.max(size, size + sizes[index + 1] - mins[index + 1])
        })
        offset += gap
      }
    }
  }

  walk(root, { left: 0, top: 0, width: viewport.width, height: viewport.height }, [])
  return { root, viewport, panels, sashes, splits }
}

function findPanel(node: TilingNode, id: string): ReadonlyArray<number> | undefined {
  if (node.type === 'panel') {
    return node.id === id ? [] : undefined
  }
  for (const [index, track] of node.tracks.entries()) {
    const path = findPanel(track.node, id)
    if (path) {
      return [index, ...path]
    }
  }
  return undefined
}

function editNode(
  node: TilingNode,
  path: ReadonlyArray<number>,
  edit: (node: TilingNode) => TilingNode
): TilingNode {
  const [index, ...rest] = path
  if (index === undefined) {
    return edit(node)
  }
  if (node.type === 'panel' || !node.tracks[index]) {
    return node
  }
  const track = node.tracks[index]
  const next = editNode(track.node, rest, edit)
  return next === track.node
    ? node
    : {
        ...node,
        tracks: node.tracks.map((item, i) => (i === index ? { ...track, node: next } : item))
      }
}

function axisFor(side: TilingSide): TilingAxis {
  return side === 'left' || side === 'right' ? 'x' : 'y'
}

function insertAfter(side: TilingSide): boolean {
  return side === 'right' || side === 'bottom'
}

export function addTilingPanel(
  root: TilingNode,
  panelId: string,
  targetId: string,
  side: TilingSide,
  viewport: TilingViewport
): TilingNode {
  const path = findPanel(root, targetId)
  if (!path || findPanel(root, panelId)) {
    return root
  }
  const layout = measureTilingLayout(root, viewport)
  const rect = layout.panels.get(targetId)
  if (!rect) {
    return root
  }
  const axis = axisFor(side)
  const extent = axisSize(rect, axis)
  const minimum = axis === 'x' ? viewport.minWidth : viewport.minHeight
  if (extent < minimum * 2 + viewport.gap) {
    return root
  }
  const index = path.at(-1)
  const next = createTilingPanel(panelId)
  const weight = (extent - viewport.gap) / 2
  const pair = (node: TilingNode): ReadonlyArray<TilingTrack> =>
    (insertAfter(side) ? [node, next] : [next, node]).map((child) => ({ node: child, weight }))

  return editNode(root, path.slice(0, -1), (parent) => {
    if (parent.type === 'split' && index !== undefined) {
      const target = parent.tracks[index].node
      const sizes = layout.splits.get(parent)?.sizes
      if (!sizes) {
        return parent
      }
      return {
        ...parent,
        tracks: parent.tracks.flatMap((track, i) => {
          if (i === index && parent.axis === axis) {
            return pair(target)
          }
          const node: TilingNode =
            i === index ? { type: 'split', axis, tracks: pair(target) } : track.node
          return [{ node, weight: sizes[i] }]
        })
      }
    }
    return { type: 'split', axis, tracks: pair(parent) }
  })
}

export function removeTilingPanel(
  root: TilingNode,
  panelId: string,
  viewport: TilingViewport,
  protectedId?: string
): TilingNode {
  const path = findPanel(root, panelId)
  const index = path?.at(-1)
  if (!path || index === undefined) {
    return root
  }
  const parentPath = path.slice(0, -1)
  const protectedPath = protectedId === undefined ? undefined : findPanel(root, protectedId)
  const protectedIndex = parentPath.every((part, i) => protectedPath?.[i] === part)
    ? protectedPath?.[parentPath.length]
    : undefined
  const layout = measureTilingLayout(root, viewport)

  return editNode(root, parentPath, (parent) => {
    if (parent.type === 'panel') {
      return parent
    }
    // Collapse a 2-track split directly into its remaining child to keep the tree minimal.
    // 两轨道分割移除其中一项时直接折叠为剩余子节点，保持布局树精简。
    if (parent.tracks.length === 2) {
      return parent.tracks[index === 0 ? 1 : 0].node
    }
    // Prefer the preceding neighbor, but don't grow the drop target when another track can fill.
    // 优先由前一个相邻轨道承接空余空间；若另一侧有可用轨道，则避免直接放大放置目标。
    const neighbors = [
      ...Array.from({ length: index }, (_, i) => index - i - 1),
      ...Array.from({ length: parent.tracks.length - index - 1 }, (_, i) => index + i + 1)
    ].sort((a, b) => Math.abs(a - index) - Math.abs(b - index))
    const recipient = neighbors.find((i) => i !== protectedIndex) ?? neighbors[0]
    const geometry = layout.splits.get(parent)
    if (!geometry) {
      return parent
    }
    const { sizes, gap } = geometry
    return {
      ...parent,
      tracks: parent.tracks.flatMap((track, i) =>
        i === index
          ? []
          : [{ node: track.node, weight: sizes[i] + (i === recipient ? sizes[index] + gap : 0) }]
      )
    }
  })
}

export function moveTilingPanel(
  root: TilingNode,
  sourceId: string,
  targetId: string,
  side: TilingSide,
  viewport: TilingViewport
): TilingNode {
  const from = findPanel(root, sourceId)
  const to = findPanel(root, targetId)
  if (!from || !to || sourceId === targetId) {
    return root
  }
  const fromIndex = from.at(-1)
  const toIndex = to.at(-1)
  const parentPath = from.slice(0, -1)
  if (
    fromIndex !== undefined &&
    toIndex !== undefined &&
    from.length === to.length &&
    parentPath.every((part, i) => part === to[i])
  ) {
    const parent = parentPath.reduce<TilingNode>(
      (node, i) => (node.type === 'split' ? node.tracks[i].node : node),
      root
    )
    if (parent.type === 'split' && parent.axis === axisFor(side)) {
      // Removing the source shifts indices after it left by 1; dropping after the target adds 1.
      // 先移除源轨道会使后面的索引左移 1 位；若放在目标之后则再加 1 位。
      const destination = toIndex - Number(fromIndex < toIndex) + Number(insertAfter(side))
      if (destination === fromIndex) {
        return root
      }
      const tracks = [...parent.tracks]
      const [source] = tracks.splice(fromIndex, 1)
      tracks.splice(destination, 0, source)
      return editNode(root, parentPath, () => ({ ...parent, tracks }))
    }
  }

  const detached = removeTilingPanel(root, sourceId, viewport, targetId)
  const moved = addTilingPanel(detached, sourceId, targetId, side, viewport)
  return moved === detached ? root : moved
}

export function resizeTilingLayout(
  layout: TilingLayout,
  sash: TilingSash,
  desiredSize: number
): TilingNode {
  const { root } = layout
  const current = layout.sashes.find(
    ({ path, index, axis }) =>
      index === sash.index &&
      axis === sash.axis &&
      path.length === sash.path.length &&
      path.every((part, i) => sash.path[i] === part)
  )
  if (!current) {
    return root
  }
  const size = Math.max(current.min, Math.min(current.max, desiredSize))
  const delta = size - current.size
  if (Math.abs(delta) < 0.01) {
    return root
  }
  return editNode(root, current.path, (node) => {
    if (node.type === 'panel') {
      return node
    }
    const sizes = layout.splits.get(node)?.sizes
    if (!sizes) {
      return node
    }
    return {
      ...node,
      tracks: node.tracks.map((track, i) => ({
        node: track.node,
        weight: sizes[i] + (i === current.index ? delta : i === current.index + 1 ? -delta : 0)
      }))
    }
  })
}
