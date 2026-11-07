/**
 * Perhitungan skor karaoke.
 * mode "mic" memakai sampel level mikrofon (kenyaringan + konsistensi),
 * mode "random" memberi skor acak yang tetap terasa wajar.
 */
export function buildScore({ mode = 'random', samples = [], micActive = false, random = Math.random } = {}) {
  let value;

  if (mode === 'mic' && micActive && samples.length >= 6) {
    const avg = samples.reduce((total, item) => total + item, 0) / samples.length;
    const peak = Math.max(...samples);
    const activeRatio = samples.filter((item) => item > 0.015).length / samples.length;
    value = 38 + avg * 150 + activeRatio * 22 + peak * 25 + (random() - 0.5) * 6;
  } else {
    value = 55 + random() * 44;
  }

  value = Math.max(20, Math.min(100, Math.round(value)));

  if (value >= 90) return { value, stars: 5, label: 'Juara!', message: 'Suara emas! Penonton bertepuk tangan.' };
  if (value >= 80) return { value, stars: 4, label: 'Mantap!', message: 'Nyanyianmu enak didengar.' };
  if (value >= 70) return { value, stars: 3, label: 'Bagus', message: 'Sudah bagus, tingkatkan lagi.' };
  if (value >= 60) return { value, stars: 2, label: 'Cukup', message: 'Coba atur napas dan nada.' };
  return { value, stars: 1, label: 'Latihan lagi', message: 'Jangan menyerah, coba lagu lain.' };
}

export function starsText(stars) {
  return '★'.repeat(stars) + '☆'.repeat(Math.max(0, 5 - stars));
}
