import { RPCHandler } from '@orpc/server/message-port'
import { app, BrowserWindow, dialog, ipcMain, safeStorage, screen, shell } from 'electron'
import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import { traceRpc } from '../shared/rpc-log'
import icon from '../../resources/icon.png?asset'
import { AgentConversations } from './acp/conversations'
import { AcpManager } from './acp/manager'
import { AcpProviderStore } from './acp/providers'
import { createWorkspaceDb } from './db'
import { createTerminalManager } from './pty'
import { createRouter } from './router'
import { SettingsStore } from './settings/store'
import { resolveSparkLanceHome } from './spark-lance-home'
import { loadWindowState, resolveWindowState, saveWindowState } from './window-state'
import type { WindowBoundsDefaults, WindowState } from './window-state'

const WINDOW_DEFAULTS: WindowBoundsDefaults = {
  width: 1120,
  height: 760,
  minWidth: 500,
  minHeight: 520
}

const WINDOW_STATE_SAVE_DEBOUNCE_MS = 250

function isHapticsModule(value: unknown): value is { performAlignment: () => void } {
  return (
    typeof value === 'object' &&
    value !== null &&
    'performAlignment' in value &&
    typeof value.performAlignment === 'function'
  )
}

function loadAlignmentFeedback(): (() => void) | undefined {
  if (process.platform !== 'darwin') {
    return undefined
  }
  try {
    const haptics: unknown = createRequire(import.meta.url)('macos-haptics')
    return isHapticsModule(haptics) ? haptics.performAlignment : undefined
  } catch {
    // Allow startup without the optional native module.
    return undefined
  }
}

function windowOptions(initialState: WindowState): Electron.BrowserWindowConstructorOptions {
  const options: Electron.BrowserWindowConstructorOptions = {
    width: initialState.width,
    height: initialState.height,
    minWidth: WINDOW_DEFAULTS.minWidth,
    minHeight: WINDOW_DEFAULTS.minHeight,
    show: false,
    autoHideMenuBar: true,
    titleBarStyle: 'hidden',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true
    }
  }
  if (initialState.x !== undefined && initialState.y !== undefined) {
    options.x = initialState.x
    options.y = initialState.y
  }

  if (process.platform === 'darwin') {
    options.titleBarOverlay = true
    // Center 14px traffic lights on y = 23px (matching 5px top inset + 36px panel header / 2).
    // 将 14px 红绿灯垂直居中在 y = 23px（与面板顶栏 5px 顶距 + 36px/2 中心线对齐）。
    options.trafficLightPosition = { x: 16, y: 16 }
    return options
  }

  options.titleBarOverlay = { color: '#ffffff', symbolColor: '#181818', height: 41 }
  if (process.platform === 'linux') {
    options.icon = icon
  }
  return options
}

function isAllowedExternalUrl(rawUrl: string): boolean {
  try {
    const { protocol } = new URL(rawUrl)
    return protocol === 'http:' || protocol === 'https:'
  } catch {
    return false
  }
}

function attachWindowStatePersistence(window: BrowserWindow, filePath: string): void {
  let saveTimer: ReturnType<typeof setTimeout> | null = null

  const persistNow = (): void => {
    if (window.isDestroyed()) {
      return
    }
    // Use getNormalBounds() so maximizing does not overwrite the unmaximized window dimensions.
    // 使用 getNormalBounds() 读取常规窗口尺寸，避免最大化状态覆盖还原后的宽高与位置。
    const bounds = window.getNormalBounds()
    saveWindowState(filePath, {
      width: bounds.width,
      height: bounds.height,
      x: bounds.x,
      y: bounds.y,
      isMaximized: window.isMaximized()
    })
  }

  const schedulePersist = (): void => {
    if (saveTimer !== null) {
      clearTimeout(saveTimer)
    }
    saveTimer = setTimeout(() => {
      saveTimer = null
      persistNow()
    }, WINDOW_STATE_SAVE_DEBOUNCE_MS)
  }

  window.on('resize', schedulePersist)
  window.on('move', schedulePersist)
  window.on('maximize', schedulePersist)
  window.on('unmaximize', schedulePersist)
  window.on('close', () => {
    if (saveTimer !== null) {
      clearTimeout(saveTimer)
      saveTimer = null
    }
    persistNow()
  })
}

function createWindow(): void {
  const windowStatePath = join(app.getPath('userData'), 'window-state.json')
  const initialState = resolveWindowState(
    loadWindowState(windowStatePath),
    screen.getAllDisplays().map((display) => display.workArea),
    WINDOW_DEFAULTS
  )

  const mainWindow = new BrowserWindow(windowOptions(initialState))
  if (initialState.isMaximized) {
    mainWindow.maximize()
  }
  attachWindowStatePersistence(mainWindow, windowStatePath)

  mainWindow.on('ready-to-show', () => {
    mainWindow.show()
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    // Allow only standard web protocols so untrusted links cannot launch custom OS handlers.
    // 仅放行标准 Web 协议，防止不可信链接拉起任意系统自定义协议处理器。
    if (isAllowedExternalUrl(details.url)) {
      void shell.openExternal(details.url)
    }
    return { action: 'deny' }
  })

  // HMR for renderer base on electron-vite cli. / 基于 electron-vite CLI 的渲染进程热更新。
  // Load the remote URL for development or the local html file for production. / 开发环境加载远程 URL，生产环境加载本地 HTML 文件。
  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    void mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    void mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

// Electron's main bundle is CommonJS, which cannot use top-level await.
// Electron 主进程产物为 CommonJS 格式，不支持顶层 await。
async function start(): Promise<void> {
  await app.whenReady()

  try {
    mkdirSync(join(resolveSparkLanceHome(), 'tools'), { recursive: true, mode: 0o700 })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    process.stderr.write(`Could not initialize the Spark Lance tools directory (${message})\n`)
  }

  const db = createWorkspaceDb(join(app.getPath('userData'), 'spark-lance.sqlite'))
  const terminals = createTerminalManager()
  const settings = new SettingsStore(resolveSparkLanceHome(), app.getPath('userData'))
  const stopWatching = settings.watch()
  const acpProviders = new AcpProviderStore(settings, {
    development: is.dev && import.meta.env.DEV,
    secretStorage: {
      encrypt: (value) => {
        if (
          !safeStorage.isEncryptionAvailable() ||
          (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text')
        ) {
          throw new Error('Unlock system storage to save a provider secret.')
        }
        return safeStorage.encryptString(value).toString('base64')
      },
      decrypt: (value) => safeStorage.decryptString(Buffer.from(value, 'base64'))
    }
  })
  const acp = new AcpManager(acpProviders, db)
  settings.onProviderChange = (id) => {
    acpProviders.clearVersionCache()
    acp.invalidateProviderConfig(id)
  }
  const conversations = new AgentConversations(db, acp)
  app.on('before-quit', () => {
    stopWatching()
    conversations.disposeAll()
    acp.disposeAll()
    terminals.disposeAll()
    db.close()
  })

  const performAlignment = loadAlignmentFeedback()
  let lastAlignment = -Infinity
  const router = createRouter({
    playAlignment: () => {
      const now = performance.now()
      if (performAlignment && now - lastAlignment >= 45 && BrowserWindow.getFocusedWindow()) {
        lastAlignment = now
        performAlignment()
      }
    },
    settings,
    openSettings: async (folder) => {
      const error = await shell.openPath(folder ? settings.home : settings.path)
      if (error) {
        throw new Error(error)
      }
    },
    db,
    terminals,
    acpProviders,
    acp,
    conversations,
    pickDirectories: async () => {
      const parent = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
      const options: Electron.OpenDialogOptions = {
        properties: ['openDirectory', 'multiSelections']
      }
      const result = parent
        ? await dialog.showOpenDialog(parent, options)
        : await dialog.showOpenDialog(options)
      return result.canceled ? [] : result.filePaths
    }
  })

  const handler = new RPCHandler(router, {
    clientInterceptors: [
      (options) => traceRpc('server', options.path, options.input, () => options.next())
    ]
  })

  if (is.dev && process.platform === 'darwin') {
    app.dock?.setIcon(icon)
  }

  // Set app user model id for windows / 设置 Windows 应用用户模型 ID
  electronApp.setAppUserModelId('com.sparklance.app')

  // Default open or close DevTools by F12 in development
  // and ignore CommandOrControl + R in production.
  // see https://github.com/alex8088/electron-toolkit/tree/master/packages/utils
  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  ipcMain.on('start-orpc-server', (event) => {
    const [port] = event.ports
    if (!port) {
      return
    }

    const frame = event.senderFrame
    if (frame === null || frame !== event.sender.mainFrame) {
      port.close()
      return
    }

    const closePort = (): void => {
      port.close()
    }
    port.once('close', () => {
      event.sender.removeListener('destroyed', closePort)
    })
    event.sender.once('destroyed', closePort)

    handler.upgrade(port, {
      context: () => ({})
    })
    port.start()
  })

  createWindow()

  app.on('activate', () => {
    // On macOS it's common to re-create a window in the app when the
    // dock icon is clicked and there are no other windows open.
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow()
    }
  })
}

// oxlint-disable-next-line unicorn/prefer-top-level-await -- the main bundle is CommonJS, which cannot use top-level await / 主进程产物为 CommonJS，不支持顶层 await
void start()

// Quit when all windows are closed, except on macOS. There, it's common
// for applications and their menu bar to stay active until the user quits
// explicitly with Cmd + Q.
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
