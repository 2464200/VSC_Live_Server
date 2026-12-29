'use strict';

const fs = require('fs');
const path = require('path');
const { spawn, execFile } = require('child_process');
const { promisify } = require('util');

const execFileAsync = promisify(execFile);
const MAX_CHUNK_BYTES = 8 * 1024 * 1024;
const STOP_TIMEOUT_MS = 120000;

function sanitize(value) {
  return String(value ?? '').replace(/^\uFEFF/, '').trim();
}

function formatTimestamp(date = new Date()) {
  const compact = date.toISOString().replace(/[-:T]/g, '').replace(/\..+/, '');
  return `${compact}${String(date.getMilliseconds()).padStart(3, '0')}`;
}

function toBuffer(value) {
  if (Buffer.isBuffer(value)) return value;
  if (value instanceof ArrayBuffer) return Buffer.from(value);
  if (ArrayBuffer.isView(value)) {
    return Buffer.from(value.buffer, value.byteOffset, value.byteLength);
  }
  throw new Error('Chunk MediaRecorder non valido.');
}

function createWebcamMediaRecorder({
  recordingDir,
  ffmpegCandidates = [],
  spawnProcess = spawn,
  runFile = execFileAsync
} = {}) {
  const outputDir = path.resolve(String(recordingDir || ''));
  let active = null;
  let operation = null;
  let lastError = '';

  const resolveFfmpeg = () => ffmpegCandidates
    .map((candidate) => String(candidate || '').trim())
    .find((candidate) => candidate && fs.existsSync(candidate)) || '';

  const resolveFfprobe = (ffmpegPath) => {
    const candidates = [ffmpegPath, ...ffmpegCandidates]
      .map((candidate) => String(candidate || '').trim())
      .filter(Boolean);
    for (const candidate of candidates) {
      const executable = path.basename(candidate).toLowerCase();
      const ffprobeName = executable === 'ffmpeg.exe' ? 'ffprobe.exe' : 'ffprobe';
      const adjacent = path.join(path.dirname(candidate), ffprobeName);
      if (fs.existsSync(adjacent)) return adjacent;
    }
    return '';
  };

  const getState = () => ({
    ok: true,
    recordingDir: outputDir,
    recording: {
      recording: Boolean(active),
      status: operation || (active ? 'recording' : 'idle'),
      startedAt: active?.startedAt || 0,
      filePath: active?.targetFilePath || '',
      sourceFilePath: active?.sourceFilePath || '',
      targetFilePath: active?.targetFilePath || '',
      cameraName: active?.cameraName || '',
      audioDeviceName: active?.audioDeviceName || '',
      recordingMode: active ? 'electron-media-recorder' : '',
      error: lastError
    }
  });

  const startCapture = async (payload = {}) => {
    if (active || operation) {
      throw new Error('Registrazione già attiva o in fase di finalizzazione.');
    }

    const ffmpegPath = resolveFfmpeg();
    if (!ffmpegPath) {
      throw new Error('FFmpeg non trovato. Configura FFMPEG_PATH o installalo in C:/FFMPEG/bin.');
    }
    const cameraName = sanitize(payload.cameraName);
    const audioDeviceName = sanitize(payload.audioDeviceName);
    const mimeType = sanitize(payload.mimeType);
    if (!cameraName) throw new Error('Seleziona una webcam prima di avviare la registrazione.');
    if (!audioDeviceName) throw new Error('Seleziona un microfono prima di avviare la registrazione.');
    if (!/^video\/(?:webm|mp4)(?:;|$)/i.test(mimeType)) {
      throw new Error('Formato MediaRecorder non supportato: è richiesto MP4 o WebM con audio.');
    }

    operation = 'starting';
    let writeStream;
    let sourceFilePath = '';
    try {
      fs.mkdirSync(outputDir, { recursive: true });
      const uniqueTimestamp = `${formatTimestamp()}-${process.pid}`;
      const sourceFileName = `${uniqueTimestamp}.capture`;
      const targetFileName = `${uniqueTimestamp}.mp4`;
      sourceFilePath = path.join(outputDir, sourceFileName);
      const targetFilePath = path.join(outputDir, targetFileName);
      writeStream = fs.createWriteStream(sourceFilePath, { flags: 'wx' });
      await new Promise((resolve, reject) => {
        writeStream.once('open', resolve);
        writeStream.once('error', reject);
      });

      const recording = {
        writeStream,
        sourceFileName,
        sourceFilePath,
        targetFileName,
        targetFilePath,
        cameraName,
        audioDeviceName,
        mimeType,
        startedAt: Date.now(),
        writeError: null
      };
      active = recording;
      writeStream.on('error', (error) => {
        recording.writeError = error;
      });
      operation = 'recording';
      lastError = '';
      return {
        ok: true,
        recording: true,
        recordingMode: 'electron-media-recorder',
        startedAt: active.startedAt,
        fileName: targetFileName,
        filePath: targetFilePath,
        sourceFileName,
        sourceFilePath,
        targetFileName,
        targetFilePath,
        cameraName,
        audioDeviceName,
        mimeType,
        recordingDir: outputDir
      };
    } catch (error) {
      operation = null;
      if (writeStream && !writeStream.destroyed) writeStream.destroy();
      if (sourceFilePath) {
        try { fs.rmSync(sourceFilePath, { force: true }); } catch (_) {}
      }
      lastError = error.message;
      throw error;
    }
  };

  const writeChunk = async (value) => {
    if (!active || operation !== 'recording') {
      throw new Error('Nessuna registrazione MediaRecorder attiva.');
    }
    const recording = active;
    if (recording.writeError) throw recording.writeError;
    const chunk = toBuffer(value);
    if (!chunk.length || chunk.length > MAX_CHUNK_BYTES) {
      throw new Error(`Dimensione chunk MediaRecorder non valida (${chunk.length} byte).`);
    }
    await new Promise((resolve, reject) => {
      recording.writeStream.write(chunk, (error) => {
        if (error) reject(error);
        else resolve();
      });
    });
    return { ok: true, bytesWritten: chunk.length };
  };

  const probeOutput = async (ffprobePath, filePath) => {
    if (!ffprobePath) {
      throw new Error('FFprobe non trovato accanto a FFmpeg: impossibile verificare durata e tracce del file MP4.');
    }
    const { stdout = '' } = await runFile(ffprobePath, [
      '-v', 'error',
      '-show_entries', 'format=duration:stream=codec_type,duration,avg_frame_rate,sample_rate,channels',
      '-of', 'json',
      filePath
    ], { windowsHide: true, timeout: 30000, maxBuffer: 1024 * 1024 });
    let data;
    try {
      data = JSON.parse(stdout);
    } catch (error) {
      throw new Error(`FFprobe ha restituito dati non validi: ${error.message}`);
    }
    const streams = Array.isArray(data.streams) ? data.streams : [];
    const video = streams.find((stream) => stream.codec_type === 'video');
    const audio = streams.find((stream) => stream.codec_type === 'audio');
    if (!video || !audio) {
      throw new Error('Verifica MP4 fallita: il file deve contenere sia video sia audio.');
    }
    const durationMs = Number(data.format?.duration) * 1000;
    if (!Number.isFinite(durationMs) || durationMs <= 0) {
      throw new Error('FFprobe non è riuscito a determinare la durata MP4.');
    }
    const videoDurationMs = Number(video.duration) > 0 ? Number(video.duration) * 1000 : null;
    const audioDurationMs = Number(audio.duration) > 0 ? Number(audio.duration) * 1000 : null;
    if (videoDurationMs && audioDurationMs) {
      const trackToleranceMs = Math.max(750, durationMs * 0.08);
      if (Math.abs(videoDurationMs - audioDurationMs) > trackToleranceMs) {
        throw new Error(`Durata delle tracce non allineata: video ${Math.round(videoDurationMs)} ms, audio ${Math.round(audioDurationMs)} ms.`);
      }
    }
    const frameRate = String(video.avg_frame_rate || '');
    return {
      durationMs,
      videoDurationMs,
      audioDurationMs,
      frameRate,
      audioSampleRate: Number(audio.sample_rate) || null,
      audioChannels: Number(audio.channels) || null
    };
  };

  const stopCapture = async () => {
    if (operation === 'starting') {
      throw new Error('La registrazione si sta preparando; attendere il risultato di AVVIA REGISTRAZIONE prima dello STOP.');
    }
    if (operation === 'finalizing') {
      throw new Error('La finalizzazione MP4 è già in corso.');
    }
    const recording = active;
    if (!recording) return { ok: true, stopped: false, recordingDir: outputDir };
    operation = 'finalizing';
    const durationMs = Math.max(0, Date.now() - recording.startedAt);
    const temporaryMp4 = `${recording.targetFilePath}.partial`;
    try {
      if (recording.writeError) throw recording.writeError;
      await new Promise((resolve, reject) => {
        recording.writeStream.once('error', reject);
        recording.writeStream.end(resolve);
      });
      if (!fs.existsSync(recording.sourceFilePath) || fs.statSync(recording.sourceFilePath).size < 1024) {
        throw new Error('MediaRecorder non ha prodotto un file WebM valido.');
      }

      const ffmpegPath = resolveFfmpeg();
      const ffprobePath = resolveFfprobe(ffmpegPath);
      try { fs.rmSync(temporaryMp4, { force: true }); } catch (_) {}
      const isRecorderMp4 = /^video\/mp4(?:;|$)/i.test(recording.mimeType);
      const encodingArgs = isRecorderMp4
        ? ['-c:v', 'copy', '-c:a', 'copy']
        : [
            '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p',
            '-fps_mode:v', 'vfr',
            '-c:a', 'aac', '-b:a', '128k'
          ];
      await runFile(ffmpegPath, [
        '-hide_banner', '-loglevel', 'error', '-y',
        '-i', recording.sourceFilePath,
        '-map', '0:v:0', '-map', '0:a:0',
        ...encodingArgs,
        '-movflags', '+faststart', '-f', 'mp4', temporaryMp4
      ], { windowsHide: true, timeout: STOP_TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024 });

      if (!fs.existsSync(temporaryMp4) || fs.statSync(temporaryMp4).size < 1024) {
        throw new Error('FFmpeg non ha creato un file MP4 valido.');
      }
      await runFile(ffmpegPath, [
        '-hide_banner', '-v', 'error', '-i', temporaryMp4,
        '-map', '0:v:0', '-map', '0:a:0', '-f', 'null', '-'
      ], { windowsHide: true, timeout: STOP_TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024 });
      const mediaInfo = await probeOutput(ffprobePath, temporaryMp4);
      const durationToleranceMs = Math.max(1000, durationMs * 0.15);
      if (Math.abs(mediaInfo.durationMs - durationMs) > durationToleranceMs) {
        throw new Error(`Durata MP4 non coerente con la ripresa: timer ${durationMs} ms, file ${Math.round(mediaInfo.durationMs)} ms.`);
      }

      fs.renameSync(temporaryMp4, recording.targetFilePath);
      const stats = fs.statSync(recording.targetFilePath);
      fs.rmSync(recording.sourceFilePath, { force: true });
      lastError = '';
      return {
        ok: true,
        stopped: true,
        recordingMode: 'electron-media-recorder',
        startedAt: recording.startedAt,
        durationMs,
        mediaDurationMs: Math.round(mediaInfo.durationMs),
        videoDurationMs: mediaInfo.videoDurationMs,
        audioDurationMs: mediaInfo.audioDurationMs,
        frameRate: mediaInfo.frameRate,
        audioSampleRate: mediaInfo.audioSampleRate,
        audioChannels: mediaInfo.audioChannels,
        filePath: recording.targetFilePath,
        finalFilePath: recording.targetFilePath,
        finalFileName: recording.targetFileName,
        sourceFilePath: recording.sourceFilePath,
        targetFilePath: recording.targetFilePath,
        fileVerified: true,
        fileSizeBytes: stats.size,
        durationVerified: true,
        conversion: {
          ok: true,
          verified: true,
          method: isRecorderMp4 ? 'mp4-remux' : 'webm-to-h264-aac-mp4'
        },
        cameraName: recording.cameraName,
        audioDeviceName: recording.audioDeviceName,
        recordingDir: outputDir
      };
    } catch (error) {
      try { fs.rmSync(temporaryMp4, { force: true }); } catch (_) {}
      lastError = error.message;
      throw new Error(`Finalizzazione MP4 non riuscita. Sorgente conservata in ${recording.sourceFilePath}. ${error.message}`);
    } finally {
      operation = null;
      active = null;
    }
  };

  const cancelCapture = async () => {
    const recording = active;
    if (!recording) return { ok: true, cancelled: false };
    operation = 'cancelling';
    try {
      await new Promise((resolve, reject) => {
        recording.writeStream.once('error', reject);
        recording.writeStream.end(resolve);
      });
      fs.rmSync(recording.sourceFilePath, { force: true });
      return { ok: true, cancelled: true };
    } finally {
      operation = null;
      active = null;
    }
  };

  const stopForShutdown = async () => {
    if (!active) return;
    try {
      await stopCapture();
    } catch (error) {
      console.error('[webcam-media-recorder] stop on shutdown failed:', error.message);
    }
  };

  return { startCapture, writeChunk, stopCapture, cancelCapture, getState, stopForShutdown };
}

module.exports = { createWebcamMediaRecorder };
