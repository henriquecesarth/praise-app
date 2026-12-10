import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Bell, Settings2, Youtube } from 'lucide-react';
import { api } from '../api';
import {
  NotificationCategory,
  NotificationPreferences,
  UserNotification,
  notificationVideoUrl,
} from '../notifications';
import { EnableResult, disableWebPush, enableWebPush, webPushState } from '../push/web-push';
import '../styles/home-schedules.css';
import '../styles/notifications.css';

export function NotificationBell({ count, onClick }: { count: number; onClick: () => void }) {
  return (
    <button
      type="button"
      className="action-icon-btn notification-bell"
      onClick={onClick}
      title="Notificações"
      aria-label={count > 0 ? `Notificações, ${count} não lidas` : 'Notificações'}
    >
      <Bell size={18} aria-hidden="true" />
      {count > 0 && (
        <span className="notification-bell__badge" aria-hidden="true">{count > 99 ? '99+' : count}</span>
      )}
    </button>
  );
}

const ENABLE_MESSAGES: Partial<Record<EnableResult, string>> = {
  blocked: 'O navegador bloqueou os avisos. Libere nas configurações do site.',
  'update-needed': 'Atualize o LouvAIO (aviso de nova versão) e tente de novo.',
  failed: 'Não foi possível ativar os avisos neste navegador.',
};

/** Offers push for this browser. Permission is only asked from the button. */
function WebPushCard({ userId }: { userId: string }) {
  const [state, setState] = useState(() => webPushState(userId));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  if (state === 'unavailable') return null;

  const enable = async () => {
    setBusy(true);
    setMessage('');
    const result = await enableWebPush(userId);
    setMessage(ENABLE_MESSAGES[result] || '');
    setState(webPushState(userId));
    setBusy(false);
  };
  const disable = async () => {
    setBusy(true);
    setMessage('');
    await disableWebPush();
    setState(webPushState(userId));
    setBusy(false);
  };

  return (
    <section className="notification-item notification-push" aria-label="Avisos neste navegador">
      <p>
        {state === 'on' && 'Este navegador recebe os avisos.'}
        {state === 'off' && 'Receba os avisos neste navegador, mesmo com o LouvAIO fechado.'}
        {state === 'blocked' && 'Os avisos estão bloqueados. Libere nas configurações do site.'}
        {state === 'needs-install' && 'No iPhone, adicione o LouvAIO à Tela de Início para receber os avisos.'}
      </p>
      {state === 'off' && (
        <button type="button" className="lv-btn lv-btn--accent" disabled={busy} onClick={() => void enable()}>Ativar avisos</button>
      )}
      {state === 'on' && (
        <button type="button" className="lv-btn" disabled={busy} onClick={() => void disable()}>Desativar</button>
      )}
      {message && <p role="alert" className="notification-note">{message}</p>}
    </section>
  );
}

const when = (iso: string) => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
};

interface NotificationsViewProps {
  userId: string;
  ministries: Array<{ id: string; name: string }>;
  /** Server total, which can include items not loaded here. */
  unreadCount: number;
  onOpen: (item: UserNotification) => void;
  onBack: () => void;
  onOpenPreferences: () => void;
  /** The unread count changed on the server. */
  onUnreadChanged: () => void;
}

export function NotificationsView({ userId, ministries, unreadCount, onOpen, onBack, onOpenPreferences, onUnreadChanged }: NotificationsViewProps) {
  const [items, setItems] = useState<UserNotification[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const mounted = useRef(true);
  // What "Tentar novamente" repeats: the request that failed, not always the first page.
  const retry = useRef<() => void>(() => {});

  const load = useCallback(async (after?: string) => {
    setLoading(true);
    setError('');
    retry.current = () => void load(after);
    try {
      const page = await api.listNotifications(after);
      if (!mounted.current) return;
      setItems((current) => (after ? [...current, ...page.items] : page.items));
      setCursor(page.nextCursor);
    } catch {
      if (mounted.current) setError('Não foi possível carregar as notificações.');
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    void load();
    return () => { mounted.current = false; };
  }, [load]);

  const markRead = (item: UserNotification) => {
    if (item.read_at) return;
    setItems((current) => current.map((n) => (n.id === item.id ? { ...n, read_at: new Date().toISOString() } : n)));
    // A failure only leaves it unread for next time; it must not block the navigation.
    api.markNotificationRead(item.id).then(onUnreadChanged).catch(() => {});
  };

  const markAll = async () => {
    setError('');
    retry.current = () => void markAll();
    try {
      await api.markAllNotificationsRead();
      onUnreadChanged();
      if (!mounted.current) return;
      const now = new Date().toISOString();
      setItems((current) => current.map((n) => ({ ...n, read_at: n.read_at || now })));
    } catch {
      if (mounted.current) setError('Não foi possível marcar como lidas.');
    }
  };

  return (
    <div className="lv-page lv-page--narrow">
      <header className="lv-head">
        <button type="button" className="lv-btn lv-btn--icon" onClick={onBack} aria-label="Voltar">
          <ArrowLeft size={18} aria-hidden="true" />
        </button>
        <div className="lv-head__titles">
          <h1 className="lv-title">Notificações</h1>
        </div>
        <div className="lv-head__actions">
          <button type="button" className="lv-btn" disabled={unreadCount === 0 && !items.some((n) => !n.read_at)} onClick={() => void markAll()}>
            Marcar todas como lidas
          </button>
          <button type="button" className="lv-btn lv-btn--icon" onClick={onOpenPreferences} aria-label="Preferências de avisos" title="Preferências de avisos">
            <Settings2 size={18} aria-hidden="true" />
          </button>
        </div>
      </header>

      <WebPushCard userId={userId} />

      {error && (
        <div className="notification-alert" role="alert">
          <span>{error}</span>
          <button type="button" className="lv-btn" onClick={() => retry.current()}>Tentar novamente</button>
        </div>
      )}

      {items.length > 0 && (
        <ul className="notification-list">
          {items.map((item) => {
            const ministry = ministries.length > 1 ? ministries.find((m) => m.id === item.ministry_id)?.name : '';
            const video = notificationVideoUrl(item);
            return (
              <li key={item.id} className={`notification-item ${item.read_at ? '' : 'notification-item--unread'}`}>
                <button type="button" className="notification-item__open" onClick={() => { markRead(item); onOpen(item); }}>
                  <strong>{item.title}</strong>
                  <span>{item.body}</span>
                  <small>
                    {[ministry, when(item.created_at)].filter(Boolean).join(' · ')}
                    {!item.read_at && <span className="notification-sr-only"> · não lida</span>}
                  </small>
                </button>
                {video && (
                  <a className="lv-link" href={video} target="_blank" rel="noopener noreferrer" onClick={() => markRead(item)}>
                    <Youtube size={16} aria-hidden="true" /> Ver no YouTube
                  </a>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {loading && <p role="status" className="notification-note">Carregando…</p>}
      {!loading && !error && items.length === 0 && !cursor && <p className="notification-note">Nenhuma notificação por aqui.</p>}
      {/* A page can come back empty and still have older items. */}
      {!loading && cursor && (
        <button type="button" className="lv-btn" onClick={() => void load(cursor)}>Carregar mais antigas</button>
      )}
    </div>
  );
}

const CATEGORIES: Array<[NotificationCategory, string, string]> = [
  ['schedules', 'Escalas', 'Escalação, mudanças e cancelamentos'],
  ['comments', 'Comentários', 'Comentários nas suas escalas'],
  ['announcements', 'Comunicados', 'Avisos do ministério'],
  ['preparation', 'Preparação', 'Ensaios e outros eventos da escala'],
  ['studies', 'Estudos', 'Estudo da semana publicado'],
  ['reminders', 'Lembretes de estudo', 'Terças e quintas, antes da escala'],
];

export function NotificationPreferencesView({ userId, onBack }: { userId: string; onBack: () => void }) {
  const [preferences, setPreferences] = useState<NotificationPreferences | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const mounted = useRef(true);

  const load = useCallback(async () => {
    setError('');
    try {
      const result = await api.getNotificationPreferences();
      if (mounted.current) setPreferences(result);
    } catch {
      if (mounted.current) setError('Não foi possível carregar as preferências.');
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    void load();
    return () => { mounted.current = false; };
  }, [load]);

  // One save at a time, so an older response can never undo a newer choice.
  const toggle = async (category: NotificationCategory, value: boolean) => {
    if (!preferences) return;
    const previous = preferences;
    setPreferences({ ...preferences, [category]: value });
    setSaving(true);
    setError('');
    try {
      const saved = await api.updateNotificationPreferences({ [category]: value });
      if (mounted.current) setPreferences(saved);
    } catch {
      if (!mounted.current) return;
      setPreferences(previous);
      setError('Não foi possível salvar.');
    } finally {
      if (mounted.current) setSaving(false);
    }
  };

  return (
    <div className="lv-page lv-page--narrow">
      <header className="lv-head">
        <button type="button" className="lv-btn lv-btn--icon" onClick={onBack} aria-label="Voltar">
          <ArrowLeft size={18} aria-hidden="true" />
        </button>
        <div className="lv-head__titles">
          <h1 className="lv-title">Preferências de avisos</h1>
        </div>
      </header>
      <p className="notification-note">
        Desligar um tipo para o aviso no aparelho; ele continua na lista. Lembretes desligados não são criados.
      </p>
      <WebPushCard userId={userId} />

      {error && (
        <div className="notification-alert" role="alert">
          <span>{error}</span>
          {!preferences && <button type="button" className="lv-btn" onClick={() => void load()}>Tentar novamente</button>}
        </div>
      )}
      {!preferences && !error && <p role="status" className="notification-note">Carregando…</p>}

      {preferences && (
        <ul className="notification-list">
          {CATEGORIES.map(([category, title, subtitle]) => (
            <li key={category} className="notification-item">
              <label className="notification-preference">
                <span>
                  <strong>{title}</strong>
                  <small>{subtitle}</small>
                </span>
                <input
                  type="checkbox"
                  checked={preferences[category]}
                  disabled={saving}
                  onChange={(event) => void toggle(category, event.target.checked)}
                />
              </label>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
