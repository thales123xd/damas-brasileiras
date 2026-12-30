'use strict';

const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, callback) {
  if (typeof callback !== 'function') return function () {};
  const listener = function (ev, payload) { callback(payload); };
  ipcRenderer.on(channel, listener);
  return function () { ipcRenderer.removeListener(channel, listener); };
}

contextBridge.exposeInMainWorld('damasLauncher', {
  getState: function () { return ipcRenderer.invoke('launcher:get-state'); },
  refresh: function () { return ipcRenderer.invoke('launcher:refresh'); },
  login: function (nickname, password) { return ipcRenderer.invoke('launcher:login', { nickname: nickname, password: password }); },
  register: function (nickname, password) { return ipcRenderer.invoke('launcher:register', { nickname: nickname, password: password }); },
  logout: function () { return ipcRenderer.invoke('launcher:logout'); },
  play: function () { return ipcRenderer.invoke('launcher:play'); },
  checkUpdates: function () { return ipcRenderer.invoke('launcher:check-updates'); },
  installUpdate: function () { return ipcRenderer.invoke('launcher:install-update'); },
  openExternal: function (url) { return ipcRenderer.invoke('launcher:open-external', url); },
  openDataFolder: function () { return ipcRenderer.invoke('launcher:open-data-folder'); },
  chooseDataFolder: function () { return ipcRenderer.invoke('launcher:choose-data-folder'); },
  minimize: function () { ipcRenderer.send('win:minimize'); },
  toggleMaximize: function () { ipcRenderer.send('win:toggle-maximize'); },
  close: function () { ipcRenderer.send('win:close'); },
  onUpdate: function (cb) { return subscribe('launcher:update', cb); },
  onState: function (cb) { return subscribe('launcher:state', cb); },
  onWindowState: function (cb) { return subscribe('launcher:window-state', cb); }
});
