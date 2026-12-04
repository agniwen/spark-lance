import { RPCHandler } from '@orpc/server/message-port'
import { app, shell, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import { traceRpc } from '../shared/rpc-log'
import icon from '../../resources/icon.png?asset'
import { router } from './router'

const handler = new RPCHandler(router, {
  clientInterceptors: [
    (options) => traceRpc('server', options.path, options.input, () => options.next())
  ]
})

function windowOptions(): Electron.BrowserWindowConstructorOptions {
  const options: Electron.BrowserWindowConstructorOptions = {
    width: 900,
    height: 670,
    minWidth: 500,
    minHeight: 520,
    show: false,
    autoHideMenuBar: true,
    titleBarStyle: 'hidden',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true
    }
  }

  if (process.platform === 'darwin') {
    options.titleBarOverlay = true
    options.trafficLightPosition = { x: 14, y: 14 }
    return options
  }

  options.titleBarOverlay = { color: '#ffffff', symbolColor: '#181818', height: 40 }
  if (process.platform === 'linux') {
    options.icon = icon
  }
  return options
}

function createWindow(): void {
  const mainWindow = new BrowserWindow(windowOptions())

  mainWindow.on('ready-to-show', () => {
    mainWindow.show()
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    void shell.openExternal(details.url)
    return { action: 'deny' }
  })

  // HMR for renderer base on electron-vite cli.
  // Load the remote URL for development or the local html file for production.
  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    void mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    void mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

// Electron's main bundle is CommonJS, which cannot use top-level await.
async function start(): Promise<void> {
  await app.whenReady()

  if (is.dev && process.platform === 'darwin') {
    app.dock?.setIcon(icon)
  }

  // Set app user model id for windows
  electronApp.setAppUserModelId('com.electron')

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

// oxlint-disable-next-line unicorn/prefer-top-level-await -- the main bundle is CommonJS, which cannot use top-level await
void start()

// Quit when all windows are closed, except on macOS. There, it's common
// for applications and their menu bar to stay active until the user quits
// explicitly with Cmd + Q.
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

// In this file you can include the rest of your app's specific main process
// code. You can also put them in separate files and require them here.
