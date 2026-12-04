// The multitrack last chosen on this device, per user, ministry, song and version. It only highlights an option.
const key = (scope: string) => `louvaio:song-multitrack:${encodeURIComponent(scope)}`;

export function readLastMultitrack(scope: string): string | null {
  try {
    return localStorage.getItem(key(scope));
  } catch {
    return null;
  }
}

export function saveLastMultitrack(scope: string, recordingId: string) {
  try {
    localStorage.setItem(key(scope), recordingId);
  } catch {
    // Storage is optional.
  }
}
