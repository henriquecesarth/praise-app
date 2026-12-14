import React, { useState } from 'react';
import { AlertCircle, ChevronLeft, ChevronRight, MessageSquare, Pencil, Send, Trash2, X } from 'lucide-react';
import { ScheduleItem } from './CreateScheduleModal';
import { GroupRole, Song } from '../types';
import { formatTimestampPtBR } from '../utils/locale';
import { isScheduleSongSlot, resolveScheduleTimelineSong } from '../utils/scheduleSongResolver';
import { api } from '../api';
import { useRepertoireDialog } from './useRepertoireDialog';
import { Avatar, participantPhoto } from '../profile/Avatar';
import { PrepEventsSection } from './PrepEvents';
import { scheduleSongKey, scheduleSongVersionId, useMemberDirectory, useMultitrackSongs } from './scheduleHooks';
import {
  findUserParticipant,
  formatLongScheduleDate,
  isUpcomingSchedule,
  participantFunction,
  presenceStatus,
} from '../utils/scheduleSummary';
import '../styles/home-schedules.css';

interface ScheduleDetailViewProps {
  schedule: ScheduleItem;
  groupId?: string;
  userRole: GroupRole;
  currentUserId?: string;
  currentUserName?: string;
  onBack: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
  onUpdateSchedule?: (updatedSchedule: ScheduleItem) => void;
  onSelectSong?: (song: Song, context?: { versionId?: string; scheduleId?: string; slotIndex?: number }) => void;
  multitrackEnabled?: boolean;
}

const formatChatTime = (isoStr: string) => {
  return formatTimestampPtBR(isoStr);
};

export const ScheduleDetailView: React.FC<ScheduleDetailViewProps> = ({
  schedule,
  groupId,
  userRole,
  currentUserId,
  currentUserName,
  onBack,
  onEdit,
  onDelete,
  onUpdateSchedule,
  onSelectSong,
  multitrackEnabled = false,
}) => {
  const upcoming = isUpcomingSchedule(schedule.date);
  const [updating, setUpdating] = useState(false);
  const [changingFor, setChangingFor] = useState<string | null>(null);

  const effectiveGroupId = groupId || (schedule as any).groupId || (schedule as any).ministryId || (schedule as any).ministry_id;

  // Comments / Chat State
  const [comments, setComments] = useState<Array<{ id: string; userId: string; userName: string; content: string; createdAt: string }>>([]);
  const [loadingComments, setLoadingComments] = useState(false);
  const [showChatModal, setShowChatModal] = useState(false);
  const [newCommentText, setNewCommentText] = useState('');
  const [sendingComment, setSendingComment] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const chatModalRef = React.useRef<HTMLDivElement>(null);

  useRepertoireDialog(chatModalRef, showChatModal, () => {
    if (!sendingComment) {
      setShowChatModal(false);
      setChatError(null);
    }
  });

  // Comments belong to whoever is on the schedule, plus admins. The API enforces it.
  const canComment = userRole === 'admin' || findUserParticipant(schedule, currentUserId, currentUserName) !== null;

  const contextKey = `${effectiveGroupId || ''}::${schedule.id || ''}`;
  const contextKeyRef = React.useRef(contextKey);
  contextKeyRef.current = contextKey;
  const commentsReqRef = React.useRef(0);

  const loadComments = React.useCallback(() => {
    if (!effectiveGroupId || !schedule.id || !canComment) {
      setComments([]);
      setLoadingComments(false);
      return;
    }
    const reqId = ++commentsReqRef.current;
    const reqContextKey = `${effectiveGroupId}::${schedule.id}`;
    setLoadingComments(true);
    api.getScheduleComments(effectiveGroupId, schedule.id)
      .then((data) => {
        if (commentsReqRef.current !== reqId || contextKeyRef.current !== reqContextKey) return;
        setComments(
          (data || []).map((c: any) => ({
            id: c.id,
            userId: c.user_id || c.userId,
            userName: c.user_name || c.userName || 'Integrante',
            content: c.content,
            createdAt: c.created_at || c.createdAt,
          }))
        );
      })
      .catch((err) => {
        if (commentsReqRef.current !== reqId || contextKeyRef.current !== reqContextKey) return;
        console.warn('Erro ao carregar comentários:', err);
      })
      .finally(() => {
        if (commentsReqRef.current === reqId && contextKeyRef.current === reqContextKey) {
          setLoadingComments(false);
        }
      });
  }, [effectiveGroupId, schedule.id, canComment]);

  React.useEffect(() => {
    setComments([]);
    setActionError(null);
    setChatError(null);
    loadComments();
    return () => {
      commentsReqRef.current += 1;
    };
  }, [loadComments]);

  const handleSendComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCommentText.trim() || sendingComment || !effectiveGroupId || !schedule.id) return;

    setSendingComment(true);
    setChatError(null);
    try {
      await api.createScheduleComment(effectiveGroupId, schedule.id, newCommentText.trim());
      setNewCommentText('');
      loadComments();
    } catch (err: any) {
      setChatError(err?.message || 'Erro ao enviar comentário.');
    } finally {
      setSendingComment(false);
    }
  };

  const directory = useMemberDirectory(effectiveGroupId);
  const memberFunctionsMap = directory.functions;
  const multitracks = useMultitrackSongs(multitrackEnabled, effectiveGroupId, schedule.songs);

  const userParticipant = findUserParticipant(schedule, currentUserId, currentUserName);

  const handleConfirmationChange = async (confirmed: boolean) => {
    if (!effectiveGroupId || !schedule.id) return;
    setUpdating(true);
    setActionError(null);
    try {
      const updatedScheduleFromApi = await api.confirmSchedulePresence(effectiveGroupId, schedule.id, confirmed);
      setChangingFor(null);
      if (onUpdateSchedule && updatedScheduleFromApi) {
        onUpdateSchedule(updatedScheduleFromApi);
      }
    } catch (err: any) {
      console.error('Erro ao atualizar confirmação:', err);
      setActionError(err?.message || 'Erro ao registrar confirmação.');
    } finally {
      setUpdating(false);
    }
  };

  // Preparation events depend on the schedule confirmation, so having them also asks for it.
  const asksConfirmation = Boolean(schedule.requireConfirmation || schedule.prepEvents?.length);
  const showPresence = Boolean(upcoming && asksConfirmation && userParticipant);
  const status = userParticipant ? presenceStatus(userParticipant) : 'pending';
  const userFunction = userParticipant ? participantFunction(userParticipant, memberFunctionsMap) : '';
  const showChoices = status === 'pending' || changingFor === schedule.id;
  const confirmedCount = schedule.participants.filter((p) => p.confirmed === true).length;

  return (
    <div className="lv-page lv-page--narrow">
      <header className="lv-bar no-print">
        <button type="button" className="lv-btn lv-btn--icon" onClick={onBack} title="Voltar às Escalas" aria-label="Voltar">
          <ChevronLeft size={22} strokeWidth={1.8} />
        </button>
        <div className="lv-bar__actions">
          {canComment && (
            <button
              type="button"
              className="lv-btn"
              onClick={() => setShowChatModal(true)}
              aria-label={`Abrir chat da escala, ${comments.length} comentário(s)`}
            >
              <MessageSquare size={18} strokeWidth={1.8} aria-hidden="true" />
              <span className="lv-only-desktop">Chat da escala</span>
              <span className="lv-only-mobile">Chat</span>
              <span>({comments.length})</span>
            </button>
          )}
          {userRole === 'admin' && onEdit && (
            <button type="button" className="lv-btn lv-btn--icon" onClick={onEdit} title="Editar escala" aria-label="Editar escala">
              <Pencil size={18} strokeWidth={1.8} />
            </button>
          )}
          {userRole === 'admin' && onDelete && (
            <button type="button" className="lv-btn lv-btn--icon lv-btn--danger" onClick={onDelete} title="Excluir Escala" aria-label="Excluir escala">
              <Trash2 size={18} strokeWidth={1.8} />
            </button>
          )}
        </div>
      </header>

      <div className="lv-section">
        <p className="lv-when">{formatLongScheduleDate(schedule.date, schedule.time)}</p>
        <h1 className="lv-detail-title">{schedule.title}</h1>
        {!schedule.isVisible && <div><span className="lv-chip">Privado</span></div>}
        {schedule.notes && <p className="lv-note">{schedule.notes}</p>}
      </div>

      {showPresence && (
        <section className={`lv-presence lv-presence--${status}`} aria-label="Sua presença">
          <div className="lv-presence__line">
            <p className="lv-presence__text">
              {[
                status === 'confirmed' ? 'Você confirmou presença'
                  : status === 'declined' ? 'Você informou que não poderá ir'
                    : 'Confirme sua presença',
                userFunction,
              ].filter(Boolean).join(' · ')}
            </p>
            {status !== 'pending' && (
              <button
                type="button"
                className="lv-link"
                aria-expanded={showChoices}
                onClick={() => setChangingFor(showChoices ? null : schedule.id)}
              >
                Alterar
              </button>
            )}
          </div>
          {actionError && (
            <div role="alert" className="lv-alert">
              <span>{actionError}</span>
              <button type="button" className="lv-btn lv-btn--icon" onClick={() => setActionError(null)} aria-label="Fechar erro">
                <X size={16} strokeWidth={1.8} />
              </button>
            </div>
          )}
          {showChoices && (
            <div className="lv-presence__actions">
              <button
                type="button"
                className="lv-btn lv-btn--accent"
                disabled={updating}
                aria-pressed={status === 'confirmed'}
                onClick={() => handleConfirmationChange(true)}
              >
                Confirmar presença
              </button>
              <button
                type="button"
                className="lv-btn"
                disabled={updating}
                aria-pressed={status === 'declined'}
                onClick={() => handleConfirmationChange(false)}
              >
                Não poderei
              </button>
            </div>
          )}
        </section>
      )}

      {effectiveGroupId && (
        <PrepEventsSection
          schedule={schedule}
          groupId={effectiveGroupId}
          participant={userParticipant}
          isAdmin={userRole === 'admin'}
          onUpdated={(updated) => onUpdateSchedule?.(updated)}
        />
      )}

      {schedule.songs.length > 0 && (
        <section className="lv-section">
          <h2 className="lv-section__title">Roteiro de músicas</h2>
          <ul className="lv-list">
            {schedule.songs.map((song, idx) => {
              const displayArtist = song.artistName || (song as any).artist || 'Artista não informado';
              const displayKey = song.originalKey || (song as any).key;
              const displayVersionName = song.versionName || (song as any).version_name;
              const canOpenSong = Boolean(onSelectSong && song.id?.trim());

              return (
                <li key={`${song.id}-${idx}`}>
                  <button
                    type="button"
                    className="lv-row"
                    disabled={!canOpenSong}
                    aria-label={
                      displayVersionName
                        ? `Abrir música ${song.title}, versão ${displayVersionName}`
                        : `Abrir música ${song.title}`
                    }
                    onClick={() =>
                      onSelectSong?.(song, {
                        versionId: scheduleSongVersionId(song),
                        scheduleId: schedule.id,
                        ...(schedule.songs.length > 1 ? { slotIndex: idx } : {}),
                      })
                    }
                  >
                    <span className="lv-row__number">{idx + 1}</span>
                    <span className="lv-row__text">
                      <span className="lv-row__title">{song.title}</span>
                      <span className="lv-row__meta">
                        {[displayArtist, displayVersionName].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                    {multitracks?.has(scheduleSongKey(song)) && <span className="lv-tag">Multitrack</span>}
                    {displayKey && <span className="lv-chip" title={`Tom: ${displayKey}`}>{displayKey}</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {schedule.participants.length > 0 && (
        <section className="lv-section">
          <h2 className="lv-section__title">
            {schedule.requireConfirmation
              ? `Equipe · ${confirmedCount} de ${schedule.participants.length} confirmados`
              : 'Equipe'}
          </h2>
          <ul className="lv-team">
            {schedule.participants.map((member) => {
              const role = participantFunction(member, memberFunctionsMap);
              const memberStatus = schedule.requireConfirmation ? presenceStatus(member) : null;
              const suffix = memberStatus === 'pending' ? '(pendente)' : memberStatus === 'declined' ? '(não vai)' : '';
              return (
                <li key={member.id} className="lv-member">
                  <Avatar {...participantPhoto(member, directory)} name={member.name} className={`lv-avatar ${memberStatus === null || memberStatus === 'confirmed' ? 'lv-avatar--brand' : ''}`} />
                  <span className="lv-member__text">
                    {[[member.name, role].filter(Boolean).join(' · '), suffix].filter(Boolean).join(' ')}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {schedule.timeline.length > 0 && (
        <section className="lv-section">
          <h2 className="lv-section__title">Roteiro do culto</h2>
          <ol className="lv-list">
            {(() => {
              let songSlotIndex = 0;
              return schedule.timeline.map((item, idx) => {
                const slotIdx = isScheduleSongSlot(item) ? songSlotIndex++ : -1;
                const resolvedSong =
                  slotIdx >= 0
                    ? resolveScheduleTimelineSong(item, slotIdx, schedule.songs)
                    : null;
                const canOpenTimelineSong = Boolean(onSelectSong && resolvedSong);
                const resolvedVersionId = resolvedSong ? scheduleSongVersionId(resolvedSong) : undefined;
                const resolvedVersionName =
                  resolvedSong?.versionName || (resolvedSong as any)?.version_name;
                const content = (
                  <>
                    <span className="lv-row__number">{idx + 1}</span>
                    <span className="lv-row__text">
                      <span className="lv-row__title">{(canOpenTimelineSong && resolvedSong?.title) || item.title}</span>
                      <span className="lv-row__meta">
                        <span className="lv-timeline-type">{item.type}</span>
                        {item.time ? ` · ${item.time}` : ''}
                        {canOpenTimelineSong && resolvedVersionName ? ` · ${resolvedVersionName}` : ''}
                      </span>
                    </span>
                  </>
                );

                return (
                  <li key={item.id}>
                    {canOpenTimelineSong && resolvedSong ? (
                      <button
                        type="button"
                        className="lv-row"
                        aria-label={
                          resolvedVersionName
                            ? `Abrir música do roteiro ${resolvedSong.title}, versão ${resolvedVersionName}`
                            : `Abrir música do roteiro ${resolvedSong.title}`
                        }
                        onClick={() =>
                          onSelectSong?.(resolvedSong, {
                            versionId: resolvedVersionId,
                            scheduleId: schedule.id,
                            ...(schedule.songs.length > 1 ? { slotIndex: slotIdx } : {}),
                          })
                        }
                      >
                        {content}
                        <ChevronRight size={18} strokeWidth={1.8} aria-hidden="true" />
                      </button>
                    ) : (
                      <div className="lv-row">{content}</div>
                    )}
                  </li>
                );
              });
            })()}
          </ol>
        </section>
      )}

      {schedule.clothingPieces && schedule.clothingPieces.length > 0 && (
        <section className="lv-section">
          <h2 className="lv-section__title">Vestimentas e paleta de cores</h2>
          <ul className="lv-list">
            {schedule.clothingPieces.map((piece) => (
              <li key={piece.id} className="lv-row">
                <span className="lv-row__text">
                  <span className="lv-row__title">{piece.name}</span>
                  {piece.description && <span className="lv-row__meta">{piece.description}</span>}
                </span>
                <span className="lv-swatches">
                  {piece.colors.map((color) => (
                    <span key={color} className="lv-swatch" style={{ backgroundColor: color }} title={color} />
                  ))}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Schedule Chat Modal (Full-Screen no Mobile < 768px com Safe Areas) */}
      {showChatModal && canComment && (
        <div className="modal-overlay" onClick={() => { if (!sendingComment) { setShowChatModal(false); setChatError(null); } }}>
          <div
            ref={chatModalRef}
            className="modal-content schedule-chat-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="schedule-chat-title"
            style={{ maxWidth: '540px', width: '100%', height: '85vh', display: 'flex', flexDirection: 'column', padding: 0 }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="modal-header-row" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px', borderBottom: '1px solid var(--border-color)', gap: '12px' }}>
              <div>
                <h2 id="schedule-chat-title" style={{ margin: 0, fontSize: '1.1rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--text-primary)' }}>
                  <MessageSquare size={20} style={{ color: 'var(--primary-light)' }} />
                  <span>Chat da Escala</span>
                </h2>
                <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '2px', display: 'block' }}>
                  {`${comments.length} comentário(s) enviado(s)`}
                </span>
              </div>
              <button
                type="button"
                className="action-icon-btn"
                onClick={() => setShowChatModal(false)}
                title="Fechar"
                aria-label="Fechar chat da escala"
                style={{ width: '44px', height: '44px', minWidth: '44px', display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 'var(--shape-control)' }}
              >
                ✕
              </button>
            </div>

            {/* Body Content */}
            <>
                <div className="schedule-chat-messages-container" style={{ flex: 1, overflowY: 'auto', padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  {loadingComments ? (
                    <div style={{ textAlign: 'center', padding: '30px', color: 'var(--text-secondary)', fontSize: '0.85rem' }}>
                      Carregando comentários da equipe...
                    </div>
                  ) : comments.length === 0 ? (
                    <div className="empty-state" style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', textAlign: 'center', padding: '32px 16px' }}>
                      <MessageSquare size={32} strokeWidth={1.8} style={{ marginBottom: '8px', color: 'var(--text-secondary)' }} aria-hidden="true" />
                      <div style={{ fontWeight: 600, color: 'var(--text-primary)', marginBottom: '4px', fontSize: '1rem' }}>Nenhum comentário enviado</div>
                      <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', maxWidth: '300px' }}>Seja o primeiro a enviar uma mensagem sobre esta escala!</div>
                    </div>
                  ) : (
                    comments.map((msg) => {
                      const isMe = msg.userId === currentUserId;
                      return (
                        <div
                          key={msg.id}
                          className={`schedule-chat-bubble-row ${isMe ? 'me' : 'other'}`}
                        >
                          {!isMe && (
                            <Avatar {...participantPhoto({ id: msg.userId }, directory)} name={msg.userName || 'U'} className="dashboard-item-avatar chat-avatar" />
                          )}
                          <div className="schedule-chat-bubble-content">
                            {!isMe && <div className="schedule-chat-sender-name">{msg.userName}</div>}
                            <div className="schedule-chat-bubble-text">{msg.content}</div>
                            <div className="schedule-chat-timestamp">{formatChatTime(msg.createdAt)}</div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Footer Form Input com Touch Targets de 44px e Safe Area Bottom */}
                {chatError && (
                  <div
                    role="alert"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '8px',
                      margin: '0 16px 8px',
                      padding: '8px 12px',
                      borderRadius: 'var(--shape-control)',
                      background: 'var(--status-danger-bg)',
                      border: '1px solid var(--status-danger-border)',
                      color: 'var(--error-color)',
                      fontSize: '0.82rem',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <AlertCircle size={15} aria-hidden="true" />
                      <span>{chatError}</span>
                    </div>
                    <button
                      type="button"
                      className="action-icon-btn"
                      onClick={() => setChatError(null)}
                      aria-label="Fechar erro do chat"
                      style={{ minWidth: '36px', minHeight: '36px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                    >
                      <X size={14} />
                    </button>
                  </div>
                )}
                <form onSubmit={handleSendComment} style={{ display: 'flex', gap: '8px', padding: '12px 16px', borderTop: '1px solid var(--border-color)', background: 'var(--surface-color)' }}>
                  <input
                    type="text"
                    className="input-field"
                    placeholder="Escreva um comentário para a equipe..."
                    value={newCommentText}
                    onChange={(e) => setNewCommentText(e.target.value)}
                    disabled={sendingComment}
                    style={{ flex: 1, minHeight: '44px', borderRadius: '22px', padding: '10px 18px', fontSize: '0.9rem' }}
                  />
                  <button
                    type="submit"
                    className="btn btn-primary"
                    aria-label="Enviar comentário"
                    disabled={sendingComment || !newCommentText.trim()}
                    style={{ minHeight: '44px', minWidth: '44px', borderRadius: '22px', padding: '0 20px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}
                  >
                    <Send size={18} />
                    <span className="hidden sm:inline">Enviar</span>
                  </button>
                </form>
              </>
          </div>
        </div>
      )}
    </div>
  );
};

