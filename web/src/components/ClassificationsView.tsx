import React, { useState, useEffect, useRef } from 'react';
import { api } from '../api';
import { MinistrySubHeader } from './MinistrySubHeader';
import { FloatingInput } from './ui/FloatingInput';
import { FloatingTextarea } from './ui/FloatingTextarea';
import {
  Plus, MoreVertical, Edit2, Trash2, Tag, ChevronLeft, Check,
} from 'lucide-react';
import { useRepertoireDialog } from './useRepertoireDialog';

interface Classification {
  id: string;
  ministryId: string;
  name: string;
  description?: string | null;
  isDefault: boolean;
  createdAt?: string;
  updatedAt?: string;
}

interface Props {
  ministryId: string;
  isAdmin: boolean;
  onBack: () => void;
  showToast: (msg: string, type?: 'success' | 'error') => void;
  onModalStateChange?: (isOpen: boolean) => void;
}

type ModalMode = 'create' | 'edit';

export function ClassificationsView({ ministryId, isAdmin, onBack, showToast, onModalStateChange }: Props) {
  const [classifications, setClassifications] = useState<Classification[]>([]);
  const [loading, setLoading] = useState(true);

  // Modal state
  const [showModal, setShowModal] = useState(false);

  useEffect(() => {
    if (onModalStateChange) {
      onModalStateChange(showModal);
    }
  }, [showModal, onModalStateChange]);
  const [modalMode, setModalMode] = useState<ModalMode>('create');
  const [editingItem, setEditingItem] = useState<Classification | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);

  // Menu state
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  // Delete confirmation state
  const [deletingItem, setDeletingItem] = useState<Classification | null>(null);
  const editModalRef = useRef<HTMLDivElement>(null);
  const deleteModalRef = useRef<HTMLDivElement>(null);

  useRepertoireDialog(editModalRef, showModal, () => {
    if (!saving) setShowModal(false);
  });
  useRepertoireDialog(deleteModalRef, Boolean(deletingItem), () => {
    setDeletingItem(null);
  });

  const activeMinistryIdRef = useRef<string>(ministryId);
  activeMinistryIdRef.current = ministryId;
  const loadReqRef = useRef<number>(0);
  const isMountedRef = useRef<boolean>(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      loadReqRef.current += 1;
    };
  }, []);

  useEffect(() => {
    setClassifications([]);
    loadClassifications();
  }, [ministryId]);

  const loadClassifications = async () => {
    const requestedMinistryId = ministryId;
    const reqId = ++loadReqRef.current;
    setLoading(true);
    try {
      const data = await api.getClassifications(requestedMinistryId);
      if (!isMountedRef.current || loadReqRef.current !== reqId || activeMinistryIdRef.current !== requestedMinistryId) {
        return;
      }
      setClassifications(data.map(mapClassification));
    } catch (err: any) {
      if (!isMountedRef.current || loadReqRef.current !== reqId || activeMinistryIdRef.current !== requestedMinistryId) {
        return;
      }
      showToast(err.message || 'Erro ao carregar classificações.', 'error');
    } finally {
      if (isMountedRef.current && loadReqRef.current === reqId && activeMinistryIdRef.current === requestedMinistryId) {
        setLoading(false);
      }
    }
  };

  const mapClassification = (c: any): Classification => ({
    id: c.id,
    ministryId: c.ministry_id || ministryId,
    name: c.name,
    description: c.description || null,
    isDefault: !!c.is_default,
    createdAt: c.created_at,
    updatedAt: c.updated_at,
  });

  const openCreateModal = () => {
    setModalMode('create');
    setEditingItem(null);
    setName('');
    setDescription('');
    setShowModal(true);
  };

  const openEditModal = (item: Classification) => {
    setModalMode('edit');
    setEditingItem(item);
    setName(item.name);
    setDescription(item.description || '');
    setOpenMenuId(null);
    setShowModal(true);
  };

  const closeModal = () => {
    setShowModal(false);
    setEditingItem(null);
    setName('');
    setDescription('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    try {
      if (modalMode === 'create') {
        const created = await api.createClassification(ministryId, {
          name: name.trim(),
          description: description.trim() || undefined,
        });
        setClassifications((prev) => [...prev, mapClassification(created)]);
        showToast(`Classificação "${name.trim()}" criada com sucesso!`);
      } else if (editingItem) {
        const updated = await api.updateClassification(ministryId, editingItem.id, {
          name: name.trim(),
          description: description.trim() || null,
        });
        setClassifications((prev) =>
          prev.map((c) => (c.id === editingItem.id ? mapClassification(updated) : c))
        );
        showToast(`Classificação "${name.trim()}" atualizada!`);
      }
      closeModal();
    } catch (err: any) {
      showToast(err.message || 'Erro ao salvar classificação.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deletingItem) return;
    try {
      await api.deleteClassification(ministryId, deletingItem.id);
      setClassifications((prev) => prev.filter((c) => c.id !== deletingItem.id));
      showToast(`Classificação "${deletingItem.name}" excluída.`);
    } catch (err: any) {
      showToast(err.message || 'Erro ao excluir classificação.', 'error');
    }
    setDeletingItem(null);
  };

  return (
    <div className="classifications-view lv-page lv-page--narrow ministry-screen">
      <MinistrySubHeader
        title="Classificações"
        onBack={onBack}
        action={isAdmin && (
          <button type="button" className="lv-btn lv-btn--accent lv-btn--icon" onClick={openCreateModal} title="Nova Classificação" aria-label="Nova Classificação">
            <Plus size={20} />
          </button>
        )}
      />

      {/* List */}
      {loading ? (
        <div className="lv-section">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="shimmer member-card-shimmer" />
          ))}
        </div>
      ) : classifications.length === 0 ? (
        <div className="lv-card lv-empty">
          <strong>Nenhuma classificação cadastrada</strong>
          <span className="lv-muted">
            {isAdmin
              ? 'Crie classificações para categorizar as músicas do seu repertório.'
              : 'Nenhuma classificação foi cadastrada ainda.'}
          </span>
          {isAdmin && (
            <button type="button" className="lv-btn lv-btn--accent" onClick={openCreateModal}>
              <Plus size={18} /> <span>Criar primeira classificação</span>
            </button>
          )}
        </div>
      ) : (
        <ul className="lv-list">
          {classifications.map((item) => (
            <li key={item.id}>
              <div className="lv-row">
                <span className="ministry-row-icon" aria-hidden="true">
                  <Tag size={20} />
                </span>
                <div className="lv-row__text">
                  <div className="lv-row__title">
                    <span>{item.name}</span>
                    {item.isDefault && <span className="lv-chip">Padrão</span>}
                  </div>
                  {item.description && <div className="lv-row__meta">{item.description}</div>}
                </div>

                {isAdmin && (
                  <div className="ministry-row-actions">
                    <button
                      type="button"
                      className="lv-btn lv-btn--icon lv-btn--ghost"
                      onClick={() => setOpenMenuId(openMenuId === item.id ? null : item.id)}
                      title="Opções"
                    >
                      <MoreVertical size={18} />
                    </button>
                    {openMenuId === item.id && (
                      <div className="member-menu-dropdown">
                        <button type="button" className="member-menu-item" onClick={() => openEditModal(item)}>
                          <Edit2 size={16} />
                          <span>Editar</span>
                        </button>
                        <button
                          type="button"
                          className="member-menu-item danger"
                          onClick={() => {
                            setDeletingItem(item);
                            setOpenMenuId(null);
                          }}
                        >
                          <Trash2 size={16} />
                          <span>Excluir</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {/* ── MODAL: Create / Edit Classification ── */}
      {showModal && (
        <div className="modal-overlay" onClick={closeModal}>
          <div
            ref={editModalRef}
            className="modal-content classification-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="classification-modal-title"
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: '480px' }}
          >
            <div className="modal-header">
              <button
                type="button"
                className="action-icon-btn"
                onClick={closeModal}
                title="Voltar / Fechar"
                aria-label="Voltar"
                style={{ width: '44px', height: '44px', minWidth: '44px', display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: '10px' }}
              >
                <ChevronLeft size={22} />
              </button>

              <div id="classification-modal-title" className="modal-title" style={{ textAlign: 'center', flex: 1, margin: 0, fontSize: '1.1rem', fontWeight: 700 }}>
                {modalMode === 'create' ? 'Nova Classificação' : 'Editar Classificação'}
              </div>

              <button
                type="submit"
                className="btn btn-primary"
                onClick={(e) => handleSubmit(e)}
                disabled={saving || !name.trim()}
                style={{ minHeight: '44px', minWidth: '44px', padding: '8px 16px', fontSize: '0.9rem', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '6px', borderRadius: '10px' }}
              >
                <Check size={18} /> <span>{saving ? 'Salvando...' : 'Salvar'}</span>
              </button>
            </div>

            <form onSubmit={handleSubmit} className="login-form" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <FloatingInput
                label="Título *"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                autoFocus
              />

              <FloatingTextarea
                label="Descrição (opcional)"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />

              <div className="form-actions" style={{ marginTop: 'auto', paddingTop: '20px', display: 'flex', gap: '12px' }}>
                <button type="button" className="btn btn-secondary" onClick={closeModal} style={{ minHeight: '44px', flex: 1, borderRadius: '10px' }}>
                  Cancelar
                </button>
                <button type="submit" className="btn btn-primary" disabled={saving || !name.trim()} style={{ minHeight: '44px', flex: 1, borderRadius: '10px' }}>
                  {saving
                    ? 'Salvando...'
                    : modalMode === 'create'
                      ? 'Criar Classificação'
                      : 'Salvar Alterações'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── MODAL: Delete confirmation ── */}
      {deletingItem && (
        <div className="modal-overlay" onClick={() => setDeletingItem(null)}>
          <div
            ref={deleteModalRef}
            className="modal-content"
            role="dialog"
            aria-modal="true"
            aria-labelledby="classification-delete-modal-title"
            style={{ maxWidth: '400px' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <div id="classification-delete-modal-title" className="modal-title" style={{ color: 'var(--error-color)', display: 'flex', alignItems: 'center', gap: '8px', fontSize: '1.1rem', fontWeight: 700 }}>
                <Trash2 size={20} />
                Excluir Classificação
              </div>
              <button
                type="button"
                className="action-icon-btn"
                onClick={() => setDeletingItem(null)}
                aria-label="Fechar confirmação de exclusão"
                style={{ width: '44px', height: '44px', minWidth: '44px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
              >
                ✕
              </button>
            </div>
            <p style={{ color: 'var(--text-secondary)', lineHeight: 1.6, margin: '16px 0 24px', fontSize: '0.92rem' }}>
              Tem certeza que deseja excluir a classificação{' '}
              <strong style={{ color: 'var(--text-primary)' }}>"{deletingItem.name}"</strong>?
              Esta ação não pode ser desfeita.
            </p>
            <div className="form-actions" style={{ display: 'flex', gap: '12px' }}>
              <button className="btn btn-secondary" onClick={() => setDeletingItem(null)} style={{ minHeight: '44px', flex: 1, borderRadius: '10px' }}>
                Cancelar
              </button>
              <button
                className="btn"
                style={{ backgroundColor: 'var(--error-color)', color: 'var(--text-on-accent)', minHeight: '44px', flex: 1, borderRadius: '10px' }}
                onClick={handleDelete}
              >
                Excluir Classificação
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Close menu on outside click */}
      {openMenuId && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 5 }} onClick={() => setOpenMenuId(null)} />
      )}
    </div>
  );
}

