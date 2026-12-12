import { expect, test } from 'bun:test'
import { rejects } from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import {
  createManagedWorktree,
  createManagedWorkspace,
  discoverRepositories,
  getGitDiff,
  getGitRepoInfo,
  inspectManagedWorktree,
  removeManagedWorktree
} from './git'

function initTempGitRepo(): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'spark-lance-git-')))
  execFileSync('git', ['init', '-b', 'main'], { cwd: dir })
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: dir })
  execFileSync('git', ['config', 'user.name', 'Test'], { cwd: dir })
  writeFileSync(join(dir, 'README.md'), 'hello\n')
  execFileSync('git', ['add', 'README.md'], { cwd: dir })
  execFileSync('git', ['commit', '-m', 'init'], { cwd: dir })
  return dir
}

test('getGitRepoInfo and getGitDiff report modified and untracked files', async () => {
  const repo = initTempGitRepo()
  try {
    const info = await getGitRepoInfo(repo)
    expect(info.isGitRepo).toEqual(true)
    expect(info.currentBranch).toEqual('main')
    expect(info.branches).toEqual(['main'])

    writeFileSync(join(repo, 'README.md'), 'hello\nworld\n')
    writeFileSync(join(repo, 'new-file.ts'), 'export const x = 1\n')

    const diff = await getGitDiff(repo)
    expect(diff.isGitRepo).toEqual(true)
    expect(diff.files.map((f) => [f.path, f.status])).toEqual([
      ['README.md', 'modified'],
      ['new-file.ts', 'untracked']
    ])
    expect(diff.files[0].additions).toEqual(1)
    expect(diff.files[1].patch.includes('export const x = 1')).toEqual(true)
  } finally {
    rmSync(repo, { recursive: true, force: true })
  }
})

test('createManagedWorktree, inspectManagedWorktree, and removeManagedWorktree work end-to-end', async () => {
  const repo = initTempGitRepo()
  const worktreeBase = realpathSync(mkdtempSync(join(tmpdir(), 'spark-lance-wt-')))
  try {
    const created = await createManagedWorktree({
      sessionId: 'sess-1',
      repoRoot: repo,
      baseBranch: 'main',
      slug: 'Fix Auth Flow',
      baseDir: worktreeBase
    })
    expect(created.branch).toEqual('spark/fix-auth-flow')

    const cleanInspect = await inspectManagedWorktree(created.worktreePath)
    expect(cleanInspect.exists).toEqual(true)
    expect(cleanInspect.dirty).toEqual(false)

    writeFileSync(join(created.worktreePath, 'README.md'), 'dirty\n')
    const dirtyInspect = await inspectManagedWorktree(created.worktreePath)
    expect(dirtyInspect.dirty).toEqual(true)

    const removed = await removeManagedWorktree(repo, created.worktreePath, true)
    expect(removed).toEqual(true)
  } finally {
    rmSync(repo, { recursive: true, force: true })
    rmSync(worktreeBase, { recursive: true, force: true })
  }
})

test('a failed second checkout rolls back the first checkout and preserves existing files', async () => {
  const repos = [initTempGitRepo(), initTempGitRepo()]
  const baseDir = realpathSync(mkdtempSync(join(tmpdir(), 'spark-worktrees-')))
  try {
    const occupied = join(baseDir, 'session', basename(repos[1]))
    mkdirSync(occupied, { recursive: true })
    writeFileSync(join(occupied, 'existing'), 'unchanged')
    await rejects(
      createManagedWorkspace({
        sessionId: 'session',
        repositories: repos.map((repoRoot) => ({ repoRoot, baseBranch: 'main' })),
        slug: 'rollback',
        baseDir
      })
    )
    expect(readFileSync(join(occupied, 'existing'), 'utf8')).toEqual('unchanged')
    expect(existsSync(join(baseDir, 'session', basename(repos[0])))).toEqual(false)
    expect((await getGitRepoInfo(repos[0])).branches).toEqual(['main'])
  } finally {
    for (const dir of [...repos, baseDir]) {
      rmSync(dir, { recursive: true, force: true })
    }
  }
})

test('multi-repository workspaces discover nested repositories, isolate edits and handle duplicate names', async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'spark-project-')))
  const bucket = realpathSync(mkdtempSync(join(tmpdir(), 'spark-worktrees-')))
  try {
    const repos = ['clients', 'services'].map((folder) => {
      const path = join(root, folder, 'app')
      mkdirSync(path, { recursive: true })
      execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: path })
      execFileSync(
        'git',
        [
          '-c',
          'user.email=test@example.com',
          '-c',
          'user.name=Test',
          'commit',
          '--allow-empty',
          '-qm',
          'init'
        ],
        { cwd: path }
      )
      return path
    })
    expect((await discoverRepositories(root)).map((r) => r.rootPath)).toEqual(repos)
    const input = {
      sessionId: 'test',
      repositories: repos.map((repoRoot) => ({ repoRoot, baseBranch: 'main' })),
      slug: 'one',
      baseDir: bucket
    }
    const result = await createManagedWorkspace(input)
    expect(result.worktreePath).toEqual(join(bucket, 'test'))
    expect(result.worktrees.map((w) => w.worktreePath)).toEqual([
      join(bucket, 'test', 'app'),
      join(bucket, 'test', 'app-2')
    ])
    for (const entry of result.worktrees) {
      expect((await getGitRepoInfo(entry.worktreePath)).currentBranch).toEqual(result.branch)
      writeFileSync(join(entry.worktreePath, 'change'), 'worktree')
      expect((await getGitDiff(entry.repoRoot)).files).toEqual([])
      expect((await getGitDiff(entry.worktreePath)).files.length).toEqual(1)
      await removeManagedWorktree(entry.repoRoot, entry.worktreePath, true)
    }
  } finally {
    rmSync(bucket, { recursive: true, force: true })
    rmSync(root, { recursive: true, force: true })
  }
})
