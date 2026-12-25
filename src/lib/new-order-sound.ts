import { useEffect, useRef } from "react";

let audio: AudioContext | null = null;
/** Browsers allow sound only after a tap, so the first tap on the page prepares it. */
function prepare() {
  try {
    audio ??= new AudioContext();
    if (audio.state === "suspended") void audio.resume();
  } catch { /* This browser has no sound. The notification still arrives. */ }
}
/** Two short, clear tones. */
export function playNewOrderSound() {
  if (!audio || audio.state !== "running") return;
  const at = audio.currentTime;
  for (const [delay, pitch] of [[0, 880], [0.22, 1175]] as const) {
    const tone = audio.createOscillator(), volume = audio.createGain();
    tone.frequency.value = pitch;
    volume.gain.setValueAtTime(0.0001, at + delay);
    volume.gain.exponentialRampToValueAtTime(0.35, at + delay + 0.02);
    volume.gain.exponentialRampToValueAtTime(0.0001, at + delay + 0.35);
    tone.connect(volume).connect(audio.destination);
    tone.start(at + delay);
    tone.stop(at + delay + 0.4);
  }
}

/** Ids that were not on the screen before. Nothing is new on the first look. */
export function newIds(seen: Set<string> | null, ids: string[]) {
  return seen ? ids.filter((id) => !seen.has(id)) : [];
}

/** Rings once when orders that need work appear. `ids` is null until the first list has loaded. */
export function useNewOrderSound(ids: string[] | null) {
  const seen = useRef<Set<string> | null>(null);
  useEffect(() => {
    document.addEventListener("pointerdown", prepare);
    document.addEventListener("keydown", prepare);
    return () => { document.removeEventListener("pointerdown", prepare); document.removeEventListener("keydown", prepare); };
  }, []);
  const key = ids && [...ids].sort().join(",");
  useEffect(() => {
    if (key === null) return;
    const now = key ? key.split(",") : [];
    if (newIds(seen.current, now).length) {
      playNewOrderSound();
      try { navigator.vibrate?.(200); } catch { /* not allowed here */ }
    }
    seen.current = new Set([...(seen.current ?? []), ...now]);
  }, [key]);
}
