/** Tiny sound effects made with the Web Audio API (no files to load). Off by default; the choice is kept in this browser. */
const KEY = "games-sound";
let ctx: AudioContext | null = null;

export const soundOn = (): boolean => typeof localStorage !== "undefined" && localStorage.getItem(KEY) === "1";
export const setSoundOn = (on: boolean) => { try { localStorage.setItem(KEY, on ? "1" : "0"); } catch { /* private mode */ } };

export type Tone = "ok" | "wrong" | "tick" | "win" | "spin";
const NOTES: Record<Tone, [number, number][]> = {
  ok: [[660, 0.1], [880, 0.15]],
  wrong: [[220, 0.2], [165, 0.25]],
  tick: [[520, 0.06]],
  win: [[523, 0.12], [659, 0.12], [784, 0.12], [1047, 0.3]],
  spin: [[400, 0.05]],
};

export function beep(tone: Tone) {
  if (!soundOn() || typeof window === "undefined") return;
  try {
    ctx ??= new (window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
    let at = ctx.currentTime;
    for (const [freq, len] of NOTES[tone]) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = "sine"; o.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(0.18, at + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, at + len);
      o.connect(g).connect(ctx.destination); o.start(at); o.stop(at + len + 0.02);
      at += len;
    }
  } catch { /* no audio device: stay silent */ }
}
