/**
 * Whether the `{{...}}` annotations of a chord sheet are shown while reading. A local,
 * non-authoritative preference of this browser: shown by default, nothing is sent to the API.
 */
import { useSyncExternalStore } from 'react';

export const ANNOTATIONS_STORAGE_KEY = 'louvaio_chord_show_annotations';

/** Kept when the browser refuses storage, so the choice still holds until the page closes. */
let memoryValue: boolean | null = null;

export function readShowAnnotations(): boolean {
  try {
    const value = window.localStorage.getItem(ANNOTATIONS_STORAGE_KEY);
    memoryValue = null;
    return value !== 'hidden';
  } catch {
    return memoryValue ?? true;
  }
}

const listeners = new Set<() => void>();

export function saveShowAnnotations(show: boolean): void {
  try {
    if (show) window.localStorage.removeItem(ANNOTATIONS_STORAGE_KEY);
    else window.localStorage.setItem(ANNOTATIONS_STORAGE_KEY, 'hidden');
  } catch {
    memoryValue = show;
  }
  listeners.forEach(listener => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === ANNOTATIONS_STORAGE_KEY) listener();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

export function useShowAnnotations(): [boolean, (show: boolean) => void] {
  const value = useSyncExternalStore(subscribe, readShowAnnotations, () => true);
  return [value, saveShowAnnotations];
}
