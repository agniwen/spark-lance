import { existsSync, mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { drizzle } from 'drizzle-orm/node-sqlite'
import { migrate } from 'drizzle-orm/node-sqlite/migrator'

export type DrizzleDb = ReturnType<typeof drizzle>
export type DrizzleExecutor = DrizzleDb | Parameters<Parameters<DrizzleDb['transaction']>[0]>[0]

function resolveMigrationsFolder(): string {
  const currentDir = typeof __dirname === 'string' ? __dirname : import.meta.dirname
  // Bundled main (out/main/index.js) is 2 levels deep; unbundled source (src/main/db/client.ts) is 3 levels deep.
  // 打包后的主进程位于 out/main（2 级），未打包源码位于 src/main/db（3 级）。
  const candidates = [resolve(currentDir, '../../drizzle'), resolve(currentDir, '../../../drizzle')]
  return candidates.find((candidate) => existsSync(candidate)) ?? candidates[0]
}

export interface DatabaseConnection {
  readonly sqlite: DatabaseSync
  readonly db: DrizzleDb
}

export function openDatabase(dbPath: string): DatabaseConnection {
  if (dbPath !== ':memory:') {
    mkdirSync(dirname(dbPath), { recursive: true })
  }

  const sqlite = new DatabaseSync(dbPath)
  sqlite.exec('PRAGMA foreign_keys = ON;')
  // Skip WAL on in-memory databases where it is unsupported. / 内存数据库不支持 WAL，仅对文件库启用。
  if (dbPath !== ':memory:') {
    sqlite.exec('PRAGMA journal_mode = WAL;')
  }

  const db = drizzle({ client: sqlite })
  migrate(db, { migrationsFolder: resolveMigrationsFolder() })

  return { sqlite, db }
}
