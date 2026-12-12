import { expect, test } from 'bun:test'
import { throws } from 'node:assert/strict'
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { shortcutIds } from '../../shared/shortcuts'
import { AcpProviderStore } from '../acp/providers'
import { decodeSettings, emptyFile, parseJson } from './document'
import { SettingsStore } from './store'

async function withSettings(run: (store: SettingsStore) => void | Promise<void>) {
  const root = mkdtempSync(join(tmpdir(), 'spark-settings-'))
  try {
    const store = new SettingsStore(join(root, 'home'), join(root, 'user'))
    mkdirSync(store.userData)
    await run(store)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

function read(path: string) {
  return readFileSync(path, 'utf8')
}
function reopen(store: SettingsStore) {
  return new SettingsStore(store.home, store.userData)
}

test('creates sparse defaults and a schema covering every shortcut', () =>
  withSettings((store) => {
    const start = store.initialize()
    expect(parseJson(read(store.path))).toEqual(emptyFile)
    expect(read(store.backup)).toEqual(read(store.path))
    const schema = read(join(store.home, 'settings.schema.json'))
    expect(schema.includes('"description"')).toEqual(false)
    for (const id of shortcutIds) {
      expect(schema.includes('"' + id + '"')).toEqual(true)
    }
    const updated = store.update(start.revision, {
      theme: 'dark',
      submitWithModEnter: true,
      shortcuts: { undo: [] }
    })
    expect(updated.theme).toEqual('dark')
    expect(parseJson(read(store.path))).toEqual({
      ...emptyFile,
      appearance: { theme: 'dark' },
      chat: { submitWithModEnter: true },
      shortcuts: { undo: [] }
    })
    store.update(updated.revision, { theme: 'system', submitWithModEnter: false, shortcuts: {} })
    expect(parseJson(read(store.path))).toEqual(emptyFile)
  }))

test('follow-up behavior and alternate send bindings round-trip through settings', () =>
  withSettings((store) => {
    const start = store.initialize()
    expect(start.followUpBehavior).toEqual('queue')
    const next = store.update(start.revision, {
      followUpBehavior: 'steer',
      shortcuts: { submitAlternate: ['Mod+J', 'Mod+J'] }
    })
    expect(next.followUpBehavior).toEqual('steer')
    expect(next.shortcuts.submitAlternate).toEqual(['Mod+J'])
    expect(reopen(store).initialize().followUpBehavior).toEqual('steer')
    throws(() => decodeSettings({ chat: { followUpBehavior: 'cancel' } }, {}))
    store.update(next.revision, { followUpBehavior: 'queue', shortcuts: {} })
    expect(parseJson(read(store.path))).toEqual(emptyFile)
  }))

test('imports legacy preferences and providers once without copying secret values to the home', () =>
  withSettings(async (store) => {
    const old = join(store.userData, 'acp-settings.json')
    const secret = 'encrypted-token'
    writeFileSync(
      old,
      JSON.stringify({
        defaultProviderId: 'codex',
        overrides: {
          codex: {
            customCommand: 'test-command',
            environment: [
              { name: 'TOKEN', secret: true, value: secret },
              { name: 'MODE', secret: false, value: 'test' }
            ]
          }
        }
      })
    )
    const first = store.initialize({
      theme: 'light',
      submitWithModEnter: true,
      shortcuts: { toggleSidebar: ['Mod+K'] }
    })
    expect(first.error).toEqual(null)
    expect(first.review).toEqual(null)
    expect(first.shortcuts).toEqual({ toggleSidebar: ['Mod+K'] })
    for (const path of [store.path, store.backup]) {
      expect(read(path).includes(secret)).toEqual(false)
    }
    expect(read(old).includes(secret)).toEqual(true)
    const reopened = reopen(store)
    const next = reopened.initialize({ theme: 'dark' })
    expect(next.theme).toEqual('light')
    expect(next.review).toEqual(null)
    const providers = new AcpProviderStore(reopened, {
      resolveBinary: (name) => (name === 'test-command' ? '/local/test-command' : null),
      readVersion: () => Promise.resolve(null),
      secretStorage: { encrypt: (value) => value, decrypt: (value) => 'unlocked-' + value }
    })
    expect((await providers.resolveLaunchSpec())?.env['TOKEN']).toEqual('unlocked-' + secret)
    expect((await providers.listCatalog()).providers[0].environment[0].value).toEqual(null)
    reopened.action(next.revision, 'reset')
    const after = reopen(store)
    expect(after.initialize({ theme: 'dark' }).theme).toEqual('system')
    expect(after.providers.overrides).toEqual({})
  }))

test('retains unknown keys on nested edits and preserves unassigned actions', () =>
  withSettings(async (store) => {
    store.initialize()
    writeFileSync(
      store.path,
      JSON.stringify({
        future: true,
        appearance: { scale: 2 },
        shortcuts: { nextVersion: ['F12'], undo: [] },
        providers: {
          overrides: {
            pi: { limit: 77, environment: [{ name: 'EXAMPLE', value: 'ok', extra: 'hi' }] }
          }
        }
      })
    )
    const review = store.reload()
    const accepted = store.action(review.revision, 'approve')
    expect(accepted.warning?.includes('appearance.scale')).toEqual(true)
    const updated = store.update(accepted.revision, { theme: 'light', shortcuts: { undo: [] } })
    expect(updated.shortcuts).toEqual({ undo: [] })
    const providers = new AcpProviderStore(store, { resolveBinary: () => null })
    await providers.updateProviderConfig({ id: 'pi', accent: 'blue' })
    expect(parseJson(read(store.path))).toEqual({
      ...emptyFile,
      future: true,
      appearance: { scale: 2, theme: 'light' },
      shortcuts: { nextVersion: ['F12'], undo: [] },
      providers: {
        overrides: {
          pi: {
            limit: 77,
            accent: 'blue',
            environment: [{ name: 'EXAMPLE', value: 'ok', extra: 'hi' }]
          }
        }
      }
    })
  }))

test('invalid input never partly applies and recovery saves the exact broken file', () =>
  withSettings((store) => {
    store.initialize({ theme: 'dark' })
    const good = read(store.path)
    for (const text of [
      '{"chat":',
      'null',
      '{"chat":{"submitWithModEnter":"yes"}}',
      '{"appearance":{"theme":"blue"}}',
      '{"shortcuts":{"toggleSidebar":["X"]}}',
      '{"shortcuts":{"toggleSidebar":["Mod+Foo"]}}',
      '{"shortcuts":{"toggleSidebar":["Mod+F"]}}',
      '{"providers":{"defaultProviderId":"pi"}}'
    ]) {
      writeFileSync(store.path, text)
      const result = store.reload()
      expect(Boolean(result.error)).toEqual(true)
      expect(result.source).toEqual('last-good')
      expect(result.theme).toEqual('dark')
      expect(read(store.backup)).toEqual(good)
      throws(() => store.update(result.revision, { theme: 'light' }), /Resolve/)
      expect(read(store.path)).toEqual(text)
    }
    const broken = read(store.path)
    const restarted = reopen(store)
    const initial = restarted.initialize()
    expect(initial.source).toEqual('last-good')
    expect(initial.theme).toEqual('dark')
    const restored = restarted.action(initial.revision, 'restore')
    expect(restored.error).toEqual(null)
    expect(read(store.path)).toEqual(good)
    const copies = readdirSync(store.home).filter((name) => name.startsWith('settings.backup-'))
    expect(copies.map((name) => read(join(store.home, name)))).toEqual([broken])
  }))

test('a broken backup falls back to defaults without rewriting the edited file', () =>
  withSettings((store) => {
    store.initialize({ theme: 'light' })
    writeFileSync(store.path, 'broken')
    writeFileSync(store.backup, 'also broken')
    const next = reopen(store)
    const result = next.initialize()
    expect(result.source).toEqual('defaults')
    expect(result.theme).toEqual('system')
    expect(read(store.path)).toEqual('broken')
    throws(() => next.action(result.revision, 'restore'), /No valid/)
    writeFileSync(store.path, '{"appearance":{"theme":"dark"}}')
    expect(next.reload().error).toEqual(null)
    expect(read(store.backup)).toEqual(read(store.path))
  }))

function runtime(customCommand: string) {
  return JSON.stringify({ providers: { overrides: { pi: { customCommand } } } })
}

test('a stale UI or approval cannot overwrite an external edit even before file notifications arrive', () =>
  withSettings((store) => {
    const first = store.initialize()
    const external = '{"chat":{"submitWithModEnter":true}}'
    writeFileSync(store.path, external)
    throws(() => store.update(first.revision, { theme: 'light' }), /changed on disk/)
    expect(read(store.path)).toEqual(external)
    writeFileSync(store.path, runtime('a'))
    const pending = store.reload()
    writeFileSync(store.path, runtime('b'))
    throws(() => store.action(pending.revision, 'approve'), /changed on disk/)
    expect(store.providers.overrides).toEqual({})
    expect(store.snapshot().review).toEqual('pi')
  }))

test('untrusted runtime changes cannot trigger discovery, including via a modified recovery copy', () =>
  withSettings(async (store) => {
    store.initialize({ theme: 'light' })
    const raw = JSON.stringify({
      appearance: { theme: 'dark' },
      providers: { overrides: { grok: { environment: [{ name: 'PATH', value: '/new' }] } } }
    })
    writeFileSync(store.path, raw)
    const pending = store.reload()
    expect(pending.theme).toEqual('light')
    expect(pending.review).toEqual('grok')
    expect(read(store.backup) === raw).toEqual(false)
    writeFileSync(store.backup, raw)
    const next = reopen(store)
    const review = next.initialize()
    expect(review.source).toEqual('defaults')
    const inspected: Array<string> = []
    const providers = new AcpProviderStore(next, {
      resolveBinary: (_, path) => {
        inspected.push(path)
        return null
      }
    })
    await providers.listCatalog()
    expect(inspected).toEqual([])
    expect(next.action(review.revision, 'approve').theme).toEqual('dark')
    await providers.listCatalog()
    expect(inspected.includes('/new')).toEqual(true)
    expect(reopen(store).initialize().review).toEqual(null)
  }))

test('provider environment, models and defaults are validated together', () => {
  const invalid = [
    { environment: [{ name: 'PATH', secret: true }] },
    { environment: [{ name: 'TOKEN', secret: true, value: 'raw' }] },
    {
      environment: [
        { name: 'A', value: '1' },
        { name: 'a', value: '2' }
      ]
    },
    { environment: [{ name: 'MISSING', secret: true }] },
    {
      models: [
        { id: 'm', hidden: false, favorite: true },
        { id: 'm', hidden: true, favorite: false }
      ]
    }
  ]
  for (const pi of invalid) {
    throws(() => decodeSettings({ providers: { overrides: { pi } } }, {}))
  }
})

test('normalizes equivalent shortcuts on the host platform and rejects contextual conflicts', () => {
  const shortcuts = { toggleSidebar: ['Mod+K', 'Cmd+K', 'Ctrl+K'] }
  expect(decodeSettings({ shortcuts }, {}, 'mac').shortcuts.toggleSidebar).toEqual([
    'Mod+K',
    'Control+K'
  ])
  expect(decodeSettings({ shortcuts }, {}, 'linux').shortcuts.toggleSidebar).toEqual([
    'Mod+K',
    'Meta+K'
  ])
  expect(
    decodeSettings({ shortcuts: { insertLineBreak: ['Cmd+Enter'] } }, {}, 'mac').shortcuts
  ).toEqual({
    insertLineBreak: ['Mod+Enter'],
    submitAlternate: []
  })
  throws(
    () =>
      decodeSettings(
        { shortcuts: { submitAlternate: ['Mod+Enter'], submitMessage: ['Cmd+Enter'] } },
        {},
        'mac'
      ),
    /submitAlternate/
  )
  expect(
    decodeSettings({ shortcuts: { renameSession: ['F2'], renameTerminal: ['F2'] } }, {}).shortcuts
  ).toEqual({})
})

test('atomic external saves notify subscribers and UI writes do not create feedback loops', () =>
  withSettings(async (store) => {
    store.initialize()
    const stop = store.watch()
    const events = store.changes()
    try {
      await events.next()
      const temp = join(store.home, 'edit.tmp')
      writeFileSync(temp, '{"appearance":{"theme":"dark"}}')
      renameSync(temp, store.path)
      const change = await Promise.race([events.next(), delay(2500).then(() => null)])
      expect(change?.value?.theme).toEqual('dark')
      const updated = store.update(store.snapshot().revision, { theme: 'light' })
      await delay(800)
      expect(store.snapshot().revision).toEqual(updated.revision)
    } finally {
      stop()
      await events.return(undefined)
    }
  }))

test('a provider editor opened before an external change cannot overwrite it', () =>
  withSettings((store) => {
    const first = store.initialize()
    writeFileSync(
      store.path,
      JSON.stringify({ providers: { overrides: { pi: { displayName: 'New name' } } } })
    )
    const applied = store.reload()
    throws(() => store.assertProviderVersion(first.providerVersion), /Reopen/)
    store.assertProviderVersion(applied.providerVersion)
    expect(store.providers.overrides.pi?.displayName).toEqual('New name')
  }))

test('a failed save keeps the active preferences and recovery copy unchanged', () =>
  withSettings((store) => {
    const first = store.initialize({ theme: 'dark' })
    const before = read(store.path)
    chmodSync(store.path, 0o400)
    try {
      if (process.getuid?.() !== 0 && process.platform !== 'win32') {
        throws(() => store.update(first.revision, { theme: 'light' }))
        expect(store.snapshot().theme).toEqual('dark')
        expect(read(store.backup)).toEqual(before)
        expect(read(store.path)).toEqual(before)
      }
    } finally {
      chmodSync(store.path, 0o600)
    }
    expect(store.update(first.revision, { theme: 'light' }).theme).toEqual('light')
  }))

test('deleting the file uses built-in defaults without repeating migration', () =>
  withSettings((store) => {
    store.initialize({ theme: 'light', shortcuts: { undo: [] } })
    rmSync(store.path)
    const next = reopen(store).initialize({ theme: 'dark' })
    expect(next.theme).toEqual('system')
    expect(next.shortcuts).toEqual({})
    expect(parseJson(read(store.path))).toEqual(emptyFile)
  }))
