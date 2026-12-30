#!/usr/bin/env node
// Render the visual self-audit keyframes (1090x1920 unless dpr/scale env set).
// Usage: GEMINI_WEBGL_BACKEND=llvmpipe node scripts/render_keyframes.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from './serve.mjs';
import { launchRenderBrowser, openRenderPage, capturePng } from './browser.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'keyframes');
fs.mkdirSync(OUT, { recursive: true });

const KEYFRAMES = [
  ['01_frame0', 0.0, 'Frame 0 · hook tiles'],
  ['02_mid_hook', 1.62, 'Mid-hook · star assembled'],
  ['03_act2_live', 5.38, 'Act 2 · Gemini Live'],
  ['04_act2_context', 7.32, 'Act 2 · 1M+ context'],
  ['05_act2_workspace', 11.72, 'Act 2 · Google Workspace'],
  ['06_act3_nano', 14.05, 'Act 3 · Nano Banana'],
  ['07_act3_omni', 15.92, 'Act 3 · Omni'],
  ['08_act3_lyria', 18.18, 'Act 3 · Lyria 3'],
  ['09_act4_hero', 20.56, 'Act 4 · hero pullback'],
  ['10_ending', 22.50, 'Ending · CTA settle'],
];

const tAll = Date.now();
const srv = await startServer({ port: 0 });
let launched;
const summary = { backend: null, gpu: null, frames: [], keyframes: KEYFRAMES.map(([id, t, label]) => ({ id, t, label })) };
try {
  launched = await launchRenderBrowser({ log: (m) => console.log(m) });
  const scale = parseFloat(process.env.GEMINI_SCALE || '1');
  const dpr = parseInt(process.env.GEMINI_DPR || '1', 10);
  const { page, cdp, context, logs } = await openRenderPage(launched.browser, srv.url, { dpr, scale });
  const diag = await page.evaluate(() => window.__diag);
  summary.backend = launched.backendUsed;
  summary.gpu = diag.gpu;
  summary.fontsOk = diag.fonts.ok;
  summary.composer = diag.composer;
  summary.bootMs = diag.totalBootMs;
  console.log(`[keyframes] backend=${launched.backendUsed} gpu="${diag.gpu.renderer}" boot=${diag.totalBootMs}ms fontsOk=${diag.fonts.ok}`);

  for (const [id, t, label] of KEYFRAMES) {
    const t0 = Date.now();
    await page.evaluate((tt) => window.renderAtTime(tt), t);
    const tRender = Date.now() - t0;
    const t1 = Date.now();
    const png = await capturePng(cdp);
    const tShot = Date.now() - t1;
    const file = path.join(OUT, `${id}_${t.toFixed(2)}s.png`);
    fs.writeFileSync(file, png);
    summary.frames.push({ id, t, label, msRender: tRender, msCapture: tShot, bytes: png.length, file: path.relative(ROOT, file) });
    console.log(`[keyframes] ${id.padEnd(20)} t=${t.toFixed(2)}s  render=${tRender}ms capture=${tShot}ms  bytes=${png.length}`);
  }
  fs.writeFileSync(path.join(ROOT, 'logs', 'keyframes_diag.json'), JSON.stringify({ ...summary, logs }, null, 2));
  fs.writeFileSync(path.join(ROOT, 'keyframes', 'manifest.json'), JSON.stringify(summary, null, 2));
  await context.close();
} catch (e) {
  console.error('[keyframes] FAILED:', e);
  process.exitCode = 1;
} finally {
  if (launched?.browser) await launched.browser.close().catch(() => {});
  await srv.close().catch(() => {});
  console.log(`[keyframes] total ${((Date.now() - tAll) / 1000).toFixed(1)}s`);
}
