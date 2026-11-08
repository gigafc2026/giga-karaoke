'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const library = require('../src/main/library');

test('parseSongName memisahkan artis, judul, dan menandai karaoke', () => {
  const parsed = library.parseSongName('D:\\Karaoke\\Dewa 19 - Kangen (Karaoke).mp4');
  assert.equal(parsed.artist, 'Dewa 19');
  assert.equal(parsed.title, 'Kangen');
  assert.equal(parsed.karaoke, true);
});

test('parseSongName membuang nomor urut dan underscore', () => {
  const parsed = library.parseSongName('/lagu/07._Andmesh_-_Cinta_Luar_Biasa.mp4');
  assert.equal(parsed.artist, 'Andmesh');
  assert.equal(parsed.title, 'Cinta Luar Biasa');
  assert.equal(parsed.karaoke, false);
});

test('parseSongName mendukung tanda penghubung en dash dan pipe', () => {
  assert.equal(library.parseSongName('Tulus – Monokrom.mkv').artist, 'Tulus');
  assert.equal(library.parseSongName('Tulus – Monokrom.mkv').title, 'Monokrom');
  assert.equal(library.parseSongName('Lyodra | Pesan Terakhir.mp4').artist, 'Lyodra');
  assert.equal(library.parseSongName('Lyodra | Pesan Terakhir.mp4').title, 'Pesan Terakhir');
});

test('parseSongName tanpa artis memakai nama file sebagai judul', () => {
  const parsed = library.parseSongName('Kupu-Kupu - Tiara Andini.mp4');
  const plain = library.parseSongName('Hindia Bertakhta Di Hati.mp4');
  assert.ok(parsed.title.length > 0);
  assert.equal(plain.title, 'Hindia Bertakhta Di Hati');
  assert.equal(plain.artist, '');
});

test('parseSongName membuang tag kurung dari judul', () => {
  const parsed = library.parseSongName('Tulus - Monokrom [Official Video].mp4');
  assert.equal(parsed.title, 'Monokrom');
  assert.equal(parsed.artist, 'Tulus');
});

test('parseSongName mendeteksi minus one', () => {
  const parsed = library.parseSongName('Peterpan - Bintang (Minus One).mp4');
  assert.equal(parsed.karaoke, true);
});

function makeStore(folders) {
  return {
    data: { songs: {} },
    settings() {
      return { folders };
    },
    saveNow() {},
  };
}

test('syncLibrary menambah, mempertahankan, dan menghapus lagu', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'giga-karaoke-test-'));
  const folder = path.join(root, 'karaoke');
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, 'Dewa 19 - Kangen.mp4'), 'video');
  fs.writeFileSync(path.join(folder, 'Tulus - Monokrom.mkv'), 'video');
  fs.writeFileSync(path.join(folder, 'catatan.txt'), 'bukan video');

  const store = makeStore([{ id: 'f1', path: folder }]);

  const first = await library.syncLibrary(store);
  assert.equal(first.added, 2);
  assert.equal(Object.keys(store.data.songs).length, 2);

  const titles = Object.values(store.data.songs).map((song) => song.title).sort();
  assert.deepEqual(titles, ['Kangen', 'Monokrom']);

  const favorite = Object.values(store.data.songs)[0];
  favorite.favorite = true;
  favorite.playCount = 4;

  const second = await library.syncLibrary(store);
  assert.equal(second.added, 0);
  assert.equal(Object.values(store.data.songs)[0].favorite, true);
  assert.equal(Object.values(store.data.songs)[0].playCount, 4);

  fs.unlinkSync(path.join(folder, 'Dewa 19 - Kangen.mp4'));
  const third = await library.syncLibrary(store);
  assert.equal(third.removed, 1);
  assert.equal(Object.keys(store.data.songs).length, 1);

  library.syncLibrary(store).catch(() => {});
  fs.rmSync(root, { recursive: true, force: true });
});

test('MPG/MPEG diindeks sebagai video dan ditandai untuk konversi otomatis', async () => {
  assert.ok(library.AUTO_CONVERT_EXTENSIONS.includes('.mpg'));
  assert.ok(library.AUTO_CONVERT_EXTENSIONS.includes('.mpeg'));
  assert.equal(library.isNativeMedia('Dewa 19 - Kangen.mpg'), false);
  assert.equal(library.mediaTypeOf('Dewa 19 - Kangen.mpg'), 'video');

  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'giga-karaoke-mpg-'));
  fs.writeFileSync(path.join(root, 'Dewa 19 - Kangen.mpg'), 'x');
  fs.writeFileSync(path.join(root, 'Andmesh - Cinta Luar Biasa.mpeg'), 'x');
  fs.writeFileSync(path.join(root, 'Tulus - Monokrom.mkv'), 'x');

  const store = makeStore([{ id: 'f1', path: root }]);
  const stats = await library.syncLibrary(store);
  assert.equal(stats.added, 3);

  const songs = Object.values(store.data.songs);
  const mpg = songs.find((song) => song.ext === '.mpg');
  const mpeg = songs.find((song) => song.ext === '.mpeg');
  const mkv = songs.find((song) => song.ext === '.mkv');

  assert.equal(mpg.mediaType, 'video');
  assert.equal(mpg.native, false);
  assert.equal(mpg.artist, 'Dewa 19');
  assert.equal(mpg.title, 'Kangen');
  assert.equal(mpeg.mediaType, 'video');
  assert.equal(mpeg.native, false);
  assert.equal(mkv.native, false);
  assert.ok(!library.AUTO_CONVERT_EXTENSIONS.includes('.mkv'));

  fs.rmSync(root, { recursive: true, force: true });
});

test('syncLibrary menandai format non-native', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'giga-karaoke-native-'));
  fs.writeFileSync(path.join(root, 'A - B.mp4'), 'x');
  fs.writeFileSync(path.join(root, 'C - D.avi'), 'x');
  const store = makeStore([{ id: 'f1', path: root }]);
  await library.syncLibrary(store);
  const byTitle = Object.fromEntries(Object.values(store.data.songs).map((song) => [song.title, song]));
  assert.equal(byTitle.B.native, true);
  assert.equal(byTitle.D.native, false);
  fs.rmSync(root, { recursive: true, force: true });
});

test('syncLibrary mengindeks audio MP3+LRC dan memasangkannya dengan CDG', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'giga-karaoke-audio-'));
  fs.writeFileSync(path.join(root, 'Andmesh - Cinta Luar Biasa.mp3'), 'x');
  fs.writeFileSync(path.join(root, 'Andmesh - Cinta Luar Biasa.lrc'), '[00:00.00]lirik');
  fs.writeFileSync(path.join(root, 'Dewa 19 - Kangen.cdg'), 'x');
  fs.writeFileSync(path.join(root, 'Dewa 19 - Kangen.mp3'), 'x');

  const store = makeStore([{ id: 'f1', path: root }]);
  const stats = await library.syncLibrary(store);
  assert.equal(stats.added, 2);

  const songs = Object.values(store.data.songs);
  const audio = songs.find((song) => song.title === 'Cinta Luar Biasa');
  const cdg = songs.find((song) => song.title === 'Kangen');

  assert.equal(audio.mediaType, 'audio');
  assert.equal(audio.native, true);
  assert.equal(cdg.mediaType, 'cdg');
  assert.equal(cdg.native, false);
  assert.ok(cdg.audioPath.toLowerCase().endsWith('.mp3'));
  assert.equal(cdg.vocalChannel, 'stereo');
  assert.equal(cdg.genre, '');

  fs.rmSync(root, { recursive: true, force: true });
});

test('collectFiles mengabaikan folder tersembunyi dan folder sistem', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'giga-karaoke-walk-'));
  fs.mkdirSync(path.join(root, 'lagu'));
  fs.mkdirSync(path.join(root, 'node_modules'));
  fs.writeFileSync(path.join(root, 'lagu', 'Satu - Dua.webm'), 'x');
  fs.writeFileSync(path.join(root, 'node_modules', 'Tiga - Empat.mp4'), 'x');
  const files = await library.collectFiles(root);
  assert.equal(files.length, 1);
  assert.ok(files[0].path.endsWith('Satu - Dua.webm'));
  fs.rmSync(root, { recursive: true, force: true });
});
