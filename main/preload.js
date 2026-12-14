// Narrow bridge between the pages and the main process. No Node APIs reach the page.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('companion', {
  setOpacity: (v) => ipcRenderer.invoke('win:opacity', v),
  setAlwaysOnTop: (on) => ipcRenderer.invoke('win:top', on),
  setWindowSize: (w, h) => ipcRenderer.invoke('win:size', w, h),
  minimize: () => ipcRenderer.invoke('win:minimize'),
  close: () => ipcRenderer.invoke('win:close'),
  setClickThrough: (on) => ipcRenderer.invoke('win:clickthrough', on),
  openAdmin: () => ipcRenderer.invoke('admin:open'),
  notifyAdminChanged: () => ipcRenderer.invoke('admin:changed'),
  riotStatus: () => ipcRenderer.invoke('riot:status'),
  credentialsInfo: () => ipcRenderer.invoke('creds:info'),
  openCredentialsFolder: () => ipcRenderer.invoke('creds:open'),
  onAdminChanged: (fn) => ipcRenderer.on('admin:changed', () => fn()),
  isAdmin: () => ipcRenderer.invoke('admin:is'),
  openProfile: (url) => ipcRenderer.invoke('open:profile', url),
  registryGet: () => ipcRenderer.invoke('registry:get'),
  henrikStatus: () => ipcRenderer.invoke('henrik:status'),
  henrikSet: (key) => ipcRenderer.invoke('henrik:set', key),
  henrikClear: () => ipcRenderer.invoke('henrik:clear'),
  henrikMatches: (q) => ipcRenderer.invoke('henrik:matches', q),
  perfGet: () => ipcRenderer.invoke('perf:get'),
  perfSet: (p) => ipcRenderer.invoke('perf:set', p),
  restart: () => ipcRenderer.invoke('app:restart'),
  onRegistryUpdated: (fn) => ipcRenderer.on('registry:updated', (_, cur) => fn(cur)),
  // owner-only (refused unless called from the admin window on the key holder's PC)
  registry: {
    status: () => ipcRenderer.invoke('registry:status'),
    draft: () => ipcRenderer.invoke('registry:draft'),
    saveDraft: (d) => ipcRenderer.invoke('registry:saveDraft', d),
    publish: (d) => ipcRenderer.invoke('registry:publish', d),
    setUrl: (u) => ipcRenderer.invoke('registry:setUrl', u),
    refresh: () => ipcRenderer.invoke('registry:refresh'),
    openFolder: () => ipcRenderer.invoke('registry:openFolder'),
  },
  onClickThroughChanged: (fn) => ipcRenderer.on('clickthrough:changed', (_, on) => fn(on)),
});
