'use strict';

const { contextBridge, ipcRenderer } = require('electron');

// IPC channels strictly accept requests from local martech://desktop/* setup/offline pages.
contextBridge.exposeInMainWorld('martechDesktop', {
  getState: () => ipcRenderer.invoke('desktop:state'),
  saveAppUrl: (url) => ipcRenderer.invoke('desktop:save-url', url),
  resetAppUrl: () => ipcRenderer.invoke('desktop:reset-url'),
  retryConnect: () => ipcRenderer.invoke('desktop:retry'),
  openExternal: (url) => ipcRenderer.invoke('desktop:open-external', url),
});
