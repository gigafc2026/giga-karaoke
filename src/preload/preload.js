'use strict';

const { contextBridge, ipcRenderer } = require('electron');

function invoke(channel, payload) {
  return ipcRenderer.invoke(channel, payload);
}

function subscribe(channel, handler) {
  if (typeof handler !== 'function') return () => {};
  const listener = (_event, payload) => handler(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('giga', {
  bootstrap: () => invoke('bootstrap'),

  pickFolders: () => invoke('folder:pick'),
  addFolderPath: (folderPath) => invoke('folder:add', folderPath),
  removeFolder: (id) => invoke('folder:remove', id),
  rescan: () => invoke('library:rescan'),

  updateSettings: (patch) => invoke('settings:update', patch),

  setFavorite: (id, favorite) => invoke('song:favorite', { id, favorite }),
  recordPlay: (id) => invoke('song:play', id),
  updateSong: (id, patch) => invoke('song:update', { id, patch }),
  hideSong: (id, hidden) => invoke('song:hide', { id, hidden }),
  deleteSong: (id) => invoke('song:delete', id),
  getLyrics: (id) => invoke('lyrics:get', id),
  saveLyrics: (id, text) => invoke('lyrics:save', { id, text }),
  saveThumb: (id, dataUrl) => invoke('thumb:save', { id, dataUrl }),

  openExternal: (id) => invoke('media:external', id),
  showInFolder: (id) => invoke('media:reveal', id),
  convert: (id) => invoke('media:convert', id),
  hasConverted: (id) => invoke('media:has-converted', id),

  searchYouTube: (query) => invoke('youtube:search', query),
  youtubeInfo: (url) => invoke('youtube:info', url),
  addYouTube: (payload) => invoke('youtube:add', payload),

  openScreen: (displayId) => invoke('screen:open', displayId),
  closeScreen: () => invoke('screen:close'),
  screenStatus: () => invoke('screen:status'),
  sendScreenState: (patch) => ipcRenderer.send('screen:state', patch),

  onLibraryUpdated: (handler) => subscribe('library:updated', handler),
  onScan: (handler) => subscribe('library:scan', handler),
  onConvertProgress: (handler) => subscribe('transcode:progress', handler),
  onScreenStatus: (handler) => subscribe('screen:status', handler),
  onScreenState: (handler) => subscribe('screen:state', handler),
});
