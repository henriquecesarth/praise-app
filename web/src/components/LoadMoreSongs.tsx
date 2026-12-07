import { useEffect, useRef } from 'react';

interface LoadMoreSongsProps {
  loading: boolean;
  error: string | null;
  onLoadMore: () => void;
}

/** Asks for the next page when it scrolls into view; the button covers keyboards and retries. */
export function LoadMoreSongs({ loading, error, onLoadMore }: LoadMoreSongsProps) {
  const ref = useRef<HTMLDivElement>(null);
  const loadRef = useRef(onLoadMore);
  loadRef.current = onLoadMore;

  useEffect(() => {
    // After an error only the button retries, to avoid hammering the API.
    if (loading || error || !ref.current || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => { if (entries.some((entry) => entry.isIntersecting)) loadRef.current(); },
      { rootMargin: '200px' },
    );
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [loading, error]);

  return (
    <div ref={ref} className="repertoire-more">
      {error && <p role="alert" className="lv-muted">{error}</p>}
      <button type="button" className="lv-btn" disabled={loading} onClick={onLoadMore}>
        {loading ? 'Carregando…' : error ? 'Tentar novamente' : 'Carregar mais músicas'}
      </button>
    </div>
  );
}
