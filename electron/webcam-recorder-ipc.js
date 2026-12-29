'use strict';

function registerWebcamRecorderIpc({ ipcMain, recorder }) {
  const register = (channel, handler) => ipcMain.handle(channel, async (event, payload) => {
    try {
      const url = new URL(event.senderFrame?.url || event.sender?.getURL() || '');
      if (!['http:', 'https:'].includes(url.protocol)
        || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
        || (event.senderFrame && event.sender?.mainFrame && event.senderFrame !== event.sender.mainFrame)) {
        throw new Error('Pagina locale non autorizzata.');
      }
      return await handler(payload);
    } catch (error) {
      return { ok: false, error: error.message };
    }
  });

  register('webcam-recorder:media-state', () => recorder.getState());
  register('webcam-recorder:media-start', (payload) => recorder.startCapture(payload));
  register('webcam-recorder:media-chunk', (payload) => recorder.writeChunk(payload));
  register('webcam-recorder:media-stop', () => recorder.stopCapture());
  register('webcam-recorder:media-cancel', () => recorder.cancelCapture());
}

module.exports = { registerWebcamRecorderIpc };
