import { ipcRenderer } from 'electron'

window.addEventListener('message', (event) => {
  // A child frame can post a port to this window. Only the page itself may open the channel.
  if (event.source !== window || event.data !== 'start-orpc-client') {
    return
  }

  const [port] = event.ports
  if (!port) {
    return
  }

  ipcRenderer.postMessage('start-orpc-server', null, [port])
})
