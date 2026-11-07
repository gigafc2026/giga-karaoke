import { escapeHtml, formatTime, initials, relativeDay, ICONS } from './utils.js';

function thumbUrl(song, origin) {
  if (song.kind === 'youtube' && song.videoId) return `https://i.ytimg.com/vi/${song.videoId}/mqdefault.jpg`;
  if (origin) return `${origin}/thumb?id=${song.id}`;
  return '';
}

function artInner(song, origin) {
  const src = thumbUrl(song, origin);
  const letter = `<span class="art-letter">${escapeHtml(initials(song.title))}</span>`;
  if (!src) return letter;
  return `${letter}<img data-thumb src="${src}" alt="" loading="lazy" />`;
}

function badges(song) {
  const items = [];
  if (song.kind === 'youtube') items.push('<span class="badge yt">YouTube</span>');
  if (song.mediaType === 'audio') items.push('<span class="badge">Audio</span>');
  if (song.mediaType === 'cdg') items.push('<span class="badge convert">CDG</span>');
  if (song.kind === 'local' && song.native === false && song.mediaType !== 'cdg') items.push('<span class="badge convert">Konversi</span>');
  if (song.karaoke) items.push('<span class="badge karaoke">Karaoke</span>');
  return items.join('');
}

function subLine(song) {
  return escapeHtml([song.artist || 'Tanpa artis', song.genre].filter(Boolean).join(' • '));
}

export function songCardHtml(song, { currentId, origin } = {}) {
  const duration = song.duration ? `<span class="card-duration">${formatTime(song.duration)}</span>` : '';
  return `
    <article class="song-card${song.id === currentId ? ' is-current' : ''}" data-id="${song.id}" tabindex="0">
      <div class="card-art" data-act="play">
        ${artInner(song, origin)}
        <div class="card-badges">${badges(song)}</div>
        ${duration}
        <button class="card-queue" data-act="queue" title="Tambah ke antrean">${ICONS.plus}</button>
        <div class="card-play"><span>${ICONS.play}</span></div>
      </div>
      <button class="card-menu" data-act="menu" title="Opsi lagu">${ICONS.dots}</button>
      <div class="card-info" data-act="play">
        <div class="card-title" title="${escapeHtml(song.title)}">${escapeHtml(song.title)}</div>
        <div class="card-artist${song.artist ? '' : ' is-empty'}">${subLine(song)}</div>
      </div>
    </article>`;
}

export function queueListHtml(entries, { origin, currentId } = {}) {
  return entries
    .map((entry, index) => {
      const song = entry.song;
      const duration = song.duration ? formatTime(song.duration) : '';
      const singer = entry.singer
        ? `<span class="row-singer">🎤 ${escapeHtml(entry.singer)}</span>`
        : '';
      return `
        <div class="row${song.id === currentId ? ' is-current' : ''}" data-id="${song.id}" data-index="${index}">
          <div class="row-index">${index + 1}</div>
          <div class="row-art" data-act="play">
            <span>${escapeHtml(initials(song.title))}</span>
            ${thumbUrl(song, origin) ? `<img data-thumb src="${thumbUrl(song, origin)}" alt="" loading="lazy" />` : ''}
          </div>
          <div class="row-main" data-act="play">
            <div class="row-title">${escapeHtml(song.title)} ${singer}</div>
            <div class="row-sub">${subLine(song)}${song.kind === 'youtube' ? ' • YouTube' : ''}</div>
          </div>
          <div class="row-actions">
            ${duration ? `<span class="row-meta">${duration}</span>` : ''}
            <button class="singer-btn${entry.singer ? ' is-set' : ''}" data-act="singer" title="Atur nama penyanyi">${entry.singer ? escapeHtml(entry.singer) : '+ Penyanyi'}</button>
            <button class="icon-btn" data-act="top" ${index === 0 ? 'disabled' : ''} title="Pindahkan ke atas (putar berikutnya)">${ICONS.toTop}</button>
            <button class="icon-btn" data-act="up" ${index === 0 ? 'disabled' : ''} title="Naikkan">${ICONS.up}</button>
            <button class="icon-btn" data-act="down" ${index === entries.length - 1 ? 'disabled' : ''} title="Turunkan">${ICONS.down}</button>
            <button class="icon-btn" data-act="remove" title="Hapus dari antrean">${ICONS.close}</button>
          </div>
        </div>`;
    })
    .join('');
}

export function historyListHtml(entries, { origin } = {}) {
  let lastGroup = '';
  let html = '';
  for (const entry of entries) {
    const group = relativeDay(entry.at);
    if (group !== lastGroup) {
      html += `<div class="history-group">${escapeHtml(group)}</div>`;
      lastGroup = group;
    }
    const song = entry.song;
    const time = new Date(entry.at).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
    html += `
      <div class="row" data-id="${song.id}">
        <div class="row-index">${time.slice(0, 2)}</div>
        <div class="row-art" data-act="play">
          <span>${escapeHtml(initials(song.title))}</span>
          ${thumbUrl(song, origin) ? `<img data-thumb src="${thumbUrl(song, origin)}" alt="" loading="lazy" />` : ''}
        </div>
        <div class="row-main" data-act="play">
          <div class="row-title">${escapeHtml(song.title)}</div>
          <div class="row-sub">${escapeHtml(song.artist || 'Tanpa artis')} • ${time}</div>
        </div>
        <div class="row-actions">
          <button class="icon-btn" data-act="queue" title="Tambah ke antrean">${ICONS.plus}</button>
          <button class="icon-btn" data-act="play" title="Putar">${ICONS.play}</button>
        </div>
      </div>`;
  }
  return html;
}

export function miniQueueHtml(entries, { limit = 3 } = {}) {
  return entries
    .slice(0, limit)
    .map((entry, index) => {
      const song = entry.song;
      const label = entry.singer ? `${entry.singer} — ${song.title}` : song.title;
      return `
        <button class="mini-row" data-queue-play="${song.id}">
          <span class="n">${index + 1}</span>
          <span class="t">${escapeHtml(label)}</span>
          <span class="n">${song.duration ? formatTime(song.duration) : ''}</span>
        </button>`;
    })
    .join('');
}
