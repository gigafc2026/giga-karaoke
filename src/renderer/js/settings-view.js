import { escapeHtml } from './utils.js';

function switchHtml(key, value) {
  return `<button class="switch${value ? ' is-on' : ''}" data-setting="${key}" data-type="bool" role="switch" aria-checked="${Boolean(value)}"></button>`;
}

function rangeHtml(key, value, { min = 0, max = 1, step = 0.05 } = {}) {
  return `<input class="range" type="range" data-setting="${key}" data-type="number" min="${min}" max="${max}" step="${step}" value="${value}" />`;
}

function field(label, desc, control) {
  return `
    <div class="field">
      <div>
        <div class="field-label">${label}</div>
        ${desc ? `<div class="field-desc">${desc}</div>` : ''}
      </div>
      ${control}
    </div>`;
}

export function settingsHtml({ state, folderCounts, scanning, ffmpeg, version, dataPath, nativeFormats, formats, displays = [], screenOpen = false }) {
  const s = state.settings;

  const folderItems = (s.folders || [])
    .map(
      (folder) => `
      <div class="setting-folder">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" style="width:17px;height:17px;color:#a78bfa">
          <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
        </svg>
        <div class="setting-folder-info">
          <div class="setting-folder-name">${escapeHtml(folder.name || folder.path)}</div>
          <div class="setting-folder-path">${escapeHtml(folder.path)}</div>
        </div>
        <span class="setting-folder-count">${folderCounts[folder.id] || 0} lagu</span>
        <button class="icon-btn" data-act="remove-folder" data-id="${folder.id}" title="Hapus folder">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
      </div>`,
    )
    .join('');

  const nativeList = nativeFormats.join(', ');
  const otherList = formats.filter((ext) => !nativeFormats.includes(ext)).join(', ');
  const displayOptions = '<option value="">Otomatis (layar kedua)</option>' + (displays || [])
    .map((display) => `<option value="${escapeHtml(display.id)}" ${String(s.screenDisplayId || '') === String(display.id) ? 'selected' : ''}>${escapeHtml(display.label || `${display.width}x${display.height}`)}${display.primary ? ' (utama)' : ''}</option>`)
    .join('');

  return `
    <div class="card">
      <h3>Perpustakaan lokal</h3>
      <p class="hint">Arahkan ke folder lagu karaoke. Folder dipantau otomatis — file baru langsung masuk daftar.</p>
      <div class="setting-folders">
        ${folderItems || '<div class="field-desc">Belum ada folder. Tambahkan folder lagu untuk mulai.</div>'}
      </div>
      <button class="btn small" data-act="add-folder">+ Tambah folder</button>
      ${field('Pindai saat aplikasi dibuka', 'Periksa ulang semua folder setiap kali aplikasi dijalankan.', switchHtml('scanOnStart', s.scanOnStart))}
      <div class="field">
        <div>
          <div class="field-label">Status pemindaian</div>
          <div class="field-desc" id="scan-status-line">${scanning ? 'Sedang memindai folder...' : 'Siap memindai'}</div>
        </div>
        <button class="btn small" data-act="rescan" ${scanning ? 'disabled' : ''}>Pindai sekarang</button>
      </div>
      <p class="hint" style="margin:12px 0 0">
        <strong>Langsung diputar:</strong> ${escapeHtml(nativeList)}<br />
        <strong>Butuh konversi (FFmpeg):</strong> ${escapeHtml(otherList)}
      </p>
      <p class="hint" style="margin:8px 0 0">File <strong>MPG/MPEG</strong> dikonversi otomatis ke MP4 saat pertama kali diputar.</p>
    </div>

    <div class="card">
      <h3>Pemutaran</h3>
      <p class="hint">Perilaku antrean dan kontrol nada.</p>
      ${field('Putar lagu berikutnya otomatis', 'Lanjut ke antrean setelah lagu selesai.', switchHtml('autoNext', s.autoNext))}
      ${field('Acak urutan antrean', 'Ambil lagu berikutnya secara acak dari antrean.', switchHtml('shuffle', s.shuffle))}
      ${field(
        'Mode ulang',
        'Ulangi lagu ini, seluruh antrean, atau tidak sama sekali.',
        `<select class="select" data-setting="repeat" data-type="string">
          <option value="off" ${s.repeat === 'off' ? 'selected' : ''}>Tidak diulang</option>
          <option value="one" ${s.repeat === 'one' ? 'selected' : ''}>Ulangi lagu</option>
          <option value="all" ${s.repeat === 'all' ? 'selected' : ''}>Ulangi antrean</option>
        </select>`,
      )}
      ${field('Volume awal', 'Volume saat aplikasi dibuka.', `${rangeHtml('volume', s.volume)}<span class="field-value">${Math.round(s.volume * 100)}%</span>`)}
      ${field(
        'Kanal audio default',
        'Dipakai untuk lagu baru; bisa diubah per lagu lewat Edit info lagu.',
        `<select class="select" data-setting="channelMode" data-type="string">
          <option value="stereo" ${(s.channelMode || 'stereo') === 'stereo' ? 'selected' : ''}>Stereo</option>
          <option value="left" ${s.channelMode === 'left' ? 'selected' : ''}>Kiri saja</option>
          <option value="right" ${s.channelMode === 'right' ? 'selected' : ''}>Kanan saja</option>
          <option value="cancel" ${s.channelMode === 'cancel' ? 'selected' : ''}>Vocal remover (L-R)</option>
        </select>`,
      )}
    </div>

    <div class="card">
      <h3>Lirik</h3>
      <p class="hint">Lirik dibaca otomatis dari file <code>.lrc</code>, <code>.srt</code>, atau <code>.vtt</code> dengan nama sama di samping video.</p>
      ${field('Tampilkan lirik', 'Sembunyikan atau tampilkan panel lirik.', switchHtml('lyricsEnabled', s.lyricsEnabled))}
      ${field(
        'Geser waktu lirik',
        'Majukan atau mundurkan lirik agar sinkron.',
        `${rangeHtml('lyricsOffset', s.lyricsOffset, { min: -5, max: 5, step: 0.2 })}<span class="field-value">${Number(s.lyricsOffset).toFixed(1)}s</span>`,
      )}
    </div>

    <div class="card">
      <h3>Mode layar</h3>
      <p class="hint">Pilih <strong>1 layar</strong> untuk memakai layar operator saja, atau <strong>dual layar</strong> untuk menampilkan lirik di TV/monitor kedua.</p>
      ${field(
        'Mode tampilan',
        'Default 1 layar. Mode dual layar membuka jendela lirik borderless fullscreen di monitor kedua.',
        `<select class="select" data-setting="displayMode" data-type="string">
          <option value="single" ${s.displayMode !== 'dual' ? 'selected' : ''}>1 layar (default)</option>
          <option value="dual" ${s.displayMode === 'dual' ? 'selected' : ''}>Dual layar (operator + TV)</option>
        </select>`,
      )}
      ${s.displayMode === 'dual' ? `
      <div class="field">
        <div>
          <div class="field-label">Status layar</div>
          <div class="field-desc">${screenOpen ? 'Layar lirik sedang terbuka di monitor eksternal.' : (displays.length < 2 ? 'Hanya satu monitor terdeteksi. Hubungkan TV/monitor kedua untuk dual layar.' : 'Layar lirik tertutup.')}</div>
        </div>
        <button class="btn small" data-act="${screenOpen ? 'close-screen' : 'open-screen'}">${screenOpen ? 'Tutup layar' : 'Buka layar'}</button>
      </div>
      ${field('Layar target', 'Pilih monitor/TV tujuan. Kosongkan untuk otomatis.', `<select class="select" data-setting="screenDisplayId" data-type="string">${displayOptions}</select>`)}
      ` : '<p class="hint" style="margin:10px 0 0">Lirik tampil di panel kanan layar operator. Tombol layar eksternal disembunyikan.</p>'}
    </div>

    <div class="card">
      <h3>Skor karaoke &amp; efek suara</h3>
      <p class="hint">Skor muncul setelah lagu selesai. Mode mikrofon memakai level suara dari input mic; mode acak tidak butuh mikrofon.</p>
      ${field('Tampilkan skor', 'Munculkan skor setelah lagu selesai diputar.', switchHtml('scoreEnabled', s.scoreEnabled !== false))}
      ${field(
        'Mode skor',
        'Berdasarkan level mikrofon atau acak yang tetap wajar.',
        `<select class="select" data-setting="scoreMode" data-type="string">
          <option value="random" ${s.scoreMode !== 'mic' ? 'selected' : ''}>Acak</option>
          <option value="mic" ${s.scoreMode === 'mic' ? 'selected' : ''}>Berdasarkan mikrofon</option>
        </select>`,
      )}
      ${field('Volume efek suara', 'Tepuk tangan, sorakan, dan tertawa.', `${rangeHtml('sfxVolume', s.sfxVolume ?? 0.8)}<span class="field-value">${Math.round((s.sfxVolume ?? 0.8) * 100)}%</span>`)}
      <button class="btn small ghost" data-act="test-sfx">Coba tepuk tangan</button>
    </div>

    <div class="card">
      <h3>Mikrofon</h3>
      <p class="hint">Suara mikrofon dicampur ke speaker agar bisa latihan langsung. Gunakan headphone untuk menghindari feedback.</p>
      ${field('Monitor mikrofon', 'Dengarkan suara mikrofon lewat speaker.', switchHtml('micEnabled', s.micEnabled))}
      ${field(
        'Volume mikrofon',
        'Atur kenyaringan suara mikrofon.',
        `${rangeHtml('micVolume', s.micVolume)}<span class="field-value">${Math.round(s.micVolume * 100)}%</span>`,
      )}
      <div class="field" style="flex-direction:column;align-items:stretch">
        <div class="field-label" style="margin-bottom:6px">Perangkat input</div>
        <select class="select wide" id="mic-device" data-setting="micDeviceId" data-type="string">
          <option value="">Mikrofon default</option>
        </select>
        <div class="field-desc" style="margin-top:6px">Aktifkan monitor mikrofon sekali untuk memuat daftar perangkat.</div>
      </div>
    </div>

    <div class="card">
      <h3>YouTube</h3>
      <p class="hint">Tambahkan lagu lewat tombol <strong>YouTube</strong> di kanan atas: tempel tautan atau cari langsung. Video diputar dengan pemutar resmi YouTube sehingga butuh koneksi internet.</p>
      <div class="field">
        <div>
          <div class="field-label">Pemutar</div>
          <div class="field-desc">Embed resmi YouTube (bukan unduhan).</div>
        </div>
        <span class="status-pill">Aktif</span>
      </div>
    </div>

    <div class="card">
      <h3>Format &amp; konversi</h3>
      <p class="hint">FFmpeg dipakai untuk mengubah format lama (MKV, AVI, WMV, dll) menjadi MP4 yang bisa diputar.</p>
      ${field(
        'FFmpeg',
        ffmpeg ? 'Terdeteksi di PATH sistem.' : 'Tidak ditemukan. Pasang FFmpeg lalu tambahkan ke PATH.',
        `<span class="status-pill${ffmpeg ? '' : ' is-off'}">${ffmpeg ? 'Siap' : 'Tidak ada'}</span>`,
      )}
      <div class="field" style="flex-direction:column;align-items:stretch">
        <div class="field-label">Folder data aplikasi</div>
        <div class="mono" style="margin-top:6px">${escapeHtml(dataPath || '')}</div>
      </div>
      <div class="field">
        <div>
          <div class="field-label">Versi</div>
          <div class="field-desc">Giga Karaoke ${escapeHtml(version || '')}</div>
        </div>
      </div>
    </div>`;
}
