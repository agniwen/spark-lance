import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { promisify } from 'node:util'
import type {
  GitDiffFileDto,
  GitDiffStatus,
  GitRepoDiffDto,
  GitRepoInfoDto,
  WorktreeInspectDto
} from '../shared/contract'
import { resolveSparkLanceHome } from './spark-lance-home'

const execFileAsync = promisify(execFile)
const MAX_GIT_BUFFER_BYTES = 10 * 1024 * 1024

function readStdoutFromError(error: unknown): string | null {
  if (typeof error !== 'object' || error === null || !('code' in error) || error.code !== 1) {
    return null
  }
  // `git diff --no-index` exits with code 1 when files differ, returning the patch on stdout.
  // `git diff --no-index` 在文件存在差异时会以状态码 1 退出，并将 patch 输出到 stdout。
  if ('stdout' in error) {
    if (typeof error.stdout === 'string') {
      return error.stdout
    }
    if (Buffer.isBuffer(error.stdout)) {
      return error.stdout.toString('utf8')
    }
  }
  return null
}

async function runGit(
  cwd: string,
  args: ReadonlyArray<string>,
  allowDiffExitOne = false
): Promise<string> {
  try {
    const { stdout } = await execFileAsync('git', [...args], {
      cwd,
      maxBuffer: MAX_GIT_BUFFER_BYTES,
      encoding: 'utf8'
    })
    return stdout
  } catch (error) {
    if (allowDiffExitOne) {
      const stdout = readStdoutFromError(error)
      if (stdout !== null) {
        return stdout
      }
    }
    throw error
  }
}

async function isGitRepository(rootPath: string): Promise<boolean> {
  if (!existsSync(rootPath)) {
    return false
  }
  try {
    const output = await runGit(rootPath, ['rev-parse', '--is-inside-work-tree'])
    return output.trim() === 'true'
  } catch {
    return false
  }
}

export async function getGitRepoInfo(rootPath: string): Promise<GitRepoInfoDto> {
  const isGitRepo = await isGitRepository(rootPath)
  if (!isGitRepo) {
    return { rootPath, isGitRepo: false, currentBranch: null, branches: [] }
  }

  const [headRaw, branchesRaw] = await Promise.all([
    runGit(rootPath, ['rev-parse', '--abbrev-ref', 'HEAD']).catch(() => ''),
    runGit(rootPath, ['for-each-ref', '--format=%(refname:short)', 'refs/heads']).catch(() => '')
  ])

  const currentBranch = headRaw.trim() || null
  const branches = branchesRaw
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)

  return { rootPath, isGitRepo: true, currentBranch, branches }
}

function mapPorcelainStatus(xy: string): GitDiffStatus {
  if (xy === '??') {
    return 'untracked'
  }
  if (xy.includes('R')) {
    return 'renamed'
  }
  if (xy.includes('A')) {
    return 'added'
  }
  if (xy.includes('D')) {
    return 'deleted'
  }
  return 'modified'
}

interface PatchLineCounts {
  readonly additions: number
  readonly deletions: number
}

function countPatchLines(patch: string): PatchLineCounts {
  let additions = 0
  let deletions = 0
  for (const line of patch.split('\n')) {
    if (line.startsWith('+') && !line.startsWith('+++')) {
      additions += 1
    } else if (line.startsWith('-') && !line.startsWith('---')) {
      deletions += 1
    }
  }
  return { additions, deletions }
}

function parsePorcelainEntries(
  raw: string
): Array<{ readonly path: string; readonly status: GitDiffStatus }> {
  const tokens = raw.split('\0').filter((entry) => entry.length > 0)
  const entries: Array<{ readonly path: string; readonly status: GitDiffStatus }> = []

  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index]
    const xy = token.slice(0, 2)
    const filePath = token.slice(3)
    const status = mapPorcelainStatus(xy)
    // Rename entries emit an extra NUL-separated original path immediately after.
    // 重命名条目在 NUL 分隔后紧跟原路径，这里跳过旧路径只保留新路径。
    if (status === 'renamed') {
      index += 1
    }
    if (filePath.length > 0) {
      entries.push({ path: filePath, status })
    }
  }

  return entries
}

async function hasHeadCommit(rootPath: string): Promise<boolean> {
  try {
    await runGit(rootPath, ['rev-parse', '--verify', 'HEAD'])
    return true
  } catch {
    return false
  }
}

export async function getGitDiff(rootPath: string): Promise<GitRepoDiffDto> {
  const repoName = basename(rootPath)
  const isGitRepo = await isGitRepository(rootPath)
  if (!isGitRepo) {
    return { rootPath, repoName, isGitRepo: false, branch: null, files: [] }
  }

  const [branchRaw, statusRaw, hasHead] = await Promise.all([
    runGit(rootPath, ['rev-parse', '--abbrev-ref', 'HEAD']).catch(() => ''),
    runGit(rootPath, ['status', '--porcelain=v1', '-z']),
    hasHeadCommit(rootPath)
  ])
  const branch = branchRaw.trim() || null
  const entries = parsePorcelainEntries(statusRaw)

  const files: Array<GitDiffFileDto> = await Promise.all(
    entries.map(async (entry) => {
      const patch =
        entry.status === 'untracked' || !hasHead
          ? await runGit(
              rootPath,
              ['diff', '--no-index', '--', '/dev/null', entry.path],
              true
            ).catch(() => '')
          : await runGit(rootPath, ['diff', 'HEAD', '--', entry.path], true).catch(() => '')
      const { additions, deletions } = countPatchLines(patch)
      return {
        path: entry.path,
        status: entry.status,
        additions,
        deletions,
        patch
      }
    })
  )

  return { rootPath, repoName, isGitRepo: true, branch, files }
}

function sanitizeBranchSlug(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .replaceAll(/[^a-z0-9-]+/g, '-')
    .replaceAll(/^-+|-+$/g, '')
    .slice(0, 40)
  return cleaned || 'session'
}

export function defaultManagedWorktreeBaseDir(): string {
  return join(resolveSparkLanceHome(), 'worktrees')
}

export interface CreateManagedWorktreeInput {
  readonly sessionId: string
  readonly repoRoot: string
  readonly baseBranch: string
  readonly slug: string
  readonly baseDir?: string
}

async function resolveUniqueBranchName(repoRoot: string, slug: string): Promise<string> {
  const baseName = `spark/${sanitizeBranchSlug(slug)}`
  const existingRaw = await runGit(repoRoot, [
    'for-each-ref',
    '--format=%(refname:short)',
    'refs/heads/spark'
  ]).catch(() => '')
  const existing = new Set(existingRaw.split('\n').map((line) => line.trim()))
  if (!existing.has(baseName)) {
    return baseName
  }
  let suffix = 2
  while (existing.has(`${baseName}-${suffix}`)) {
    suffix += 1
  }
  return `${baseName}-${suffix}`
}

export async function createManagedWorktree(
  input: CreateManagedWorktreeInput
): Promise<{ readonly worktreePath: string; readonly branch: string }> {
  const baseDir = input.baseDir ?? defaultManagedWorktreeBaseDir()
  const sessionBucket = join(baseDir, input.sessionId)
  mkdirSync(sessionBucket, { recursive: true })

  // Prevent macOS Spotlight from indexing managed worktrees. / 在 macOS 上阻止 Spotlight 索引托管 worktree。
  if (process.platform === 'darwin') {
    mkdirSync(baseDir, { recursive: true })
    writeFileSync(join(baseDir, '.metadata_never_index'), '')
  }

  const repoName = basename(input.repoRoot)
  const worktreePath = join(sessionBucket, repoName)
  const branch = await resolveUniqueBranchName(input.repoRoot, input.slug)

  await runGit(input.repoRoot, ['worktree', 'add', '-b', branch, worktreePath, input.baseBranch])
  return { worktreePath, branch }
}

async function countUnmergedCommits(worktreePath: string): Promise<number> {
  try {
    // Count commits on the worktree branch not yet merged into any remote tracking branch.
    // 统计尚未合入远程追踪分支的提交数量，用于删除前二次确认。
    const aheadRaw = await runGit(worktreePath, [
      'rev-list',
      '--count',
      'HEAD',
      '--not',
      '--remotes'
    ])
    return Number.parseInt(aheadRaw.trim(), 10) || 0
  } catch {
    return 0
  }
}

export async function inspectManagedWorktree(worktreePath: string): Promise<WorktreeInspectDto> {
  if (!existsSync(worktreePath)) {
    return { path: worktreePath, exists: false, dirty: false, unmergedCommits: 0 }
  }

  const [statusRaw, unmergedCommits] = await Promise.all([
    runGit(worktreePath, ['status', '--porcelain']).catch(() => ''),
    countUnmergedCommits(worktreePath)
  ])
  const dirty = statusRaw.trim().length > 0

  return { path: worktreePath, exists: true, dirty, unmergedCommits }
}

export async function removeManagedWorktree(
  repoRoot: string,
  worktreePath: string,
  force: boolean
): Promise<boolean> {
  if (!existsSync(worktreePath)) {
    return false
  }
  const args = force
    ? ['worktree', 'remove', '--force', worktreePath]
    : ['worktree', 'remove', worktreePath]
  await runGit(repoRoot, args)

  // Clean up the empty session bucket folder if no worktrees remain inside.
  // 若会话目录下的 worktree 已全部移除，顺手清理空目录。
  const bucket = dirname(worktreePath)
  try {
    rmSync(bucket, { recursive: false })
  } catch {
    // Ignore when bucket is non-empty or already removed. / 非空或已删除时忽略。
  }
  return true
}
