import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import { Ministry, MinistryRole } from '../types';
import { FloatingInput } from './ui/FloatingInput';
import { TeamsView } from './TeamsView';
import { RolesView } from './RolesView';
import { ClassificationsView } from './ClassificationsView';
import { AdminsView } from './AdminsView';
import { TemplatesView } from './TemplatesView';
import { SubscriptionPlanView } from './SubscriptionPlanView';
import { MemberAvailabilityView } from './MemberAvailabilityView';
import { AdminAvailabilityView } from './AdminAvailabilityView';
import { ManualMemberAvailabilityModal } from './ManualMemberAvailabilityModal';
import { WhatsAppFoundationView } from './WhatsAppFoundationView';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { useRepertoireDialog } from './useRepertoireDialog';
import {
  Edit2, Check, X, UserPlus, Users, Info, Link, Shield, Tag,
  Layers, Trash2, LogOut, ChevronRight, MoreVertical, Plus, User,
  CalendarDays, AtSign, Copy, CheckCircle, Sparkles, MessageSquare, Music, HardDrive,
} from 'lucide-react';

interface MinistryMemberItem {
  id: string;
  userId: string;
  name: string;
  email: string;
  role: string;
  birthDate?: string;
  birth_date?: string;
  isManual?: boolean;
  roleIds?: string[];
  role_ids?: string[];
}

interface MinistryFunctionRole {
  id: string;
  name: string;
  icon: string;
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

interface Props {
  activeMinistry: Ministry;
  userRole: MinistryRole;
  currentUserId: string;
  onMinistryUpdated: (updated: Ministry) => void;
  onMinistryLeft: () => void;
  onMinistryDeleted: () => void;
  onGenerateInvite: () => void;
  showToast: (msg: string, type?: 'success' | 'error') => void;
  onTeamModalStateChange?: (isOpen: boolean) => void;
  section?: string;
  onNavigateSection?: (section?: string) => void;
  onNavigateToVocal?: () => void;
  onNavigateToMinistryAudio?: () => void;
}

type ActiveTab = 'info' | 'members';

export function MinistryView({
  activeMinistry,
  userRole,
  currentUserId,
  onMinistryUpdated,
  onMinistryLeft,
  onMinistryDeleted,
  onGenerateInvite,
  showToast,
  onTeamModalStateChange,
  section,
  onNavigateSection,
  onNavigateToVocal,
  onNavigateToMinistryAudio,
}: Props) {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<ActiveTab>('info');
  const [showTeams, setShowTeams] = useState(false);
  const [showRoles, setShowRoles] = useState(false);
  const [showClassifications, setShowClassifications] = useState(false);
  const [showAdmins, setShowAdmins] = useState(false);
  const [showTemplates, setShowTemplates] = useState(false);
  const [showSubscriptionPlan, setShowSubscriptionPlan] = useState(false);
  const [showAvailability, setShowAvailability] = useState(false);
  const [showAdminAvailability, setShowAdminAvailability] = useState(false);
  const [showWhatsApp, setShowWhatsApp] = useState(false);

  // Info tab state
  const [editingName, setEditingName] = useState(false);
  const [nameValue, setNameValue] = useState(activeMinistry.name);
  const [savingName, setSavingName] = useState(false);

  // Members tab state
  const [members, setMembers] = useState<MinistryMemberItem[]>([]);
  const [loadingMembers, setLoadingMembers] = useState(false);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [showAddOptions, setShowAddOptions] = useState(false);

  // Edit member modal
  const [editingMember, setEditingMember] = useState<MinistryMemberItem | null>(null);
  const [editForm, setEditForm] = useState({
    name: '',
    email: '',
    birthDate: '',
    role: 'member' as 'admin' | 'member',
    roleIds: [] as string[],
    password: '',
  });
  const [showPasswordSection, setShowPasswordSection] = useState(false);
  const [showRolesSection, setShowRolesSection] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [availableRoles, setAvailableRoles] = useState<MinistryFunctionRole[]>([]);

  // Add member manually modal
  const [showAddManualModal, setShowAddManualModal] = useState(false);
  const [manualForm, setManualForm] = useState({
    name: '',
    email: '',
    role: 'member' as 'admin' | 'member',
    birthDate: '',
  });
  const [savingManual, setSavingManual] = useState(false);

  // Confirmation modals
  const [showLeaveConfirm, setShowLeaveConfirm] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [removingMember, setRemovingMember] = useState<MinistryMemberItem | null>(null);
  const [removingMemberBusy, setRemovingMemberBusy] = useState(false);

  const editModalRef = useRef<HTMLDivElement>(null);
  const manualModalRef = useRef<HTMLDivElement>(null);
  const leaveModalRef = useRef<HTMLDivElement>(null);
  const deleteModalRef = useRef<HTMLDivElement>(null);

  useRepertoireDialog(editModalRef, Boolean(editingMember), () => {
    if (!savingEdit) setEditingMember(null);
  });
  useRepertoireDialog(manualModalRef, showAddManualModal, () => {
    if (!savingManual) setShowAddManualModal(false);
  });
  useRepertoireDialog(leaveModalRef, showLeaveConfirm, () => {
    setShowLeaveConfirm(false);
  });
  useRepertoireDialog(deleteModalRef, showDeleteConfirm, () => {
    setShowDeleteConfirm(false);
    setDeleteConfirmText('');
  });

  // Manual member availability modal (Phase 6D-2)
  const [manualAvailabilityMember, setManualAvailabilityMember] = useState<MinistryMemberItem | null>(null);

  const addBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setNameValue(activeMinistry.name);
    setManualAvailabilityMember(null);
  }, [activeMinistry]);

  useEffect(() => {
    setActiveTab(section === 'membros' ? 'members' : 'info');
    setShowTeams(section === 'equipes');
    setShowRoles(section === 'funcoes');
    setShowClassifications(section === 'classificacoes');
    setShowAdmins(section === 'administradores');
    setShowTemplates(section === 'modelos');
    setShowSubscriptionPlan(section === 'plano' || section === 'assinatura');
    setShowAvailability(section === 'disponibilidade' || section === 'indisponibilidade');
    setShowAdminAvailability(section === 'disponibilidade-equipe' || section === 'disponibilidade-admin');
    setShowWhatsApp(section === 'whatsapp');
  }, [section, activeMinistry.id]);

  const navigateSection = (nextSection?: string) => {
    onNavigateSection?.(nextSection);
    if (!onNavigateSection) {
      setActiveTab(nextSection === 'membros' ? 'members' : 'info');
      setShowTeams(nextSection === 'equipes');
      setShowRoles(nextSection === 'funcoes');
      setShowClassifications(nextSection === 'classificacoes');
      setShowAdmins(nextSection === 'administradores');
      setShowTemplates(nextSection === 'modelos');
      setShowSubscriptionPlan(nextSection === 'plano' || nextSection === 'assinatura');
      setShowAvailability(nextSection === 'disponibilidade' || nextSection === 'indisponibilidade');
      setShowAdminAvailability(nextSection === 'disponibilidade-equipe' || nextSection === 'disponibilidade-admin');
      setShowWhatsApp(nextSection === 'whatsapp');
    }
  };

  const activeMinistryIdRef = useRef<string>(activeMinistry.id);
  activeMinistryIdRef.current = activeMinistry.id;
  const membersReqRef = useRef<number>(0);
  const rolesReqRef = useRef<number>(0);
  const isMountedRef = useRef<boolean>(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      membersReqRef.current += 1;
      rolesReqRef.current += 1;
    };
  }, []);

  useEffect(() => {
    setMembers([]);
    setAvailableRoles([]);
    if (activeTab === 'members') {
      loadMembers();
      loadRoles();
    }
  }, [activeTab, activeMinistry.id]);

  const loadRoles = async () => {
    const requestedId = activeMinistry.id;
    const reqId = ++rolesReqRef.current;
    try {
      const data = await api.getRoles(requestedId);
      if (!isMountedRef.current || rolesReqRef.current !== reqId || activeMinistryIdRef.current !== requestedId) {
        return;
      }
      setAvailableRoles(data || []);
    } catch (err) {
      if (!isMountedRef.current || rolesReqRef.current !== reqId || activeMinistryIdRef.current !== requestedId) {
        return;
      }
      console.warn('Erro ao carregar funções:', err);
    }
  };

  const loadMembers = async () => {
    const requestedId = activeMinistry.id;
    const reqId = ++membersReqRef.current;
    setLoadingMembers(true);
    try {
      const data = await api.getMinistryMembers(requestedId);
      if (!isMountedRef.current || membersReqRef.current !== reqId || activeMinistryIdRef.current !== requestedId) {
        return;
      }
      setMembers(data);
    } catch (err: any) {
      if (!isMountedRef.current || membersReqRef.current !== reqId || activeMinistryIdRef.current !== requestedId) {
        return;
      }
      showToast(err.message || 'Erro ao carregar membros.', 'error');
    } finally {
      if (isMountedRef.current && membersReqRef.current === reqId && activeMinistryIdRef.current === requestedId) {
        setLoadingMembers(false);
      }
    }
  };

  const handleSaveName = async () => {
    if (!nameValue.trim() || nameValue === activeMinistry.name) {
      setEditingName(false);
      return;
    }
    setSavingName(true);
    try {
      const updated = await api.updateMinistry(activeMinistry.id, { name: nameValue.trim() });
      onMinistryUpdated(updated);
      showToast('Nome do ministério atualizado!');
      setEditingName(false);
    } catch (err: any) {
      showToast(err.message || 'Erro ao atualizar nome.', 'error');
    } finally {
      setSavingName(false);
    }
  };

  const handleLeave = async () => {
    try {
      await api.leaveMinistry(activeMinistry.id);
      showToast('Você saiu do ministério.');
      onMinistryLeft();
    } catch (err: any) {
      showToast(err.message || 'Erro ao sair do ministério.', 'error');
    }
    setShowLeaveConfirm(false);
  };

  const handleDelete = async () => {
    if (deleteConfirmText !== activeMinistry.name) return;
    try {
      await api.deleteMinistry(activeMinistry.id);
      showToast('Ministério excluído com sucesso.');
      onMinistryDeleted();
    } catch (err: any) {
      showToast(err.message || 'Erro ao excluir ministério.', 'error');
    }
    setShowDeleteConfirm(false);
    setDeleteConfirmText('');
  };

  const handleRemoveMember = (member: MinistryMemberItem) => {
    setOpenMenuId(null);
    setRemovingMember(member);
  };

  const confirmRemoveMember = async () => {
    if (!removingMember || removingMemberBusy) return;
    setRemovingMemberBusy(true);
    try {
      await api.removeMember(activeMinistry.id, removingMember.id);
      showToast(`"${removingMember.name}" removido(a) do ministério.`);
      setRemovingMember(null);
      loadMembers();
    } catch (err: any) {
      showToast(err.message || 'Erro ao remover membro.', 'error');
    } finally {
      setRemovingMemberBusy(false);
    }
  };

  const handleOpenEditMember = (member: MinistryMemberItem) => {
    setEditingMember(member);
    setEditForm({
      name: member.name || '',
      email: member.email || '',
      birthDate: ((member.birthDate || member.birth_date || '') as string).split('T')[0],
      role: (member.role === 'admin' ? 'admin' : 'member'),
      roleIds: member.roleIds || member.role_ids || [],
      password: '',
    });
    setShowPasswordSection(false);
    setShowRolesSection(false);
    setOpenMenuId(null);
  };

  const handleSaveEditMember = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!editingMember) return;
    if (!editForm.name.trim() || !editForm.email.trim()) {
      showToast('Nome e e-mail são obrigatórios.', 'error');
      return;
    }
    setSavingEdit(true);
    try {
      await api.updateMember(activeMinistry.id, editingMember.id, {
        name: editForm.name.trim(),
        email: editForm.email.trim(),
        birthDate: editForm.birthDate || undefined,
        role: editForm.role,
        roleIds: editForm.roleIds,
        password: editForm.password ? editForm.password : undefined,
      });
      showToast(`Membro "${editForm.name.trim()}" atualizado com sucesso!`);
      setEditingMember(null);
      loadMembers();
    } catch (err: any) {
      showToast(err.message || 'Erro ao atualizar membro.', 'error');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleAddManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualForm.name.trim() || !manualForm.email.trim()) return;
    setSavingManual(true);
    try {
      await api.addMemberManually(activeMinistry.id, {
        name: manualForm.name.trim(),
        email: manualForm.email.trim(),
        role: manualForm.role,
        birthDate: manualForm.birthDate || undefined,
      });
      showToast(`"${manualForm.name}" adicionado(a) ao ministério!`);
      setShowAddManualModal(false);
      setManualForm({ name: '', email: '', role: 'member', birthDate: '' });
      loadMembers();
    } catch (err: any) {
      showToast(err.message || 'Erro ao adicionar membro.', 'error');
    } finally {
      setSavingManual(false);
    }
  };

  const getInitials = (name: string) => {
    return name
      .split(' ')
      .slice(0, 2)
      .map((n) => n.charAt(0).toUpperCase())
      .join('');
  };

  const isOwner = activeMinistry.ownerUserId === currentUserId;

  const futureButtons: any[] = [];

  // Show Teams sub-page
  if (showTeams) {
    return (
      <TeamsView
        ministryId={activeMinistry.id}
        isAdmin={userRole === 'admin'}
        onBack={() => navigateSection()}
        showToast={showToast}
        onModalStateChange={onTeamModalStateChange}
      />
    );
  }

  // Show Roles sub-page
  if (showRoles) {
    return (
      <RolesView
        ministryId={activeMinistry.id}
        isAdmin={userRole === 'admin'}
        onBack={() => navigateSection()}
        showToast={showToast}
        onModalStateChange={onTeamModalStateChange}
      />
    );
  }

  // Show Classifications sub-page
  if (showClassifications) {
    return (
      <ClassificationsView
        ministryId={activeMinistry.id}
        isAdmin={userRole === 'admin'}
        onBack={() => navigateSection()}
        showToast={showToast}
        onModalStateChange={onTeamModalStateChange}
      />
    );
  }

  // Show Admins sub-page
  if (showAdmins) {
    return (
      <AdminsView
        ministryId={activeMinistry.id}
        currentUserId={currentUserId}
        isAdmin={userRole === 'admin'}
        onBack={() => navigateSection()}
        showToast={showToast}
      />
    );
  }

  // Show Templates sub-page
  if (showTemplates) {
    return (
      <TemplatesView
        ministryId={activeMinistry.id}
        isAdmin={userRole === 'admin'}
        onBack={() => navigateSection()}
        showToast={showToast}
      />
    );
  }

  // Show Subscription / Plan sub-page
  if (showSubscriptionPlan) {
    return (
      <SubscriptionPlanView
        ministryId={activeMinistry.id}
        canManageBilling={userRole === 'admin'}
        onBack={() => navigateSection()}
        showToast={showToast}
      />
    );
  }

  // Show Member Availability sub-page
  if (showAvailability) {
    return (
      <MemberAvailabilityView
        ministryId={activeMinistry.id}
        onBack={() => navigateSection()}
        showToast={showToast}
      />
    );
  }

  // Show Admin Consolidated Availability sub-page (Phase 6D-1)
  if (showAdminAvailability) {
    return (
      <AdminAvailabilityView
        ministryId={activeMinistry.id}
        onBack={() => navigateSection()}
        showToast={showToast}
      />
    );
  }

  // Show WhatsApp foundation sub-page (Phase 7E-F1)
  if (showWhatsApp) {
    return (
      <WhatsAppFoundationView
        ministryId={activeMinistry.id}
        isAdmin={userRole === 'admin'}
        onBack={() => navigateSection()}
        showToast={showToast}
        onNavigateToBilling={() => navigateSection('plano')}
      />
    );
  }

  return (
    <div className="ministry-page" style={{ paddingTop: 'max(16px, var(--safe-area-top))', paddingBottom: 'max(24px, var(--safe-area-bottom))' }}>
      {/* Page header with tab bar (Touch Targets 44px) */}
      <div className="ministry-tab-header" role="tablist" aria-label="Seções do ministério" style={{ display: 'flex', gap: '6px', background: 'var(--surface-variant)', padding: '4px', borderRadius: '12px', border: '1px solid var(--border-color)', minHeight: '44px', marginBottom: '20px' }}>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'info'}
          className={`ministry-tab-btn ${activeTab === 'info' ? 'active' : ''}`}
          onClick={() => navigateSection()}
          style={{ flex: 1, minHeight: '44px', padding: '10px 16px', borderRadius: '8px', fontSize: '0.9rem', fontWeight: 600, border: 'none', background: activeTab === 'info' ? 'var(--surface-color)' : 'transparent', color: activeTab === 'info' ? 'var(--primary-light)' : 'var(--text-secondary)', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}
        >
          <Info size={18} />
          <span>Informações</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'members'}
          className={`ministry-tab-btn ${activeTab === 'members' ? 'active' : ''}`}
          onClick={() => navigateSection('membros')}
          style={{ flex: 1, minHeight: '44px', padding: '10px 16px', borderRadius: '8px', fontSize: '0.9rem', fontWeight: 600, border: 'none', background: activeTab === 'members' ? 'var(--surface-color)' : 'transparent', color: activeTab === 'members' ? 'var(--primary-light)' : 'var(--text-secondary)', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}
        >
          <Users size={18} />
          <span>Membros</span>
        </button>
      </div>


      {/* ── INFORMAÇÕES ── */}
      {activeTab === 'info' && (
        <div className="ministry-info-panel animate-fade-in">
          {/* Ministry name card */}
          <div className="ministry-section-card">
            <div className="ministry-section-label">
              <Info size={14} />
              Nome do Ministério
            </div>
            <div className="ministry-name-row">
              {editingName ? (
                <>
                  <input
                    autoFocus
                    className="ministry-name-input"
                    value={nameValue}
                    onChange={(e) => setNameValue(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleSaveName();
                      if (e.key === 'Escape') { setEditingName(false); setNameValue(activeMinistry.name); }
                    }}
                  />
                  <button
                    className="ministry-icon-btn confirm"
                    onClick={handleSaveName}
                    disabled={savingName}
                    title="Confirmar"
                  >
                    <Check size={16} />
                  </button>
                  <button
                    className="ministry-icon-btn cancel"
                    onClick={() => { setEditingName(false); setNameValue(activeMinistry.name); }}
                    title="Cancelar"
                  >
                    <X size={16} />
                  </button>
                </>
              ) : (
                <>
                  <span className="ministry-name-value">{activeMinistry.name}</span>
                  {userRole === 'admin' && (
                    <button
                      className="ministry-icon-btn"
                      onClick={() => setEditingName(true)}
                      title="Editar nome"
                    >
                      <Edit2 size={15} />
                    </button>
                  )}
                </>
              )}
            </div>
          </div>

          {/* Invite button */}
          {userRole === 'admin' && (
            <div className="ministry-section-card">
              <div className="ministry-section-label">
                <Link size={14} />
                Convite
              </div>
              <button className="ministry-action-row-btn" onClick={onGenerateInvite}>
                <div className="ministry-action-row-left">
                  <div className="ministry-action-icon primary">
                    <UserPlus size={18} />
                  </div>
                  <div>
                    <div className="ministry-action-title">Gerar Código de Convite</div>
                    <div className="ministry-action-desc">Convide novos membros com um código PR-XXXX</div>
                  </div>
                </div>
                <ChevronRight size={16} className="ministry-chevron" />
              </button>
            </div>
          )}

          {/* Minha Participação / Disponibilidade — DISPONÍVEL PARA TODOS OS INTEGRANTES */}
          <div className="ministry-section-card">
            <div className="ministry-section-label">
              <CalendarDays size={14} />
              Minha Participação
            </div>
            <button
              className="ministry-action-row-btn"
              onClick={() => navigateSection('disponibilidade')}
              data-testid="navigate-availability-btn"
            >
              <div className="ministry-action-row-left">
                <div className="ministry-action-icon primary">
                  <CalendarDays size={18} />
                </div>
                <div>
                  <div className="ministry-action-title">Minha Disponibilidade</div>
                  <div className="ministry-action-desc">Cadastre períodos em que não poderá participar das escalas</div>
                </div>
              </div>
              <ChevronRight size={16} className="ministry-chevron" />
            </button>
          </div>

          {/* Disponibilidade da Equipe — EXCLUSIVO PARA ADMINISTRADORES (Phase 6D-1) */}
          {userRole === 'admin' && (
            <div className="ministry-section-card">
              <div className="ministry-section-label">
                <CalendarDays size={14} />
                Planejamento de Escalas
              </div>
              <button
                className="ministry-action-row-btn"
                onClick={() => navigateSection('disponibilidade-equipe')}
                data-testid="navigate-admin-availability-btn"
              >
                <div className="ministry-action-row-left">
                  <div className="ministry-action-icon primary">
                    <CalendarDays size={18} />
                  </div>
                  <div>
                    <div className="ministry-action-title">Disponibilidade da Equipe</div>
                    <div className="ministry-action-desc">Consulte períodos de ausência dos integrantes para planejamento de escalas</div>
                  </div>
                </div>
                <ChevronRight size={16} className="ministry-chevron" />
              </button>
            </div>
          )}

          {/* Configurações: Equipes (active) + future buttons (disabled) */}
          <div className="ministry-section-card">
            <div className="ministry-section-label">
              <Layers size={14} />
              Configurações
            </div>
            {/* Equipes — ACTIVE */}
            <button className="ministry-action-row-btn" onClick={() => navigateSection('equipes')}>
              <div className="ministry-action-row-left">
                <div className="ministry-action-icon primary">
                  <Users size={18} />
                </div>
                <div>
                  <div className="ministry-action-title">Equipes</div>
                  <div className="ministry-action-desc">Gerencie equipes dentro do ministério</div>
                </div>
              </div>
              <ChevronRight size={16} className="ministry-chevron" />
            </button>
            {/* Funções — ACTIVE */}
            <button className="ministry-action-row-btn" onClick={() => navigateSection('funcoes')}>
              <div className="ministry-action-row-left">
                <div className="ministry-action-icon primary">
                  <Shield size={18} />
                </div>
                <div>
                  <div className="ministry-action-title">Funções</div>
                  <div className="ministry-action-desc">Tipos de funções dos membros</div>
                </div>
              </div>
              <ChevronRight size={16} className="ministry-chevron" />
            </button>
            {/* Classificações — ACTIVE */}
            <button className="ministry-action-row-btn" onClick={() => navigateSection('classificacoes')}>
              <div className="ministry-action-row-left">
                <div className="ministry-action-icon primary">
                  <Tag size={18} />
                </div>
                <div>
                  <div className="ministry-action-title">Classificações</div>
                  <div className="ministry-action-desc">Classifique as músicas do repertório</div>
                </div>
              </div>
              <ChevronRight size={16} className="ministry-chevron" />
            </button>
            {/* Administradores — ACTIVE */}
            {userRole === 'admin' && (
              <button className="ministry-action-row-btn" onClick={() => navigateSection('administradores')}>
                <div className="ministry-action-row-left">
                  <div className="ministry-action-icon primary">
                    <User size={18} />
                  </div>
                  <div>
                    <div className="ministry-action-title">Administradores</div>
                    <div className="ministry-action-desc">Defina quem são os administradores</div>
                  </div>
                </div>
                <ChevronRight size={16} className="ministry-chevron" />
              </button>
            )}
            {/* Modelos de Roteiro — ACTIVE */}
            <button className="ministry-action-row-btn" onClick={() => navigateSection('modelos')}>
              <div className="ministry-action-row-left">
                <div className="ministry-action-icon primary">
                  <Layers size={18} />
                </div>
                <div>
                  <div className="ministry-action-title">Modelos de Roteiro</div>
                  <div className="ministry-action-desc">Modelos de roteiro usados na escala</div>
                </div>
              </div>
              <ChevronRight size={16} className="ministry-chevron" />
            </button>
            {/* Exercícios vocais M21 — ACTIVE */}
            <button
              type="button"
              className="ministry-action-row-btn"
              onClick={() => {
                if (onNavigateToVocal) {
                  onNavigateToVocal();
                } else {
                  navigate('/exercicios-vocais');
                }
              }}
              aria-label="Abrir exercícios vocais"
            >
              <div className="ministry-action-row-left">
                <div className="ministry-action-icon primary">
                  <Music size={18} aria-hidden="true" />
                </div>
                <div>
                  <div className="ministry-action-title">Exercícios vocais</div>
                  <div className="ministry-action-desc">Aquecimento vocal e treino guiado com piano</div>
                </div>
              </div>
              <ChevronRight size={16} className="ministry-chevron" />
            </button>
            {onNavigateToMinistryAudio && (
              <button type="button" className="ministry-action-row-btn" onClick={onNavigateToMinistryAudio}>
                <div className="ministry-action-row-left">
                  <div className="ministry-action-icon primary"><Music size={18} aria-hidden="true" /></div>
                  <div>
                    <div className="ministry-action-title">Biblioteca Ministerial</div>
                    <div className="ministry-action-desc">Gravações de seis faixas compartilhadas no ministério</div>
                  </div>
                </div>
                <ChevronRight size={16} className="ministry-chevron" aria-hidden="true" />
              </button>
            )}
            {/* Pacotes de ensaio locais — ACTIVE */}
            <button
              type="button"
              className="ministry-action-row-btn"
              data-testid="navigate-rehearsal-packages-btn"
              onClick={() => navigate('/pacotes-ensaio')}
              aria-label="Abrir pacotes de ensaio locais"
            >
              <div className="ministry-action-row-left">
                <div className="ministry-action-icon primary">
                  <HardDrive size={18} aria-hidden="true" />
                </div>
                <div>
                  <div className="ministry-action-title">Pacotes de ensaio locais</div>
                  <div className="ministry-action-desc">Importar e gerenciar pacotes .louvaio-rehearsal.zip offline</div>
                </div>
              </div>
              <ChevronRight size={16} className="ministry-chevron" />
            </button>
            {/* Plano e assinatura — ACTIVE */}
            <button className="ministry-action-row-btn" onClick={() => navigateSection('plano')}>
              <div className="ministry-action-row-left">
                <div className="ministry-action-icon primary">
                  <Sparkles size={18} />
                </div>
                <div>
                  <div className="ministry-action-title">Plano e assinatura</div>
                  <div className="ministry-action-desc">Consulte limites, quotas e detalhes do seu plano</div>
                </div>
              </div>
              <ChevronRight size={16} className="ministry-chevron" />
            </button>
            {/* WhatsApp — ACTIVE */}
            <button
              className="ministry-action-row-btn"
              onClick={() => navigateSection('whatsapp')}
              data-testid="navigate-whatsapp-btn"
            >
              <div className="ministry-action-row-left">
                <div className="ministry-action-icon primary">
                  <MessageSquare size={18} />
                </div>
                <div>
                  <div className="ministry-action-title">WhatsApp</div>
                  <div className="ministry-action-desc">Status da conexão de notificações via WhatsApp</div>
                </div>
              </div>
              <ChevronRight size={16} className="ministry-chevron" />
            </button>
            {/* Future buttons — DISABLED */}
            {futureButtons.map((btn) => (
              <button key={btn.label} className="ministry-action-row-btn disabled" disabled>
                <div className="ministry-action-row-left">
                  <div className="ministry-action-icon neutral">
                    <btn.icon size={18} />
                  </div>
                  <div>
                    <div className="ministry-action-title">
                      {btn.label}
                      <span className="ministry-soon-badge">Em breve</span>
                    </div>
                    <div className="ministry-action-desc">{btn.description}</div>
                  </div>
                </div>
                <ChevronRight size={16} className="ministry-chevron" />
              </button>
            ))}
          </div>

          {/* Danger zone */}
          <div className="ministry-section-card danger-zone">
            <div className="ministry-section-label danger">
              <Trash2 size={14} />
              Zona de Perigo
            </div>

            {!isOwner && (
              <button
                className="ministry-danger-row-btn leave"
                onClick={() => setShowLeaveConfirm(true)}
              >
                <LogOut size={16} />
                <div>
                  <div className="ministry-action-title">Sair do Ministério</div>
                  <div className="ministry-action-desc">Você perderá o acesso ao {activeMinistry.name}</div>
                </div>
              </button>
            )}

            {userRole === 'admin' && (
              <button
                className="ministry-danger-row-btn delete"
                onClick={() => setShowDeleteConfirm(true)}
              >
                <Trash2 size={16} />
                <div>
                  <div className="ministry-action-title">Excluir Ministério</div>
                  <div className="ministry-action-desc">Esta ação é permanente e não pode ser desfeita</div>
                </div>
              </button>
            )}
          </div>
        </div>
      )}

      {/* ── MEMBROS ── */}
      {activeTab === 'members' && (
        <div className="ministry-members-panel animate-fade-in">
          <div className="ministry-members-header">
            <span className="ministry-members-count">
              {loadingMembers ? '...' : `${members.length} membro(s)`}
            </span>
            {userRole === 'admin' && (
              <div style={{ position: 'relative' }}>
                <button
                  ref={addBtnRef}
                  className="btn btn-primary"
                  style={{ gap: '8px', padding: '10px 18px', fontSize: '0.88rem', minHeight: '44px', borderRadius: '10px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                  onClick={() => setShowAddOptions(!showAddOptions)}
                >
                  <Plus size={18} />
                  <span>Adicionar Membro</span>
                </button>
                {showAddOptions && (
                  <div className="member-add-dropdown" style={{ right: 0, top: '100%', minWidth: '180px', zIndex: 20 }}>
                    <button
                      className="member-add-option"
                      onClick={() => {
                        setShowAddOptions(false);
                        onGenerateInvite();
                      }}
                      style={{ minHeight: '44px', padding: '10px 16px', display: 'flex', alignItems: 'center', gap: '10px' }}
                    >
                      <Copy size={16} />
                      <span>Criar Convite</span>
                    </button>
                    <button
                      className="member-add-option"
                      onClick={() => {
                        setShowAddOptions(false);
                        setShowAddManualModal(true);
                      }}
                      style={{ minHeight: '44px', padding: '10px 16px', display: 'flex', alignItems: 'center', gap: '10px' }}
                    >
                      <User size={16} />
                      <span>Adicionar Manualmente</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {loadingMembers ? (
            <div className="ministry-members-list" style={{ marginTop: '16px' }}>
              {[1, 2, 3].map((i) => (
                <div key={i} className="shimmer member-card-shimmer" style={{ height: '72px', borderRadius: '12px', marginBottom: '12px' }} />
              ))}
            </div>
          ) : members.length === 0 ? (
            <div className="empty-state" style={{ minHeight: '260px', marginTop: '16px', background: 'var(--surface-color)', borderRadius: 'var(--border-radius-lg)', padding: '32px', textAlign: 'center' }}>
              <div className="empty-icon" style={{ fontSize: '3rem', marginBottom: '12px' }}>👥</div>
              <div className="empty-title" style={{ fontWeight: 700, fontSize: '1.1rem' }}>Nenhum membro cadastrado</div>
              <div className="empty-desc" style={{ color: 'var(--text-secondary)', fontSize: '0.88rem', marginTop: '4px' }}>Gere um código de convite ou adicione membros manualmente.</div>
            </div>
          ) : (
            <div className="ministry-members-list" style={{ marginTop: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {members.map((member) => (
                <div key={member.id} className="member-card" style={{ display: 'flex', alignItems: 'center', gap: '14px', padding: '14px 16px', borderRadius: '12px', background: 'var(--surface-color)', border: '1px solid var(--border-color)', minHeight: '64px' }}>
                  <div className="member-card-avatar" style={{ width: '44px', height: '44px', borderRadius: '50%', background: 'var(--surface-variant)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.9rem', fontWeight: 700, color: 'var(--text-primary)', flexShrink: 0 }}>
                    {getInitials(member.name)}
                  </div>
                  <div className="member-card-info" style={{ flex: 1, minWidth: 0 }}>
                    <div className="member-card-name" style={{ fontWeight: 700, fontSize: '0.95rem', display: 'flex', alignItems: 'flex-start', gap: '6px', flexWrap: 'wrap', minWidth: 0 }}>
                      <span style={{ minWidth: 0, maxWidth: '100%', overflowWrap: 'anywhere' }}>{member.name}</span>
                      {member.isManual && (
                        <span className="member-manual-badge" style={{ fontSize: '0.7rem', padding: '2px 6px', borderRadius: '4px', background: 'var(--surface-variant)', color: 'var(--text-secondary)' }}>Manual</span>
                      )}
                    </div>
                    <div className="member-card-email" style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: '2px', display: 'flex', alignItems: 'flex-start', gap: '4px', minWidth: 0 }}>
                      <AtSign size={12} style={{ flexShrink: 0, marginTop: '2px' }} />
                      <span>{member.email || '—'}</span>
                    </div>
                    {member.birthDate && (
                      <div className="member-card-birth" style={{ fontSize: '0.78rem', color: 'var(--text-tertiary)', marginTop: '2px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                        <CalendarDays size={12} />
                        <span>{formatDateBR(member.birthDate)}</span>
                      </div>
                    )}
                    {(() => {
                      const assignedIds = member.roleIds || member.role_ids || [];
                      const memberFunctions = assignedIds
                        .map((rId) => availableRoles.find((r) => r.id === rId))
                        .filter(Boolean);
                      if (memberFunctions.length === 0) return null;
                      return (
                        <div className="member-card-functions-row" style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginTop: '6px' }}>
                          {memberFunctions.map((fn) => (
                            <span key={fn!.id} className="member-function-tag" style={{ fontSize: '0.75rem', padding: '2px 6px', borderRadius: '6px', background: 'var(--primary-surface)', color: 'var(--primary-light)', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                              <span>{fn!.icon || '🎵'}</span>
                              <span>{fn!.name}</span>
                            </span>
                          ))}
                        </div>
                      );
                    })()}
                  </div>
                  <div className="member-card-right" style={{ display: 'flex', alignItems: 'center', gap: '10px', flexShrink: 0 }}>
                    <span className={`member-role-badge ${member.role}`} style={{ fontSize: '0.78rem', fontWeight: 600, padding: '4px 8px', borderRadius: '6px' }}>
                      {member.role === 'admin' ? 'Admin' : 'Integrante'}
                    </span>
                    {userRole === 'admin' && (
                      <div style={{ position: 'relative' }}>
                        <button
                          className="member-menu-btn"
                          onClick={() => setOpenMenuId(openMenuId === member.id ? null : member.id)}
                          title="Opções"
                          style={{ width: '44px', height: '44px', minWidth: '44px', minHeight: '44px', display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: '10px' }}
                        >
                          <MoreVertical size={18} />
                        </button>
                        {openMenuId === member.id && (
                          <div className="member-menu-dropdown" style={{ right: 0, top: '100%', minWidth: '160px', zIndex: 20 }}>
                            {member.isManual && (
                              <button
                                className="member-menu-item"
                                onClick={() => {
                                  setManualAvailabilityMember(member);
                                  setOpenMenuId(null);
                                }}
                                style={{ minHeight: '44px', padding: '10px 14px', display: 'flex', alignItems: 'center', gap: '8px' }}
                              >
                                <CalendarDays size={16} />
                                <span>Gerenciar indisponibilidade</span>
                              </button>
                            )}
                            <button
                              className="member-menu-item"
                              onClick={() => handleOpenEditMember(member)}
                              style={{ minHeight: '44px', padding: '10px 14px', display: 'flex', alignItems: 'center', gap: '8px' }}
                            >
                              <Edit2 size={16} />
                              <span>Editar Membro</span>
                            </button>
                            <button
                              className="member-menu-item danger"
                              onClick={() => handleRemoveMember(member)}
                              style={{ minHeight: '44px', padding: '10px 14px', display: 'flex', alignItems: 'center', gap: '8px' }}
                            >
                              <Trash2 size={16} />
                              <span>Remover</span>
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ── MODAL: Edit member ── */}
      {editingMember && (
        <div className="modal-overlay" onClick={() => !savingEdit && setEditingMember(null)}>
          <div
            ref={editModalRef}
            className="modal-content"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ministry-edit-member-title"
            style={{ maxWidth: '480px' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <div id="ministry-edit-member-title" className="modal-title">Editar Membro</div>
              <button
                type="button"
                className="action-icon-btn"
                onClick={() => setEditingMember(null)}
                disabled={savingEdit}
                aria-label="Fechar modal de edição de membro"
              >
                ✕
              </button>
            </div>
            <form onSubmit={handleSaveEditMember} className="login-form" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <FloatingInput
                label="Nome Completo *"
                value={editForm.name}
                onChange={(e) => setEditForm((f) => ({ ...f, name: e.target.value }))}
                required
                autoFocus
              />

              <FloatingInput
                label="E-mail *"
                type="email"
                value={editForm.email}
                onChange={(e) => setEditForm((f) => ({ ...f, email: e.target.value }))}
                required
              />

              <FloatingInput
                label="Data de Nascimento (Opcional)"
                type="date"
                value={editForm.birthDate}
                onChange={(e) => setEditForm((f) => ({ ...f, birthDate: e.target.value }))}
              />

              {/* Papel no Ministério */}
              <div className="form-group">
                <label>Papel no Ministério</label>
                <div style={{ display: 'flex', gap: '10px' }}>
                  {(['member', 'admin'] as const).map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setEditForm((f) => ({ ...f, role: r }))}
                      className={`role-select-btn ${editForm.role === r ? 'active' : ''}`}
                    >
                      {editForm.role === r && <CheckCircle size={14} />}
                      {r === 'admin' ? 'Administrador' : 'Integrante'}
                    </button>
                  ))}
                </div>
              </div>

              {/* Botão: Selecionar Funções */}
              <div className="form-group" style={{ marginTop: '14px' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
                  <label style={{ margin: 0 }}>Funções do Integrante</label>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ fontSize: '0.8rem', padding: '6px 12px' }}
                    onClick={() => setShowRolesSection(!showRolesSection)}
                  >
                    <Tag size={14} />
                    {showRolesSection ? 'Ocultar Funções' : 'Selecionar Funções'}
                  </button>
                </div>

                {/* Badges das funções selecionadas */}
                <div className="member-roles-badges-row" style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', minHeight: '32px', alignItems: 'center' }}>
                  {editForm.roleIds.length === 0 ? (
                    <span style={{ fontSize: '0.8rem', color: 'var(--text-tertiary)' }}>Nenhuma função atribuída</span>
                  ) : (
                    editForm.roleIds.map((rId) => {
                      const rObj = availableRoles.find((r) => r.id === rId);
                      return (
                        <span key={rId} className="member-role-badge">
                          <span>{rObj?.icon || '🎵'}</span>
                          <span>{rObj?.name || 'Função'}</span>
                          <button
                            type="button"
                            className="badge-remove-btn"
                            aria-label={`Remover função ${rObj?.name || 'atribuída'}`}
                            onClick={() =>
                              setEditForm((f) => ({ ...f, roleIds: f.roleIds.filter((id) => id !== rId) }))
                            }
                          >
                            ✕
                          </button>
                        </span>
                      );
                    })
                  )}
                </div>

                {/* Grid de seleção de funções */}
                {showRolesSection && (
                  <div className="roles-picker-container" style={{ marginTop: '10px', padding: '12px', background: 'var(--surface-elevated)', borderRadius: 'var(--border-radius-md)', border: '1px solid var(--border-color)' }}>
                    <p style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginBottom: '8px' }}>
                      Clique nas funções para ativar/desativar para este integrante:
                    </p>
                    {availableRoles.length === 0 ? (
                      <p style={{ fontSize: '0.8rem', color: 'var(--text-tertiary)' }}>Nenhuma função cadastrada neste ministério.</p>
                    ) : (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', maxHeight: '180px', overflowY: 'auto' }}>
                        {availableRoles.map((role) => {
                          const isSelected = editForm.roleIds.includes(role.id);
                          return (
                            <button
                              key={role.id}
                              type="button"
                              className={`role-chip-btn ${isSelected ? 'selected' : ''}`}
                              onClick={() => {
                                setEditForm((f) => ({
                                  ...f,
                                  roleIds: isSelected
                                    ? f.roleIds.filter((id) => id !== role.id)
                                    : [...f.roleIds, role.id],
                                }));
                              }}
                            >
                              <span>{role.icon || '🎵'}</span>
                              <span>{role.name}</span>
                              {isSelected && <Check size={12} />}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Botão: Alterar Senha */}
              <div className="form-group" style={{ marginTop: '14px' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <label style={{ margin: 0 }}>Segurança de Acesso</label>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ fontSize: '0.8rem', padding: '6px 12px' }}
                    onClick={() => setShowPasswordSection(!showPasswordSection)}
                  >
                    <Shield size={14} />
                    {showPasswordSection ? 'Cancelar Alteração de Senha' : 'Alterar Senha'}
                  </button>
                </div>

                {showPasswordSection && (
                  <div style={{ marginTop: '10px', padding: '12px', background: 'var(--surface-elevated)', borderRadius: 'var(--border-radius-md)', border: '1px solid var(--border-color)' }}>
                    <div className="form-group" style={{ marginBottom: 0 }}>
                      <label style={{ fontSize: '0.8rem' }}>Nova Senha</label>
                      <input
                        type="password"
                        className="input-field"
                        placeholder="Digite a nova senha (mínimo 6 caracteres)..."
                        value={editForm.password}
                        onChange={(e) => setEditForm((f) => ({ ...f, password: e.target.value }))}
                        minLength={6}
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Form Actions */}
              <div className="form-actions" style={{ marginTop: '20px' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setEditingMember(null)}>
                  Cancelar
                </button>
                <button type="submit" className="btn btn-primary" disabled={savingEdit}>
                  {savingEdit ? 'Salvando...' : 'Salvar Alterações'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── MODAL: Add member manually ── */}
      {showAddManualModal && (
        <div className="modal-overlay" onClick={() => !savingManual && setShowAddManualModal(false)}>
          <div
            ref={manualModalRef}
            className="modal-content"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ministry-add-manual-title"
            style={{ maxWidth: '460px' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <div id="ministry-add-manual-title" className="modal-title">Adicionar Membro Manualmente</div>
              <button
                type="button"
                className="action-icon-btn"
                onClick={() => setShowAddManualModal(false)}
                disabled={savingManual}
                aria-label="Fechar modal de adicionar membro"
              >
                ✕
              </button>
            </div>
            <form onSubmit={handleAddManual} className="login-form" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <FloatingInput
                label="Nome Completo *"
                value={manualForm.name}
                onChange={(e) => setManualForm((f) => ({ ...f, name: e.target.value }))}
                required
                autoFocus
              />

              <FloatingInput
                label="E-mail *"
                type="email"
                value={manualForm.email}
                onChange={(e) => setManualForm((f) => ({ ...f, email: e.target.value }))}
                required
              />

              <FloatingInput
                label="Data de Nascimento (Opcional)"
                type="date"
                value={manualForm.birthDate}
                onChange={(e) => setManualForm((f) => ({ ...f, birthDate: e.target.value }))}
              />
              <div className="form-group">
                <label>Papel no Ministério</label>
                <div style={{ display: 'flex', gap: '10px' }}>
                  {(['member', 'admin'] as const).map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setManualForm((f) => ({ ...f, role: r }))}
                      className={`role-select-btn ${manualForm.role === r ? 'active' : ''}`}
                    >
                      {manualForm.role === r && <CheckCircle size={14} />}
                      {r === 'admin' ? 'Administrador' : 'Integrante'}
                    </button>
                  ))}
                </div>
              </div>
              <div className="form-actions">
                <button type="button" className="btn btn-secondary" onClick={() => setShowAddManualModal(false)}>
                  Cancelar
                </button>
                <button type="submit" className="btn btn-primary" disabled={savingManual}>
                  {savingManual ? 'Salvando...' : 'Adicionar Membro'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── MODAL: Leave confirmation ── */}
      {showLeaveConfirm && (
        <div className="modal-overlay" onClick={() => setShowLeaveConfirm(false)}>
          <div
            ref={leaveModalRef}
            className="modal-content"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ministry-leave-confirm-title"
            style={{ maxWidth: '400px' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <div id="ministry-leave-confirm-title" className="modal-title" style={{ color: 'var(--warning-color)' }}>
                <LogOut size={18} />
                Sair do Ministério
              </div>
              <button
                type="button"
                className="action-icon-btn"
                onClick={() => setShowLeaveConfirm(false)}
                aria-label="Fechar confirmação de saída"
              >
                ✕
              </button>
            </div>
            <p style={{ color: 'var(--text-secondary)', lineHeight: 1.6, margin: '12px 0 24px' }}>
              Você vai sair de <strong style={{ color: 'var(--text-primary)' }}>{activeMinistry.name}</strong>.
              Você perderá o acesso ao repertório e escalas deste ministério.
              Para voltar, precisará de um novo convite.
            </p>
            <div className="form-actions">
              <button className="btn btn-secondary" onClick={() => setShowLeaveConfirm(false)}>
                Cancelar
              </button>
              <button className="btn" style={{ backgroundColor: 'var(--warning-color)', color: 'var(--text-on-accent)' }} onClick={handleLeave}>
                Sair do Ministério
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL: Delete confirmation ── */}
      {showDeleteConfirm && (
        <div className="modal-overlay" onClick={() => { setShowDeleteConfirm(false); setDeleteConfirmText(''); }}>
          <div
            ref={deleteModalRef}
            className="modal-content"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ministry-delete-confirm-title"
            style={{ maxWidth: '440px' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <div id="ministry-delete-confirm-title" className="modal-title" style={{ color: 'var(--error-color)' }}>
                <Trash2 size={18} />
                Excluir Ministério
              </div>
              <button
                type="button"
                className="action-icon-btn"
                onClick={() => { setShowDeleteConfirm(false); setDeleteConfirmText(''); }}
                aria-label="Fechar confirmação de exclusão"
              >
                ✕
              </button>
            </div>
            <div style={{ margin: '12px 0' }}>
              <p style={{ color: 'var(--text-secondary)', lineHeight: 1.6, marginBottom: '16px' }}>
                Esta ação é <strong style={{ color: 'var(--error-color)' }}>permanente e irreversível</strong>.
                Todos os dados — membros, convites, escalas e repertório — serão perdidos.
              </p>
              <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginBottom: '8px' }}>
                Digite <strong style={{ color: 'var(--text-primary)' }}>{activeMinistry.name}</strong> para confirmar:
              </p>
              <input
                className="input-field"
                placeholder={activeMinistry.name}
                value={deleteConfirmText}
                onChange={(e) => setDeleteConfirmText(e.target.value)}
              />
            </div>
            <div className="form-actions">
              <button className="btn btn-secondary" onClick={() => { setShowDeleteConfirm(false); setDeleteConfirmText(''); }}>
                Cancelar
              </button>
              <button
                className="btn"
                style={{
                  backgroundColor: deleteConfirmText === activeMinistry.name ? 'var(--error-color)' : 'var(--surface-variant)',
                  color: deleteConfirmText === activeMinistry.name ? 'var(--text-on-accent)' : 'var(--text-secondary)',
                  cursor: deleteConfirmText === activeMinistry.name ? 'pointer' : 'not-allowed',
                }}
                disabled={deleteConfirmText !== activeMinistry.name}
                onClick={handleDelete}
              >
                Excluir Permanentemente
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL: Manual member availability (Phase 6D-2) ── */}
      {manualAvailabilityMember && (
        <ManualMemberAvailabilityModal
          ministryId={activeMinistry.id}
          member={{
            id: manualAvailabilityMember.id,
            name: manualAvailabilityMember.name,
            isManual: manualAvailabilityMember.isManual,
          }}
          onClose={() => setManualAvailabilityMember(null)}
          showToast={showToast}
        />
      )}

      <ConfirmDialog
        isOpen={Boolean(removingMember)}
        title="Remover membro"
        message={removingMember ? `Remover "${removingMember.name}" do ministério?` : ''}
        confirmLabel="Remover"
        tone="danger"
        busy={removingMemberBusy}
        onConfirm={confirmRemoveMember}
        onCancel={() => {
          if (!removingMemberBusy) setRemovingMember(null);
        }}
      />

      {/* Close menus on outside click */}
      {(openMenuId || showAddOptions) && (
        <div
          style={{ position: 'fixed', inset: 0, zIndex: 5 }}
          onClick={() => { setOpenMenuId(null); setShowAddOptions(false); }}
        />
      )}
    </div>
  );
}
