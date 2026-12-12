// The only surface exposed to the renderer. No filesystem or Node modules leak
// into the page; every call is a narrow, named IPC message.
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('nexDesktop', {
  isDesktop: true,
  loadSync: () => ipcRenderer.sendSync('nex:load'),
  saveSync: (data) => ipcRenderer.sendSync('nex:save', data),
  clearSync: () => ipcRenderer.sendSync('nex:clear'),
  updater: {
    check: () => ipcRenderer.invoke('nex:updater:check'),
    download: () => ipcRenderer.invoke('nex:updater:download'),
    install: () => ipcRenderer.invoke('nex:updater:install'),
    onStatus: (callback) => {
      const handler = (_event, data) => callback(data)
      ipcRenderer.on('nex:updater:status', handler)
      return () => ipcRenderer.off('nex:updater:status', handler)
    },
    onProgress: (callback) => {
      const handler = (_event, data) => callback(data)
      ipcRenderer.on('nex:updater:progress', handler)
      return () => ipcRenderer.off('nex:updater:progress', handler)
    },
  },
  openExternal: (url) => ipcRenderer.invoke('nex:open-external', url),
})
