export type DockAxis = 'x' | 'y'
export type DockSide = 'left' | 'right' | 'top' | 'bottom'

export interface DockPanel {
  readonly type: 'panel'
  readonly id: string
}

interface DockTrack {
  readonly node: DockNode
  readonly weight: number
}

interface DockSplit {
  readonly type: 'split'
  readonly axis: DockAxis
  readonly tracks: ReadonlyArray<DockTrack>
}

export type DockNode = DockPanel | DockSplit

export interface DockRect {
  readonly left: number
  readonly top: number
  readonly width: number
  readonly height: number
}

export interface DockViewport {
  readonly width: number
  readonly height: number
  readonly minWidth: number
  readonly minHeight: number
  readonly gap: number
}

export interface DockSash {
  readonly path: ReadonlyArray<number>
  readonly index: number
  readonly axis: DockAxis
  readonly rect: DockRect
  readonly size: number
  readonly min: number
  readonly max: number
}

interface DockSize {
  readonly width: number
  readonly height: number
}

interface MeasuredSplit {
  readonly sizes: ReadonlyArray<number>
  readonly gap: number
}

export interface DockLayout {
  readonly root: DockNode
  readonly viewport: DockViewport
  readonly panels: ReadonlyMap<string, DockRect>
  readonly sashes: ReadonlyArray<DockSash>
  readonly splits: ReadonlyMap<DockSplit, MeasuredSplit>
}

export function dockPanel(id: string): DockPanel {
  return { type: 'panel', id }
}

function axisSize(rect: DockRect, axis: DockAxis): number {
  return axis === 'x' ? rect.width : rect.height
}

function axisRect(rect: DockRect, axis: DockAxis, offset: number, size: number): DockRect {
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
  if (available <= minTotal && minTotal > 0) {
    return minimums.map((minimum) => (available * minimum) / minTotal)
  }

  // Freeze undersized tracks at their minimum, then share the rest by weight.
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

export function measureDock(root: DockNode, viewport: DockViewport): DockLayout {
  const panels = new Map<string, DockRect>()
  const sashes: Array<DockSash> = []
  const splits = new Map<DockSplit, MeasuredSplit>()
  const minimums = new Map<DockNode, DockSize>()

  const getMinimum = (node: DockNode): DockSize => {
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

  const walk = (node: DockNode, rect: DockRect, path: ReadonlyArray<number>): void => {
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

function findPanel(node: DockNode, id: string): ReadonlyArray<number> | undefined {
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
  node: DockNode,
  path: ReadonlyArray<number>,
  edit: (node: DockNode) => DockNode
): DockNode {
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

function axisFor(side: DockSide): DockAxis {
  return side === 'left' || side === 'right' ? 'x' : 'y'
}

function insertAfter(side: DockSide): boolean {
  return side === 'right' || side === 'bottom'
}

export function addDockPanel(
  root: DockNode,
  panelId: string,
  targetId: string,
  side: DockSide,
  viewport: DockViewport
): DockNode {
  const path = findPanel(root, targetId)
  if (!path || findPanel(root, panelId)) {
    return root
  }
  const layout = measureDock(root, viewport)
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
  const next = dockPanel(panelId)
  const weight = (extent - viewport.gap) / 2
  const pair = (node: DockNode): ReadonlyArray<DockTrack> =>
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
          const node: DockNode =
            i === index ? { type: 'split', axis, tracks: pair(target) } : track.node
          return [{ node, weight: sizes[i] }]
        })
      }
    }
    return { type: 'split', axis, tracks: pair(parent) }
  })
}

export function removeDockPanel(
  root: DockNode,
  panelId: string,
  viewport: DockViewport,
  protectedId?: string
): DockNode {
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
  const layout = measureDock(root, viewport)

  return editNode(root, parentPath, (parent) => {
    if (parent.type === 'panel') {
      return parent
    }
    if (parent.tracks.length === 2) {
      return parent.tracks[index === 0 ? 1 : 0].node
    }
    // Prefer the preceding neighbor, but don't grow the drop target when another track can fill.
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

export function moveDockPanel(
  root: DockNode,
  sourceId: string,
  targetId: string,
  side: DockSide,
  viewport: DockViewport
): DockNode {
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
    const parent = parentPath.reduce<DockNode>(
      (node, i) => (node.type === 'split' ? node.tracks[i].node : node),
      root
    )
    if (parent.type === 'split' && parent.axis === axisFor(side)) {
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

  const detached = removeDockPanel(root, sourceId, viewport, targetId)
  const moved = addDockPanel(detached, sourceId, targetId, side, viewport)
  return moved === detached ? root : moved
}

export function resizeDock(layout: DockLayout, sash: DockSash, desiredSize: number): DockNode {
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
