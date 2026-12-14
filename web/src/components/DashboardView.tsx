import React, { useState, useRef } from 'react';
import { ChevronRight, Megaphone, AlertCircle, RefreshCw, X, Check, Pencil, Trash2, Loader2 } from 'lucide-react';
import { Ministry, Announcement, Song } from '../types';
import { ScheduleItem } from './CreateScheduleModal';
import { formatScheduleDateTimePtBR, formatTimestampPtBR } from '../utils/locale';
import { api } from '../api';
import { Avatar, participantPhoto } from '../profile/Avatar';
import { useRepertoireDialog } from './useRepertoireDialog';
import { PrepEventList, pendingPrepEvents } from './PrepEvents';
import { scheduleSongKey, scheduleSongVersionId, useMemberDirectory, useMultitrackSongs } from './scheduleHooks';
import {
  compareSchedules,
  daysUntilLabel,
  formatLongScheduleDate,
  greetingFor,
  isUpcomingSchedule,
  participantFunction,
  selectNextSchedule,
} from '../utils/scheduleSummary';
import '../styles/home-schedules.css';

interface UserState {
  id: string;
  email: string;
  name: string;
}

interface DashboardViewProps {
  currentUser: UserState;
  ministries?: Ministry[];
  groups?: Ministry[];
  activeMinistry?: Ministry | null;
  activeGroup?: Ministry | null;
  schedules: ScheduleItem[];
  userRole?: 'admin' | 'member';
  onSelectMinistry?: (ministry: Ministry) => void;
  onSelectGroup?: (group: Ministry) => void;
  onCreateMinistry?: () => void;
  onCreateGroup?: () => void;
  onJoinMinistry?: () => void;
  onJoinGroup?: () => void;
  onNavigateToRepertoire: () => void;
  onNavigateToSchedules: () => void;
  onNavigateToVocal?: () => void;
  onSelectSchedule: (schedule: ScheduleItem) => void;
  /** Theme toggle and account menu, shown beside the greeting. */
  headerActions?: React.ReactNode;
  onCreateSchedule?: () => void;
  onUpdateSchedule?: (schedule: ScheduleItem) => void;
  onSelectSong?: (song: Song, context?: { versionId?: string; scheduleId?: string; slotIndex?: number }) => void;
  multitrackEnabled?: boolean;
}

const formatAnnouncementDate = (isoString?: string) => {
  if (!isoString) return '';
  try {
    const d = new Date(isoString);
    if (Number.isNaN(d.getTime())) return isoString;
    const now = new Date();
    const isSameDay =
      d.getDate() === now.getDate() &&
      d.getMonth() === now.getMonth() &&
      d.getFullYear() === now.getFullYear();
    const timeStr = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    if (isSameDay) return `Hoje, ${timeStr}`;

    const yesterday = new Date(now);
    yesterday.setDate(yesterday.getDate() - 1);
    const isYesterday =
      d.getDate() === yesterday.getDate() &&
      d.getMonth() === yesterday.getMonth() &&
      d.getFullYear() === yesterday.getFullYear();
    if (isYesterday) return `Ontem, ${timeStr}`;

    return formatTimestampPtBR(isoString);
  } catch {
    return formatTimestampPtBR(isoString);
  }
};

export const DashboardView: React.FC<DashboardViewProps> = ({
  currentUser,
  ministries,
  groups,
  activeMinistry,
  activeGroup,
  schedules,
  userRole = 'member',
  onSelectMinistry,
  onSelectGroup,
  onCreateMinistry,
  onCreateGroup,
  onJoinMinistry,
  onJoinGroup,
  onNavigateToRepertoire,
  onNavigateToSchedules,
  onNavigateToVocal,
  onSelectSchedule,
  headerActions,
  onCreateSchedule,
  onUpdateSchedule,
  onSelectSong,
  multitrackEnabled = false,
}) => {
  const [showAllAnnouncements, setShowAllAnnouncements] = useState(false);
  const [showAllBirthdays, setShowAllBirthdays] = useState(false);

  const ministryList = ministries || groups || [];
  const currentActive = activeMinistry !== undefined ? activeMinistry : activeGroup;
  const handleSelect = onSelectMinistry || onSelectGroup || (() => {});
  const handleCreate = onCreateMinistry || onCreateGroup || (() => {});
  const handleJoin = onJoinMinistry || onJoinGroup || (() => {});

  const isAdmin = userRole === 'admin' || currentActive?.role === 'admin';

  // Real announcements state
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [loadingAnnouncements, setLoadingAnnouncements] = useState(false);
  const [announcementsError, setAnnouncementsError] = useState<string | null>(null);

  // Modal states for Admin CRUD
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [editingAnnouncement, setEditingAnnouncement] = useState<Announcement | null>(null);
  const [deletingAnnouncement, setDeletingAnnouncement] = useState<Announcement | null>(null);
  const [formSubmitting, setFormSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const formModalRef = useRef<HTMLDivElement>(null);
  const deleteModalRef = useRef<HTMLDivElement>(null);

  useRepertoireDialog(formModalRef, isCreateModalOpen, () => {
    if (!formSubmitting) {
      setIsCreateModalOpen(false);
      setEditingAnnouncement(null);
      setFormError(null);
    }
  });

  useRepertoireDialog(deleteModalRef, Boolean(deletingAnnouncement), () => {
    if (!formSubmitting) {
      setDeletingAnnouncement(null);
    }
  });

  // Form fields
  const [formTitle, setFormTitle] = useState('');
  const [formContent, setFormContent] = useState('');
  const [formAuthor, setFormAuthor] = useState('');
  const [formImportant, setFormImportant] = useState(false);

  const activeGroupIdRef = React.useRef<string>(currentActive?.id || '');
  activeGroupIdRef.current = currentActive?.id || '';
  const announcementsReqRef = React.useRef<number>(0);

  // Load real announcements with tenant-switch safety
  const loadAnnouncements = React.useCallback(async () => {
    const requestedGroupId = currentActive?.id;
    const reqId = ++announcementsReqRef.current;
    if (!requestedGroupId) {
      setAnnouncements([]);
      setLoadingAnnouncements(false);
      return;
    }

    setLoadingAnnouncements(true);
    setAnnouncementsError(null);

    try {
      if (announcementsReqRef.current !== reqId || activeGroupIdRef.current !== requestedGroupId) return;
      if (typeof api.getAnnouncements !== 'function') return;
      const data = await api.getAnnouncements(requestedGroupId);
      if (announcementsReqRef.current !== reqId || activeGroupIdRef.current !== requestedGroupId) return;
      setAnnouncements(data);
    } catch (err: any) {
      if (announcementsReqRef.current !== reqId || activeGroupIdRef.current !== requestedGroupId) return;
      setAnnouncementsError(err?.message || 'Não foi possível carregar os avisos da equipe.');
    } finally {
      if (announcementsReqRef.current === reqId && activeGroupIdRef.current === requestedGroupId) {
        setLoadingAnnouncements(false);
      }
    }
  }, [currentActive?.id]);

  React.useEffect(() => {
    let active = true;
    const requestedGroupId = currentActive?.id;
    const reqId = ++announcementsReqRef.current;
    setAnnouncements([]);
    setAnnouncementsError(null);
    if (!requestedGroupId) {
      setLoadingAnnouncements(false);
      return;
    }

    setLoadingAnnouncements(true);

    if (typeof api.getAnnouncements !== 'function') {
      if (active && announcementsReqRef.current === reqId) setLoadingAnnouncements(false);
      return;
    }
    api.getAnnouncements(requestedGroupId)
      .then((data) => {
        if (active && announcementsReqRef.current === reqId && activeGroupIdRef.current === requestedGroupId) {
          setAnnouncements(data);
          setLoadingAnnouncements(false);
        }
      })
      .catch((err) => {
        if (active && announcementsReqRef.current === reqId && activeGroupIdRef.current === requestedGroupId) {
          setAnnouncementsError(err?.message || 'Não foi possível carregar os avisos da equipe.');
          setLoadingAnnouncements(false);
        }
      });

    return () => {
      active = false;
      announcementsReqRef.current += 1;
    };
  }, [currentActive?.id]);

  // Modal action handlers
  const handleOpenCreateModal = () => {
    setFormTitle('');
    setFormContent('');
    setFormAuthor(currentUser.name || '');
    setFormImportant(false);
    setFormError(null);
    setEditingAnnouncement(null);
    setIsCreateModalOpen(true);
  };

  const handleOpenEditModal = (ann: Announcement) => {
    setFormTitle(ann.title);
    setFormContent(ann.content);
    setFormAuthor(ann.author);
    setFormImportant(ann.important);
    setFormError(null);
    setEditingAnnouncement(ann);
    setIsCreateModalOpen(true);
  };

  const handleCloseModal = () => {
    if (formSubmitting) return;
    setIsCreateModalOpen(false);
    setEditingAnnouncement(null);
    setFormError(null);
  };

  const handleSaveAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentActive?.id) return;
    if (!formTitle.trim()) {
      setFormError('O título do aviso é obrigatório.');
      return;
    }
    if (!formContent.trim()) {
      setFormError('O conteúdo do aviso é obrigatório.');
      return;
    }

    setFormSubmitting(true);
    setFormError(null);

    try {
      if (editingAnnouncement) {
        const updated = await api.updateAnnouncement(currentActive.id, editingAnnouncement.id, {
          title: formTitle.trim(),
          content: formContent.trim(),
          author: formAuthor.trim() || undefined,
          important: formImportant,
        });
        setAnnouncements((prev) =>
          prev.map((item) => (item.id === updated.id ? updated : item))
        );
      } else {
        const created = await api.createAnnouncement(currentActive.id, {
          title: formTitle.trim(),
          content: formContent.trim(),
          author: formAuthor.trim() || undefined,
          important: formImportant,
        });
        setAnnouncements((prev) => [created, ...prev]);
      }
      setIsCreateModalOpen(false);
      setEditingAnnouncement(null);
    } catch (err: any) {
      setFormError(err?.message || 'Erro ao salvar o aviso.');
    } finally {
      setFormSubmitting(false);
    }
  };

  const handleDeleteAnnouncement = async () => {
    if (!currentActive?.id || !deletingAnnouncement) return;
    setFormSubmitting(true);
    try {
      await api.deleteAnnouncement(currentActive.id, deletingAnnouncement.id);
      setAnnouncements((prev) => prev.filter((item) => item.id !== deletingAnnouncement.id));
      setDeletingAnnouncement(null);
    } catch (err: any) {
      setAnnouncementsError(err?.message || 'Erro ao excluir o aviso.');
    } finally {
      setFormSubmitting(false);
    }
  };

  // Keyboard accessibility: close modals with Escape
  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isCreateModalOpen && !formSubmitting) {
          handleCloseModal();
        } else if (deletingAnnouncement && !formSubmitting) {
          setDeletingAnnouncement(null);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isCreateModalOpen, deletingAnnouncement, formSubmitting]);

  // Real birthdays state
  interface BirthdayItem {
    id: string;
    name: string;
    avatarVersion?: string;
    dateDisplay: string;
    daysUntil: number;
    isToday: boolean;
  }
  const [birthdays, setBirthdays] = useState<BirthdayItem[]>([]);
  const [loadingBirthdays, setLoadingBirthdays] = useState(false);

  // Load real members to compute upcoming birthdays
  React.useEffect(() => {
    const requestedGroupId = currentActive?.id;
    setBirthdays([]);
    if (!requestedGroupId) {
      setLoadingBirthdays(false);
      return;
    }
    let active = true;
    if (typeof api.getMinistryMembers !== 'function') {
      setLoadingBirthdays(false);
      return;
    }
    setLoadingBirthdays(true);
    api.getMinistryMembers(requestedGroupId)
      .then((members) => {
        if (!active || activeGroupIdRef.current !== requestedGroupId) return;
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const currentYear = today.getFullYear();

        const monthNames = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
        const dayNames = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

        const items: BirthdayItem[] = [];

        (members || []).forEach((m: any) => {
          const rawBirth = m.birthDate || m.birth_date;
          if (!rawBirth) return;

          const cleanStr = String(rawBirth).split('T')[0];
          const parts = cleanStr.split('-');
          if (parts.length !== 3) return;

          const month = Number(parts[1]);
          const day = Number(parts[2]);
          if (!month || !day || month < 1 || month > 12 || day < 1 || day > 31) return;

          let bdayDate = new Date(currentYear, month - 1, day);
          bdayDate.setHours(23, 59, 59, 999);

          if (bdayDate.getTime() < today.getTime()) {
            bdayDate = new Date(currentYear + 1, month - 1, day);
            bdayDate.setHours(23, 59, 59, 999);
          }

          const diffTime = bdayDate.getTime() - today.getTime();
          const daysUntil = Math.max(0, Math.ceil(diffTime / (1000 * 60 * 60 * 24)));
          const isToday = (month === (today.getMonth() + 1)) && (day === today.getDate());

          const dayOfWeek = dayNames[bdayDate.getDay()];
          const monthName = monthNames[month - 1];

          let dateDisplay = `${day} de ${monthName} (${dayOfWeek})`;
          if (isToday) {
            dateDisplay = `Hoje! (${day} de ${monthName})`;
          } else if (daysUntil === 1) {
            dateDisplay = `Amanhã (${day} de ${monthName})`;
          }

          items.push({
            id: m.id || m.userId,
            name: m.name || 'Integrante',
            avatarVersion: m.avatarVersion,
            dateDisplay,
            daysUntil,
            isToday,
          });
        });

        // Sort by closest upcoming birthday first
        items.sort((a, b) => a.daysUntil - b.daysUntil);
        setBirthdays(items);
      })
      .catch((err) => {
        if (active && activeGroupIdRef.current === requestedGroupId) {
          console.warn('Erro ao carregar aniversariantes:', err);
        }
      })
      .finally(() => {
        if (active && activeGroupIdRef.current === requestedGroupId) {
          setLoadingBirthdays(false);
        }
      });

    return () => {
      active = false;
    };
  }, [currentActive?.id]);

  const next = selectNextSchedule(schedules, currentUser.id, currentUser.name);
  const nextSchedule = next?.schedule ?? null;
  const participant = next?.participant ?? null;
  const laterSchedules = schedules
    .filter((s) => isUpcomingSchedule(s.date) && s.id !== nextSchedule?.id)
    .sort(compareSchedules)
    .slice(0, 2);
  const directory = useMemberDirectory(currentActive?.id);
  const functions = directory.functions;
  const multitracks = useMultitrackSongs(multitrackEnabled, currentActive?.id, nextSchedule?.songs ?? []);

  const [confirming, setConfirming] = useState(false);
  const [confirmError, setConfirmError] = useState<{ scheduleId: string; message: string } | null>(null);

  const handleConfirmation = async (scheduleId: string, confirmed: boolean) => {
    const requestedGroupId = currentActive?.id;
    if (!requestedGroupId) return;
    setConfirming(true);
    setConfirmError(null);
    try {
      const updated = await api.confirmSchedulePresence(requestedGroupId, scheduleId, confirmed);
      if (updated && activeGroupIdRef.current === requestedGroupId) onUpdateSchedule?.(updated);
    } catch (err: any) {
      if (activeGroupIdRef.current === requestedGroupId) {
        setConfirmError({ scheduleId, message: err?.message || 'Erro ao registrar confirmação.' });
      }
    } finally {
      setConfirming(false);
    }
  };

  const now = new Date();
  const firstName = currentUser.name.trim().split(/\s+/)[0] || currentUser.name;
  const todayLabel = formatLongScheduleDate(
    `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`,
  );
  const confirmedCount = nextSchedule?.participants.filter((p) => p.confirmed === true).length ?? 0;
  const nextFunction = participant ? participantFunction(participant, functions) : '';
  const canConfirm = Boolean(
    participant && (nextSchedule?.requireConfirmation || nextSchedule?.prepEvents?.length) && onUpdateSchedule,
  );
  const toAnswer = nextSchedule ? pendingPrepEvents(nextSchedule, participant) : [];
  const multitrackCount = nextSchedule && multitracks
    ? nextSchedule.songs.filter((song) => multitracks.has(scheduleSongKey(song))).length
    : null;

  return (
    <div className="lv-page">
      <header className="lv-head">
        <div className="lv-head__titles">
          <span className="lv-eyebrow lv-only-mobile">{currentActive?.name}</span>
          <span className="lv-eyebrow lv-only-desktop">{todayLabel}</span>
          <h1 className="lv-title">{greetingFor(now)}, {firstName}</h1>
        </div>
        <div className="lv-head__account">{headerActions}</div>
        <div className="lv-head__actions">
          {isAdmin && (
            <button type="button" className="lv-btn" onClick={handleOpenCreateModal} aria-label="Criar novo aviso">
              Novo aviso
            </button>
          )}
          {userRole === 'admin' && onCreateSchedule && (
            <button type="button" className="lv-btn lv-btn--accent" onClick={onCreateSchedule}>
              Nova escala
            </button>
          )}
        </div>
      </header>

      <div className="lv-home">
        <div className="lv-home__main">
          {nextSchedule ? (
            <section className="lv-hero" aria-label="Próxima escala">
              <div className="lv-hero__top">
                <span className="lv-hero__label">{participant ? 'Sua próxima escala' : 'Próxima escala'}</span>
                <span className="lv-hero__countdown">{daysUntilLabel(nextSchedule.date)}</span>
              </div>
              <button
                type="button"
                className="lv-hero__open"
                onClick={() => onSelectSchedule(nextSchedule)}
                aria-label={`Abrir escala ${nextSchedule.title}, ${formatScheduleDateTimePtBR(nextSchedule.date, nextSchedule.time)}`}
              >
                <span className="lv-hero__title">{nextSchedule.title}</span>
                <span className="lv-hero__meta">
                  {[formatLongScheduleDate(nextSchedule.date, nextSchedule.time), nextFunction].filter(Boolean).join(' · ')}
                </span>
              </button>
              <ul className="lv-stats">
                <li>
                  <strong>{nextSchedule.songs.length}</strong>
                  <span>{nextSchedule.songs.length === 1 ? 'música' : 'músicas'}</span>
                </li>
                {multitrackCount !== null && (
                  <li><strong>{multitrackCount}</strong><span>com multitrack</span></li>
                )}
                {nextSchedule.requireConfirmation ? (
                  <li>
                    <strong>{confirmedCount} de {nextSchedule.participants.length}</strong>
                    <span>membros confirmados</span>
                  </li>
                ) : (
                  <li>
                    <strong>{nextSchedule.participants.length}</strong>
                    <span>{nextSchedule.participants.length === 1 ? 'participante' : 'participantes'}</span>
                  </li>
                )}
              </ul>
              {confirmError?.scheduleId === nextSchedule.id && (
                <div className="lv-alert" role="alert">{confirmError.message}</div>
              )}
              {canConfirm && participant && (
                <div className="lv-hero__actions">
                  <button
                    type="button"
                    className="lv-btn lv-btn--accent"
                    disabled={confirming}
                    aria-pressed={participant.confirmed === true}
                    onClick={() => handleConfirmation(nextSchedule.id, true)}
                  >
                    {participant.confirmed === true ? 'Presença confirmada' : 'Confirmar presença'}
                  </button>
                  <button
                    type="button"
                    className="lv-btn lv-btn--on-brand"
                    disabled={confirming}
                    aria-pressed={participant.confirmed === false}
                    onClick={() => handleConfirmation(nextSchedule.id, false)}
                  >
                    Não poderei
                  </button>
                </div>
              )}
              {toAnswer.length > 0 && currentActive && onUpdateSchedule && (
                <>
                  <p className="lv-hero__meta">Agora confirme a preparação:</p>
                  <PrepEventList
                    schedule={nextSchedule}
                    groupId={currentActive.id}
                    participant={participant}
                    events={toAnswer}
                    onUpdated={onUpdateSchedule}
                  />
                </>
              )}
            </section>
          ) : (
            <section className="lv-card lv-empty">
              <p className="lv-muted">
                {schedules.length > 0 ? 'Nenhuma próxima escala agendada.' : 'Nenhuma escala criada ainda.'}
              </p>
              {userRole === 'admin' ? (
                <button type="button" className="lv-btn lv-btn--accent" onClick={onNavigateToSchedules}>Criar Primeira Escala</button>
              ) : (
                <button type="button" className="lv-btn" onClick={onNavigateToSchedules}>Ver Escalas</button>
              )}
            </section>
          )}

          {nextSchedule && nextSchedule.songs.length > 0 && (
            <section className="lv-section">
              <div className="lv-section__head">
                <h2 className="lv-section__title">Repertório do culto</h2>
              </div>
              <ul className="lv-list">
                {nextSchedule.songs.map((song, index) => (
                  <li key={`${song.id}-${index}`}>
                    <button
                      type="button"
                      className="lv-row"
                      disabled={!onSelectSong || !song.id?.trim()}
                      aria-label={`Abrir música ${song.title}`}
                      onClick={() => onSelectSong?.(song, {
                        versionId: scheduleSongVersionId(song),
                        scheduleId: nextSchedule.id,
                        ...(nextSchedule.songs.length > 1 ? { slotIndex: index } : {}),
                      })}
                    >
                      <span className="lv-row__number">{index + 1}</span>
                      <span className="lv-row__text">
                        <span className="lv-row__title">{song.title}</span>
                        <span className="lv-row__meta">{song.artistName || song.artist}</span>
                      </span>
                      {multitracks?.has(scheduleSongKey(song)) && <span className="lv-tag">Multitrack</span>}
                      {(song.originalKey || (song as any).key) && (
                        <span className="lv-chip">{song.originalKey || (song as any).key}</span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        <div className="lv-home__side">
          <section className="lv-section">
            <div className="lv-section__head">
              <h2 className="lv-section__title">Aviso da liderança</h2>
              {announcements.length > 2 && (
                <button type="button" className="lv-link" onClick={() => setShowAllAnnouncements(!showAllAnnouncements)}>
                  {showAllAnnouncements ? 'Ocultar' : 'Ver todos'}
                </button>
              )}
            </div>
            {loadingAnnouncements ? (
              <div className="lv-card lv-empty" role="status">
                <Loader2 size={20} className="animate-spin" aria-hidden="true" />
                <p className="lv-muted">Carregando avisos...</p>
              </div>
            ) : announcementsError ? (
              <div className="lv-card lv-empty">
                <p className="lv-muted">{announcementsError}</p>
                <button type="button" className="lv-btn" onClick={loadAnnouncements}>
                  <RefreshCw size={16} strokeWidth={1.8} aria-hidden="true" /> Tentar novamente
                </button>
              </div>
            ) : announcements.length > 0 ? (
              (showAllAnnouncements ? announcements : announcements.slice(0, 2)).map((ann) => (
                <article key={ann.id} className="lv-card">
                  <div className="lv-notice__head">
                    <span className="lv-notice__title">{ann.title}</span>
                    {ann.important && <span className="lv-pill lv-pill--pending">Importante</span>}
                    {isAdmin && (
                      <>
                        <button type="button" className="lv-btn lv-btn--icon lv-btn--ghost" onClick={() => handleOpenEditModal(ann)} title="Editar aviso" aria-label={`Editar aviso ${ann.title}`}>
                          <Pencil size={16} strokeWidth={1.8} />
                        </button>
                        <button type="button" className="lv-btn lv-btn--icon lv-btn--ghost" onClick={() => setDeletingAnnouncement(ann)} title="Excluir aviso" aria-label={`Excluir aviso ${ann.title}`}>
                          <Trash2 size={16} strokeWidth={1.8} />
                        </button>
                      </>
                    )}
                  </div>
                  <p className="lv-notice__body">{ann.content}</p>
                  <div className="lv-notice__meta">
                    <span>{ann.author}</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatAnnouncementDate(ann.createdAt)}</span>
                  </div>
                </article>
              ))
            ) : (
              <div className="lv-card lv-empty">
                <p className="lv-muted">Nenhum aviso no momento.</p>
                <p className="lv-muted">
                  {isAdmin
                    ? 'Compartilhe recados, lembretes de ensaio e orientações com a equipe.'
                    : 'Fique atento para novidades e recados da equipe.'}
                </p>
                {isAdmin && (
                  <button type="button" className="lv-btn lv-btn--accent" onClick={handleOpenCreateModal}>
                    Criar Primeiro Aviso
                  </button>
                )}
              </div>
            )}
          </section>

          {nextSchedule && nextSchedule.participants.length > 0 && (
            <section className="lv-section lv-only-desktop">
              <h2 className="lv-section__title">Equipe desta escala</h2>
              <ul className="lv-list">
                {nextSchedule.participants.map((member) => (
                  <li key={member.id} className="lv-row">
                    <Avatar {...participantPhoto(member, directory)} name={member.name} className="lv-avatar" />
                    <span className="lv-row__text">
                      <span className="lv-row__title">{member.name}</span>
                      <span className="lv-row__meta">{participantFunction(member, functions)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>

      <div className="lv-grid">
        <section className="lv-section">
          <div className="lv-section__head">
            <h2 className="lv-section__title">Depois desta</h2>
            <button type="button" className="lv-link" onClick={onNavigateToSchedules}>Ver todas as escalas</button>
          </div>
          {laterSchedules.length > 0 ? (
            <ul className="lv-list">
              {laterSchedules.map((schedule) => (
                <li key={schedule.id}>
                  <button
                    type="button"
                    className="lv-row"
                    onClick={() => onSelectSchedule(schedule)}
                    aria-label={`Abrir escala ${schedule.title}, ${formatScheduleDateTimePtBR(schedule.date, schedule.time)}`}
                  >
                    <span className="lv-row__text">
                      <span className="lv-row__title">{schedule.title}</span>
                      <span className="lv-row__meta">{formatLongScheduleDate(schedule.date, schedule.time)}</span>
                    </span>
                    {!schedule.isVisible && <span className="lv-chip">Privado</span>}
                    <ChevronRight size={18} strokeWidth={1.8} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <div className="lv-card lv-empty"><p className="lv-muted">Sem outras escalas agendadas.</p></div>
          )}
        </section>

        <section className="lv-section">
          <div className="lv-section__head">
            <h2 className="lv-section__title">Ministérios</h2>
            <button type="button" className="lv-link" onClick={handleCreate}>Adicionar</button>
          </div>
          {ministryList.length > 0 ? (
            <ul className="lv-list">
              {ministryList.map((ministry) => (
                <li key={ministry.id}>
                  <button type="button" className="lv-row" onClick={() => handleSelect(ministry)}>
                    <span className="lv-avatar" aria-hidden="true">{ministry.name.charAt(0).toUpperCase()}</span>
                    <span className="lv-row__text">
                      <span className="lv-row__title">{ministry.name}</span>
                      <span className="lv-row__meta">{ministry.role === 'admin' ? 'Administrador' : 'Integrante'}</span>
                    </span>
                    {currentActive?.id === ministry.id && <span className="lv-pill lv-pill--confirmed">Ativo</span>}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <div className="lv-card lv-empty">
              <p className="lv-muted">Você ainda não pertence a nenhum ministério.</p>
              <button type="button" className="lv-btn lv-btn--accent" onClick={handleCreate}>Criar Ministério</button>
              <button type="button" className="lv-btn" onClick={handleJoin}>Entrar com Código</button>
            </div>
          )}
        </section>

        <section className="lv-section">
          <div className="lv-section__head">
            <h2 className="lv-section__title">Aniversariantes</h2>
            <button type="button" className="lv-link" onClick={() => setShowAllBirthdays(!showAllBirthdays)}>
              {showAllBirthdays ? 'Ocultar' : 'Ver todos'}
            </button>
          </div>
          {loadingBirthdays ? (
            <div className="lv-card lv-empty"><p className="lv-muted">Carregando aniversariantes...</p></div>
          ) : birthdays.length > 0 ? (
            <ul className="lv-list">
              {(showAllBirthdays ? birthdays : birthdays.slice(0, 3)).map((bday) => (
                <li key={bday.id} className="lv-row">
                  <Avatar name={bday.name} memberId={bday.id} version={bday.avatarVersion} className="lv-avatar" />
                  <span className="lv-row__text">
                    <span className="lv-row__title">{bday.name}</span>
                    <span className="lv-row__meta">{bday.dateDisplay}</span>
                  </span>
                  {bday.isToday && <span className="lv-pill lv-pill--pending">Hoje</span>}
                </li>
              ))}
            </ul>
          ) : (
            <div className="lv-card lv-empty">
              <p className="lv-muted">Nenhum aniversariante encontrado.</p>
              <p className="lv-muted">Cadastre as datas de nascimento na aba Membros.</p>
            </div>
          )}
        </section>
      </div>

      <div className="lv-section__head">
        <button type="button" className="lv-link" onClick={onNavigateToRepertoire}>Acessar repertório</button>
        {onNavigateToVocal && (
          <button type="button" className="lv-link" onClick={onNavigateToVocal}>Exercícios vocais</button>
        )}
      </div>

      {/* Modal de Criação / Edição de Aviso */}
      {isCreateModalOpen && (
        <div
          className="modal-overlay fixed inset-0 z-50 flex items-center justify-center p-4 bg-[var(--bg-overlay)] backdrop-blur-sm"
          onClick={handleCloseModal}
        >
          <div
            ref={formModalRef}
            className="modal-content rounded-2xl shadow-2xl relative w-full max-w-md p-5 sm:p-6"
            role="dialog"
            aria-modal="true"
            aria-labelledby="dashboard-announcement-modal-title"
            onClick={(e) => e.stopPropagation()}
            style={{
              background: 'var(--surface-color)',
              border: '1px solid var(--border-color)',
            }}
          >
            <div className="modal-header flex items-center justify-between pb-3 mb-4 border-b border-[var(--divider-color)]">
              <div className="flex items-center gap-2">
                <Megaphone size={20} className="text-[var(--status-warning-text)]" />
                <h3 id="dashboard-announcement-modal-title" className="text-base sm:text-lg font-bold text-[var(--text-primary)]">
                  {editingAnnouncement ? 'Editar Aviso' : 'Novo Aviso'}
                </h3>
              </div>
              <button
                type="button"
                className="action-icon-btn rounded-lg p-2 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                style={{ width: '44px', height: '44px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                onClick={handleCloseModal}
                disabled={formSubmitting}
                aria-label="Fechar modal"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveAnnouncement} className="flex flex-col gap-4">
              {formError && (
                <div className="p-3 rounded-xl bg-[var(--status-danger-bg)] border border-[var(--status-danger-border)] text-[var(--status-danger-text)] text-xs flex items-center gap-2">
                  <AlertCircle size={16} className="shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              <div>
                <label className="block text-xs uppercase tracking-wider font-semibold mb-1.5 text-[var(--text-secondary)]">
                  Título do Aviso *
                </label>
                <input
                  type="text"
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  placeholder="Ex: Ensaio Geral de Quinta-feira"
                  maxLength={150}
                  className="input-field w-full px-3.5 py-2.5 rounded-xl text-sm border border-[var(--border-color)] bg-[var(--surface-variant)] text-[var(--text-primary)]"
                  style={{ minHeight: '44px' }}
                  required
                  autoFocus
                />
              </div>

              <div>
                <label className="block text-xs uppercase tracking-wider font-semibold mb-1.5 text-[var(--text-secondary)]">
                  Conteúdo / Mensagem *
                </label>
                <textarea
                  value={formContent}
                  onChange={(e) => setFormContent(e.target.value)}
                  placeholder="Escreva o recado para a equipe..."
                  rows={4}
                  maxLength={5000}
                  className="input-field w-full px-3.5 py-2.5 rounded-xl text-sm border border-[var(--border-color)] bg-[var(--surface-variant)] text-[var(--text-primary)] resize-y"
                  style={{ minHeight: '88px' }}
                  required
                />
              </div>

              <div>
                <label className="block text-xs uppercase tracking-wider font-semibold mb-1.5 text-[var(--text-secondary)]">
                  Autor / Assinatura (Opcional)
                </label>
                <input
                  type="text"
                  value={formAuthor}
                  onChange={(e) => setFormAuthor(e.target.value)}
                  placeholder="Ex: Liderança de Louvor"
                  maxLength={100}
                  className="input-field w-full px-3.5 py-2.5 rounded-xl text-sm border border-[var(--border-color)] bg-[var(--surface-variant)] text-[var(--text-primary)]"
                  style={{ minHeight: '44px' }}
                />
              </div>

              <div className="flex items-center gap-2.5 pt-1">
                <input
                  type="checkbox"
                  id="important-checkbox"
                  checked={formImportant}
                  onChange={(e) => setFormImportant(e.target.checked)}
                  className="w-4 h-4 rounded accent-[var(--action-primary-bg)] cursor-pointer"
                />
                <label htmlFor="important-checkbox" className="text-xs sm:text-sm font-medium text-[var(--text-primary)] cursor-pointer select-none">
                  Marcar como aviso importante
                </label>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-[var(--divider-color)] mt-2">
                <button
                  type="button"
                  className="btn btn-secondary min-h-[44px] px-4 py-2 text-xs sm:text-sm font-semibold rounded-xl"
                  onClick={handleCloseModal}
                  disabled={formSubmitting}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="btn btn-primary min-h-[44px] px-5 py-2 text-xs sm:text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-2"
                  disabled={formSubmitting || !formTitle.trim() || !formContent.trim()}
                >
                  {formSubmitting ? (
                    <>
                      <Loader2 size={16} className="animate-spin" />
                      <span>Salvando...</span>
                    </>
                  ) : (
                    <>
                      <Check size={16} />
                      <span>{editingAnnouncement ? 'Salvar Alterações' : 'Publicar Aviso'}</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal de Confirmação de Exclusão */}
      {deletingAnnouncement && (
        <div
          className="modal-overlay fixed inset-0 z-50 flex items-center justify-center p-4 bg-[var(--bg-overlay)] backdrop-blur-sm"
          onClick={() => !formSubmitting && setDeletingAnnouncement(null)}
        >
          <div
            ref={deleteModalRef}
            className="modal-content rounded-2xl shadow-2xl relative w-full max-w-sm p-5 sm:p-6"
            role="dialog"
            aria-modal="true"
            aria-labelledby="dashboard-delete-announcement-title"
            onClick={(e) => e.stopPropagation()}
            style={{
              background: 'var(--surface-color)',
              border: '1px solid var(--border-color)',
            }}
          >
            <div className="flex flex-col items-center text-center gap-3">
              <div className="w-12 h-12 rounded-full bg-[var(--status-danger-bg)] text-[var(--status-danger-text)] flex items-center justify-center shrink-0">
                <Trash2 size={24} />
              </div>
              <h3 id="dashboard-delete-announcement-title" className="text-base sm:text-lg font-bold text-[var(--text-primary)]">
                Excluir Aviso
              </h3>
              <p className="text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed">
                Tem certeza que deseja excluir o aviso <strong>"{deletingAnnouncement.title}"</strong>? Esta ação não pode ser desfeita.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-5 mt-2 border-t border-[var(--divider-color)]">
              <button
                type="button"
                className="btn btn-secondary min-h-[44px] px-4 py-2 text-xs sm:text-sm font-semibold rounded-xl"
                onClick={() => setDeletingAnnouncement(null)}
                disabled={formSubmitting}
              >
                Cancelar
              </button>
              <button
                type="button"
                className="btn min-h-[44px] px-4 py-2 text-xs sm:text-sm font-semibold rounded-xl bg-[var(--status-danger-text)] text-[var(--text-on-accent)] inline-flex items-center justify-center gap-2"
                onClick={handleDeleteAnnouncement}
                disabled={formSubmitting}
              >
                {formSubmitting ? (
                  <>
                    <Loader2 size={16} className="animate-spin" />
                    <span>Excluindo...</span>
                  </>
                ) : (
                  <span>Excluir</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
