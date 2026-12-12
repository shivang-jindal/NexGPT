// Electron shell for NexGPT Operations.
// Keeps the renderer sandbox on and exposes only file-backed persistence via IPC.
// Includes auto-updater (electron-updater) with GitHub releases.
const { app, BrowserWindow, ipcMain, shell } = require('electron')
const fs = require('node:fs')
const path = require('node:path')

// Auto-updater (electron-updater)
let autoUpdater = null
try {
  autoUpdater = require('electron-updater').autoUpdater
  autoUpdater.logger = require('electron-log')
  autoUpdater.logger.transports.file.level = 'info'
  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = true
} catch (e) {
  console.warn('[nex:updater] electron-updater not available in dev:', e.message)
}

function dataFile() {
  return path.join(app.getPath('userData'), 'nexgpt-data.json')
}

function readData() {
  try {
    const raw = fs.readFileSync(dataFile(), 'utf8')
    return raw ? JSON.parse(raw) : null
  } catch (error) {
    if (error && error.code !== 'ENOENT') console.error('[nex:storage] load failed:', error)
    return null
  }
}

function writeData(data) {
  const file = dataFile()
  const temp = `${file}.tmp`
  const payload = JSON.stringify(data)
  try {
    fs.writeFileSync(temp, payload, 'utf8')
    try {
      fs.renameSync(temp, file)
    } catch (renameError) {
      // Windows can refuse an atomic replacement rename. Keep the direct write
      // path explicit and log it rather than pretending the atomic path worked.
      console.warn('[nex:storage] atomic replace unavailable; using direct write:', renameError.message)
      fs.writeFileSync(file, payload, 'utf8')
      try {
        fs.rmSync(temp, { force: true })
      } catch {
        // best effort cleanup only
      }
    }
  } catch (error) {
    console.error('[nex:storage] save failed:', error)
    throw error
  }
}

function clearData() {
  try {
    fs.rmSync(dataFile(), { force: true })
    fs.rmSync(`${dataFile()}.tmp`, { force: true })
  } catch (error) {
    console.error('[nex:storage] clear failed:', error)
  }
}

function registerIpc() {
  ipcMain.on('nex:load', (event) => {
    event.returnValue = readData()
  })
  ipcMain.on('nex:save', (_event, data) => {
    writeData(data)
  })
  ipcMain.on('nex:clear', () => {
    clearData()
  })

  // Auto-updater IPC
  ipcMain.handle('nex:updater:check', async () => {
    if (!autoUpdater) return { available: false, error: 'Updater not loaded' }
    try {
      const result = await autoUpdater.checkForUpdates()
      return { available: !!result?.updateInfo, version: result?.updateInfo?.version }
    } catch (error) {
      return { available: false, error: error.message }
    }
  })

  ipcMain.handle('nex:updater:download', async () => {
    if (!autoUpdater) return { ok: false, error: 'Updater not loaded' }
    try {
      await autoUpdater.downloadUpdate()
      return { ok: true }
    } catch (error) {
      return { ok: false, error: error.message }
    }
  })

  ipcMain.handle('nex:updater:install', async () => {
    if (!autoUpdater) return { ok: false, error: 'Updater not loaded' }
    autoUpdater.quitAndInstall(false, true)
    return { ok: true }
  })

  ipcMain.handle('nex:open-external', async (_event, url) => {
    try {
      await shell.openExternal(url)
      return { ok: true }
    } catch (error) {
      return { ok: false, error: error.message }
    }
  })
}

function setupAutoUpdater(window) {
  if (!autoUpdater) return

  autoUpdater.on('checking-for-update', () => {
    console.log('[nex:updater] Checking for update...')
    window.webContents.send('nex:updater:status', { status: 'checking' })
  })

  autoUpdater.on('update-available', (info) => {
    console.log('[nex:updater] Update available:', info.version)
    window.webContents.send('nex:updater:status', { status: 'available', version: info.version })
  })

  autoUpdater.on('update-not-available', () => {
    console.log('[nex:updater] Update not available')
    window.webContents.send('nex:updater:status', { status: 'none' })
  })

  autoUpdater.on('error', (err) => {
    console.error('[nex:updater] Error:', err.message)
    window.webContents.send('nex:updater:status', { status: 'error', error: err.message })
  })

  autoUpdater.on('download-progress', (progress) => {
    window.webContents.send('nex:updater:progress', progress)
  })

  autoUpdater.on('update-downloaded', (info) => {
    console.log('[nex:updater] Update downloaded:', info.version)
    window.webContents.send('nex:updater:status', { status: 'downloaded', version: info.version })
  })

  // Check on startup (after window loads)
  window.webContents.once('did-finish-load', () => {
    setTimeout(() => autoUpdater.checkForUpdates(), 5000)
  })
}

function createWindow() {
  const window = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 980,
    minHeight: 640,
    title: 'NexGPT Operations',
    backgroundColor: '#0d1117',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })

  window.loadFile(path.join(__dirname, '..', 'dist', 'index.html'))
  window.once('ready-to-show', () => window.show())

  setupAutoUpdater(window)
}

app.whenReady().then(() => {
  registerIpc()
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
