import { expect, test } from 'bun:test'
import { findUrlAtOffset } from './terminal-links'

test('findUrlAtOffset detects bare HTTP and HTTPS URLs at character offsets', () => {
  const line = 'open https://example.com/docs/intro and http://localhost:5173/path?a=1'
  expect(findUrlAtOffset(line, 5)).toEqual('https://example.com/docs/intro')
  expect(findUrlAtOffset(line, 24)).toEqual('https://example.com/docs/intro')
  expect(findUrlAtOffset(line, 40)).toEqual('http://localhost:5173/path?a=1')
  expect(findUrlAtOffset(line, 0)).toEqual(null)
  expect(findUrlAtOffset(line, 36)).toEqual(null)
})

test('findUrlAtOffset strips trailing punctuation and unmatched closing brackets', () => {
  const sentence = 'Visit (https://example.com/a_(b)), or https://xtermjs.org/.'
  expect(findUrlAtOffset(sentence, 7)).toEqual('https://example.com/a_(b)')
  expect(findUrlAtOffset(sentence, 38)).toEqual('https://xtermjs.org/')
  expect(findUrlAtOffset(sentence, sentence.length - 1)).toEqual(null)
})

test('findUrlAtOffset returns null for out-of-bounds offsets', () => {
  const line = 'https://example.com'
  expect(findUrlAtOffset(line, -1)).toEqual(null)
  expect(findUrlAtOffset(line, line.length)).toEqual(null)
})
