const { contextBridge, ipcRenderer } = require('electron');

const on = (channel) => (cb) => {
  const fn = (_e, data) => cb(data);
  ipcRenderer.on(channel, fn);
  return () => ipcRenderer.removeListener(channel, fn);
};

contextBridge.exposeInMainWorld('api', {
  drives: () => ipcRenderer.invoke('drives:list'),
  scan: (root) => ipcRenderer.invoke('scan:start', root),
  cancel: () => ipcRenderer.invoke('scan:cancel'),
  rescan: (p) => ipcRenderer.invoke('scan:rescan', p),
  list: (p) => ipcRenderer.invoke('tree:list', p),
  types: (p) => ipcRenderer.invoke('tree:types', p),
  largest: (p, limit) => ipcRenderer.invoke('tree:largest', p, limit),
  removeMany: (items) => ipcRenderer.invoke('fs:deleteMany', items),
  phones: () => ipcRenderer.invoke('phone:list'),
  scanPhone: (serial, model) => ipcRenderer.invoke('phone:scan', serial, model),
  pullFromPhone: (items) => ipcRenderer.invoke('phone:pull', items),
  cancelJob: (id) => ipcRenderer.invoke('job:cancel', id),
  openFolder: (p) => ipcRenderer.invoke('shell:openFolder', p),
  onJob: on('job:progress'),
  installAdb: () => ipcRenderer.invoke('phone:installAdb'),
  load: (root) => ipcRenderer.invoke('scan:load', root),
  cacheInfo: () => ipcRenderer.invoke('scan:cacheInfo'),
  rename: (p, name) => ipcRenderer.invoke('fs:rename', p, name),
  open: (p) => ipcRenderer.invoke('shell:open', p),
  reveal: (p) => ipcRenderer.invoke('shell:reveal', p),
  copy: (t) => ipcRenderer.invoke('clipboard:write', t),
  pickFolder: () => ipcRenderer.invoke('dialog:folder'),
  getTheme: () => ipcRenderer.invoke('theme:get'),
  setTheme: (t) => ipcRenderer.invoke('theme:set', t),
  onProgress: on('scan:progress'),
  onDone: on('scan:done'),
});
