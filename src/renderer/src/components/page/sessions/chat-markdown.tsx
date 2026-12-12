import { CheckIcon, CopyIcon } from '@renderer/components/icons'
import { Button } from '@renderer/components/ui/button'
import { DIFF_HIGHLIGHT_OPTIONS } from '@renderer/lib/highlight-options'
import { createHtmlSession } from '@pierre/words'
import { getSharedHighlighter } from '@pierre/diffs'
import type { DiffsHighlighter } from '@pierre/diffs'
import { fromHtml } from 'hast-util-from-html'
import { sanitize } from 'hast-util-sanitize'
import { toJsxRuntime } from 'hast-util-to-jsx-runtime'
import type { Components } from 'hast-util-to-jsx-runtime'
import type { Element } from 'hast'
import { Fragment, memo, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { jsx, jsxs } from 'react/jsx-runtime'

function useCopyFeedback() {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')
  useEffect(() => {
    if (state === 'idle') {
      return
    }
    const timeout = setTimeout(() => setState('idle'), 1600)
    return () => clearTimeout(timeout)
  }, [state])
  return [state, setState] as const
}

export function CopyButton({ value, label }: { value: string; label: string }) {
  const [state, setState] = useCopyFeedback()
  const title = state === 'copied' ? 'Copied' : state === 'failed' ? 'Copy failed' : label
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-xs"
      className="chat-copy"
      aria-label={title}
      title={title}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value)
          setState('copied')
        } catch {
          setState('failed')
        }
      }}
    >
      {state === 'copied' ? <CheckIcon /> : <CopyIcon />}
    </Button>
  )
}

const theme = DIFF_HIGHLIGHT_OPTIONS.theme

function useCodeHighlighter(lang: string) {
  const [highlighter, setHighlighter] = useState<DiffsHighlighter>()
  useEffect(() => {
    if (!lang) {
      return
    }
    let active = true
    void getSharedHighlighter({
      langs: [lang],
      themes: Object.values(theme),
      preferredHighlighter: DIFF_HIGHLIGHT_OPTIONS.preferredHighlighter
    }).then(
      (value) => {
        if (active) {
          setHighlighter(value)
        }
      },
      () => {}
    )
    return () => {
      active = false
    }
  }, [lang])
  return highlighter
}

function CodeText({ code, language }: { code: string; language: string }) {
  const lang = code.length <= 48_000 && /^[\w+.#-]{1,40}$/.test(language) ? language : ''
  const highlighter = useCodeHighlighter(lang)
  return useMemo(() => {
    if (!lang || !highlighter) {
      return code
    }
    try {
      const { tokens } = highlighter.codeToTokens(code, {
        lang,
        themes: theme,
        tokenizeMaxLineLength: DIFF_HIGHLIGHT_OPTIONS.tokenizeMaxLineLength
      })
      return tokens.map((line, index) => (
        <Fragment key={index}>
          {index > 0 ? '\n' : null}
          {line.map((token) => (
            <span key={token.offset} style={token.htmlStyle}>
              {token.content}
            </span>
          ))}
        </Fragment>
      ))
    } catch {
      return code
    }
  }, [code, lang, highlighter])
}

function CodeBlock({ node }: { node?: Element }) {
  const child = node?.children[0]
  if (child?.type !== 'element' || child.tagName !== 'code') {
    return null
  }
  const language = String(child.properties.className ?? '').replace(/^language-/, '')
  const code = child.children
    .map((n) => (n.type === 'text' ? n.value : ''))
    .join('')
    .replace(/\n$/, '')
  return (
    <div className="chat-code">
      <div className="chat-code-heading">
        <span className="truncate">{language || 'text'}</span>
        <CopyButton value={code} label="Copy code" />
      </div>
      <pre>
        <code>
          <CodeText code={code} language={language} />
        </code>
      </pre>
    </div>
  )
}

const components: Partial<Components> = {
  pre: CodeBlock,
  table: ({ children }: { children?: ReactNode }) => (
    <div className="chat-table">
      <table>{children}</table>
    </div>
  ),
  a: ({ href, children }: { href?: string; children?: ReactNode }) =>
    href && /^https?:\/\//i.test(href) ? (
      <a href={href} title={href} target="_blank" rel="noreferrer noopener">
        {children}
      </a>
    ) : (
      <span title={href}>{children}</span>
    ),
  img: ({ alt }: { alt?: string }) => <span>{alt || '[Image]'}</span>
}

function renderBlocks(html: string, start: number) {
  if (!html) {
    return []
  }
  const tree = sanitize(fromHtml(html, { fragment: true }))
  if (tree.type !== 'root') {
    return []
  }
  return tree.children
    .filter((n) => n.type !== 'text' || n.value.trim())
    .map((node, index) => (
      <Fragment key={start + index}>
        {toJsxRuntime(node, { Fragment, jsx, jsxs, components, passNode: true })}
      </Fragment>
    ))
}

// Words promotes completed blocks to stable HTML. Keep the same React keys when the tail becomes stable.
function createRenderer() {
  let session: ReturnType<typeof createHtmlSession> | undefined
  let stable: Array<ReactNode> = []
  let revision = 0
  return (text: string, streaming: boolean) => {
    try {
      session ??= createHtmlSession()
      const update = session.render(text, { cjk: true, incomplete: streaming })
      if (update.revision !== revision) {
        if (update.reset || update.revision !== revision + 1) {
          stable = renderBlocks(update.stable, 0)
        } else if (update.addition) {
          stable = [...stable, ...renderBlocks(update.addition, stable.length)]
        }
        revision = update.revision
      }
      return [...stable, ...renderBlocks(update.pending, stable.length)]
    } catch {
      session = undefined
      revision = 0
      stable = []
      return <div className="whitespace-pre-wrap">{text}</div>
    }
  }
}

export const ChatMarkdown = memo(function ChatMarkdown({
  text,
  streaming = false
}: {
  text: string
  streaming?: boolean
}) {
  const [render] = useState(createRenderer)
  return <div className="chat-markdown">{render(text, streaming)}</div>
})
