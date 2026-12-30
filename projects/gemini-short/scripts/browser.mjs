// Shared Chromium launcher with GPU auto-detection and software fallbacks.
// Backend selection:
//   GEMINI_WEBGL_BACKEND=auto (default)  -> hardware if available, otherwise SwiftShader
//                                          flags mandated by the pipeline spec.
//   GEMINI_WEBGL_BACKEND=llvmpipe        -> Mesa llvmpipe via ANGLE gl-egl (software OpenGL ES).
//   GEMINI_WEBGL_BACKEND=swiftshader     -> ANGLE SwiftShader (software Vulkan).
import { chromium } from 'playwright';

export const COMMON_ARGS = [
  '--ignore-gpu-blocklist', '--enable-webgl', '--disable-dev-shm-usage', '--hide-scrollbars',
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
  '--disable-backgrounding-occluded-windows', '--mute-audio',
];
export const SWIFTSHADER_ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
export const LLVMPIPE_ARGS = ['--use-gl=angle', '--use-angle=gl-egl'];
export const HARDWARE_ARGS = [];

async function probe(browser) {
  const page = await browser.newPage({ viewport: { width: 320, height: 240 } });
  try {
    await page.setContent('<canvas id="c" width="320" height="240"></canvas>');
    const info = await page.evaluate(() => {
      const c = document.getElementById('c');
      const gl = c.getContext('webgl2');
      if (!gl) return { ok: false };
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      return {
        ok: true,
        vendor: ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : '',
        renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : '',
      };
    });
    return info;
  } catch (e) {
    return { ok: false, error: String(e) };
  } finally {
    await page.close();
  }
}

function classify(info) {
  const r = `${info.vendor || ''} ${info.renderer || ''}`.toLowerCase();
  if (!info.ok) return 'failed';
  if (/swiftshader/.test(r)) return 'swiftshader';
  if (/llvmpipe|softpipe|software|lavapipe/.test(r)) return 'software';
  return 'hardware';
}

export async function launchRenderBrowser({ backend = process.env.GEMINI_WEBGL_BACKEND || 'auto', log = console.log } = {}) {
  const headless = process.env.GEMINI_HEADED !== '1';
  // 1. hardware attempt
  if (backend === 'auto' || backend === 'hardware') {
    let b;
    try {
      b = await chromium.launch({ headless, args: [...COMMON_ARGS, ...HARDWARE_ARGS] });
      const info = await probe(b);
      const cls = classify(info);
      if (cls === 'hardware') {
        log(`[browser] hardware WebGL detected: ${info.renderer}`);
        return { browser: b, mode: 'hardware', gpu: info, backendUsed: 'hardware' };
      }
      log(`[browser] no hardware WebGL (probe -> ${cls}: ${info.renderer || info.error || 'n/a'})`);
      await b.close();
      if (backend === 'hardware') throw new Error('hardware WebGL was requested but is unavailable');
    } catch (e) {
      if (b) { try { await b.close(); } catch {} }
      if (backend === 'hardware') throw e;
    }
  }

  const tryLaunch = async (name, args) => {
    const b = await chromium.launch({ headless, args: [...COMMON_ARGS, ...args] });
    const info = await probe(b);
    if (!info.ok) {
      await b.close();
      throw new Error(`${name} WebGL probe failed: ${JSON.stringify(info)}`);
    }
    return { b, info };
  };

  if (backend === 'llvmpipe' || backend === 'gl-egl') {
    try {
      const { b, info } = await tryLaunch('llvmpipe', LLVMPIPE_ARGS);
      log(`[browser] software OpenGL ES via ANGLE gl-egl: ${info.renderer}`);
      return { browser: b, mode: 'llvmpipe', gpu: info, backendUsed: 'llvmpipe' };
    } catch (e) {
      log(`[browser] llvmpipe launch failed (${e.message}); falling back to SwiftShader`);
    }
  }

  // 2. Spec-mandated SwiftShader fallback (also the auto default when no hardware exists)
  const { b, info } = await tryLaunch('swiftshader', SWIFTSHADER_ARGS);
  log(`[browser] SwiftShader software WebGL: ${info.renderer}`);
  return { browser: b, mode: 'swiftshader', gpu: info, backendUsed: 'swiftshader' };
}

export async function openRenderPage(browser, baseUrl, { dpr = 1, scale = 1, query = '' } = {}) {
  const context = await browser.newContext({
    viewport: { width: 1080, height: 1920 },
    deviceScaleFactor: dpr,
    screen: { width: 1080, height: 1920 },
  });
  const page = await context.newPage();
  const logs = [];
  page.on('console', (m) => {
    const line = `[${m.type()}] ${m.text()}`;
    logs.push(line);
    if (m.type() === 'error') console.log('[page:error]', m.text().slice(0, 600));
  });
  page.on('pageerror', (e) => { logs.push('[pageerror] ' + e.message); console.log('[pageerror]', e.message); });
  page.on('requestfailed', (r) => logs.push(`[requestfailed] ${r.url()} ${r.failure()?.errorText || ''}`));
  const url = `${baseUrl}/app/index.html?scale=${scale}${query ? '&' + query : ''}`;
  await page.goto(url, { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => window.__ready === true || window.__error, { timeout: 120000 });
  const err = await page.evaluate(() => window.__error || null);
  if (err) throw new Error('App boot failed: ' + err);
  const cdp = await context.newCDPSession(page);
  return { context, page, cdp, logs, url };
}

/** Fast lossless PNG capture via CDP (optimizeForSpeed keeps the same pixels, faster encode). */
export async function capturePng(cdp) {
  const { data } = await cdp.send('Page.captureScreenshot', {
    format: 'png', fromSurface: true, optimizeForSpeed: true, captureBeyondViewport: false,
  });
  return Buffer.from(data, 'base64');
}
