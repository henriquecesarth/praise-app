import React, { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { getPendingUpdate, PWA_UPDATED_ELSEWHERE_EVENT, PWA_UPDATE_EVENT } from '../pwa';
import { PWA_STALE_EVENT } from '../utils/preload_error';
import { updateBlockReason } from '../utils/update_guard';
import '../styles/pwa-update.css';

type UpdateFn = (reloadPage?: boolean) => Promise<void>;

/**
 * "Nova versão disponível · Atualizar". It never reloads by itself: while something unsaved, a form with changes or
 * audio is going on, it stays out of sight and shows as soon as that ends; the check is repeated when "Atualizar" is
 * tapped. When a lazy screen could not load (the deploy replaced its file), the same notice offers the update.
 */
export const UpdateNotice: React.FC<{ pollMs?: number }> = ({ pollMs = 1000 }) => {
  const initial = getPendingUpdate();
  const [updateSW, setUpdateSW] = useState<UpdateFn | null>(initial?.updateSW ?? null);
  const [pending, setPending] = useState(Boolean(initial));
  const [stale, setStale] = useState(initial?.stale ?? false);
  const [blocked, setBlocked] = useState(() => updateBlockReason() !== null);
  const [dismissed, setDismissed] = useState(false);
  const [waitMessage, setWaitMessage] = useState(false);

  useEffect(() => {
    const onUpdate = (event: Event) => {
      const detail = (event as CustomEvent<{ updateSW: UpdateFn }>).detail;
      setUpdateSW(() => detail.updateSW);
      setPending(true);
      setDismissed(false);
    };
    const onStale = () => { setStale(true); setPending(true); setDismissed(false); };
    window.addEventListener(PWA_UPDATE_EVENT, onUpdate);
    const onElsewhere = () => { setUpdateSW(null); setPending(true); setDismissed(false); };
    window.addEventListener(PWA_STALE_EVENT, onStale);
    window.addEventListener(PWA_UPDATED_ELSEWHERE_EVENT, onElsewhere);
    return () => {
      window.removeEventListener(PWA_UPDATE_EVENT, onUpdate);
      window.removeEventListener(PWA_STALE_EVENT, onStale);
      window.removeEventListener(PWA_UPDATED_ELSEWHERE_EVENT, onElsewhere);
    };
  }, []);

  useLayoutEffect(() => {
    if (!pending) return undefined;
    const sync = () => setBlocked(updateBlockReason() !== null);
    sync();
    const timer = window.setInterval(sync, pollMs);
    return () => window.clearInterval(timer);
  }, [pending, pollMs]);

  useEffect(() => { if (!blocked) setWaitMessage(false); }, [blocked]);

  const apply = useCallback(async () => {
    // Checked again now: the state shown a moment ago may be old.
    if (updateBlockReason() !== null) { setBlocked(true); setWaitMessage(true); return; }
    if (updateSW) await updateSW(true);
    else window.location.reload();
  }, [updateSW]);

  if (!pending || dismissed || blocked) return null;

  return (
    <div className="pwa-update-notice" role="status" data-testid="pwa-update-notice">
      <RefreshCw size={14} aria-hidden="true" />
      <span className="pwa-update-notice__text">
        {stale ? 'Uma tela não carregou: há uma versão nova' : 'Nova versão disponível'}
        {waitMessage ? ' · termine o que está fazendo' : ''}
      </span>
      <button type="button" className="pwa-update-notice__action" onClick={() => void apply()}>Atualizar</button>
      <button type="button" className="pwa-update-notice__close" aria-label="Dispensar aviso de atualização" onClick={() => setDismissed(true)}>×</button>
    </div>
  );
};
