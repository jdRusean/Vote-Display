'use strict';
const { contextBridge, ipcRenderer } = require('electron');
const subscribe = (channel, callback) => {
  const listener = (_event, value) => callback(value);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
};
contextBridge.exposeInMainWorld('voteDesktop', {
  isDesktop: true,
  launchId: process.argv.find(value => value.startsWith('--vote-launch='))?.slice(14),
  kind: process.argv.find(value => value.startsWith('--vote-kind='))?.slice(12),
  getInfo: () => ipcRenderer.invoke('desktop:info'),
  openOverlay: id => ipcRenderer.invoke('desktop:open', id),
  openDemo: results => ipcRenderer.invoke('desktop:demo', results),
  closeDemo: () => ipcRenderer.invoke('desktop:close-demo'),
  setWindow: (id, command, value) => ipcRenderer.invoke('desktop:window', id, command, value),
  signIn: () => ipcRenderer.invoke('desktop:signin'),
  copyText: text => ipcRenderer.invoke('desktop:copy', text),
  setTheme: theme => ipcRenderer.invoke('desktop:theme', theme),
  onWindows: callback => subscribe('desktop:windows', callback),
  onTutorial: callback => subscribe('desktop:tutorial', callback),
  onGoogleConnected: callback => subscribe('desktop:google-connected', callback)
});
