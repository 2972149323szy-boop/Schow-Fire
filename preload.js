const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('deckNative', {
  hostDirect: () => ipcRenderer.invoke('host-direct'),
  netInfo: () => ipcRenderer.invoke('net-info'),
  toggleFullscreen: () => ipcRenderer.invoke('toggle-fullscreen'),
  saveMatchLog: (text) => ipcRenderer.invoke('save-match-log', text), // 2026-12-12 对局记录器：另存一份到 用户数据目录/matchlog.json，返回文件路径
});
