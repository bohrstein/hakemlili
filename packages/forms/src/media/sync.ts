/**
 * Two players that play as one (docs/product/content-model.md: a video pair plays in step). Whatever happens to one, a
 * play, a pause, a seek, a speed change, happens to the other, and the second follows the first when they drift apart.
 * Every mirror checks the state first, so an echo of a mirrored event changes nothing and nothing loops.
 */
export type MediaLike = EventTarget & {
  currentTime: number;
  paused: boolean;
  playbackRate: number;
  play(): Promise<void> | void;
  pause(): void;
};

/** How far apart, in seconds, two players may drift before the second is moved to the first. */
export const DRIFT_SECONDS = 0.12;

export function syncPair(leader: MediaLike, follower: MediaLike, tolerance = DRIFT_SECONDS): () => void {
  const other = (source: MediaLike) => (source === leader ? follower : leader);
  const play = (event: Event) => {
    const source = event.target as MediaLike;
    const target = other(source);
    if (!target.paused) return;
    target.currentTime = source.currentTime;
    // A browser may refuse to start a player the person did not touch; the leader still plays.
    void Promise.resolve(target.play()).catch(() => undefined);
  };
  const pause = (event: Event) => {
    const target = other(event.target as MediaLike);
    if (!target.paused) target.pause();
  };
  const seeked = (event: Event) => {
    const source = event.target as MediaLike;
    const target = other(source);
    if (Math.abs(target.currentTime - source.currentTime) > tolerance) target.currentTime = source.currentTime;
  };
  const rate = (event: Event) => {
    const source = event.target as MediaLike;
    const target = other(source);
    if (target.playbackRate !== source.playbackRate) target.playbackRate = source.playbackRate;
  };
  const drift = () => {
    if (!leader.paused && !follower.paused && Math.abs(follower.currentTime - leader.currentTime) > tolerance) {
      follower.currentTime = leader.currentTime;
    }
  };
  const listeners: [MediaLike, string, (event: Event) => void][] = [
    ...[leader, follower].flatMap((media): [MediaLike, string, (event: Event) => void][] => [
      [media, 'play', play],
      [media, 'pause', pause],
      [media, 'seeked', seeked],
      [media, 'ratechange', rate],
    ]),
    [leader, 'timeupdate', drift],
  ];
  for (const [media, type, listener] of listeners) media.addEventListener(type, listener);
  return () => {
    for (const [media, type, listener] of listeners) media.removeEventListener(type, listener);
  };
}

/** The speeds `[` and `]` step through. */
export const RATES = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;

export function stepRate(current: number, direction: 1 | -1): number {
  const index = RATES.findIndex((rate) => rate >= current - 1e-9);
  const at = index === -1 ? RATES.length - 1 : index;
  return RATES[Math.min(RATES.length - 1, Math.max(0, at + direction))] as number;
}

/** One frame back or forward, at the 30 frames a second most generated video has; never before the start. */
export function stepFrame(current: number, direction: 1 | -1, fps = 30): number {
  return Math.max(0, current + direction / fps);
}
