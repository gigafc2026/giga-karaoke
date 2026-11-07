import test from 'node:test';
import assert from 'node:assert/strict';

import { parseLrc, parseSrt, parseLyrics, findActiveLine } from '../src/renderer/js/lyrics-parser.mjs';

test('parseLrc membaca penanda waktu dan mengurutkannya', () => {
  const lines = parseLrc('[00:10.00]Baris kedua\n[00:05.50]Baris pertama\n');
  assert.equal(lines.length, 2);
  assert.equal(lines[0].text, 'Baris pertama');
  assert.equal(lines[0].time, 5.5);
  assert.equal(lines[1].time, 10);
});

test('parseLrc mendukung beberapa penanda waktu pada satu baris', () => {
  const lines = parseLrc('[00:01.00][00:04.00]Reff');
  assert.equal(lines.length, 2);
  assert.deepEqual(lines.map((line) => line.time), [1, 4]);
});

test('parseLrc mengabaikan baris tanpa teks', () => {
  const lines = parseLrc('[ar:Artis]\n[00:01.00]\n[00:02.00]Isi\n');
  assert.equal(lines.length, 1);
  assert.equal(lines[0].text, 'Isi');
});

test('parseSrt membaca blok subtitle', () => {
  const srt = `1
00:00:01,000 --> 00:00:04,500
Halo semuanya

2
00:00:05,000 --> 00:00:08,000
Baris kedua
`;
  const lines = parseSrt(srt);
  assert.equal(lines.length, 2);
  assert.equal(lines[0].time, 1);
  assert.equal(lines[0].text, 'Halo semuanya');
  assert.equal(lines[1].time, 5);
});

test('parseLyrics memakai parser SRT untuk format srt', () => {
  const lines = parseLyrics('1\n00:00:02,000 --> 00:00:03,000\nTes\n', 'srt');
  assert.equal(lines[0].time, 2);
  assert.equal(lines[0].text, 'Tes');
});

test('parseLyrics mengabaikan header WEBVTT', () => {
  const vtt = `WEBVTT

00:00:03.000 --> 00:00:06.000
Baris vtt
`;
  const lines = parseLyrics(vtt, 'vtt');
  assert.equal(lines.length, 1);
  assert.equal(lines[0].time, 3);
});

test('findActiveLine mencari baris yang sedang aktif', () => {
  const lines = [{ time: 0, text: 'a' }, { time: 5, text: 'b' }, { time: 10, text: 'c' }];
  assert.equal(findActiveLine(lines, 0), 0);
  assert.equal(findActiveLine(lines, 4.9), 0);
  assert.equal(findActiveLine(lines, 5), 1);
  assert.equal(findActiveLine(lines, 12), 2);
  assert.equal(findActiveLine(lines, -2), -1);
  assert.equal(findActiveLine([], 1), -1);
});
