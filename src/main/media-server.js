'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.ogv': 'video/ogg',
  '.mov': 'video/quicktime',
  '.mkv': 'video/x-matroska',
  '.avi': 'video/x-msvideo',
  '.wmv': 'video/x-ms-wmv',
  '.mpg': 'video/mpeg',
  '.mpeg': 'video/mpeg',
  '.ts': 'video/mp2t',
  '.flv': 'video/x-flv',
  '.3gp': 'video/3gpp',
  '.lrc': 'text/plain; charset=utf-8',
  '.srt': 'text/plain; charset=utf-8',
  '.vtt': 'text/vtt; charset=utf-8',
};

function contentType(filePath) {
  return MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function streamFile(req, res, filePath, { download = false } = {}) {
  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch (err) {
    sendJson(res, 404, { error: 'file tidak ditemukan' });
    return;
  }
  if (!stat.isFile()) {
    sendJson(res, 404, { error: 'bukan file' });
    return;
  }

  const type = contentType(filePath);
  const isAsset = /^(video|image|font)\//.test(type) && !type.includes('svg');
  const headers = {
    'Content-Type': type,
    'Accept-Ranges': 'bytes',
    // Kode UI tidak boleh di-cache agar pembaruan aplikasi langsung terpakai.
    'Cache-Control': isAsset ? 'public, max-age=300' : 'no-store',
    'Access-Control-Allow-Origin': '*',
  };
  if (download) {
    headers['Content-Disposition'] = `inline; filename="${path.basename(filePath).replace(/"/g, '')}"`;
  }

  const rangeHeader = req.headers.range;
  if (rangeHeader) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(String(rangeHeader).trim());
    if (match && (match[1] || match[2])) {
      let start = match[1] ? Number(match[1]) : 0;
      let end = match[2] ? Number(match[2]) : stat.size - 1;
      if (!match[1] && match[2]) {
        // Suffix range: bytes=-500 (500 byte terakhir)
        const suffix = Number(match[2]);
        start = Math.max(stat.size - suffix, 0);
        end = stat.size - 1;
      }
      if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= stat.size) {
        res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` });
        res.end();
        return;
      }
      end = Math.min(end, stat.size - 1);
      res.writeHead(206, {
        ...headers,
        'Content-Range': `bytes ${start}-${end}/${stat.size}`,
        'Content-Length': end - start + 1,
      });
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      const stream = fs.createReadStream(filePath, { start, end });
      stream.on('error', () => res.destroy());
      stream.pipe(res);
      return;
    }
  }

  res.writeHead(200, { ...headers, 'Content-Length': stat.size });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  const stream = fs.createReadStream(filePath);
  stream.on('error', () => res.destroy());
  stream.pipe(res);
}

/**
 * Server loopback yang menyajikan UI aplikasi dan stream video lokal.
 * Dipakai agar elemen <video> mendapat dukungan HTTP Range (seek cepat),
 * dan agar embed YouTube berjalan pada origin http yang sah.
 */
function startServer({ rootDir, thumbsDir, resolveMedia, host = '127.0.0.1', extraRoutes = {} }) {
  const root = path.resolve(rootDir);
  const thumbs = thumbsDir ? path.resolve(thumbsDir) : null;

  const server = http.createServer((req, res) => {
    let parsed;
    try {
      parsed = new URL(req.url, 'http://127.0.0.1');
    } catch (err) {
      sendJson(res, 400, { error: 'permintaan tidak valid' });
      return;
    }
    const pathname = decodeURIComponent(parsed.pathname);

    try {
      if (pathname === '/health') {
        sendJson(res, 200, { ok: true });
        return;
      }

      if (Object.prototype.hasOwnProperty.call(extraRoutes, pathname)) {
        const handled = extraRoutes[pathname](req, res);
        if (handled !== false) return;
      }

      if (pathname === '/media') {
        const id = parsed.searchParams.get('id') || '';
        const variant = parsed.searchParams.get('v') || '';
        if (!/^[a-f0-9]{16}$/.test(id)) {
          sendJson(res, 400, { error: 'id tidak valid' });
          return;
        }
        const resolved = typeof resolveMedia === 'function' ? resolveMedia(id, variant) : null;
        if (!resolved || !resolved.path) {
          sendJson(res, 404, { error: 'media tidak tersedia' });
          return;
        }
        streamFile(req, res, resolved.path);
        return;
      }

      if (pathname === '/thumb') {
        const id = parsed.searchParams.get('id') || '';
        if (!thumbs || !/^[a-f0-9]{16}$/.test(id)) {
          sendJson(res, 404, { error: 'thumbnail tidak ada' });
          return;
        }
        const file = path.join(thumbs, `${id}.jpg`);
        if (!fs.existsSync(file)) {
          sendJson(res, 404, { error: 'thumbnail tidak ada' });
          return;
        }
        streamFile(req, res, file);
        return;
      }

      // Static assets dari folder renderer
      const relative = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
      const target = path.resolve(root, relative);
      if (!target.startsWith(root + path.sep) && target !== root) {
        sendJson(res, 403, { error: 'akses ditolak' });
        return;
      }
      if (!fs.existsSync(target) || !fs.statSync(target).isFile()) {
        sendJson(res, 404, { error: 'tidak ditemukan' });
        return;
      }
      streamFile(req, res, target);
    } catch (err) {
      console.error('[server]', err.message);
      if (!res.headersSent) sendJson(res, 500, { error: 'kesalahan server' });
      else res.destroy();
    }
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, host, () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      resolve({
        port,
        origin: `http://${host}:${port}`,
        server,
        close: () => new Promise((done) => server.close(() => done())),
      });
    });
  });
}

module.exports = { startServer, MIME };
