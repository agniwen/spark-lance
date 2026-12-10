import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, rename, rm } from 'node:fs/promises'
import { statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

function npmInstallError(error: unknown): Error {
  if (error instanceof Error && 'killed' in error && error.killed === true) {
    return new Error('ACP bridge installation timed out.')
  }
  const stderr =
    error instanceof Error && 'stderr' in error && typeof error.stderr === 'string'
      ? error.stderr
      : ''
  const detail = stderr
    .split(/\r?\n/)
    .map((line) => line.replace(/^npm (?:error|ERR!)\s*/i, '').trim())
    .find((line) => line && !/^(code |errno |syscall |A complete log)/i.test(line))
  return new Error(
    detail?.replaceAll(/(https?:\/\/)[^/\s@]+@/g, '$1').slice(0, 220) ||
      'npm could not install the ACP bridge. Try again.'
  )
}

export interface BridgePackage {
  readonly name: string
  readonly version: string
  readonly omitOptional?: boolean
}

export function managedBridgeEntry(prefix: string, bridge: BridgePackage): string | null {
  const entry = join(prefix, 'node_modules', bridge.name, 'dist', 'index.js')
  return statSync(entry, { throwIfNoEntry: false })?.isFile() ? entry : null
}

export function npmInstallCommand(
  npmPath: string,
  nodePath: string
): { command: string; args: Array<string> } | null {
  if (process.platform !== 'win32' || !/\.(cmd|bat)$/i.test(npmPath)) {
    return { command: npmPath, args: [] }
  }

  const npmCli = join(dirname(npmPath), 'node_modules', 'npm', 'bin', 'npm-cli.js')
  return statSync(npmCli, { throwIfNoEntry: false })?.isFile()
    ? { command: nodePath, args: [npmCli] }
    : null
}

export async function installManagedBridge(
  prefix: string,
  bridge: BridgePackage,
  npm: { command: string; args: ReadonlyArray<string> },
  env: NodeJS.ProcessEnv,
  cacheDirectory?: string
): Promise<void> {
  if (managedBridgeEntry(prefix, bridge)) {
    return
  }

  const parent = dirname(prefix)
  await mkdir(parent, { recursive: true, mode: 0o700 })
  const staging = await mkdtemp(join(parent, '.install-'))
  try {
    await execFileAsync(
      npm.command,
      [
        ...npm.args,
        'install',
        '--prefix',
        staging,
        '--no-save',
        '--no-audit',
        '--no-fund',
        '--ignore-scripts',
        ...(bridge.omitOptional ? ['--omit=optional'] : []),
        ...(cacheDirectory ? ['--cache', cacheDirectory] : []),
        `${bridge.name}@${bridge.version}`
      ],
      { cwd: staging, env, timeout: 300_000, maxBuffer: 1024 * 1024, windowsHide: true }
    ).catch((error: unknown) => {
      throw npmInstallError(error)
    })
    if (!managedBridgeEntry(staging, bridge)) {
      throw new Error('The installed package did not contain its ACP executable.')
    }

    try {
      await rename(staging, prefix)
    } catch (error) {
      if (!managedBridgeEntry(prefix, bridge)) {
        throw error
      }
    }
  } finally {
    await rm(staging, { recursive: true, force: true }).catch(() => {})
  }
}
