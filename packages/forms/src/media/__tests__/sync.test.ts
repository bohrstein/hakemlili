import { describe, expect, it } from 'vitest';
import { RATES, stepFrame, stepRate, syncPair, type MediaLike } from '../sync';

/** A player as far as syncing sees it: setting the time or the speed fires the event a browser would. */
class FakePlayer extends EventTarget implements MediaLike {
  paused = true;
  seeks = 0;
  private time = 0;
  private rate = 1;
  get currentTime() {
    return this.time;
  }
  set currentTime(value: number) {
    this.time = value;
    this.seeks += 1;
    this.dispatchEvent(new Event('seeked'));
  }
  get playbackRate() {
    return this.rate;
  }
  set playbackRate(value: number) {
    this.rate = value;
    this.dispatchEvent(new Event('ratechange'));
  }
  play() {
    if (!this.paused) return;
    this.paused = false;
    this.dispatchEvent(new Event('play'));
  }
  pause() {
    if (this.paused) return;
    this.paused = true;
    this.dispatchEvent(new Event('pause'));
  }
  /** Time passes while playing, without a seek. */
  advance(seconds: number) {
    if (!this.paused) this.time += seconds * this.rate;
    this.dispatchEvent(new Event('timeupdate'));
  }
}

describe('syncPair', () => {
  it('plays, pauses and seeks the two together, whichever is touched', () => {
    const a = new FakePlayer();
    const b = new FakePlayer();
    syncPair(a, b);
    b.play();
    expect(a.paused).toBe(false);
    a.pause();
    expect(b.paused).toBe(true);
    a.currentTime = 3;
    expect(b.currentTime).toBe(3);
    b.currentTime = 1.5;
    expect(a.currentTime).toBe(1.5);
  });

  it('starts the second where the first is, though they were apart when paired', () => {
    const a = new FakePlayer();
    const b = new FakePlayer();
    a.currentTime = 2;
    b.currentTime = 4;
    syncPair(a, b);
    a.play();
    expect(b.currentTime).toBe(2);
  });

  it('keeps one speed for both', () => {
    const a = new FakePlayer();
    const b = new FakePlayer();
    syncPair(a, b);
    a.playbackRate = 1.5;
    expect(b.playbackRate).toBe(1.5);
  });

  it('moves the second to the first when they drift apart, and only then', () => {
    const a = new FakePlayer();
    const b = new FakePlayer();
    syncPair(a, b);
    a.play();
    b.seeks = 0;
    b.advance(0.95);
    a.advance(1);
    // 0.05 s apart: within tolerance, left alone.
    expect(b.seeks).toBe(0);
    a.advance(0.5);
    expect(b.currentTime).toBe(a.currentTime);
  });

  it('does not loop on its own echoes', () => {
    const a = new FakePlayer();
    const b = new FakePlayer();
    syncPair(a, b);
    a.currentTime = 2;
    // One seek each: the echo of b's seek finds a already there.
    expect([a.seeks, b.seeks]).toEqual([1, 1]);
  });

  it('lets go when cleaned up', () => {
    const a = new FakePlayer();
    const b = new FakePlayer();
    syncPair(a, b)();
    a.play();
    expect(b.paused).toBe(true);
  });
});

describe('stepRate and stepFrame', () => {
  it('steps through the speeds and stops at the ends', () => {
    expect(stepRate(1, 1)).toBe(1.25);
    expect(stepRate(1, -1)).toBe(0.75);
    expect(stepRate(RATES[RATES.length - 1] as number, 1)).toBe(2);
    expect(stepRate(0.5, -1)).toBe(0.5);
    // A speed set elsewhere steps from the nearest one above it.
    expect(stepRate(1.1, 1)).toBe(1.5);
  });

  it('moves one frame of thirty a second, never before the start', () => {
    expect(stepFrame(1, 1)).toBeCloseTo(1 + 1 / 30);
    expect(stepFrame(0.01, -1)).toBe(0);
  });
});
