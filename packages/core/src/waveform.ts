/**
 * The outline of a sound, for the audio player's waveform: the loudest sample of each slice, from 0 to 1. Decoding the
 * file is the browser's (Web Audio); this only reduces the samples, so it can be tested.
 */
export function waveformPeaks(samples: ArrayLike<number>, buckets: number): number[] {
  const count = Math.max(1, Math.floor(buckets));
  if (samples.length === 0) return new Array<number>(count).fill(0);
  const peaks: number[] = [];
  let loudest = 0;
  for (let bucket = 0; bucket < count; bucket += 1) {
    const start = Math.floor((bucket * samples.length) / count);
    const end = Math.max(start + 1, Math.floor(((bucket + 1) * samples.length) / count));
    let peak = 0;
    for (let i = start; i < end && i < samples.length; i += 1) peak = Math.max(peak, Math.abs(samples[i] as number));
    peaks.push(peak);
    loudest = Math.max(loudest, peak);
  }
  // Scaled to the loudest slice, so a quiet recording still draws a shape.
  return loudest > 0 ? peaks.map((peak) => peak / loudest) : peaks;
}
