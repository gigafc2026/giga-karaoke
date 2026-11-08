'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { startServer } = require('../src/main/media-server');

test('server media menyajikan UI, stream HTTP Range, dan menolak id asing', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'giga-server-'));
  const renderer = path.join(root, 'renderer');
  fs.mkdirSync(renderer);
  fs.writeFileSync(path.join(renderer, 'index.html'), '<!doctype html><title>ok</title>');

  const media = path.join(root, 'video.mp4');
  const buffer = Buffer.alloc(2048);
  for (let i = 0; i < buffer.length; i += 1) buffer[i] = i % 256;
  fs.writeFileSync(media, buffer);

  const id = 'a'.repeat(16);
  const server = await startServer({
    rootDir: renderer,
    thumbsDir: path.join(root, 'thumbs'),
    resolveMedia: (songId) => (songId === id ? { path: media } : null),
  });

  t.after(async () => {
    await server.close();
    fs.rmSync(root, { recursive: true, force: true });
  });

  const page = await fetch(`${server.origin}/`);
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-type') || '', /text\/html/);

  const full = await fetch(`${server.origin}/media?id=${id}`);
  assert.equal(full.status, 200);
  assert.equal(Number(full.headers.get('content-length')), buffer.length);
  assert.equal(full.headers.get('accept-ranges'), 'bytes');
  await full.arrayBuffer();

  const partial = await fetch(`${server.origin}/media?id=${id}`, { headers: { Range: 'bytes=100-199' } });
  assert.equal(partial.status, 206);
  assert.equal(partial.headers.get('content-range'), `bytes 100-199/${buffer.length}`);
  const chunk = Buffer.from(await partial.arrayBuffer());
  assert.equal(chunk.length, 100);
  assert.equal(chunk[0], 100 % 256);

  const suffix = await fetch(`${server.origin}/media?id=${id}`, { headers: { Range: 'bytes=-10' } });
  assert.equal(suffix.status, 206);
  assert.equal((await suffix.arrayBuffer()).byteLength, 10);

  const missing = await fetch(`${server.origin}/media?id=${'b'.repeat(16)}`);
  assert.equal(missing.status, 404);

  const badId = await fetch(`${server.origin}/media?id=../../rahasia`);
  assert.equal(badId.status, 400);

  const health = await fetch(`${server.origin}/health`);
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { ok: true });

  const notFound = await fetch(`${server.origin}/tidak-ada.js`);
  assert.equal(notFound.status, 404);
});

test('server media menyajikan berkas MPG dengan content-type video/mpeg', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'giga-server-mpg-'));
  const renderer = path.join(root, 'renderer');
  fs.mkdirSync(renderer);
  fs.writeFileSync(path.join(renderer, 'index.html'), '<!doctype html>');

  const media = path.join(root, 'Dewa 19 - Kangen.mpg');
  fs.writeFileSync(media, Buffer.alloc(512, 7));

  const id = 'd'.repeat(16);
  const server = await startServer({
    rootDir: renderer,
    resolveMedia: (songId) => (songId === id ? { path: media } : null),
  });

  t.after(async () => {
    await server.close();
    fs.rmSync(root, { recursive: true, force: true });
  });

  const response = await fetch(`${server.origin}/media?id=${id}`);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'video/mpeg');
  assert.equal(response.headers.get('accept-ranges'), 'bytes');
  assert.equal(Number(response.headers.get('content-length')), 512);
  await response.arrayBuffer();
});
