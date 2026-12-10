import { WTerm } from '@wterm/dom'
import { GhosttyCore } from '@wterm/ghostty'
import ghosttyWasmUrl from '@wterm/ghostty/ghostty-vt.wasm?url'
import { useCallback, useEffect, useRef, useState } from 'react'
import { client } from '../../../lib/orpc'
import { resolveClickedTerminalUrl } from './terminal-links'

export type TerminalStatus = 'connecting' | 'ready' | 'exited' | 'error'

export interface TerminalSearchState {
  readonly query: string
  readonly caseSensitive: boolean
  readonly count: number
  readonly activeIndex: number
  readonly searching: boolean
  readonly limited: boolean
}

const EMPTY_SEARCH_STATE: TerminalSearchState = {
  query: '',
  caseSensitive: false,
  count: 0,
  activeIndex: -1,
  searching: false,
  limited: false
}

export interface UseWtermTerminalOptions {
  readonly terminalId: string
  readonly cwd: string | null
  readonly active: boolean
  readonly attachOnly?: boolean
}

export interface UseWtermTerminalResult {
  readonly containerRef: React.RefObject<HTMLDivElement | null>
  readonly status: TerminalStatus
  readonly exitCode: number | null
  readonly errorMessage: string | null
  readonly searchState: TerminalSearchState
  readonly search: (query: string, options?: { readonly caseSensitive?: boolean }) => void
  readonly findNext: () => void
  readonly findPrevious: () => void
  readonly clearSearch: () => void
  readonly focus: () => void
  readonly restart: () => void
}

const RESIZE_SETTLE_MS = 150

function formatErrorMessage(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'message' in error) {
    return String(error.message)
  }
  return String(error)
}

export function useWtermTerminal({
  terminalId,
  cwd,
  active,
  attachOnly = false
}: UseWtermTerminalOptions): UseWtermTerminalResult {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const termRef = useRef<WTerm | null>(null)
  const activeRef = useRef(active)
  const [status, setStatus] = useState<TerminalStatus>('connecting')
  const [exitCode, setExitCode] = useState<number | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [searchState, setSearchState] = useState<TerminalSearchState>(EMPTY_SEARCH_STATE)
  const [generation, setGeneration] = useState(0)

  useEffect(() => {
    activeRef.current = active
    const term = termRef.current
    if (!term) {
      return
    }
    term.setRenderingPaused(!active)
    if (!active) {
      return
    }
    const frameId = requestAnimationFrame(() => {
      const container = containerRef.current
      if (container && container.clientWidth > 0 && container.clientHeight > 0) {
        term.fit()
      }
      term.focus()
    })
    return () => cancelAnimationFrame(frameId)
  }, [active])

  useEffect(() => {
    const initialContainer = containerRef.current
    if (!initialContainer) {
      return
    }
    const container: HTMLDivElement = initialContainer

    const controller = new AbortController()
    let core: GhosttyCore | null = null
    let term: WTerm | null = null
    let resizeObserver: ResizeObserver | null = null
    let themeObserver: MutationObserver | null = null
    let resizeTimer: ReturnType<typeof setTimeout> | null = null
    let flushFrame = 0
    let lastWidth = container.clientWidth
    let lastHeight = container.clientHeight

    const fitIfVisible = (): void => {
      if (!term || !activeRef.current) {
        return
      }
      if (container.clientWidth > 0 && container.clientHeight > 0) {
        term.fit()
      }
    }

    const clearPendingResize = (): void => {
      if (resizeTimer !== null) {
        clearTimeout(resizeTimer)
        resizeTimer = null
      }
      if (flushFrame !== 0) {
        cancelAnimationFrame(flushFrame)
        flushFrame = 0
      }
    }

    const handlePointerUp = (): void => {
      // Flush pending resize immediately when a panel sash drag finishes.
      // 面板分割线拖拽结束时立即刷新待处理的尺寸重算，无需等待防抖结束。
      if (resizeTimer === null) {
        return
      }
      clearTimeout(resizeTimer)
      resizeTimer = null
      if (flushFrame !== 0) {
        cancelAnimationFrame(flushFrame)
      }
      flushFrame = requestAnimationFrame(() => {
        flushFrame = 0
        fitIfVisible()
      })
    }

    const handleLinkClick = (event: MouseEvent): void => {
      if (!(event.metaKey || event.ctrlKey) || event.button !== 0) {
        return
      }
      if (
        event
          .composedPath()
          .some(
            (node) =>
              typeof node === 'object' && node !== null && 'tagName' in node && node.tagName === 'A'
          )
      ) {
        return
      }
      const url = resolveClickedTerminalUrl(container, event.clientX, event.clientY)
      if (!url) {
        return
      }
      event.preventDefault()
      window.open(url, '_blank', 'noopener,noreferrer')
    }

    async function mountAndConnect(): Promise<void> {
      setStatus('connecting')
      setExitCode(null)
      setErrorMessage(null)
      setSearchState(EMPTY_SEARCH_STATE)

      try {
        // Load libghostty-vt WASM via Vite asset URL so dev and file:// builds both resolve it.
        // 通过 Vite 静态资源 URL 加载 libghostty-vt WASM，确保开发和生产 file:// 构建均能解析。
        core = await GhosttyCore.load({ wasmPath: ghosttyWasmUrl })
        if (controller.signal.aborted || !containerRef.current) {
          core.dispose()
          core = null
          return
        }

        // Use autoResize: false so WTerm does not clear & rebuild the DOM on every drag frame,
        // and clear the inline height written by _lockHeight() right after init().
        // 禁用内置 autoResize 以免窗口/面板拖拽每帧清空重建 DOM，并在 init() 后清除 _lockHeight() 写死的内联高度。
        term = new WTerm(containerRef.current, {
          core,
          autoResize: false,
          renderer: 'dom',
          scrollbackLines: 5000,
          onData: (data) => {
            void client.terminal.write({ id: terminalId, data })
          },
          onResize: (cols, rows) => {
            void client.terminal.resize({ id: terminalId, cols, rows })
          },
          onClipboardWrite: (text) => {
            void navigator.clipboard.writeText(text)
          },
          onSearchChange: (nextState) => {
            setSearchState(nextState)
          }
        })
        termRef.current = term

        await term.init()
        if (controller.signal.aborted) {
          return
        }

        container.style.height = ''
        lastWidth = container.clientWidth
        lastHeight = container.clientHeight

        term.setThemeColors(null)
        term.setRenderingPaused(!activeRef.current)
        fitIfVisible()

        themeObserver = new MutationObserver(() => {
          // Passing null makes WTerm re-read CSS custom properties (--term-bg / --term-fg / --term-cursor).
          // 传入 null 让 WTerm 重新读取 CSS 变量（--term-bg / --term-fg / --term-cursor）以同步深浅主题。
          term?.setThemeColors(null)
        })
        themeObserver.observe(document.documentElement, {
          attributes: true,
          attributeFilter: ['class']
        })

        // Debounce fit() until window resize or panel drag settles so content never blanks mid-drag.
        // 防抖延迟 fit() 到窗口或面板拖拽稳定后再重绘，避免拖动过程中终端内容短暂消失。
        resizeObserver = new ResizeObserver(() => {
          const width = container.clientWidth
          const height = container.clientHeight
          if (width === lastWidth && height === lastHeight) {
            return
          }
          lastWidth = width
          lastHeight = height
          if (!activeRef.current || width <= 0 || height <= 0) {
            return
          }
          clearPendingResize()
          resizeTimer = setTimeout(() => {
            resizeTimer = null
            fitIfVisible()
          }, RESIZE_SETTLE_MS)
        })
        resizeObserver.observe(container)
        container.addEventListener('click', handleLinkClick)
        window.addEventListener('pointerup', handlePointerUp)

        const size = { id: terminalId, cols: Math.max(2, term.cols), rows: Math.max(1, term.rows) }
        if (attachOnly) {
          await client.terminal.resize(size)
        } else {
          await client.terminal.ensure({ ...size, cwd })
        }
        if (controller.signal.aborted) {
          return
        }

        setStatus('ready')
        if (activeRef.current) {
          term.focus()
        }

        const stream = await client.terminal.stream(
          { id: terminalId },
          { signal: controller.signal }
        )
        for await (const event of stream) {
          if (controller.signal.aborted) {
            break
          }
          if (event.type === 'data') {
            term.write(event.data)
          } else if (event.type === 'exit') {
            setExitCode(event.exitCode)
            setStatus('exited')
          }
        }
      } catch (error) {
        if (controller.signal.aborted) {
          return
        }
        setErrorMessage(formatErrorMessage(error))
        setStatus('error')
      }
    }

    void mountAndConnect()

    return () => {
      controller.abort()
      clearPendingResize()
      window.removeEventListener('pointerup', handlePointerUp)
      container.removeEventListener('click', handleLinkClick)
      resizeObserver?.disconnect()
      themeObserver?.disconnect()
      termRef.current = null
      term?.destroy()
      core?.dispose()
    }
  }, [terminalId, cwd, generation, attachOnly])

  const search = useCallback(
    (query: string, options?: { readonly caseSensitive?: boolean }): void => {
      const term = termRef.current
      if (!term) {
        return
      }
      if (query.length === 0) {
        term.clearSearch()
        return
      }
      term.search(query, options)
    },
    []
  )

  const findNext = useCallback((): void => {
    termRef.current?.findNext()
  }, [])

  const findPrevious = useCallback((): void => {
    termRef.current?.findPrevious()
  }, [])

  const clearSearch = useCallback((): void => {
    termRef.current?.clearSearch()
  }, [])

  const focus = useCallback((): void => {
    termRef.current?.focus()
  }, [])

  const restart = useCallback(() => {
    void client.terminal.kill({ id: terminalId }).finally(() => {
      setGeneration((current) => current + 1)
    })
  }, [terminalId])

  return {
    containerRef,
    status,
    exitCode,
    errorMessage,
    searchState,
    search,
    findNext,
    findPrevious,
    clearSearch,
    focus,
    restart
  }
}
