import { WorkerPoolManager } from '@pierre/diffs/worker'
import DiffsWorker from '@pierre/diffs/worker/worker.js?worker'

import { DIFF_HIGHLIGHT_OPTIONS } from './highlight-options'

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
