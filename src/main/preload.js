'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');

const INVOKE = new Set([
  'state:get', 'history:get', 'send:files', 'send:text', 'send:clipboard', 'pair:respond', 'peers:search', 'peers:pair',
  'file:open', 'file:show', 'file:drag-ready', 'file:drag', 'folder:open', 'open:panel', 'island:resize', 'clipboard:write', 'open:url',
  'device:remove', 'history:remove', 'history:clear', 'settings:set', 'settings:chooseFolder',
  'token:rotate', 'files:pick', 'island:toggle', 'app:quit', 'media:get', 'media:cmd', 'media:open', 'island:minimize', 'island:menu',
  'island:passive',
  'translate:run', 'translate:langs', 'translate:install', 'translate:cancel', 'translate:remove', 'translate:phonetic', 'voices:add', 'clipboard:read',
  'ai:state', 'ai:ask', 'ai:stop', 'ai:warm', 'ai:launch', 'ai:set', 'ai:key', 'ai:key-remove', 'ai:login', 'ai:login-cancel', 'ai:logout', 'ai:cloud-models', 'ai:cloud-model',
]);
const EVENTS = new Set(['state', 'transfers', 'history', 'notify', 'panel:tab', 'media', 'island:pointer', 'translate:progress', 'ai:delta', 'ai:changed']);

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
