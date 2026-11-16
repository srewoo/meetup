// Short synthesized chimes (no audio files). Created lazily; any failure is
// ignored because sound is a nice-to-have, never required.

let ctx: AudioContext | null = null;

/** Peak gain of each chime tone (0–1). Was 0.12; raised for audibility. */
const PEAK_VOLUME = 0.22;

function tone(freq: number, start: number, duration: number): void {
  if (!ctx) ctx = new AudioContext();
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.value = freq;
  const t = ctx.currentTime + start;
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(PEAK_VOLUME, t + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
  osc.connect(gain).connect(ctx.destination);
  osc.start(t);
  osc.stop(t + duration + 0.05);
}

export function chime(kind: 'attention' | 'done'): void {
  try {
    if (kind === 'attention') {
      tone(880, 0, 0.18);
      tone(1175, 0.12, 0.25);
    } else {
      tone(660, 0, 0.18);
      tone(523, 0.12, 0.28);
    }
  } catch {
    /* audio unavailable — ignore */
  }
}
