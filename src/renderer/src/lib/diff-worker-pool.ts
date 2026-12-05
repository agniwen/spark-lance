import { WorkerPoolManager } from '@pierre/diffs/worker'
import DiffsWorker from '@pierre/diffs/worker/worker.js?worker'

// Use @pierre/highlights (hand-written WASM lexers) for 10-40x faster tokenization without regex backtracking.
// 使用 @pierre/highlights（手写 WASM 词法引擎），比 Shiki 正则引擎快 10-40 倍且无回溯卡顿。
export const DIFF_HIGHLIGHT_OPTIONS = {
  theme: { dark: 'vitesse-dark', light: 'vitesse-light' },
  preferredHighlighter: 'highlights',
  tokenizeMaxLineLength: 1000
} as const

let sharedPool: WorkerPoolManager | undefined

export function getDiffWorkerPool(): WorkerPoolManager {
  if (!sharedPool) {
    sharedPool = new WorkerPoolManager(
      {
        workerFactory: () => new DiffsWorker(),
        poolSize: 2,
        totalASTLRUCacheSize: 240
      },
      DIFF_HIGHLIGHT_OPTIONS
    )
    void sharedPool.initialize()
  }
  return sharedPool
}
