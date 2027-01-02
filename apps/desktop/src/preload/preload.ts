import { contextBridge, ipcRenderer } from 'electron'
import type { DesktopBridge, DesktopQuestion, DesktopSettings, WindowCommand } from '@cete/contracts/desktop.ts'

function listen<T>(channel: string, callback: (id: string, value: T) => void) {
  const listener = (_event: unknown, id: string, value: T) => callback(id, value)
  ipcRenderer.on(channel, listener)
  return () => { ipcRenderer.removeListener(channel, listener) }
}

const bridge: DesktopBridge = {
  storageUsage: () => ipcRenderer.invoke('data:usage'),
  version: () => ipcRenderer.invoke('desktop:version'),
  feedback: () => ipcRenderer.invoke('desktop:feedback'),
  checkRelease: () => ipcRenderer.invoke('desktop:check'),
  capture: () => ipcRenderer.invoke('desktop:capture'),
  setAppearance: value => ipcRenderer.invoke('appearance:set', value),
  backupStatus: () => ipcRenderer.invoke('backup:status'),
  backupPreview: mode => ipcRenderer.invoke('backup:preview', mode),
  backupQueue: token => ipcRenderer.invoke('backup:queue', token),
  backupCancel: () => ipcRenderer.invoke('backup:cancel'),
  pluginViews: change => ipcRenderer.invoke('settings:views', change),
  planCatalog: () => ipcRenderer.invoke('settings:catalog'),
  plan: (id, action) => ipcRenderer.invoke('settings:plan', id, action),
  extensions: input => ipcRenderer.invoke('extensions:manage', input),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: patch => ipcRenderer.invoke('settings:save', patch),
  testConnection: input => ipcRenderer.invoke('settings:test', input),
  deepSeekBalance: () => ipcRenderer.invoke('settings:deepseek-balance'),
  planUsage: source => ipcRenderer.invoke('settings:plan-usage', source),
  openDataFolder: () => ipcRenderer.invoke('data:open'),
  saveTranscript: (format, content) => ipcRenderer.invoke('session:export', format, content),
  chooseFolder: () => ipcRenderer.invoke('workspace:choose'),
  onCommand(callback) {
    const collect = () => void ipcRenderer.invoke('window:pending').then((command?: WindowCommand) => { if (command) callback(command) })
    ipcRenderer.on('window:command', collect)
    collect()
    return () => { ipcRenderer.removeListener('window:command', collect) }
  },
  terminal: {
    open: input => ipcRenderer.invoke('terminal:open', input),
    write: (id, data) => ipcRenderer.send('terminal:write', id, data),
    resize: (id, cols, rows) => ipcRenderer.send('terminal:resize', id, cols, rows),
    close: id => ipcRenderer.send('terminal:close', id),
    onOutput: callback => listen('terminal:data', callback),
    onExit: callback => listen('terminal:exit', callback),
  },
  onQuestion(callback) {
    const listener = (_event: unknown, question: DesktopQuestion) => {
      void ipcRenderer.invoke('question:shown', question.id).then(open => { if (open) callback(question) })
    }
    ipcRenderer.on('question:ask', listener)
    return () => { ipcRenderer.removeListener('question:ask', listener) }
  },
  answer: (id, yes) => ipcRenderer.invoke('question:answer', id, yes),
  onSettings(callback) {
    const listener = (_event: unknown, value: DesktopSettings) => callback(value)
    ipcRenderer.on('settings:changed', listener)
    return () => { ipcRenderer.removeListener('settings:changed', listener) }
  },
}
contextBridge.exposeInMainWorld('ceteDesktop', bridge)
