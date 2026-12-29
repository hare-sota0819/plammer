// In-app alert sounds, synthesised so the app ships no audio files.
// Each note is [frequency Hz, start s, length s].
const PATTERNS: Record<string, [number, number, number][]> = {
  chime: [
    [880, 0, 0.22],
    [1320, 0.2, 0.38],
  ],
  bell: [
    [660, 0, 0.7],
    [1320, 0, 0.35],
  ],
  soft: [
    [440, 0, 0.4],
    [554, 0.3, 0.5],
  ],
};
let context: AudioContext | null = null;

export function playSound(sound: string, volume: number) {
  const pattern = PATTERNS[sound];
  if (!pattern || volume <= 0) return;
  try {
    context ??= new AudioContext();
    const start = context.currentTime + 0.02,
      level = Math.min(1, volume / 100) * 0.35;
    for (const [frequency, offset, length] of pattern) {
      const oscillator = context.createOscillator(),
        gain = context.createGain();
      oscillator.type = 'sine';
      oscillator.frequency.value = frequency;
      // A quick attack and a smooth decay avoid clicks at the edges.
      gain.gain.setValueAtTime(0, start + offset);
      gain.gain.linearRampToValueAtTime(level, start + offset + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + offset + length);
      oscillator.connect(gain).connect(context.destination);
      oscillator.start(start + offset);
      oscillator.stop(start + offset + length + 0.05);
    }
  } catch {
    /* No audio device: the notification still shows. */
  }
}
/** The small sounds of the app itself: something ticked off, the timer set going. */
export function tap(what: 'done' | 'start', volume: number) {
  if (volume <= 0) return;
  try {
    context ??= new AudioContext();
    const start = context.currentTime + 0.005,
      level = Math.min(1, volume / 100) * 0.16;
    // A soft knock of wood: a short tone that falls, one for a start and two rising for done.
    const notes: [number, number][] =
      what === 'done'
        ? [
            [620, 0],
            [930, 0.075],
          ]
        : [[520, 0]];
    for (const [frequency, offset] of notes) {
      const oscillator = context.createOscillator(),
        gain = context.createGain();
      oscillator.type = 'triangle';
      oscillator.frequency.setValueAtTime(frequency * 1.12, start + offset);
      oscillator.frequency.exponentialRampToValueAtTime(frequency, start + offset + 0.03);
      gain.gain.setValueAtTime(0, start + offset);
      gain.gain.linearRampToValueAtTime(level, start + offset + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + offset + 0.13);
      oscillator.connect(gain).connect(context.destination);
      oscillator.start(start + offset);
      oscillator.stop(start + offset + 0.16);
    }
  } catch {
    /* No audio device. */
  }
}
