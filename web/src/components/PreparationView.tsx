import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { Devotional, DevotionalInput } from '../types';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { SimpleMarkdown } from './SimpleMarkdown';
import { STUDY_BODY_MAX } from './studyLimits';
import '../styles/home-schedules.css';
import '../styles/preparation.css';

// The editor (Tiptap) is only needed by leaders who publish; everyone else never downloads it.
const StudyEditor = lazy(() => import('./StudyEditor').then((m) => ({ default: m.StudyEditor })));

/** The editor is a separate download; offline or after a deploy it can fail, and the page must stay usable. */
class EditorLoadBoundary extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <p className="lv-editor__error" role="alert">
        Não foi possível carregar o editor. Verifique a conexão, recarregue a página e tente de novo.
      </p>
    ) : (
      this.props.children
    );
  }
}

const weekLabel =(weekStart: string) => {
  const [y, m, d] = weekStart.split('-').map(Number);
  return `Semana de ${new Date(y, m - 1, d).toLocaleDateString('pt-BR', { day: 'numeric', month: 'long' })}`;
};

const today = () => {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
};

const emptyInput = (): DevotionalInput => ({ title: '', body: '', bibleRef: '', linkUrl: '', weekStart: today() });

const Study: React.FC<{ item: Devotional }> = ({ item }) => (
  <>
    {item.bibleRef && <p className="lv-study__ref">{item.bibleRef}</p>}
    <SimpleMarkdown text={item.body} />
    {/^https?:\/\//i.test(item.linkUrl) && (
      <a className="lv-link" href={item.linkUrl} target="_blank" rel="noopener noreferrer">
        Abrir material de apoio
      </a>
    )}
  </>
);

interface PreparationViewProps {
  /** Remount with `key={groupId}`: nothing here survives a ministry switch. */
  groupId: string;
  isAdmin: boolean;
  headerActions?: React.ReactNode;
}

export const PreparationView: React.FC<PreparationViewProps> = ({ groupId, isAdmin, headerActions }) => {
  const [items, setItems] = useState<Devotional[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id?: string; input: DevotionalInput } | null>(null);
  const [removing, setRemoving] = useState<Devotional | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);
  const request = useRef(0);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  const load = useCallback(async (cursor?: string) => {
    const current = ++request.current;
    setLoading(true);
    setError(null);
    try {
      const page = await api.getDevotionals(groupId, cursor);
      if (!alive.current || current !== request.current) return;
      setItems((prev) => (cursor ? [...prev, ...page.items] : page.items));
      setNextCursor(page.nextCursor);
    } catch (err: any) {
      if (alive.current && current === request.current) setError(err?.message || 'Erro ao carregar os estudos.');
    } finally {
      if (alive.current && current === request.current) setLoading(false);
    }
  }, [groupId]);

  useEffect(() => { void load(); }, [load]);

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      if (!alive.current) return;
      setEditing(null);
      setRemoving(null);
      await load();
    } catch (err: any) {
      if (alive.current) {
        setRemoving(null);
        setError(err?.message || 'Erro ao salvar o estudo.');
      }
    } finally {
      if (alive.current) setBusy(false);
    }
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    const length = editing.input.body.trim().length;
    if (length === 0) return setFormError('Escreva o texto do estudo.');
    if (length > STUDY_BODY_MAX) return setFormError(`O texto passou do limite de ${STUDY_BODY_MAX} caracteres.`);
    setFormError(null);
    void run(() =>
      editing.id
        ? api.updateDevotional(groupId, editing.id, editing.input)
        : api.createDevotional(groupId, editing.input),
    );
  };

  const field = (key: keyof DevotionalInput) => ({
    value: editing?.input[key] ?? '',
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setEditing((prev) => prev && { ...prev, input: { ...prev.input, [key]: e.target.value } }),
  });

  const actions = (item: Devotional) =>
    isAdmin && (
      <div className="lv-prep__actions">
        <button
          type="button"
          className="lv-link"
          onClick={() => setEditing({
            id: item.id,
            input: { title: item.title, body: item.body, bibleRef: item.bibleRef, linkUrl: item.linkUrl, weekStart: item.weekStart },
          })}
        >
          Editar
        </button>
        <button type="button" className="lv-link" onClick={() => setRemoving(item)}>Excluir</button>
      </div>
    );

  // Same rule as the Android app: the newest study whose week already started; the list comes newest first,
  // so one written ahead waits in the history. With only future ones, the first is shown.
  const todayIso = today();
  const featured = items.find((item) => item.weekStart && item.weekStart <= todayIso) ?? items[0];
  const history = items.filter((item) => item !== featured);

  const leaveEditor = () => { setFormError(null); setEditing(null); };

  // Writing or editing a study gets a screen of its own, with nothing else to scroll past or click by mistake.
  if (editing) {
    return (
      <div className="lv-page lv-page--narrow">
        <header className="lv-head">
          <div className="lv-head__titles">
            <h1 className="lv-title">{editing.id ? 'Editar estudo' : 'Novo estudo'}</h1>
          </div>
          <div className="lv-head__account">{headerActions}</div>
          <div className="lv-head__actions">
            <button type="button" className="lv-btn" disabled={busy} onClick={leaveEditor}>← Voltar aos estudos</button>
          </div>
        </header>

        {error && <div className="lv-alert" role="alert">{error}</div>}

        <form className="lv-section lv-study-form" onSubmit={submit}>
          <label>Título<input className="input-field" required maxLength={120} {...field('title')} /></label>
          <label>Semana<input className="input-field" type="date" required {...field('weekStart')} /></label>
          <label>Referência bíblica (opcional)<input className="input-field" maxLength={80} {...field('bibleRef')} /></label>
          <label>Link (opcional)<input className="input-field" type="url" maxLength={500} placeholder="https://" {...field('linkUrl')} /></label>
          <div className="lv-study-form__text">
            <span id="study-body-label" className="lv-study-form__label">Texto</span>
            <EditorLoadBoundary>
              <Suspense fallback={<span className="shimmer lv-study-form__editor-loading" role="status" aria-label="Carregando editor" />}>
                <StudyEditor
                  key={editing.id ?? 'new'}
                  labelId="study-body-label"
                  initialMarkdown={editing.input.body}
                  disabled={busy}
                  onChange={(body) => setEditing((prev) => prev && { ...prev, input: { ...prev.input, body } })}
                />
              </Suspense>
            </EditorLoadBoundary>
          </div>
          {formError && <p className="lv-editor__error" role="alert">{formError}</p>}
          <div className="lv-prep__actions">
            <button type="submit" className="lv-btn lv-btn--accent" disabled={busy}>Salvar estudo</button>
            <button type="button" className="lv-btn" disabled={busy} onClick={leaveEditor}>Cancelar</button>
          </div>
        </form>
      </div>
    );
  }

  return (
    <div className="lv-page lv-page--narrow">
      <header className="lv-head">
        <div className="lv-head__titles">
          <h1 className="lv-title">Estudos Bíblicos</h1>
        </div>
        <div className="lv-head__account">{headerActions}</div>
        <div className="lv-head__actions">
          {isAdmin && (
            <button type="button" className="lv-btn lv-btn--accent" onClick={() => setEditing({ input: emptyInput() })}>
              Publicar estudo
            </button>
          )}
        </div>
      </header>

      {error && <div className="lv-alert" role="alert">{error}</div>}

      {featured && (
        <article className="lv-card lv-study">
          <p className="lv-prep__meta">{weekLabel(featured.weekStart)}</p>
          <h2 className="lv-section__title">{featured.title}</h2>
          <Study item={featured} />
          {actions(featured)}
        </article>
      )}

      {history.length > 0 && (
        <section className="lv-section">
          <h2 className="lv-section__title">Estudos anteriores</h2>
          {history.map((item) => (
            <details key={item.id} className="lv-prep__item lv-study lv-study--past">
              <summary>
                <span className="lv-prep__title">{item.title}</span>
                <span className="lv-prep__meta"> · {weekLabel(item.weekStart)}</span>
              </summary>
              <Study item={item} />
              {actions(item)}
            </details>
          ))}
        </section>
      )}

      {loading && (
        <div className="lv-study-skeleton" role="status" aria-label="Carregando estudos">
          {items.length === 0 && (
            <div className="lv-card lv-study" aria-hidden="true">
              <span className="shimmer lv-study-skeleton__line" style={{ width: '25%' }} />
              <span className="shimmer lv-study-skeleton__line lv-study-skeleton__line--title" />
              <span className="shimmer lv-study-skeleton__line" />
              <span className="shimmer lv-study-skeleton__line" />
              <span className="shimmer lv-study-skeleton__line" style={{ width: '70%' }} />
            </div>
          )}
          <span className="shimmer lv-study-skeleton__row" aria-hidden="true" />
          <span className="shimmer lv-study-skeleton__row" aria-hidden="true" />
        </div>
      )}
      {!loading && !error && items.length === 0 && <p className="lv-prep__meta">Nenhum estudo publicado ainda.</p>}
      {!loading && nextCursor && (
        <button type="button" className="lv-btn" onClick={() => void load(nextCursor)}>Carregar mais</button>
      )}

      <ConfirmDialog
        isOpen={Boolean(removing)}
        title="Excluir estudo"
        message={`Excluir "${removing?.title}"? Esta ação não poderá ser desfeita.`}
        confirmLabel="Excluir"
        tone="danger"
        busy={busy}
        onCancel={() => setRemoving(null)}
        onConfirm={() => { if (removing) void run(() => api.deleteDevotional(groupId, removing.id)); }}
      />
    </div>
  );
};
