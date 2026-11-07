/**
 * Layar lirik eksternal (Smart Screen): menerima state dari jendela operator
 * lewat IPC dan menampilkannya tanpa kontrol apa pun.
 */
const state = {
  title: '',
  artist: '',
  lines: [],
  activeIndex: -1,
  playing: false,
  next: null,
  score: null,
};

const $ = (selector) => document.querySelector(selector);

const els = {
  idle: $('#screen-idle'),
  lyrics: $('#screen-lyrics'),
  title: $('#screen-title'),
  artist: $('#screen-artist'),
  prev: $('#line-prev'),
  active: $('#line-active'),
  next: $('#line-next'),
  marquee: $('#screen-marquee'),
  marqueeTrack: $('#screen-marquee-track'),
  pulse: $('#screen-pulse'),
  stateText: $('#screen-state'),
  score: $('#screen-score'),
  scoreValue: $('#screen-score-value'),
  scoreStars: $('#screen-score-stars'),
  scoreLabel: $('#screen-score-label'),
};

function stars(count) {
  return '★'.repeat(count) + '☆'.repeat(Math.max(0, 5 - count));
}

function lineText(entry) {
  if (!entry) return '';
  if (typeof entry === 'string') return entry;
  return entry.text || '';
}

function renderLyrics() {
  const hasLines = Array.isArray(state.lines) && state.lines.length > 0;
  els.idle.hidden = hasLines;
  els.lyrics.hidden = !hasLines;
  if (!hasLines) {
    els.prev.textContent = '';
    els.active.textContent = '';
    els.next.textContent = '';
    return;
  }

  const index = Math.max(0, Math.min(state.lines.length - 1, state.activeIndex));
  els.prev.textContent = lineText(state.lines[index - 1]);
  els.active.textContent = lineText(state.lines[index]);
  els.next.textContent = lineText(state.lines[index + 1]);
}

function renderHeader() {
  els.title.textContent = state.title || 'Siap bernyanyi';
  els.artist.textContent = state.artist || 'Putar lagu dari layar operator';
  els.pulse.classList.toggle('is-live', Boolean(state.playing));
  if (!state.title) els.stateText.textContent = 'Menunggu lagu';
  else els.stateText.textContent = state.playing ? 'Sedang diputar' : 'Dijeda';
}

function renderMarquee() {
  const next = state.next;
  let text = '';
  if (next && next.title) {
    const who = next.singer || next.artist;
    text = `Selanjutnya: ${who ? `${who} - ` : ''}${next.title}`;
  } else if (state.title) {
    text = 'Selanjutnya: belum ada lagu di antrean';
  } else {
    text = 'Tambahkan lagu ke antrean untuk tampil di sini';
  }
  els.marquee.hidden = false;
  els.marqueeTrack.textContent = text;
  const duration = Math.max(10, Math.min(40, text.length * 0.42));
  els.marqueeTrack.style.animationDuration = `${duration}s`;
}

function renderScore() {
  const score = state.score;
  if (!score || !Number.isFinite(score.value)) {
    els.score.hidden = true;
    return;
  }
  els.score.hidden = false;
  els.scoreValue.textContent = String(score.value);
  els.scoreStars.textContent = stars(score.stars || 0);
  els.scoreLabel.textContent = score.label || '';
}

function render() {
  renderHeader();
  renderLyrics();
  renderMarquee();
  renderScore();
}

function apply(patch) {
  if (!patch || typeof patch !== 'object') return;
  if (patch.reset) {
    state.lines = [];
    state.activeIndex = -1;
    state.score = null;
  }
  if (Array.isArray(patch.lines)) state.lines = patch.lines;
  if (typeof patch.title === 'string') state.title = patch.title;
  if (typeof patch.artist === 'string') state.artist = patch.artist;
  if (typeof patch.playing === 'boolean') state.playing = patch.playing;
  if (typeof patch.activeIndex === 'number') state.activeIndex = patch.activeIndex;
  if ('next' in patch) state.next = patch.next;
  if ('score' in patch) state.score = patch.score;
  render();
}

if (window.giga && typeof window.giga.onScreenState === 'function') {
  window.giga.onScreenState(apply);
}

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && window.giga && window.giga.closeScreen) {
    window.giga.closeScreen();
  }
});

render();
