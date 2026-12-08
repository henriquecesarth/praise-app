import React, { useState, useEffect, useCallback, useRef } from 'react';
import { api } from '../api';
import { MinistrySubHeader } from './MinistrySubHeader';
import { MemberUnavailability } from '../types';
import {
  Plus, Edit2, Trash2, CalendarOff,
  Check, AlertCircle, RefreshCw, X, Info
} from 'lucide-react';

interface Props {
  ministryId: string;
  onBack: () => void;
  showToast: (msg: string, type?: 'success' | 'error') => void;
}

function formatDateBR(dateStr?: string | null): string {
  if (!dateStr) return '';
  const cleanStr = dateStr.split('T')[0];
  const parts = cleanStr.split('-');
  if (parts.length === 3) {
    const [year, month, day] = parts;
    return `${day.padStart(2, '0')}/${month.padStart(2, '0')}/${year}`;
  }
  return dateStr;
}

function getTodayStr(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function MemberAvailabilityView({ ministryId, onBack, showToast }: Props) {
  const [items, setItems] = useState<MemberUnavailability[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  // Modal State
  const [showModal, setShowModal] = useState(false);
  const [modalMode, setModalMode] = useState<'create' | 'edit'>('create');
  const [editingItem, setEditingItem] = useState<MemberUnavailability | null>(null);

  // Form State
  const [startDate, setStartDate] = useState(getTodayStr());
  const [endDate, setEndDate] = useState(getTodayStr());
  const [allDay, setAllDay] = useState(true);
  const [startTime, setStartTime] = useState('19:00');
  const [endTime, setEndTime] = useState('22:00');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Delete State
  const [deletingItem, setDeletingItem] = useState<MemberUnavailability | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Request-generation token to cancel in-flight pagination requests when switching ministries
  const paginationGenRef = useRef(0);

  // Tenant-switch safety: reset modals, cancel in-flight pagination, and reset loadingMore
  useEffect(() => {
    paginationGenRef.current += 1;
    setLoadingMore(false);
    setShowModal(false);
    setDeletingItem(null);
  }, [ministryId]);

  // Load items with race protection
  const loadItems = useCallback(() => {
    let active = true;
    setLoading(true);
    setError(null);

    api.getMyUnavailabilities(ministryId)
      .then((res) => {
        if (active) {
          setItems(res.data || []);
          setNextCursor(res.nextCursor);
          setLoading(false);
        }
      })
      .catch((err: any) => {
        if (active) {
          setError(err.message || 'Erro ao carregar indisponibilidades.');
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [ministryId]);

  useEffect(() => {
    const cleanup = loadItems();
    return cleanup;
  }, [loadItems]);

  // Load more pagination with tenant-switch safety
  const handleLoadMore = async () => {
    if (!nextCursor || loadingMore) return;
    const currentGen = paginationGenRef.current;
    const requestMinistryId = ministryId;
    setLoadingMore(true);
    try {
      const res = await api.getMyUnavailabilities(requestMinistryId, 50, nextCursor);
      if (paginationGenRef.current !== currentGen) return;
      setItems((prev) => [...prev, ...(res.data || [])]);
      setNextCursor(res.nextCursor);
    } catch (err: any) {
      if (paginationGenRef.current !== currentGen) return;
      showToast(err.message || 'Erro ao carregar mais períodos.', 'error');
    } finally {
      if (paginationGenRef.current === currentGen) {
        setLoadingMore(false);
      }
    }
  };

  // Open Create Modal
  const handleOpenCreate = () => {
    const today = getTodayStr();
    setModalMode('create');
    setEditingItem(null);
    setStartDate(today);
    setEndDate(today);
    setAllDay(true);
    setStartTime('19:00');
    setEndTime('22:00');
    setReason('');
    setFormError(null);
    setShowModal(true);
  };

  // Open Edit Modal
  const handleOpenEdit = (item: MemberUnavailability) => {
    setModalMode('edit');
    setEditingItem(item);
    setStartDate(item.startDate);
    setEndDate(item.endDate);
    setAllDay(item.allDay);
    setStartTime(item.startTime || '19:00');
    setEndTime(item.endTime || '22:00');
    setReason(item.reason || '');
    setFormError(null);
    setShowModal(true);
  };

  // Close Modal on Escape
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showModal && !saving) setShowModal(false);
        if (deletingItem && !deleting) setDeletingItem(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showModal, saving, deletingItem, deleting]);

  // Validate form client-side before sending
  const validateClientForm = (): string | null => {
    if (!startDate || !endDate) {
      return 'Data inicial e final são obrigatórias.';
    }
    if (endDate < startDate) {
      return 'A data final não pode ser anterior à data inicial.';
    }
    if (!allDay) {
      if (!startTime || !endTime) {
        return 'Horário inicial e final são obrigatórios quando não for dia inteiro.';
      }
      if (startDate === endDate && endTime <= startTime) {
        return 'O horário de término deve ser posterior ao horário de início.';
      }
    }
    return null;
  };

  // Save (Create or Update)
  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const err = validateClientForm();
    if (err) {
      setFormError(err);
      return;
    }

    setSaving(true);
    setFormError(null);

    try {
      if (modalMode === 'create') {
        const created = await api.createMyUnavailability(ministryId, {
          startDate,
          endDate,
          allDay,
          startTime: allDay ? null : startTime,
          endTime: allDay ? null : endTime,
          reason: reason.trim() ? reason.trim() : null,
        });
        setItems((prev) => [created, ...prev]);
        showToast('Período de indisponibilidade cadastrado com sucesso!', 'success');
      } else if (editingItem) {
        const updated = await api.updateMyUnavailability(ministryId, editingItem.id, {
          startDate,
          endDate,
          allDay,
          startTime: allDay ? null : startTime,
          endTime: allDay ? null : endTime,
          reason: reason.trim() ? reason.trim() : null,
        });
        setItems((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
        showToast('Indisponibilidade atualizada com sucesso!', 'success');
      }
      setShowModal(false);
    } catch (err: any) {
      setFormError(err.message || 'Erro ao salvar período de indisponibilidade.');
    } finally {
      setSaving(false);
    }
  };

  // Delete
  const handleDeleteConfirm = async () => {
    if (!deletingItem) return;
    setDeleting(true);
    try {
      await api.deleteMyUnavailability(ministryId, deletingItem.id);
      setItems((prev) => prev.filter((item) => item.id !== deletingItem.id));
      showToast('Período de indisponibilidade removido.', 'success');
      setDeletingItem(null);
    } catch (err: any) {
      showToast(err.message || 'Erro ao remover indisponibilidade.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="availability-page lv-page lv-page--narrow ministry-screen">
      <MinistrySubHeader
        title="Minha Disponibilidade"
        description="Gerencie os períodos em que você estará ausente ou impedido de participar das escalas."
        onBack={onBack}
      />

      <button type="button" className="lv-btn lv-btn--accent" onClick={handleOpenCreate} data-testid="add-availability-button">
        <Plus size={18} />
        Informar Indisponibilidade
      </button>

      {/* Default Available Notice Banner */}
      <div data-testid="availability-notice" className="lv-card ministry-notice">
        <Info size={20} aria-hidden="true" />
        <div>
          <strong>Você está disponível por padrão.</strong> Cadastre aqui apenas os períodos em que não poderá participar.
          Os líderes da equipe visualizarão seus bloqueios ao organizar as próximas escalas.
        </div>
      </div>

      {/* Loading State */}
      {loading && (
        <div data-testid="availability-loading" className="lv-card lv-empty">
          <RefreshCw size={28} className="animate-spin" />
          <span className="lv-muted">Carregando disponibilidades...</span>
        </div>
      )}

      {/* Error State with Retry */}
      {!loading && error && (
        <div data-testid="availability-error" className="ministry-error">
          <div className="ministry-error__title">
            <AlertCircle size={20} />
            <h3>Erro ao carregar dados</h3>
          </div>
          <p>{error}</p>
          <button type="button" className="lv-btn" onClick={loadItems}>
            <RefreshCw size={16} />
            Tentar novamente
          </button>
        </div>
      )}

      {/* Empty State */}
      {!loading && !error && items.length === 0 && (
        <div data-testid="availability-empty" className="lv-card lv-empty">
          <CalendarOff size={32} aria-hidden="true" />
          <strong>Nenhum período de indisponibilidade cadastrado</strong>
          <span className="lv-muted">
            Você está livre e disponível para todas as escalas deste ministério. Se tiver algum compromisso futuro, informe abaixo.
          </span>
          <button type="button" className="lv-btn lv-btn--accent" onClick={handleOpenCreate}>
            <Plus size={18} />
            Adicionar Indisponibilidade
          </button>
        </div>
      )}

      {/* List of Items */}
      {!loading && !error && items.length > 0 && (
        <div data-testid="availability-list" className="lv-section">
          <ul className="lv-list">
            {items.map((item) => {
              const isSingleDay = item.startDate === item.endDate;
              return (
                <li key={item.id} data-testid={`availability-item-${item.id}`}>
                  <div className="lv-row">
                    <div className="lv-row__text">
                      <div className="lv-row__title">
                        <span>
                          {isSingleDay
                            ? formatDateBR(item.startDate)
                            : `${formatDateBR(item.startDate)} até ${formatDateBR(item.endDate)}`}
                        </span>
                        {item.allDay ? (
                          <span className="lv-pill lv-pill--pending">Dia inteiro</span>
                        ) : (
                          <span className="lv-pill">{item.startTime} às {item.endTime}</span>
                        )}
                      </div>
                      {item.reason && <div className="lv-row__meta">{item.reason}</div>}
                    </div>

                    <div className="ministry-row-actions">
                      <button
                        type="button"
                        className="lv-btn lv-btn--icon lv-btn--ghost"
                        onClick={() => handleOpenEdit(item)}
                        aria-label={`Editar indisponibilidade de ${formatDateBR(item.startDate)}`}
                      >
                        <Edit2 size={16} />
                      </button>
                      <button
                        type="button"
                        className="lv-btn lv-btn--icon lv-btn--danger"
                        onClick={() => setDeletingItem(item)}
                        aria-label={`Excluir indisponibilidade de ${formatDateBR(item.startDate)}`}
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>

          {/* Load More Button */}
          {nextCursor && (
            <div style={{ textAlign: 'center', marginTop: '16px' }}>
              <button
                type="button"
                onClick={handleLoadMore}
                disabled={loadingMore}
                style={{
                  minHeight: '44px',
                  padding: '10px 24px',
                  background: 'var(--surface-variant)',
                  border: '1px solid var(--border-color)',
                  borderRadius: '10px',
                  color: 'var(--text-primary)',
                  fontWeight: 600,
                  cursor: loadingMore ? 'not-allowed' : 'pointer',
                }}
              >
                {loadingMore ? 'Carregando mais...' : 'Carregar períodos anteriores'}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Modal: Create / Edit Form */}
      {showModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-availability-title"
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.55)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
            zIndex: 1000,
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget && !saving) setShowModal(false);
          }}
        >
          <div
            style={{
              background: 'var(--surface-color, #fff)',
              borderRadius: '16px',
              maxWidth: '480px',
              width: '100%',
              padding: '24px',
              boxShadow: '0 20px 25px -5px rgba(0,0,0,0.1)',
              maxHeight: '90vh',
              overflowY: 'auto',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
              <h2 id="modal-availability-title" style={{ margin: 0, fontSize: '1.25rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                {modalMode === 'create' ? 'Nova Indisponibilidade' : 'Editar Indisponibilidade'}
              </h2>
              <button
                type="button"
                onClick={() => !saving && setShowModal(false)}
                disabled={saving}
                aria-label="Fechar"
                style={{
                  minHeight: '44px',
                  minWidth: '44px',
                  background: 'transparent',
                  border: 'none',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'var(--text-secondary)',
                }}
              >
                <X size={20} />
              </button>
            </div>

            {formError && (
              <div
                style={{
                  padding: '10px 14px',
                  background: 'var(--status-danger-bg)',
                  border: '1px solid var(--status-danger-border)',
                  borderRadius: '8px',
                  color: 'var(--status-danger-text)',
                  fontSize: '0.88rem',
                  marginBottom: '16px',
                }}
              >
                {formError}
              </div>
            )}

            <form onSubmit={handleSave}>
              {/* Data Inicial */}
              <div style={{ marginBottom: '14px' }}>
                <label htmlFor="avail-start-date" style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, marginBottom: '6px', color: 'var(--text-primary)' }}>
                  Data Inicial *
                </label>
                <input
                  id="avail-start-date"
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  disabled={saving}
                  required
                  style={{
                    width: '100%',
                    boxSizing: 'border-box',
                    minHeight: '44px',
                    padding: '8px 12px',
                    borderRadius: '8px',
                    border: '1px solid var(--border-color)',
                    background: 'var(--surface-variant)',
                    color: 'var(--text-primary)',
                    fontSize: '0.95rem',
                  }}
                />
              </div>

              {/* Data Final */}
              <div style={{ marginBottom: '14px' }}>
                <label htmlFor="avail-end-date" style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, marginBottom: '6px', color: 'var(--text-primary)' }}>
                  Data Final * (inclusive)
                </label>
                <input
                  id="avail-end-date"
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  disabled={saving}
                  required
                  style={{
                    width: '100%',
                    boxSizing: 'border-box',
                    minHeight: '44px',
                    padding: '8px 12px',
                    borderRadius: '8px',
                    border: '1px solid var(--border-color)',
                    background: 'var(--surface-variant)',
                    color: 'var(--text-primary)',
                    fontSize: '0.95rem',
                  }}
                />
              </div>

              {/* Checkbox Dia Inteiro */}
              <div style={{ marginBottom: '16px' }}>
                <label
                  htmlFor="avail-all-day"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '10px',
                    minHeight: '44px',
                    cursor: saving ? 'not-allowed' : 'pointer',
                    fontSize: '0.95rem',
                    color: 'var(--text-primary)',
                  }}
                >
                  <input
                    id="avail-all-day"
                    type="checkbox"
                    checked={allDay}
                    onChange={(e) => setAllDay(e.target.checked)}
                    disabled={saving}
                    style={{ width: '18px', height: '18px', cursor: 'pointer' }}
                  />
                  <span>Dia inteiro (o dia todo)</span>
                </label>
              </div>

              {/* Horários quando não for Dia Inteiro */}
              {!allDay && (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '16px' }}>
                  <div>
                    <label htmlFor="avail-start-time" style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, marginBottom: '6px', color: 'var(--text-primary)' }}>
                      Hora Início *
                    </label>
                    <input
                      id="avail-start-time"
                      type="time"
                      value={startTime}
                      onChange={(e) => setStartTime(e.target.value)}
                      disabled={saving}
                      required={!allDay}
                      style={{
                        width: '100%',
                        boxSizing: 'border-box',
                        minHeight: '44px',
                        padding: '8px 12px',
                        borderRadius: '8px',
                        border: '1px solid var(--border-color)',
                        background: 'var(--surface-variant)',
                        color: 'var(--text-primary)',
                        fontSize: '0.95rem',
                      }}
                    />
                  </div>
                  <div>
                    <label htmlFor="avail-end-time" style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, marginBottom: '6px', color: 'var(--text-primary)' }}>
                      Hora Término *
                    </label>
                    <input
                      id="avail-end-time"
                      type="time"
                      value={endTime}
                      onChange={(e) => setEndTime(e.target.value)}
                      disabled={saving}
                      required={!allDay}
                      style={{
                        width: '100%',
                        boxSizing: 'border-box',
                        minHeight: '44px',
                        padding: '8px 12px',
                        borderRadius: '8px',
                        border: '1px solid var(--border-color)',
                        background: 'var(--surface-variant)',
                        color: 'var(--text-primary)',
                        fontSize: '0.95rem',
                      }}
                    />
                  </div>
                </div>
              )}

              {/* Motivo Opcional */}
              <div style={{ marginBottom: '20px' }}>
                <label htmlFor="avail-reason" style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, marginBottom: '6px', color: 'var(--text-primary)' }}>
                  Motivo (Opcional)
                </label>
                <input
                  id="avail-reason"
                  type="text"
                  placeholder="Ex: Viagem de férias, consulta, compromisso..."
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  disabled={saving}
                  maxLength={255}
                  style={{
                    width: '100%',
                    boxSizing: 'border-box',
                    minHeight: '44px',
                    padding: '8px 12px',
                    borderRadius: '8px',
                    border: '1px solid var(--border-color)',
                    background: 'var(--surface-variant)',
                    color: 'var(--text-primary)',
                    fontSize: '0.95rem',
                  }}
                />
              </div>

              {/* Footer Buttons */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '10px' }}>
                <button
                  type="button"
                  onClick={() => !saving && setShowModal(false)}
                  disabled={saving}
                  style={{
                    minHeight: '44px',
                    padding: '10px 18px',
                    background: 'transparent',
                    border: '1px solid var(--border-color)',
                    borderRadius: '8px',
                    color: 'var(--text-primary)',
                    cursor: saving ? 'not-allowed' : 'pointer',
                    fontWeight: 600,
                  }}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '8px',
                    minHeight: '44px',
                    padding: '10px 22px',
                    background: 'var(--primary-color, #0F2A1F)',
                    color: 'var(--text-on-accent)',
                    border: 'none',
                    borderRadius: '8px',
                    cursor: saving ? 'not-allowed' : 'pointer',
                    fontWeight: 600,
                  }}
                >
                  {saving ? (
                    <>
                      <RefreshCw size={16} className="animate-spin" />
                      Salvando...
                    </>
                  ) : (
                    <>
                      <Check size={16} />
                      {modalMode === 'create' ? 'Cadastrar' : 'Salvar Alterações'}
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Delete Confirmation */}
      {deletingItem && (
        <div
          role="dialog"
          aria-modal="true"
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.55)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
            zIndex: 1000,
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget && !deleting) setDeletingItem(null);
          }}
        >
          <div
            style={{
              background: 'var(--surface-color, #fff)',
              borderRadius: '16px',
              maxWidth: '420px',
              width: '100%',
              padding: '24px',
              boxShadow: '0 20px 25px -5px rgba(0,0,0,0.1)',
            }}
          >
            <h3 style={{ margin: '0 0 10px 0', fontSize: '1.2rem', color: 'var(--text-primary)' }}>
              Remover Indisponibilidade?
            </h3>
            <p style={{ margin: '0 0 20px 0', fontSize: '0.9rem', color: 'var(--text-secondary)', lineHeight: '1.45' }}>
              Deseja remover o período de <strong>{formatDateBR(deletingItem.startDate)}</strong>
              {deletingItem.startDate !== deletingItem.endDate && ` até ${formatDateBR(deletingItem.endDate)}`}?
              Você voltará a constar como disponível para escalas nessas datas.
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button
                type="button"
                onClick={() => !deleting && setDeletingItem(null)}
                disabled={deleting}
                style={{
                  minHeight: '44px',
                  padding: '10px 18px',
                  background: 'transparent',
                  border: '1px solid var(--border-color)',
                  borderRadius: '8px',
                  color: 'var(--text-primary)',
                  cursor: deleting ? 'not-allowed' : 'pointer',
                  fontWeight: 600,
                }}
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleDeleteConfirm}
                disabled={deleting}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '8px',
                  minHeight: '44px',
                  padding: '10px 20px',
                  background: 'var(--status-danger-bg)',
                  color: 'var(--status-danger-text)',
                  border: '1px solid var(--status-danger-border)',
                  borderRadius: '8px',
                  cursor: deleting ? 'not-allowed' : 'pointer',
                  fontWeight: 600,
                }}
              >
                {deleting ? 'Removendo...' : 'Sim, Remover'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
