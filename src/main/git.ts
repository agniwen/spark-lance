import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, rmdirSync, writeFileSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path'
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

// Discover repositories without following symlinks, opening unrelated linked
// worktrees or recursively walking dependency trees.
export async function discoverRepositories(root: string): Promise<Array<GitRepoInfoDto>> {
  const repos: Array<GitRepoInfoDto> = []
  const ignored = new Set(['node_modules', 'vendor', 'target', 'dist', 'build'])
  async function visit(path: string, depth: number) {
    const entries = await readdir(path, { withFileTypes: true }).catch(() => [])
    const git = entries.find((entry) => entry.name === '.git')
    if (git) {
      if (!depth || git.isDirectory()) {
        const info = await getGitRepoInfo(path)
        if (info.isGitRepo) {
          repos.push(info)
        }
      }
      return
    }
    if (depth >= 2) {
      return
    }
    const dirs = entries.filter(
      (entry) => entry.isDirectory() && !entry.name.startsWith('.') && !ignored.has(entry.name)
    )
    dirs.sort((a, b) => a.name.localeCompare(b.name))
    for (const entry of dirs) {
      await visit(join(path, entry.name), depth + 1)
    }
  }
  await visit(root, 0)
  return repos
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

async function resolveUniqueBranchName(repoRoots: Array<string>, slug: string): Promise<string> {
  const baseName = `spark/${sanitizeBranchSlug(slug)}`
  const existingRaw = (
    await Promise.all(
      repoRoots.map((repoRoot) =>
        runGit(repoRoot, ['for-each-ref', '--format=%(refname:short)', 'refs/heads/spark']).catch(
          () => ''
        )
      )
    )
  ).join('\n')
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
  return createManagedWorkspace({ ...input, repositories: [input] })
}

export async function createManagedWorkspace(input: {
  readonly sessionId: string
  readonly projectRoot?: string | null
  readonly repositories: ReadonlyArray<{ repoRoot: string; baseBranch: string }>
  readonly slug: string
  readonly baseDir?: string
}) {
  if (!/^[a-z0-9_-]+$/i.test(input.sessionId)) {
    throw new Error('Invalid workspace id')
  }
  const roots = input.repositories.map((repo) => repo.repoRoot)
  if (!roots.length || new Set(roots).size !== roots.length) {
    throw new Error('Choose distinct repositories.')
  }
  const baseDir = input.baseDir ?? defaultManagedWorktreeBaseDir()
  const sessionBucket = join(baseDir, input.sessionId)
  const branch = await resolveUniqueBranchName(roots, input.slug)
  const worktrees: Array<{ repoRoot: string; worktreePath: string }> = []
  const names = new Set<string>()
  // Resolve every base before creating anything. Repositories can have
  // different default branches even when they share a workspace branch.
  const commits = await Promise.all(
    input.repositories.map(async ({ repoRoot, baseBranch }) =>
      (
        await runGit(repoRoot, [
          'rev-parse',
          '--verify',
          '--end-of-options',
          baseBranch + '^{commit}'
        ])
      ).trim()
    )
  )
  mkdirSync(sessionBucket, { recursive: true })
  // Prevent macOS Spotlight from indexing managed worktrees. / 在 macOS 上阻止 Spotlight 索引托管 worktree。
  if (process.platform === 'darwin') {
    writeFileSync(join(baseDir, '.metadata_never_index'), '')
  }
  try {
    for (const [index, repoRoot] of roots.entries()) {
      const nested = input.projectRoot ? relative(input.projectRoot, repoRoot) : ''
      const name =
        roots.length > 1 &&
        nested !== '..' &&
        nested &&
        !nested.startsWith('..' + sep) &&
        !isAbsolute(nested)
          ? nested
          : basename(repoRoot)
      if (!name || name === '.' || name === '..') {
        throw new Error('Invalid repository name.')
      }
      let folder = name
      for (let suffix = 2; names.has(folder.toLowerCase()); suffix++) {
        folder = name + '-' + suffix
      }
      names.add(folder.toLowerCase())
      const worktreePath = join(sessionBucket, folder)
      await runGit(repoRoot, ['worktree', 'add', '-b', branch, worktreePath, commits[index]])
      worktrees.push({ repoRoot, worktreePath })
    }
  } catch (error) {
    // Never force remove files a user or a checkout hook may have changed.
    for (const [index, entry] of worktrees.entries()) {
      try {
        await removeManagedWorktree(entry.repoRoot, entry.worktreePath, false)
        await runGit(entry.repoRoot, ['update-ref', '-d', 'refs/heads/' + branch, commits[index]])
      } catch {
        // Preserve a modified checkout or branch.
      }
    }
    throw error
  }
  return {
    worktreePath: worktrees.length === 1 ? worktrees[0].worktreePath : sessionBucket,
    branch,
    worktrees
  }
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
    rmdirSync(bucket)
  } catch {
    // Ignore when bucket is non-empty or already removed. / 非空或已删除时忽略。
  }
  return true
}
