const URL_PATTERN = /https?:\/\/[^\s<>"'`]+/g

const TRAILING_PUNCTUATION = new Set(['.', ',', ';', ':', '!', '?'])

const CLOSING_TO_OPENING = new Map<string, string>([
  [')', '('],
  [']', '['],
  ['}', '{'],
  ['>', '<']
])

function trimTrailingDelimiters(rawUrl: string): string {
  let end = rawUrl.length
  while (end > 0) {
    const ch = rawUrl[end - 1]
    if (TRAILING_PUNCTUATION.has(ch)) {
      end -= 1
      continue
    }
    const opening = CLOSING_TO_OPENING.get(ch)
    if (opening) {
      let balance = 0
      for (let i = 0; i < end; i += 1) {
        if (rawUrl[i] === opening) {
          balance += 1
        } else if (rawUrl[i] === ch) {
          balance -= 1
        }
      }
      if (balance < 0) {
        end -= 1
        continue
      }
    }
    break
  }
  return rawUrl.slice(0, end)
}

export function findUrlAtOffset(line: string, offset: number): string | null {
  if (offset < 0 || offset >= line.length) {
    return null
  }
  URL_PATTERN.lastIndex = 0
  let match = URL_PATTERN.exec(line)
  while (match !== null) {
    const cleaned = trimTrailingDelimiters(match[0])
    const start = match.index
    const end = start + cleaned.length
    if (offset >= start && offset < end) {
      return cleaned
    }
    match = URL_PATTERN.exec(line)
  }
  return null
}

function findRowElement(node: Node, root: HTMLElement): HTMLElement {
  let current: HTMLElement | null = node.parentElement
  while (current && current !== root) {
    if (current.classList.contains('term-row')) {
      return current
    }
    current = current.parentElement
  }
  return node.parentElement && root.contains(node.parentElement) ? node.parentElement : root
}

export function resolveClickedTerminalUrl(
  container: HTMLElement,
  clientX: number,
  clientY: number
): string | null {
  const doc = container.ownerDocument
  if (typeof doc.caretRangeFromPoint !== 'function') {
    return null
  }
  const range = doc.caretRangeFromPoint(clientX, clientY)
  if (!range || !container.contains(range.startContainer)) {
    return null
  }

  const row = findRowElement(range.startContainer, container)
  const walker = doc.createTreeWalker(row, NodeFilter.SHOW_TEXT)
  let line = ''
  let offset = -1
  let currentNode = walker.nextNode()
  while (currentNode) {
    const text = currentNode.textContent ?? ''
    if (currentNode === range.startContainer) {
      offset = line.length + range.startOffset
    }
    line += text
    currentNode = walker.nextNode()
  }

  if (offset < 0) {
    return null
  }
  return findUrlAtOffset(line, offset)
}
