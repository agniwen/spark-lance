import { expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'
import { ChatMarkdown } from './chat-markdown'
import { timeline, summarizeTools } from './chat-timeline'

test('renders CJK emphasis, tables, tasks and code as structured content', () => {
  const text =
    '## **中文。**示例\n\n|a|b|\n|---|---|\n|1|2|\n\n- [x] Done\n\n```ts\nconst n = 2\n```'
  const html = renderToStaticMarkup(<ChatMarkdown text={text} />)
  for (const part of [
    '<h2><strong>中文。</strong>示例</h2>',
    '<table>',
    '<td>2</td>',
    'checkbox',
    'Copy code',
    'const n = 2'
  ]) {
    expect(html.includes(part)).toEqual(true)
  }
})

test('agent content cannot embed active HTML, fetch images, or navigate to local files', () => {
  const text =
    '<script>alert(1)</script>\n\n![pixel](https://example.com/pixel) [local](file:///etc/passwd) [bad](javascript:alert) [web](https://example.com)'
  const html = renderToStaticMarkup(<ChatMarkdown text={text} />)
  expect(/<script|<img|file:|javascript:|\/pixel/.test(html)).toEqual(false)
  expect(html.includes('href="https://example.com"')).toEqual(true)
  expect(html.includes('target="_blank"')).toEqual(true)
})

test('only adjacent successful exploration is folded in the timeline', () => {
  const tool = {
    type: 'tool_call' as const,
    toolCallId: 'a',
    kind: 'read',
    title: 'Inspect',
    status: 'completed'
  }
  const rows = timeline([
    tool,
    { ...tool, toolCallId: 'b', kind: 'search' },
    { ...tool, toolCallId: 'c', status: 'failed' },
    { type: 'text', text: 'Next' },
    { ...tool, toolCallId: 'd' }
  ])
  expect(rows.map((row) => row.index)).toEqual([0, 2, 3, 4])
  expect(summarizeTools(rows[0].group ?? [])).toEqual('1 file read · 1 search')
})
