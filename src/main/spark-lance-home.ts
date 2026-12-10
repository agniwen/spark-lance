import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

export function resolveSparkLanceHome(): string {
  const override = process.env['SPARK_LANCE_HOME']
  return override?.trim() ? resolve(override) : join(homedir(), '.sparklance')
}
