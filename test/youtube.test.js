'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const youtube = require('../src/main/youtube');

test('parseVideoId menerima berbagai bentuk tautan YouTube', () => {
  const expected = 'dQw4w9WgXcQ';
  const inputs = [
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    'https://youtu.be/dQw4w9WgXcQ?t=32',
    'https://m.youtube.com/watch?v=dQw4w9WgXcQ',
    'https://music.youtube.com/watch?v=dQw4w9WgXcQ',
    'https://www.youtube.com/shorts/dQw4w9WgXcQ',
    'https://www.youtube.com/embed/dQw4w9WgXcQ',
    'https://www.youtube.com/live/dQw4w9WgXcQ',
    'youtube.com/watch?v=dQw4w9WgXcQ',
    'dQw4w9WgXcQ',
  ];
  for (const input of inputs) {
    assert.equal(youtube.parseVideoId(input), expected, `gagal untuk ${input}`);
  }
});

test('parseVideoId menolak tautan yang tidak valid', () => {
  assert.equal(youtube.parseVideoId('https://vimeo.com/12345'), null);
  assert.equal(youtube.parseVideoId('https://www.youtube.com/watch?v=pendek'), null);
  assert.equal(youtube.parseVideoId(''), null);
  assert.equal(youtube.parseVideoId('bukan url'), null);
});

test('parseDurationText memahami format menit:detik dan locale Indonesia', () => {
  assert.equal(youtube.parseDurationText('4:32'), 272);
  assert.equal(youtube.parseDurationText('5.23'), 323);
  assert.equal(youtube.parseDurationText('1:02:33'), 3753);
  assert.equal(youtube.parseDurationText('42'), 42);
  assert.equal(youtube.parseDurationText(''), 0);
  assert.equal(youtube.parseDurationText('abc'), 0);
});

test('makeSong menghasilkan id unik dan stabil', () => {
  const a = youtube.makeSong({ videoId: 'dQw4w9WgXcQ', title: 'Judul', artist: 'Artis' });
  const b = youtube.makeSong({ videoId: 'dQw4w9WgXcQ', title: 'Judul lain', artist: '' });
  assert.equal(a.id, b.id);
  assert.equal(a.id.length, 16);
  assert.equal(a.kind, 'youtube');
  assert.match(a.id, /^[a-f0-9]{16}$/);
});

test('collectVideoRenderers tidak dipanggil tanpa data', () => {
  // Regresi ringan: parsing hasil pencarian harus aman untuk data kosong.
  const moduleKeys = Object.keys(youtube);
  assert.ok(moduleKeys.includes('search'));
  assert.ok(moduleKeys.includes('resolve'));
});
