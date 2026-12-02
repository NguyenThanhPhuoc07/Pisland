'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');

const INVOKE = new Set([
  'state:get', 'history:get', 'send:files', 'send:text', 'send:clipboard', 'pair:respond',
  'file:open', 'file:show', 'folder:open', 'open:panel', 'island:resize', 'clipboard:write', 'open:url',
  'device:remove', 'history:remove', 'history:clear', 'settings:set', 'settings:chooseFolder',
  'token:rotate', 'files:pick', 'island:toggle', 'app:quit', 'media:get', 'media:cmd', 'media:open', 'island:minimize', 'island:menu',
]);
const EVENTS = new Set(['state', 'transfers', 'history', 'notify', 'panel:tab', 'media']);

contextBridge.exposeInMainWorld('sf', {
  invoke(channel, ...args) {
    if (!INVOKE.has(channel)) return Promise.reject(new Error(`blocked channel ${channel}`));
    return ipcRenderer.invoke(channel, ...args);
  },
  on(channel, fn) {
    if (!EVENTS.has(channel)) throw new Error(`blocked channel ${channel}`);
    const listener = (_e, data) => fn(data);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.off(channel, listener);
  },
  pathForFile(file) { return webUtils.getPathForFile(file); },
});
