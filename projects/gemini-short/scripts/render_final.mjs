#!/usr/bin/env node
/**
 * Deterministic 60 fps CFR renderer for "Why Gemini AI hits different."
 *
 * - Benchmarks 10 frames, auto-selects supersampling only if hardware speed allows
 *   (< 0.6 s/frame on a real GPU). Software rendering stays at native 1080x1920 MSAA 4x.
 * - Renders frame i at exactly t = i / 60 via window.renderAtTime(t); no rAF / wall clocks.
 * - Pipes lossless PNG frames straight into FFmpeg (no PNG frame dumps on disk).
 * - Supports optional multi-worker segments for software rasterizers; segments are encoded
 *   with identical x264 settings and stream-copied into the final MP4 with AAC audio.
 *
 * Env:
 *   GEMINI_WEBGL_BACKEND=auto|swiftshader|llvmpipe|hardware   (default auto)
 *   GEMINI_RENDER_WORKERS=1..4
 *   GEMINI_LIMIT_FRAMES=N     (test encode of the first N frames, output via GEMINI_OUTPUT)
 *   GEMINI_OUTPUT=/path.mp4   (override output; default <project>/output/gemini_short_final.mp4)
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { startServer } from './serve.mjs';
import { launchRenderBrowser, openRenderPage, capturePng } from './browser.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FFMPEG = process.env.FFMPEG || path.join(ROOT, '.toolchain', 'ffmpeg', 'ffmpeg');
const FFPROBE = process.env.FFPROBE || path.join(ROOT, '.toolchain', 'ffmpeg', 'ffprobe');
const FPS = 60;
const W = 1080, H = 1920;

const timeline = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'timeline.json'), 'utf8'));
const FULL_FRAMES = timeline.frameCount;
const LIMIT = process.env.GEMINI_LIMIT_FRAMES ? Math.min(FULL_FRAMES, parseInt(process.env.GEMINI_LIMIT_FRAMES, 10)) : FULL_FRAMES;
const TOTAL_FRAMES = LIMIT;
const IS_TEST = TOTAL_FRAMES < FULL_FRAMES;
const BACKEND = process.env.GEMINI_WEBGL_BACKEND || 'auto';
const WORKERS_REQ = parseInt(process.env.GEMINI_RENDER_WORKERS || '0', 10);
const FINAL_OUT = process.env.GEMINI_OUTPUT
  ? path.resolve(process.env.GEMINI_OUTPUT)
  : path.resolve(ROOT, 'output', 'gemini_short_final.mp4');
const OUT_DIR = path.dirname(FINAL_OUT);
const RENDER_DIR = path.join(OUT_DIR, path.basename(FINAL_OUT, '.mp4') + '.render_tmp');
const LOG_DIR = path.join(ROOT, 'logs');
fs.mkdirSync(OUT_DIR, { recursive: true });
fs.mkdirSync(RENDER_DIR, { recursive: true });
fs.mkdirSync(LOG_DIR, { recursive: true });
fs.writeFileSync(path.join(LOG_DIR, 'render_final.log'), '');

const tStart = Date.now();
function log(...args) {
  const line = `[render +${((Date.now() - tStart) / 1000).toFixed(1)}s] ` + args.map(String).join(' ');
  console.log(line);
  try { fs.appendFileSync(path.join(LOG_DIR, 'render_final.log'), line + '\n'); } catch {}
}

const X264_ARGS = [
  '-c:v', 'libx264', '-profile:v', 'high', '-level', '4.2', '-preset', 'slow', '-crf', '16', '-pix_fmt', 'yuv420p',
  '-r', '60', '-fps_mode', 'cfr', '-g', '30', '-keyint_min', '30', '-sc_threshold', '0',
  '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-color_range', 'tv',
];

function run(cmd, args, { capture = false } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ['ignore', capture ? 'pipe' : 'ignore', 'pipe'] });
    let out = '', err = '';
    if (p.stdout) p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { err += d; if (err.length > 200000) err = err.slice(-100000); });
    p.on('error', reject);
    p.on('close', (code) => {
      if (code === 0) resolve({ out, err });
      else reject(new Error(`${path.basename(cmd)} exited ${code}\n${err.slice(-4000)}`));
    });
  });
}

function ffprobeJson(file, extra = []) {
  return new Promise((resolve, reject) => {
    const p = spawn(FFPROBE, ['-v', 'error', '-print_format', 'json', ...extra, file], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { err += d; });
    p.on('error', reject);
    p.on('close', (code) => code === 0 ? resolve(JSON.parse(out)) : reject(new Error('ffprobe failed: ' + err)));
  });
}

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function splitFrames(total, workers, gop = 30) {
  workers = Math.max(1, Math.min(workers, Math.floor(total / gop) || 1, 4));
  const base = Math.floor(total / workers / gop) * gop;
  const sizes = Array(workers).fill(base);
  let rem = total - base * workers;
  let i = workers - 1;
  while (rem > 0) {
    if (rem >= gop) { sizes[i] += gop; rem -= gop; }
    else { sizes[i] += rem; rem = 0; }
    i = (i - 1 + workers) % workers;
  }
  const segs = [];
  let start = 0;
  for (const n of sizes) { segs.push({ start, count: n }); start += n; }
  return segs;
}

async function drainWrite(stream, buf) {
  if (!stream.write(buf)) {
    await new Promise((res, rej) => {
      stream.once('drain', res);
      stream.once('error', rej);
    });
  }
}

/* ====================================================================================== */
/*  1. Benchmark 10 frames & decide SSAA                                                  */
/* ====================================================================================== */
async function benchmark() {
  log(`benchmark: launching browser (backend=${BACKEND})`);
  const launched = await launchRenderBrowser({ backend: BACKEND, log });
  const srv = await startServer({ port: 0 });
  try {
    const { page, cdp, context } = await openRenderPage(launched.browser, srv.url, { dpr: 1, scale: 1 });
    const diag = await page.evaluate(() => window.__diag);
    const times = [2.9, 4.8, 7.1, 9.6, 11.7, 14.05, 15.9, 18.15, 20.5, 22.5];
    const samples = [];
    // warm one frame (not measured beyond its own capture time)
    await page.evaluate(() => window.renderAtTime(3.0));
    await capturePng(cdp);
    for (let i = 0; i < times.length; i++) {
      const t0 = Date.now();
      await page.evaluate((t) => window.renderAtTime(t), times[i]);
      const png = await capturePng(cdp);
      const ms = Date.now() - t0;
      samples.push({ t: times[i], ms, bytes: png.length });
      log(`bench ${String(i + 1).padStart(2, '0')}/10 t=${times[i].toFixed(2)}s  ${ms}ms  png=${(png.length / 1048576).toFixed(2)}MB`);
    }
    await context.close();
    const totalMs = samples.reduce((a, s) => a + s.ms, 0);
    const avgMs = totalMs / samples.length;
    const isHardware = launched.mode === 'hardware';
    const ssaa = isHardware && avgMs < 600; // spec: only hardware <0.6s/frame supersamples
    const result = {
      backendRequested: BACKEND, backendUsed: launched.backendUsed, mode: launched.mode, gpu: diag.gpu,
      bootMs: diag.totalBootMs, fontsOk: diag.fonts.ok, composer: diag.composer,
      averageFrameMs: +avgMs.toFixed(1), averageFrameSec: +(avgMs / 1000).toFixed(3),
      samples, nativeResolution: [W, H], targetResolution: [W, H], fps: FPS,
      supersample: ssaa, renderScale: ssaa ? 2 : 1, renderResolution: ssaa ? [W * 2, H * 2] : [W, H],
      decision: ssaa ? 'supersample 2160x3840 (DPR 2) + Lanczos downscale' : 'native 1080x1920 with MSAA 4x',
    };
    fs.writeFileSync(path.join(LOG_DIR, 'benchmark.json'), JSON.stringify(result, null, 2));
    log(`benchmark: mode=${launched.mode} avg=${avgMs.toFixed(0)}ms/frame -> ${result.decision}`);
    return result;
  } finally {
    await launched.browser.close().catch(() => {});
    await srv.close().catch(() => {});
  }
}

/* ====================================================================================== */
/*  2. Single-worker direct pipe to final MP4                                             */
/* ====================================================================================== */
async function renderSingle(serverUrl, scale, dpr, srv) {
  const launched = await launchRenderBrowser({ backend: BACKEND, log });
  const { page, cdp, context } = await openRenderPage(launched.browser, serverUrl, { dpr, scale });
  const duration = TOTAL_FRAMES / FPS;
  const tmpOut = IS_TEST ? FINAL_OUT : path.join(RENDER_DIR, 'final_direct.mp4');
  const ffArgs = ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', '60', '-vcodec', 'png', '-i', '-', '-i', path.join(ROOT, 'audio', 'master_audio.wav')];
  if (scale !== 1) ffArgs.push('-vf', 'scale=1080:1920:flags=lanczos');
  ffArgs.push('-map', '0:v:0', '-map', '1:a:0', ...X264_ARGS, '-frames:v', String(TOTAL_FRAMES), '-t', duration.toFixed(6),
    '-c:a', 'aac', '-b:a', '256k', '-ar', '48000', '-ac', '2', '-movflags', '+faststart', '-map_metadata', '-1',
    '-metadata', 'title=Why Gemini AI hits different.', tmpOut);
  const ff = spawn(FFMPEG, ffArgs, { stdio: ['pipe', 'ignore', 'pipe'] });
  let ffErr = '';
  ff.stderr.on('data', (d) => { ffErr += d; });
  const ffDone = new Promise((res, rej) => {
    ff.on('error', rej);
    ff.on('close', (code) => code === 0 ? res() : rej(new Error(`ffmpeg exited ${code}: ${ffErr.slice(-3000)}`)));
  });
  // warm-up so the very first piped frame is settled
  await page.evaluate((t) => window.renderAtTime(t), 0);
  await capturePng(cdp);
  const tBegin = Date.now();
  for (let i = 0; i < TOTAL_FRAMES; i++) {
    await page.evaluate((t) => window.renderAtTime(t), i / FPS);
    const png = await capturePng(cdp);
    await drainWrite(ff.stdin, png);
    if (i % 30 === 0 || i === TOTAL_FRAMES - 1) {
      const elapsed = (Date.now() - tBegin) / 1000;
      const rate = (i + 1) / Math.max(elapsed, 1e-6);
      const eta = (TOTAL_FRAMES - i - 1) / Math.max(rate, 1e-6);
      log(`[single] frame ${i + 1}/${TOTAL_FRAMES} (${((i + 1) / TOTAL_FRAMES * 100).toFixed(1)}%) ${rate.toFixed(2)} fps  eta ${(eta / 60).toFixed(1)} min`);
    }
  }
  ff.stdin.end();
  await ffDone;
  if (!IS_TEST) fs.renameSync(tmpOut, FINAL_OUT);
  await context.close();
  await launched.browser.close();
}

/* ====================================================================================== */
/*  3. Multi-worker segmented render (video-only segments -> stream-copy concat -> mux)   */
/* ====================================================================================== */
async function renderWorker(serverUrl, scale, dpr, seg, k, nWorkers) {
  const logFile = path.join(LOG_DIR, `render_worker_${k}.log`);
  fs.writeFileSync(logFile, '');
  const wlog = (msg) => {
    const line = `[w${k} +${((Date.now() - seg.t0) / 1000).toFixed(1)}s] ${msg}`;
    fs.appendFileSync(logFile, line + '\n');
    log(line);
  };
  seg.t0 = Date.now();
  let launched;
  try {
    wlog(`launching (${BACKEND}) for frames ${seg.start}..${seg.start + seg.count - 1} (${seg.count})`);
    launched = await launchRenderBrowser({ backend: BACKEND, log: (m) => fs.appendFileSync(logFile, m + '\n') });
    const { page, cdp, context } = await openRenderPage(launched.browser, serverUrl, { dpr, scale });
    wlog(`page ready; piping PNG -> ${path.basename(seg.file)}`);
    const ffArgs = ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', '60', '-vcodec', 'png', '-i', '-'];
    if (scale !== 1) ffArgs.push('-vf', 'scale=1080:1920:flags=lanczos');
    ffArgs.push(...X264_ARGS, '-frames:v', String(seg.count), '-an', '-movflags', '+faststart', seg.file);
    const ff = spawn(FFMPEG, ffArgs, { stdio: ['pipe', 'ignore', 'pipe'] });
    let ffErr = '';
    ff.stderr.on('data', (d) => { ffErr += d; });
    const ffDone = new Promise((res, rej) => {
      ff.on('error', rej);
      ff.on('close', (code) => code === 0 ? res() : rej(new Error(`ffmpeg exited ${code}: ${ffErr.slice(-3000)}`)));
    });
    // warm-up frame (not piped) so shader/texture upload cost is excluded from frame 0
    await page.evaluate((t) => window.renderAtTime(t), seg.start / FPS);
    await capturePng(cdp);
    const tBegin = Date.now();
    for (let n = 0; n < seg.count; n++) {
      const fi = seg.start + n;
      await page.evaluate((t) => window.renderAtTime(t), fi / FPS);
      const png = await capturePng(cdp);
      await drainWrite(ff.stdin, png);
      if (n % 30 === 0 || n === seg.count - 1) {
        const el = (Date.now() - tBegin) / 1000;
        const fps = (n + 1) / Math.max(el, 1e-6);
        const eta = (seg.count - n - 1) / Math.max(fps, 1e-6);
        wlog(`frame ${n + 1}/${seg.count} (abs ${fi}) ${fps.toFixed(2)} fps eta ${(eta / 60).toFixed(1)} min`);
      }
    }
    ff.stdin.end();
    await ffDone;
    wlog(`segment encoded OK (${(fs.statSync(seg.file).size / 1048576).toFixed(1)} MB)`);
    await context.close();
    await launched.browser.close();
    seg.done = true;
  } catch (e) {
    seg.error = String(e && e.stack ? e.stack : e);
    wlog('ERROR: ' + seg.error);
    try { if (launched?.browser) await launched.browser.close(); } catch {}
    throw e;
  }
}

async function concatAndMux(segments, duration) {
  const listFile = path.join(RENDER_DIR, 'concat_list.txt');
  const lines = ['ffconcat version 1.0'];
  for (const s of segments) lines.push(`file '${s.file.replace(/'/g, "'\\''")}'`);
  fs.writeFileSync(listFile, lines.join('\n') + '\n');
  const tmpMux = IS_TEST ? FINAL_OUT : path.join(RENDER_DIR, 'final_mux.mp4');
  const args = [
    '-y', '-hide_banner', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', listFile,
    '-i', path.join(ROOT, 'audio', 'master_audio.wav'),
    '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy',
    '-c:a', 'aac', '-b:a', '256k', '-ar', '48000', '-ac', '2',
    '-t', duration.toFixed(6), '-movflags', '+faststart', '-map_metadata', '-1',
    '-metadata', 'title=Why Gemini AI hits different.', tmpMux,
  ];
  log('concat+mux: stream-copying video segments and encoding AAC 256k audio');
  await run(FFMPEG, args);
  if (!IS_TEST) fs.renameSync(tmpMux, FINAL_OUT);
}

/* ====================================================================================== */
/*  main                                                                                  */
/* ====================================================================================== */
let server, exitCode = 0;
try {
  log(`start: totalFrames=${TOTAL_FRAMES} (limit=${LIMIT}, full=${FULL_FRAMES}) test=${IS_TEST} backend=${BACKEND} workersReq=${WORKERS_REQ} out=${FINAL_OUT}`);
  if (!fs.existsSync(path.join(ROOT, 'audio', 'master_audio.wav'))) throw new Error('master_audio.wav missing');
  const bench = await benchmark();
  const scale = bench.supersample ? 2 : 1;
  const dpr = bench.supersample ? 2 : 1;
  const duration = TOTAL_FRAMES / FPS;

  let workers = WORKERS_REQ > 0 ? WORKERS_REQ : (bench.backendUsed === 'llvmpipe' ? 3 : 1);
  if (TOTAL_FRAMES < 60) workers = 1;
  const segments = workers > 1 ? splitFrames(TOTAL_FRAMES, workers) : [{ start: 0, count: TOTAL_FRAMES, file: path.join(RENDER_DIR, 'seg_0.mp4') }];
  for (let k = 0; k < segments.length; k++) segments[k].file = path.join(RENDER_DIR, `seg_${k}.mp4`);
  log(`workers=${segments.length} scale=${scale} dpr=${dpr} segments=${segments.map((s) => `${s.start}+${s.count}`).join(', ')}`);

  server = await startServer({ port: 0 });
  const tRender = Date.now();
  if (segments.length === 1) {
    await renderSingle(server.url, scale, dpr);
  } else {
    const tasks = segments.map((seg, k) => renderWorker(server.url, scale, dpr, seg, k, segments.length));
    const settled = await Promise.allSettled(tasks);
    const failed = settled.filter((s) => s.status === 'rejected');
    if (failed.length) {
      const err = new Error(`worker failure: ${failed.map((f) => f.reason?.message || f.reason).join(' | ')}`);
      err.segments = segments.map((s) => ({ start: s.start, count: s.count, done: !!s.done, error: s.error || null, file: s.file }));
      throw err;
    }
    await concatAndMux(segments, duration);
  }
  const renderMs = Date.now() - tRender;
  log(`ENCODE DONE in ${(renderMs / 1000).toFixed(1)}s -> ${FINAL_OUT}`);

  // report + lightweight verification
  const probe = await ffprobeJson(FINAL_OUT, ['-show_format', '-show_streams']);
  const v = probe.streams.find((s) => s.codec_type === 'video');
  const a = probe.streams.find((s) => s.codec_type === 'audio');
  const report = {
    finishedAt: new Date().toISOString(),
    output: FINAL_OUT, test: IS_TEST, framesRequested: TOTAL_FRAMES, durationTarget: duration,
    backend: { requested: BACKEND, used: bench.backendUsed, mode: bench.mode, gpu: bench.gpu },
    benchmark: { averageFrameMs: bench.averageFrameMs, decision: bench.decision, supersample: bench.supersample, renderScale: scale },
    workers: segments.length, segments: segments.map((s) => ({ start: s.start, count: s.count, file: path.basename(s.file) })),
    timings: { benchmarkMs: null, renderEncodeMs: renderMs, totalMs: Date.now() - tStart },
    ffmpegVideoArgs: X264_ARGS, ffmpegAudioArgs: ['-c:a', 'aac', '-b:a', '256k', '-ar', '48000', '-ac', '2'],
    file: { bytes: fs.statSync(FINAL_OUT).size, sha256: sha256(FINAL_OUT) },
    probe: {
      format: { duration: probe.format.duration, size: probe.format.size, bit_rate: probe.format.bit_rate, format_name: probe.format.format_name },
      video: { codec: v?.codec_name, profile: v?.profile, level: v?.level, width: v?.width, height: v?.height, pix_fmt: v?.pix_fmt, r_frame_rate: v?.r_frame_rate, avg_frame_rate: v?.avg_frame_rate, nb_frames: v?.nb_frames, color_space: v?.color_space, color_transfer: v?.color_transfer, color_primaries: v?.color_primaries, color_range: v?.color_range, duration: v?.duration },
      audio: { codec: a?.codec_name, sample_rate: a?.sample_rate, channels: a?.channels, bit_rate: a?.bit_rate, duration: a?.duration, profile: a?.profile },
    },
  };
  fs.writeFileSync(path.join(LOG_DIR, 'render_report.json'), JSON.stringify(report, null, 2));
  log('report: ' + JSON.stringify(report.probe));
  log(`file: ${(report.file.bytes / 1048576).toFixed(2)} MB sha256=${report.file.sha256.slice(0, 16)}…`);

  // clean temp segments after success (frames were never written to disk)
  if (!IS_TEST) {
    try { fs.rmSync(RENDER_DIR, { recursive: true, force: true }); } catch (e) { log('cleanup warning: ' + e.message); }
  }
  log(`ALL DONE total=${((Date.now() - tStart) / 1000).toFixed(1)}s`);
} catch (e) {
  exitCode = 1;
  log('FAILED: ' + (e && e.stack ? e.stack : String(e)));
  if (e && e.segments) fs.writeFileSync(path.join(LOG_DIR, 'render_failure.json'), JSON.stringify(e.segments, null, 2));
} finally {
  if (server) await server.close().catch(() => {});
  if (exitCode !== 0) {
    // keep temp segments/logs for debugging; final path untouched
  }
  process.exit(exitCode);
}
