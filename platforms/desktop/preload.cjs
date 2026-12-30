const { contextBridge, ipcRenderer } = require("electron");
let receive;
let session = 0;
ipcRenderer.on("room:packet", (_event, id, message) => {
  if (session === id) receive?.(message);
});

contextBridge.exposeInMainWorld("StarDesktop", {
  addresses: () => ipcRenderer.invoke("room:addresses"),
  create(index, handler) {
    receive = handler;
    return ipcRenderer.invoke("room:create", ++session, index);
  },
  send: packet => ipcRenderer.send("room:send", session, packet),
  stop() {
    receive = undefined;
    ipcRenderer.send("room:stop", session++);
  },
});
