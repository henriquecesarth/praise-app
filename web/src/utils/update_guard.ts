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
const audioContexts = new Set<AudioContext>();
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

  const NativeContext = typeof window !== 'undefined' ? window.AudioContext : undefined;
  if (NativeContext) {
    class TrackedAudioContext extends NativeContext {
      constructor(options?: AudioContextOptions) {
        super(options);
        audioContexts.add(this);
      }
    }
    window.AudioContext = TrackedAudioContext;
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
  if (mediaPlaying.size > 0) return true;
  for (const context of [...audioContexts]) {
    if (context.state === 'closed') audioContexts.delete(context);
  }
  return [...audioContexts].some(context => context.state === 'running');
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
  audioContexts.clear();
}
