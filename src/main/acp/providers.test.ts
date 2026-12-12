import { SettingsStore } from '../settings/store'
import { expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { throws } from 'node:assert/strict'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { AcpProviderStore } from './providers'

async function withTempSettings(run: (root: string) => Promise<void>): Promise<void> {
  const root = mkdtempSync(join(tmpdir(), 'spark-lance-acp-providers-'))
  try {
    await run(root)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

test('only lists explicitly added providers even if their CLI or bridge is on PATH', async () => {
  await withTempSettings(async (root) => {
    const installed = new Map<string, string>([
      ['grok', '/usr/local/bin/grok'],
      ['codex', '/usr/local/bin/codex'],
      ['claude-agent-acp', '/usr/local/bin/claude-agent-acp'],
      ['npm', '/usr/local/bin/npm'],
      ['node', '/usr/local/bin/node']
    ])
    const deps = {
      toolsDirectory: join(root, 'tools'),
      resolveBinary: (cmd: string) => installed.get(cmd) ?? null,
      readVersion: () => Promise.resolve(null)
    }
    const store = new AcpProviderStore(openSettings(root), deps)
    const initial = await store.listCatalog()
    expect(initial.providers).toEqual([])
    expect(initial.defaultProviderId).toEqual(null)
    expect(initial.availableProviders.map(({ id }) => id)).toEqual([
      'grok',
      'codex',
      'pi',
      'claude',
      'opencode',
      'antigravity'
    ])
    expect(await store.resolveLaunchSpec('claude')).toEqual(null)

    await store.addProvider('grok')
    const catalog = await store.listCatalog()
    expect(catalog.providers.map(({ id, availability }) => [id, availability])).toEqual([
      ['grok', 'ready']
    ])
    expect(catalog.defaultProviderId).toEqual('grok')
    expect(await store.resolveLaunchSpec('codex')).toEqual(null)
    expect((await store.resolveLaunchSpec())?.args).toEqual(['agent', 'stdio'])

    await store.addProvider('claude')
    expect((await store.resolveLaunchSpec('claude'))?.command).toEqual(
      installed.get('claude-agent-acp')
    )
    store.removeProvider('claude')
    const reopened = new AcpProviderStore(openSettings(root), deps)
    expect((await reopened.listCatalog()).providers.map(({ id }) => id)).toEqual(['grok'])
    expect(await reopened.resolveLaunchSpec('claude')).toEqual(null)
  })
})

test('persists provider settings and only exposes saved secrets to that provider at launch', async () => {
  await withTempSettings(async (root) => {
    const settingsPath = join(root, 'settings.json')
    const deps = {
      toolsDirectory: join(root, 'tools'),
      resolveBinary: (command: string, path: string) =>
        command === 'grok' || command === 'pi-acp' || (command === 'other-acp' && path === '/test')
          ? `/test/${command}`
          : null,
      readVersion: () => Promise.resolve(null),
      secretStorage: {
        encrypt: (value: string) => Buffer.from(value).toString('base64'),
        decrypt: (value: string) => Buffer.from(value, 'base64').toString()
      }
    }
    const store = new AcpProviderStore(openSettings(root), deps)
    await store.addProvider('grok')
    await store.addProvider('pi')
    const models = [{ id: 'example/model', favorite: true, hidden: false }]
    const status = await store.updateProviderConfig({
      id: 'grok',
      displayName: ' My Grok ',
      accent: 'violet',
      customCommand: 'other-acp',
      customArgs: ['--test', 'value with spaces'],
      models,
      environment: [
        { name: 'PATH', secret: false, value: '/test' },
        { name: 'SPARK_TEST_PROVIDER_SECRET', secret: true, value: 'mock-private-value' }
      ]
    })
    expect(status.name).toEqual('My Grok')
    expect(status.environment[1]).toEqual({
      name: 'SPARK_TEST_PROVIDER_SECRET',
      secret: true,
      value: null
    })
    expect(readFileSync(settingsPath, 'utf8').includes('mock-private-value')).toEqual(false)

    const reopened = new AcpProviderStore(openSettings(root), deps)
    const saved = await reopened.updateProviderConfig({
      id: 'grok',
      environment: status.environment
    })
    expect(saved.models).toEqual(models)
    expect(saved.accent).toEqual('violet')
    const launch = await reopened.resolveLaunchSpec('grok')
    expect(launch?.args).toEqual(['--test', 'value with spaces'])
    expect(launch?.env['SPARK_TEST_PROVIDER_SECRET']).toEqual('mock-private-value')
    expect(launch?.redact?.('secret=mock-private-value')).toEqual('secret=[redacted]')
    expect((await reopened.resolveLaunchSpec('pi'))?.env['SPARK_TEST_PROVIDER_SECRET']).toEqual(
      undefined
    )

    await reopened.updateProviderConfig({
      id: 'grok',
      environment: [{ name: 'PATH', secret: false, value: '/test' }]
    })
    expect((await reopened.resolveLaunchSpec('grok'))?.env['SPARK_TEST_PROVIDER_SECRET']).toEqual(
      undefined
    )
  })
})

test('keeps explicit legacy settings and starts a managed bridge directly', async () => {
  await withTempSettings(async (root) => {
    const settingsPath = join(root, 'acp-settings.json')
    writeFileSync(
      settingsPath,
      JSON.stringify({
        defaultProviderId: 'grok',
        overrides: {
          pi: { enabled: false },
          custom: { enabled: true, customCommand: 'legacy-agent' }
        }
      })
    )

    const toolsDirectory = join(root, 'tools')
    const installed = new Map<string, string>([
      ['grok', '/usr/local/bin/grok'],
      ['codex', '/usr/local/bin/codex'],
      ['node', '/usr/local/bin/node']
    ])
    const store = new AcpProviderStore(openSettings(root), {
      toolsDirectory,
      resolveBinary: (cmd) => installed.get(cmd) ?? null,
      readVersion: () => Promise.resolve(null),
      installBridge: (prefix, bridge) => {
        const entry = join(prefix, 'node_modules', bridge.name, 'dist', 'index.js')
        mkdirSync(dirname(entry), { recursive: true })
        writeFileSync(entry, '')
        return Promise.resolve()
      }
    })

    const legacy = await store.listCatalog()
    expect(legacy.defaultProviderId).toEqual(null)
    expect(legacy.providers.map(({ id, enabled }) => [id, enabled])).toEqual([['pi', false]])

    const entry = join(
      toolsDirectory,
      'codex',
      '2.13.0',
      'node_modules',
      '@agentclientprotocol',
      'codex-acp',
      'dist',
      'index.js'
    )
    mkdirSync(dirname(entry), { recursive: true })
    writeFileSync(entry, '')
    await store.addProvider('codex')
    const launch = await store.resolveLaunchSpec('codex')
    expect(launch?.command).toEqual(installed.get('node'))
    expect(launch?.args).toEqual([entry])
    expect(launch?.env['CODEX_PATH']).toEqual(process.env['CODEX_PATH'] ?? installed.get('codex'))

    installed.set('npm', '/usr/local/bin/npm')
    expect(
      (await store.listCatalog()).providers.find(({ id }) => id === 'codex')?.canUpdateBridge
    ).toEqual(true)
    await store.installBridge('codex')
    const upgraded = await store.resolveLaunchSpec('codex')
    expect(upgraded?.args[0]?.includes('/2.13.1-preview.16/')).toEqual(true)
    expect(existsSync(entry)).toEqual(true)
    expect(
      (await store.listCatalog()).providers.find(({ id }) => id === 'codex')?.canUpdateBridge
    ).toEqual(false)

    await store.updateProviderConfig({
      id: 'codex',
      customCommand: 'grok',
      customArgs: ['--override']
    })
    expect((await store.resolveLaunchSpec('codex'))?.command).toEqual(installed.get('grok'))
    expect((await store.resolveLaunchSpec('codex'))?.args).toEqual(['--override'])
  })
})

test('adds a bridged provider only after installation succeeds and can retry a failed install', async () => {
  await withTempSettings(async (root) => {
    const installed = new Map([
      ['codex', '/usr/local/bin/codex'],
      ['npm', '/usr/local/bin/npm'],
      ['node', '/usr/local/bin/node']
    ])
    let attempts = 0
    const { promise: failingInstall, resolve: finishFailedInstall } = Promise.withResolvers<void>()
    const store = new AcpProviderStore(openSettings(root), {
      toolsDirectory: join(root, 'tools'),
      resolveBinary: (cmd) => installed.get(cmd) ?? null,
      readVersion: () => Promise.resolve(null),
      installBridge: async (prefix, bridge) => {
        attempts += 1
        if (attempts === 1) {
          await failingInstall
          throw new Error('Download failed')
        }

        const entry = join(prefix, 'node_modules', bridge.name, 'dist', 'index.js')
        mkdirSync(dirname(entry), { recursive: true })
        writeFileSync(entry, '')
      }
    })

    const firstAttempt = store
      .addProvider('codex')
      .catch((error: unknown) => (error instanceof Error ? error.message : String(error)))
    expect((await store.listCatalog()).providers).toEqual([])
    expect(await store.resolveLaunchSpec('codex')).toEqual(null)
    finishFailedInstall()
    expect(await firstAttempt).toEqual('Download failed')
    expect((await store.listCatalog()).providers).toEqual([])

    await Promise.all([store.addProvider('codex'), store.addProvider('codex')])
    expect(attempts).toEqual(2)
    expect(
      (await store.listCatalog()).providers.map(({ id, availability }) => [id, availability])
    ).toEqual([['codex', 'ready']])
    expect((await store.resolveLaunchSpec('codex'))?.command).toEqual('/usr/local/bin/node')
  })
})

test('development can clear only the selected bridge and use an empty cache when re-added', async () => {
  await withTempSettings(async (root) => {
    const installed = new Map([
      ['codex', '/usr/local/bin/codex'],
      ['npm', '/usr/local/bin/npm'],
      ['node', '/usr/local/bin/node']
    ])
    const toolsDirectory = join(root, 'tools')
    const cacheDirectory = join(toolsDirectory, 'codex', '.npm-cache')
    const otherProvider = join(toolsDirectory, 'pi')
    mkdirSync(otherProvider, { recursive: true })
    const coldInstalls: Array<boolean> = []
    const store = new AcpProviderStore(openSettings(root), {
      development: true,
      toolsDirectory,
      resolveBinary: (cmd) => installed.get(cmd) ?? null,
      readVersion: () => Promise.resolve(null),
      installBridge: (prefix, bridge, _npm, _env, cache) => {
        expect(cache).toEqual(cacheDirectory)
        coldInstalls.push(!existsSync(cacheDirectory))
        mkdirSync(cacheDirectory, { recursive: true })
        const entry = join(prefix, 'node_modules', bridge.name, 'dist', 'index.js')
        mkdirSync(dirname(entry), { recursive: true })
        writeFileSync(entry, '')
        return Promise.resolve()
      }
    })

    await store.addProvider('codex')
    expect((await store.listCatalog()).providers[0]?.canClearBridge).toEqual(true)
    store.removeProvider('codex')
    expect(existsSync(cacheDirectory)).toEqual(true)
    await store.addProvider('codex')
    expect(coldInstalls).toEqual([true])

    store.removeProvider('codex', true)
    expect(existsSync(join(toolsDirectory, 'codex'))).toEqual(false)
    expect(existsSync(otherProvider)).toEqual(true)
    expect((await store.listCatalog()).providers).toEqual([])
    await store.addProvider('codex')
    expect(coldInstalls).toEqual([true, true])

    const productionStore = new AcpProviderStore(openSettings(root), {
      toolsDirectory
    })
    expect(productionStore.canClearBridge('codex')).toEqual(false)
    throws(() => productionStore.removeProvider('codex', true), /only available in development/)
    expect(existsSync(cacheDirectory)).toEqual(true)
  })
})

function openSettings(root: string) {
  const settings = new SettingsStore(root, root)
  settings.initialize()
  return settings
}

test('native OpenCode and Antigravity use local ACP binaries without a bridge install', async () => {
  await withTempSettings(async (root) => {
    const store = new AcpProviderStore(openSettings(root), {
      resolveBinary: (command) =>
        ['agy', 'opencode'].includes(command) ? '/test/' + command : null,
      readVersion: async () => 'test',
      installBridge: async () => {
        throw new Error('Unexpected install')
      }
    })
    for (const [id, binary] of [
      ['antigravity', 'agy'],
      ['opencode', 'opencode']
    ] as const) {
      await store.addProvider(id)
      const spec = await store.resolveLaunchSpec(id)
      expect(spec?.command).toEqual('/test/' + binary)
      expect(spec?.args).toEqual(['acp'])
    }
    const missing = new AcpProviderStore(openSettings(root), { resolveBinary: () => null })
    expect(await missing.resolveLaunchSpec('opencode')).toEqual(null)
    expect(await missing.resolveLaunchSpec('antigravity')).toEqual(null)
  })
})
