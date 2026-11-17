import { describe, expect, it } from 'vitest';
import { waveformPeaks } from '../waveform';

describe('waveformPeaks', () => {
  it('takes the loudest sample of each slice, scaled to the loudest slice', () => {
    expect(waveformPeaks([0.1, -0.2, 0.05, 0.4, -0.8, 0.2], 3)).toEqual([0.25, 0.5, 1]);
  });

  it('gives as many peaks as asked, also from fewer samples than slices', () => {
    expect(waveformPeaks([0.5, -1], 4)).toHaveLength(4);
    expect(waveformPeaks(new Float32Array(1000).fill(0.25), 10)).toEqual(new Array(10).fill(1));
  });

  it('draws silence as a flat line', () => {
    expect(waveformPeaks([], 3)).toEqual([0, 0, 0]);
    expect(waveformPeaks([0, 0, 0, 0], 2)).toEqual([0, 0]);
  });
});
