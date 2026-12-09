const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('api', {
  sources: () => ipcRenderer.invoke('sources'),
  pickFolder: () => ipcRenderer.invoke('pick-folder'),
  ffStart: o => ipcRenderer.invoke('ff-start', o),
  ffStop: () => ipcRenderer.invoke('ff-stop'),
  ffData: b => ipcRenderer.send('ff-data', b),
  onLog: f => ipcRenderer.on('ff-log', (e, t) => f(t)),
  onExit: f => ipcRenderer.on('ff-exit', (e, c) => f(c)),
  ircConnect: o => ipcRenderer.invoke('irc-connect', o),
  ircSay: o => ipcRenderer.invoke('irc-say', o),
  onIrc: f => ipcRenderer.on('irc-line', (e, t) => f(t))
});
