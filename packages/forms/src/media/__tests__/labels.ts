import type { MediaLabels } from '../types';

/** Labels as a catalog would give them, for tests. */
export const LABELS: MediaLabels = {
  a: 'A',
  b: 'B',
  reference: 'Referans',
  inputs: 'Girdiler',
  loading: 'Yükleniyor',
  textFailed: 'Metin okunamadı',
  mediaFailed: 'Dosya açılamadı',
  noWaveform: 'Dalga biçimi yok',
  open: 'Aç',
  play: 'Oynat',
  pause: 'Duraklat',
  close: 'Kapat',
  previous: 'Önceki',
  next: 'Sonraki',
  audible: 'Sesi duyulan',
  onlyHere: 'Yalnızca bu tarafta',
  position: (index, total) => `${index} / ${total}`,
  magnifier: 'Büyüteç',
  magnifierHint: 'Tekerlek: yakınlaştır · Shift+tekerlek: boyut',
  expand: (place) => `Tam ekran aç: ${place}`,
  beforeAfter: 'Önce/Sonra',
  before: 'Önce',
  after: 'Sonra',
  wipeHandle: 'Önce ve sonra karşılaştırması',
};
