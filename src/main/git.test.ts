import { expect, test } from 'bun:test'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  createManagedWorktree,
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
