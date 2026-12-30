#!/usr/bin/env node
// Lightweight static HTTP server with MIME types + HTTP Range support.
// Usage: node scripts/serve.mjs [port]
// Or import { startServer } from './serve.mjs' inside render scripts.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const PROJECT_ROOT = path.resolve(__dirname, '..');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.mp4': 'video/mp4',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.wasm': 'application/wasm',
  '.glsl': 'text/plain; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

export function startServer({ root = PROJECT_ROOT, port = 0, host = '127.0.0.1' } = {}) {
  root = path.resolve(root);
  const server = http.createServer((req, res) => {
    try {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, { Allow: 'GET, HEAD', 'Content-Type': 'text/plain' });
        return res.end('Method Not Allowed');
      }
      const requestUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
      let rel = decodeURIComponent(requestUrl.pathname);
      if (rel === '/' || rel === '') {
        res.writeHead(302, { Location: '/app/index.html' });
        return res.end();
      }
      // Normalize and prevent traversal outside project root.
      const abs = path.resolve(root, '.' + rel);
      if (abs !== root && !abs.startsWith(root + path.sep)) {
        res.writeHead(403, { 'Content-Type': 'text/plain' });
        return res.end('Forbidden');
      }
      let stat;
      try {
        stat = fs.statSync(abs);
      } catch {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end('Not found: ' + rel);
      }
      let filePath = abs;
      if (stat.isDirectory()) {
        filePath = path.join(abs, 'index.html');
        try {
          stat = fs.statSync(filePath);
        } catch {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          return res.end('Directory index missing');
        }
      }
      const ext = path.extname(filePath).toLowerCase();
      const type = MIME[ext] || 'application/octet-stream';
      const total = stat.size;
      const etag = `W/"${total.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`;
      const baseHeaders = {
        'Content-Type': type,
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'no-store, max-age=0',
        'Access-Control-Allow-Origin': '*',
        'ETag': etag,
      };
      if (req.headers['if-none-match'] === etag) {
        res.writeHead(304, baseHeaders);
        return res.end();
      }
      let start = 0;
      let end = total - 1;
      let status = 200;
      const range = req.headers.range;
      if (range) {
        const m = /^bytes=(\d*)-(\d*)$/.exec(String(range).trim());
        if (!m) {
          res.writeHead(416, { ...baseHeaders, 'Content-Range': `bytes */${total}` });
          return res.end();
        }
        if (m[1] === '' && m[2] !== '') {
          // suffix range: last N bytes
          const n = Math.min(parseInt(m[2], 10), total);
          start = total - n;
          end = total - 1;
        } else {
          start = m[1] === '' ? 0 : parseInt(m[1], 10);
          end = m[2] === '' ? total - 1 : Math.min(parseInt(m[2], 10), total - 1);
        }
        if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= total) {
          res.writeHead(416, { ...baseHeaders, 'Content-Range': `bytes */${total}` });
          return res.end();
        }
        status = 206;
      }
      const length = end - start + 1;
      const headers = {
        ...baseHeaders,
        'Content-Length': String(length),
        'Content-Range': status === 206 ? `bytes ${start}-${end}/${total}` : undefined,
      };
      if (status === 200) delete headers['Content-Range'];
      res.writeHead(status, headers);
      if (req.method === 'HEAD') return res.end();
      const stream = fs.createReadStream(filePath, { start, end });
      stream.on('error', () => {
        if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'text/plain' });
        res.end('Stream error');
      });
      stream.pipe(res);
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Server error: ' + String(err));
    }
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      const addr = server.address();
      const actualPort = typeof addr === 'object' && addr ? addr.port : port;
      resolve({
        server,
        port: actualPort,
        host,
        url: `http://${host}:${actualPort}`,
        close: () => new Promise((res, rej) => server.close((e) => (e ? rej(e) : res()))),
      });
    });
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const port = parseInt(process.argv[2] || '4173', 10);
  const srv = await startServer({ port });
  console.log(`[serve] ${srv.url}/app/index.html  (root: ${PROJECT_ROOT})`);
  const stop = async () => { await srv.close(); process.exit(0); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}
