// Profile photos need the session header, so they are fetched and shown from object URLs,
// kept in memory only and dropped with the session.
const cache = new Map<string, Promise<string | null>>();
let generation = 0;

export function loadAvatarUrl(key: string, fetchPhoto: () => Promise<Blob | null>): Promise<string | null> {
  const found = cache.get(key);
  if (found) return found;

  const startedIn = generation;
  const loading: Promise<string | null> = Promise.resolve()
    .then(fetchPhoto)
    .then((blob) => (blob && startedIn === generation ? URL.createObjectURL(blob) : null))
    .catch(() => {
      // Not remembered: a network failure must not hide the photo until the next reload.
      // A newer request under the same key (after a clear) is left alone.
      if (cache.get(key) === loading) cache.delete(key);
      return null;
    });
  cache.set(key, loading);
  return loading;
}

export function clearAvatarCache(): void {
  generation++;
  for (const entry of cache.values()) void entry.then((url) => url && URL.revokeObjectURL(url));
  cache.clear();
}

export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? [words[0], words[words.length - 1]] : words;
  return letters.map((word) => Array.from(word)[0]!.toUpperCase()).join('') || '?';
}
