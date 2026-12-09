import { expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AcpProviderStore } from './providers'

function withTempSettings(run: (settingsPath: string) => Promise<void> | void): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'spark-lance-acp-providers-'))
  return Promise.resolve(run(join(dir, 'acp-settings.json'))).finally(() => {
    rmSync(dir, { recursive: true, force: true })
  })
}

test('classifies native grok, npx-bridged codex/pi, and persists default + overrides', async () => {
  await withTempSettings(async (settingsPath) => {
    const installed = new Map<string, string>([
      ['grok', '/usr/local/bin/grok'],
      ['codex', '/usr/local/bin/codex'],
      ['pi', '/usr/local/bin/pi'],
      ['npx', '/usr/local/bin/npx']
    ])

    const store = new AcpProviderStore(settingsPath, {
      resolveBinary: (cmd) => installed.get(cmd) ?? null,
      readVersion: (bin) =>
        Promise.resolve(
          bin.endsWith('/grok')
            ? 'grok 2.0.15'
            : bin.endsWith('/codex')
              ? 'codex-cli 0.175.0'
              : bin.endsWith('/pi')
                ? '1.8.0'
                : null
        )
    })

    const catalog = await store.listCatalog()
    expect(catalog.defaultProviderId).toEqual('grok')

    const grok = catalog.providers.find((item) => item.id === 'grok')
    expect(grok?.availability).toEqual('ready')
    expect(grok?.resolvedCommand).toEqual('/usr/local/bin/grok')
    expect(grok?.resolvedArgs).toEqual(['agent', 'stdio'])
    expect(grok?.detectedVersion).toEqual('grok 2.0.15')

    const codex = catalog.providers.find((item) => item.id === 'codex')
    expect(codex?.availability).toEqual('adapter_npx')
    expect(codex?.resolvedCommand).toEqual('/usr/local/bin/npx')
    expect(codex?.resolvedArgs).toEqual(['-y', '@zed-industries/codex-acp'])

    const pi = catalog.providers.find((item) => item.id === 'pi')
    expect(pi?.availability).toEqual('adapter_npx')
    expect(pi?.resolvedArgs).toEqual(['-y', 'pi-acp'])

    const claude = catalog.providers.find((item) => item.id === 'claude')
    expect(claude?.availability).toEqual('missing')

    store.setDefaultProvider('codex')
    await store.updateProviderConfig({
      id: 'custom',
      enabled: true,
      customCommand: 'grok',
      customArgs: ['--custom']
    })

    const reloaded = new AcpProviderStore(settingsPath, {
      resolveBinary: (cmd) => installed.get(cmd) ?? null,
      readVersion: () => Promise.resolve(null)
    })
    const reloadedCatalog = await reloaded.listCatalog()
    expect(reloadedCatalog.defaultProviderId).toEqual('codex')
    const custom = reloadedCatalog.providers.find((item) => item.id === 'custom')
    expect(custom?.enabled).toEqual(true)
    expect(custom?.availability).toEqual('ready')
    expect(custom?.resolvedCommand).toEqual('/usr/local/bin/grok')
    expect(custom?.resolvedArgs).toEqual(['--custom'])
  })
})

test('prefers bunx over npx when both are available for bridged adapters', async () => {
  await withTempSettings(async (settingsPath) => {
    const installed = new Map<string, string>([
      ['codex', '/usr/local/bin/codex'],
      ['pi', '/usr/local/bin/pi'],
      ['bunx', '/opt/homebrew/bin/bunx'],
      ['npx', '/usr/local/bin/npx']
    ])

    const store = new AcpProviderStore(settingsPath, {
      resolveBinary: (cmd) => installed.get(cmd) ?? null,
      readVersion: () => Promise.resolve('1.0.0')
    })

    const catalog = await store.listCatalog()
    const codex = catalog.providers.find((item) => item.id === 'codex')
    expect(codex?.availability).toEqual('adapter_npx')
    expect(codex?.resolvedCommand).toEqual('/opt/homebrew/bin/bunx')
    expect(codex?.resolvedArgs).toEqual(['@zed-industries/codex-acp'])

    const pi = catalog.providers.find((item) => item.id === 'pi')
    expect(pi?.availability).toEqual('adapter_npx')
    expect(pi?.resolvedCommand).toEqual('/opt/homebrew/bin/bunx')
    expect(pi?.resolvedArgs).toEqual(['pi-acp'])
  })
})
