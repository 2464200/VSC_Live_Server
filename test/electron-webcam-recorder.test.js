'use strict';

const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { PassThrough } = require('node:stream');
const { execFile, execFileSync } = require('node:child_process');
const { promisify } = require('node:util');
const { test } = require('node:test');
const { createWebcamRecorder } = require('../electron/webcam-recorder');

const execFileAsync = promisify(execFile);
const ffmpegPath = [
  process.env.FFMPEG_PATH,
  path.join('C:\\', 'FFMPEG', 'bin', 'ffmpeg.exe'),
  path.join('C:\\', 'ffmpeg', 'bin', 'ffmpeg.exe')
].find((candidate) => candidate && fs.existsSync(candidate));

test('records the selected camera and matching microphone into a verified MP4', {
  skip: !ffmpegPath && 'FFmpeg is required for the recorder integration test.'
}, async (t) => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'webcam-recorder-'));
  t.after(() => fs.rmSync(tempDir, { recursive: true, force: true }));

  const samplePath = path.join(tempDir, 'sample.mkv');
  execFileSync(ffmpegPath, [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', 'testsrc=size=160x90:rate=10',
    '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=44100',
    '-t', '1', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '96k', '-f', 'matroska', samplePath
  ], { windowsHide: true, stdio: 'pipe' });

  const recordingDir = path.join(tempDir, 'recordings');
  const selectedCamera = 'GRANDSTREAM GUV3100';
  const selectedMicrophone = 'Microfono (5- GRANDSTREAM GUV3100)';
  let captureArgs = [];
  const runFile = (executable, args, options) => {
    if (args.includes('-list_devices')) {
      return Promise.resolve({
        stdout: '',
        stderr: [
          '"HP HD Camera" (video)',
          `"${selectedMicrophone}" (audio)`,
          '"Gruppo microfoni (Tecnologia Intel Smart Sound)" (audio)'
        ].join('\n')
      });
    }
    return execFileAsync(executable, args, options);
  };
  const spawnProcess = (_executable, args) => {
    captureArgs = args;
    fs.copyFileSync(samplePath, args.at(-1));

    const child = new EventEmitter();
    child.pid = 12345;
    child.exitCode = null;
    child.signalCode = null;
    child.stderr = new PassThrough();
    child.stdin = {
      write(command) {
        if (command === 'q\n') {
          setImmediate(() => {
            child.exitCode = 0;
            child.emit('exit', 0, null);
            child.stderr.end();
          });
        }
        return true;
      }
    };
    child.kill = () => {
      child.signalCode = 'SIGTERM';
      child.emit('exit', null, 'SIGTERM');
    };
    setImmediate(() => child.stderr.write('frame=    1 fps=10\n'));
    return child;
  };

  const recorder = createWebcamRecorder({
    recordingDir,
    ffmpegCandidates: [ffmpegPath],
    spawnProcess,
    runFile
  });

  const started = await recorder.start({
    cameraName: selectedCamera,
    label: 'Luca - GrandStream',
    fps: '30'
  });

  assert.equal(started.cameraName, selectedCamera);
  assert.equal(started.audioDeviceName, selectedMicrophone);
  assert.ok(started.startedAt > 0);
  assert.equal(path.dirname(started.targetFilePath), recordingDir);
  assert.match(started.targetFilePath, /\.mp4$/i);
  assert.equal(captureArgs[captureArgs.indexOf('-i') + 1], `video=${selectedCamera}:audio=${selectedMicrophone}`);
  assert.equal(captureArgs.includes('-an'), false);
  assert.equal(captureArgs[captureArgs.indexOf('-use_video_device_timestamps') + 1], 'false');
  assert.equal(captureArgs[captureArgs.indexOf('-use_wallclock_as_timestamps') + 1], '1');
  assert.equal(captureArgs[captureArgs.indexOf('-fps_mode:v') + 1], 'vfr');
  assert.equal(captureArgs[captureArgs.indexOf('-af') + 1], 'aresample=async=1000:first_pts=0');

  const stopped = await recorder.stop();
  assert.equal(stopped.stopped, true);
  assert.equal(stopped.fileVerified, true);
  assert.equal(stopped.audioDeviceName, selectedMicrophone);
  assert.equal(path.dirname(stopped.finalFilePath), recordingDir);
  assert.match(stopped.finalFilePath, /\.mp4$/i);
  assert.ok(fs.existsSync(stopped.finalFilePath));
  assert.ok(!fs.existsSync(stopped.sourceFilePath));
});

test('does not start a video-only recording when no microphone is available', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'webcam-recorder-no-audio-'));
  try {
    const recordingDir = path.join(tempDir, 'recordings');
    const recorder = createWebcamRecorder({
      recordingDir,
      ffmpegCandidates: [__filename],
      runFile: async () => ({ stdout: '', stderr: '"HP HD Camera" (video)' }),
      spawnProcess: () => {
        throw new Error('Recording should not start without an audio input.');
      }
    });

    await assert.rejects(
      recorder.start({ cameraName: 'HP HD Camera' }),
      /Nessun microfono DirectShow disponibile/
    );
    assert.equal(fs.existsSync(recordingDir), false);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
