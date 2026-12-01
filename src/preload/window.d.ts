// index.d.ts is skipped while index.ts exists, so preload typechecking reads this copy.
import type { ElectronAPI } from '@electron-toolkit/preload'

declare global {
  interface Window {
    electron: ElectronAPI
    api: unknown
  }
}

export {}
