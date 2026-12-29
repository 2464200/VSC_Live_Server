'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const test = require('node:test');
const { createWebcamMediaRecorder } = require('../electron/webcam-media-recorder');
const { registerWebcamRecorderIpc } = require('../electron/webcam-recorder-ipc');

const execFileAsync = promisify(execFile);
const ffmpegCandidates = [
  process.env.FFMPEG_PATH,
  'C:\\FFMPEG\\bin\\ffmpeg.exe',
  'C:\\ffmpeg\\bin\\ffmpeg.exe'
].filter((candidate) => candidate && fs.existsSync(candidate));
const ffmpegPath = ffmpegCandidates[0];
const ffprobePath = ffmpegPath
  ? path.join(path.dirname(ffmpegPath), 'ffprobe.exe')
  : '';

test('finalizes MediaRecorder WebM chunks as duration-checked MP4 with audio and video', {
  skip: !ffmpegPath || !fs.existsSync(ffprobePath)
}, async (t) => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'webcam-media-recorder-'));
  t.after(() => fs.rmSync(tempDir, { recursive: true, force: true }));
  const sourcePath = path.join(tempDir, 'sample.webm');
  await execFileAsync(ffmpegPath, [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=25',
    '-f', 'lavfi', '-i', 'sine=frequency=1000:sample_rate=44100',
    '-t', '2',
    '-c:v', 'libvpx', '-deadline', 'realtime', '-cpu-used', '8', '-pix_fmt', 'yuv420p',
    '-c:a', 'libopus', '-b:a', '96k',
    '-f', 'webm', sourcePath
  ], { windowsHide: true, timeout: 30000 });

  const sample = fs.readFileSync(sourcePath);
  const recorder = createWebcamMediaRecorder({
    recordingDir: tempDir,
    ffmpegCandidates
  });
  const started = await recorder.startCapture({
    cameraName: 'GRANDSTREAM GUV3100',
    audioDeviceName: 'Microfono (5- GRANDSTREAM GUV3100)',
    mimeType: 'video/webm;codecs=vp8,opus'
  });
  assert.equal(started.ok, true);
  assert.equal(started.recordingMode, 'electron-media-recorder');

  const middle = Math.floor(sample.length / 2);
  await recorder.writeChunk(sample.subarray(0, middle));
  await recorder.writeChunk(sample.subarray(middle));
  await new Promise((resolve) => setTimeout(resolve, 2000));

  const stopped = await recorder.stopCapture();
  assert.equal(stopped.ok, true);
  assert.equal(stopped.stopped, true);
  assert.equal(stopped.fileVerified, true);
  assert.equal(stopped.durationVerified, true);
  assert.ok(fs.existsSync(stopped.finalFilePath));
  assert.ok(!fs.existsSync(stopped.sourceFilePath));
  assert.ok(stopped.mediaDurationMs >= 1500 && stopped.mediaDurationMs <= 3000);
  assert.ok(stopped.videoDurationMs > 0);
  assert.ok(stopped.audioDurationMs > 0);
  assert.ok(Math.abs(stopped.videoDurationMs - stopped.audioDurationMs) <= 750);
  assert.equal(stopped.audioSampleRate, 48000);
});

test('remuxes MediaRecorder MP4 chunks without re-encoding and verifies both tracks', {
  skip: !ffmpegPath || !fs.existsSync(ffprobePath)
}, async (t) => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'webcam-media-mp4-'));
  t.after(() => fs.rmSync(tempDir, { recursive: true, force: true }));
  const sourcePath = path.join(tempDir, 'sample.mp4');
  await execFileAsync(ffmpegPath, [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=25',
    '-f', 'lavfi', '-i', 'sine=frequency=700:sample_rate=44100',
    '-t', '2',
    '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '96k',
    '-movflags', '+faststart', sourcePath
  ], { windowsHide: true, timeout: 30000 });

  const sample = fs.readFileSync(sourcePath);
  const recorder = createWebcamMediaRecorder({
    recordingDir: tempDir,
    ffmpegCandidates
  });
  const started = await recorder.startCapture({
    cameraName: 'GRANDSTREAM GUV3100',
    audioDeviceName: 'Microfono (5- GRANDSTREAM GUV3100)',
    mimeType: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2'
  });
  const middle = Math.floor(sample.length / 2);
  await recorder.writeChunk(sample.subarray(0, middle));
  await recorder.writeChunk(sample.subarray(middle));
  await new Promise((resolve) => setTimeout(resolve, 2000));

  const stopped = await recorder.stopCapture();
  assert.equal(started.ok, true);
  assert.equal(stopped.ok, true);
  assert.equal(stopped.fileVerified, true);
  assert.equal(stopped.durationVerified, true);
  assert.equal(stopped.conversion.method, 'mp4-remux');
  assert.ok(Math.abs(stopped.mediaDurationMs - stopped.durationMs) <= 1000);
  assert.ok(stopped.videoDurationMs > 0);
  assert.ok(stopped.audioDurationMs > 0);
});

test('does not publish MP4 when media duration diverges from the recording timer', {
  skip: !ffmpegPath || !fs.existsSync(ffprobePath)
}, async (t) => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'webcam-media-duration-'));
  t.after(() => fs.rmSync(tempDir, { recursive: true, force: true }));
  const sourcePath = path.join(tempDir, 'sample.webm');
  await execFileAsync(ffmpegPath, [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=25',
    '-f', 'lavfi', '-i', 'sine=frequency=900:sample_rate=44100',
    '-t', '2',
    '-c:v', 'libvpx', '-deadline', 'realtime', '-cpu-used', '8', '-pix_fmt', 'yuv420p',
    '-c:a', 'libopus', '-b:a', '96k',
    '-f', 'webm', sourcePath
  ], { windowsHide: true, timeout: 30000 });

  const recorder = createWebcamMediaRecorder({
    recordingDir: tempDir,
    ffmpegCandidates
  });
  const started = await recorder.startCapture({
    cameraName: 'GRANDSTREAM GUV3100',
    audioDeviceName: 'Microfono (5- GRANDSTREAM GUV3100)',
    mimeType: 'video/webm;codecs=vp8,opus'
  });
  const sample = fs.readFileSync(sourcePath);
  await recorder.writeChunk(sample);

  await assert.rejects(recorder.stopCapture(), /Durata MP4 non coerente con la ripresa/);
  assert.equal(fs.existsSync(started.targetFilePath), false);
  assert.equal(fs.existsSync(started.sourceFilePath), true);
});

test('rejects webcam recorder IPC calls from non-local or child frames', async () => {
  const handlers = new Map();
  const calls = [];
  const recorder = {
    getState: () => ({ ok: true, recording: { recording: false } }),
    startCapture: async (payload) => {
      calls.push(['start', payload]);
      return { ok: true };
    },
    writeChunk: async (payload) => {
      calls.push(['chunk', payload]);
      return { ok: true };
    },
    stopCapture: async () => ({ ok: true }),
    cancelCapture: async () => ({ ok: true })
  };
  registerWebcamRecorderIpc({
    ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
    recorder
  });

  const frame = { url: 'http://localhost:5500/USERFORM/pages/pagina05.html' };
  const localEvent = { senderFrame: frame, sender: { mainFrame: frame } };
  const remoteResult = await handlers.get('webcam-recorder:media-start')({
    senderFrame: { url: 'https://example.com/' },
    sender: { mainFrame: frame }
  }, {});
  const childFrameResult = await handlers.get('webcam-recorder:media-start')({
    senderFrame: { url: frame.url },
    sender: { mainFrame: frame }
  }, {});
  const localResult = await handlers.get('webcam-recorder:media-start')(localEvent, { cameraName: 'camera' });

  assert.equal(remoteResult.ok, false);
  assert.equal(childFrameResult.ok, false);
  assert.equal(localResult.ok, true);
  assert.deepEqual(calls, [['start', { cameraName: 'camera' }]]);
});
