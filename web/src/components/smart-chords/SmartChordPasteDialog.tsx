import { useEffect, useRef, useState } from 'react';
import { api } from '../../api';
import type { SmartChordImportDraft } from '../../types';
import { chordOverLyric } from '../../utils/smart_chord_preview';

interface Props {
  /** True when the editor already holds a chord sheet: applying then replaces it. */
  replacesContent: boolean;
  onApply: (content: string, originalKey: string | null) => void;
  onClose: () => void;
}

/**
 * Paste a chord sheet written "chords above the lyric" (Cifra Club style), convert it with the API
 * normalizer (no write), look at the result and only then apply it to the editor.
 */
export function SmartChordPasteDialog({ replacesContent, onApply, onClose }: Props) {
  const [text, setText] = useState('');
  const [draft, setDraft] = useState<SmartChordImportDraft | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const alive = useRef(true);
  const requestId = useRef(0);

  useEffect(() => {
    alive.current = true;
    textRef.current?.focus();
    return () => {
      alive.current = false;
    };
  }, []);

  const convert = async () => {
    const id = ++requestId.current;
    setLoading(true);
    setError(null);
    try {
      const result = await api.importSmartChordText(text);
      if (!alive.current || id !== requestId.current) return;
      if (!result.content.trim()) {
        setError('Não encontrei uma cifra nesse texto.');
        return;
      }
      setDraft(result);
    } catch (e) {
      if (!alive.current || id !== requestId.current) return;
      setError(e instanceof Error && e.message ? e.message : 'Não foi possível converter a cifra.');
    } finally {
      if (alive.current && id === requestId.current) setLoading(false);
    }
  };

  const back = () => {
    requestId.current++;
    setDraft(null);
    setError(null);
    setLoading(false);
  };

  return (
    <div
      className="sc-paste-backdrop"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <div className="sc-paste" role="dialog" aria-modal="true" aria-labelledby="sc-paste-title">
        <h3 id="sc-paste-title" className="sc-paste-title">Colar cifra</h3>
        {!draft ? (
          <>
            <p className="sc-paste-help">
              Cole a cifra com os acordes em cima e a letra embaixo. Cada acorde vai para a sílaba que ele
              marca, e você confere o resultado antes de aplicar.
            </p>
            <textarea
              ref={textRef}
              className="form-control sc-paste-input"
              aria-label="Cifra para converter"
              spellCheck={false}
              value={text}
              onChange={(event) => setText(event.target.value)}
              placeholder={'G            D/F#        Em\nGraças Te dou pelo Teu amor'}
            />
          </>
        ) : (
          <>
            <p className="sc-paste-help">
              {replacesContent
                ? 'Confira a prévia. Ao aplicar, ela substitui o conteúdo atual do editor.'
                : 'Confira a prévia antes de aplicar.'}
            </p>
            <pre className="sc-paste-preview" aria-label="Prévia da cifra convertida">
              {chordOverLyric(draft.content)}
            </pre>
            {draft.warnings.length > 0 && (
              <ul className="sc-paste-warnings" aria-label="Avisos da conversão">
                {draft.warnings.map((warning, index) => (
                  <li key={`${warning.code}-${index}`}>{warning.message}</li>
                ))}
              </ul>
            )}
          </>
        )}
        {error && <p className="sc-paste-error" role="alert">{error}</p>}
        <div className="sc-paste-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>Cancelar</button>
          {draft ? (
            <>
              <button type="button" className="btn btn-secondary" onClick={back}>Voltar</button>
              <button type="button" className="btn btn-primary" onClick={() => onApply(draft.content, draft.originalKey)}>
                {replacesContent ? 'Substituir conteúdo' : 'Aplicar'}
              </button>
            </>
          ) : (
            <button type="button" className="btn btn-primary" disabled={loading || !text.trim()} onClick={convert}>
              {loading ? 'Convertendo…' : 'Converter'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
