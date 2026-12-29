import { useEffect, useRef } from 'react';

/**
 * What must never be interrupted by an app update: an edit that is not saved, a form with changes, audio playing.
 * Screens that know they are busy register here; forms and audio are also detected from the DOM and the Web Audio
 * API, so nothing has to be wired one by one. The update notice asks `isUpdateBlocked()`; it never reloads by itself.
 */

type Probe = () => boolean;
const probes = new Set<Probe>();

/** Registers a probe that answers "is this screen busy right now"; returns the function that removes it. */
export function registerUpdateBlocker(probe: Probe): () => void {
  probes.add(probe);
  return () => { probes.delete(probe); };
}

/** For a screen that holds unsaved work while `busy` is true. */
export function useUpdateBlocker(busy: boolean): void {
  const ref = useRef(busy);
  ref.current = busy;
  useEffect(() => registerUpdateBlocker(() => ref.current), []);
}

// Forms with changes: an input event inside a <form> marks the field until the form is submitted or reset (or the field leaves the page).
/** A typed-in field counts as unsaved for this long after the last keystroke; a field nobody saves must not block forever. */
const FIELD_TTL_MS = 30 * 60 * 1000;
const touchedFields = new Map<Element, number>();
const mediaPlaying = new Set<HTMLMediaElement>();
/** Real sound only: a context that is merely running (silent, idle) never blocks. */
const SOUND_THRESHOLD = 0.0005;
const SOUND_HOLD_MS = 2000;
const SAMPLE_EVERY_MS = 200;
interface Tap { lastSoundAt: number; analyser: AnalyserNode; data: Float32Array }
const taps = new Map<BaseAudioContext, Tap>();
let sampler: ReturnType<typeof setInterval> | null = null;

function sampleTaps(): void {
  for (const [context, tap] of [...taps]) {
    if (context.state === 'closed') { taps.delete(context); continue; }
    if (context.state !== 'running') continue;
    tap.analyser.getFloatTimeDomainData(tap.data as Float32Array<ArrayBuffer>);
    for (let i = 0; i < tap.data.length; i++) {
      if (Math.abs(tap.data[i]) > SOUND_THRESHOLD) { tap.lastSoundAt = Date.now(); break; }
    }
  }
  if (taps.size === 0 && sampler) { clearInterval(sampler); sampler = null; }
}

/** The analyser that listens to everything reaching a context's speakers. */
export function tapFor(context: BaseAudioContext): AnalyserNode {
  let tap = taps.get(context);
  if (!tap) {
    const analyser = context.createAnalyser();
    analyser.fftSize = 2048;
    tap = { lastSoundAt: Number.NEGATIVE_INFINITY, analyser, data: new Float32Array(analyser.fftSize) };
    taps.set(context, tap);
    sampler ??= setInterval(sampleTaps, SAMPLE_EVERY_MS);
  }
  return tap.analyser;
}
let installed = false;

function fieldInForm(target: EventTarget | null): Element | null {
  if (!(target instanceof Element)) return null;
  if (!target.closest('form')) return null;
  if (target instanceof HTMLInputElement && !['text', 'email', 'tel', 'url', 'number', 'date', 'time', ''].includes(target.type)) return null;
  if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) return null;
  return target;
}

/** Starts the DOM and audio detection once. Safe to call again. */
export function installUpdateGuard(): void {
  if (installed || typeof document === 'undefined') return;
  installed = true;
  document.addEventListener('input', event => {
    const field = fieldInForm(event.target);
    if (field) touchedFields.set(field, Date.now());
  }, true);
  const clearForm = (event: Event) => {
    const form = event.target instanceof Element ? event.target : null;
    if (!form) return;
    for (const field of [...touchedFields.keys()]) if (form.contains(field)) touchedFields.delete(field);
  };
  document.addEventListener('submit', clearForm, true);
  document.addEventListener('reset', clearForm, true);

  const media = typeof HTMLMediaElement !== 'undefined' ? HTMLMediaElement.prototype : null;
  if (media) {
    const originalPlay = media.play;
    media.play = function play(this: HTMLMediaElement) {
      mediaPlaying.add(this);
      return originalPlay.call(this);
    };
  }

  // Whatever connects to a context's destination also feeds that context's analyser, so "audio playing" means sound
  // actually reaching the speakers (worklets, buffer sources, media elements alike), not an AudioContext that exists.
  if (typeof AudioNode !== 'undefined' && typeof AudioDestinationNode !== 'undefined') {
    const originalConnect = AudioNode.prototype.connect as (this: AudioNode, ...args: unknown[]) => unknown;
    AudioNode.prototype.connect = function connect(this: AudioNode, ...args: unknown[]) {
      const result = originalConnect.apply(this, args);
      const destination = args[0];
      if (destination instanceof AudioDestinationNode) {
        try {
          const analyser = tapFor(destination.context);
          if (this !== analyser) originalConnect.call(this, analyser, typeof args[1] === 'number' ? args[1] : 0);
        } catch { /* a tap that cannot attach never breaks audio */ }
      }
      return result;
    } as typeof AudioNode.prototype.connect;
  }
}

function formHasChanges(): boolean {
  for (const [field, at] of [...touchedFields]) {
    if (!field.isConnected || Date.now() - at > FIELD_TTL_MS) touchedFields.delete(field);
  }
  return touchedFields.size > 0;
}

function audioPlaying(): boolean {
  for (const element of [...mediaPlaying]) {
    if (element.paused || element.ended || !element.isConnected && element.readyState === 0) mediaPlaying.delete(element);
  }
  if ([...mediaPlaying].some(element => !element.muted && element.volume > 0)) return true;
  sampleTaps(); // an up-to-date reading, whatever the timer last saw
  return [...taps.values()].some(tap => Date.now() - tap.lastSoundAt < SOUND_HOLD_MS);
}

/** Why an update must wait, or null when it can be offered now. */
export function updateBlockReason(): 'edit' | 'form' | 'audio' | null {
  for (const probe of probes) {
    try { if (probe()) return 'edit'; } catch { /* a broken probe never blocks */ }
  }
  if (formHasChanges()) return 'form';
  if (audioPlaying()) return 'audio';
  return null;
}

export function isUpdateBlocked(): boolean {
  return updateBlockReason() !== null;
}

/** Test helper. */
export function resetUpdateGuardForTests(): void {
  probes.clear();
  touchedFields.clear();
  mediaPlaying.clear();
  taps.clear();
  if (sampler) { clearInterval(sampler); sampler = null; }
}
