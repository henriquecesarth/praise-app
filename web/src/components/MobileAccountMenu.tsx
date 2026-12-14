import { useEffect, useId, useRef, useState } from 'react';
import { BarChart3, BookOpen, Building2,ChevronDown, FilePenLine, KeyRound, LogOut, Plus, Scale, User, UserPlus } from 'lucide-react';
import type { Group, GroupRole } from '../types';
import { Avatar } from '../profile/Avatar';

interface MobileAccountMenuProps {
  user: { name: string; email: string; avatarVersion?: string };
  onOpenProfile?: () => void;
  groups: Group[];
  activeGroup: Group | null;
  userRole: GroupRole;
  onSelectGroup: (group: Group) => void;
  onCreateGroup: () => void;
  onJoinGroup: () => void;
  onGenerateInvite: () => void;
  onLogout: () => void;
  onShowLicenses: () => void;
  /** Areas without their own bottom tab. */
  onOpenCifras: () => void;
  onOpenMinistry: () => void;
  onOpenPreparation?: () => void;
  onOpenReports?: () => void;
  /** "tab" renders the trigger as the bottom navigation's Perfil item. */
  variant?: 'header' | 'tab';
  active?: boolean;
}

export function MobileAccountMenu({
  user,
  groups,
  activeGroup,
  userRole,
  onSelectGroup,
  onCreateGroup,
  onJoinGroup,
  onGenerateInvite,
  onLogout,
  onShowLicenses,
  onOpenCifras,
  onOpenMinistry,
  onOpenPreparation,
  onOpenReports,
  onOpenProfile,
  variant = 'header',
  active = false,
}: MobileAccountMenuProps) {
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const firstActionRef = useRef<HTMLSelectElement>(null);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    firstActionRef.current?.focus();
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const runAndClose = (action: () => void) => {
    setOpen(false);
    action();
  };

  return (
    <div className="mobile-account-menu" ref={containerRef}>
      <button
        type="button"
        className={variant === 'tab' ? `bottom-nav-item ${active ? 'active' : ''}` : 'mobile-profile-trigger'}
        aria-label={variant === 'tab' ? 'Perfil' : 'Abrir menu de perfil e ministério'}
        aria-current={variant === 'tab' && active ? 'page' : undefined}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((value) => !value)}
      >
        {variant === 'tab' ? (
          <>
            <span className="bottom-nav-icon-wrapper"><User size={22} strokeWidth={1.8} aria-hidden="true" /></span>
            <span className="bottom-nav-label">Perfil</span>
          </>
        ) : (
          <>
            <Avatar own name={user.name} version={user.avatarVersion} className="mobile-profile-avatar" />
            <ChevronDown size={15} aria-hidden="true" />
          </>
        )}
      </button>

      {open && (
        <div id={menuId} className="mobile-profile-popover" role="menu" aria-label="Perfil e ministério">
          <div className="mobile-profile-identity">
            <Avatar own name={user.name} version={user.avatarVersion} className="mobile-profile-identity__avatar" />
            <div className="mobile-profile-identity__text">
              <strong>{user.name}</strong>
              <span>{user.email}</span>
            </div>
          </div>

          <label className="mobile-ministry-select-label" htmlFor={`${menuId}-ministry`}>
            <Building2 size={16} aria-hidden="true" /> Ministério ativo
          </label>
          <select
            ref={firstActionRef}
            id={`${menuId}-ministry`}
            className="mobile-ministry-select"
            value={activeGroup?.id || ''}
            onChange={(event) => {
              const group = groups.find((item) => item.id === event.target.value);
              if (group) runAndClose(() => onSelectGroup(group));
            }}
          >
            {!activeGroup && <option value="">Nenhum ministério</option>}
            {groups.map((group) => (
              <option key={group.id} value={group.id}>{group.name}</option>
            ))}
          </select>

          <div className="mobile-profile-actions">
            <div className="mobile-profile-group" role="none">
            {onOpenProfile && (
              <button type="button" role="menuitem" onClick={() => runAndClose(onOpenProfile)}>
                <User size={18} aria-hidden="true" /> Meu perfil
              </button>
            )}
            <button type="button" role="menuitem" onClick={() => runAndClose(onOpenCifras)}>
              <FilePenLine size={18} aria-hidden="true" /> Cifras Inteligentes
            </button>
            <button type="button" role="menuitem" onClick={() => runAndClose(onOpenMinistry)}>
              <Building2 size={18} aria-hidden="true" /> Ministério
            </button>
            {onOpenPreparation && (
              <button type="button" role="menuitem" onClick={() => runAndClose(onOpenPreparation)}>
                <BookOpen size={18} aria-hidden="true" /> Estudos
              </button>
            )}
            {onOpenReports && userRole === 'admin' && (
              <button type="button" role="menuitem" onClick={() => runAndClose(onOpenReports)}>
                <BarChart3 size={18} aria-hidden="true" /> Relatórios
              </button>
            )}
            </div>
            <div className="mobile-profile-group" role="none">
            <button type="button" role="menuitem" onClick={() => runAndClose(onCreateGroup)}>
              <Plus size={18} aria-hidden="true" /> Criar ministério
            </button>
            <button type="button" role="menuitem" onClick={() => runAndClose(onJoinGroup)}>
              <KeyRound size={18} aria-hidden="true" /> Entrar com código
            </button>
            {activeGroup && userRole === 'admin' && (
              <button type="button" role="menuitem" onClick={() => runAndClose(onGenerateInvite)}>
                <UserPlus size={18} aria-hidden="true" /> Gerar convite
              </button>
            )}
            </div>
            <div className="mobile-profile-group" role="none">
            <button type="button" role="menuitem" onClick={() => runAndClose(onShowLicenses)}>
              <Scale size={18} aria-hidden="true" /> Licenças de terceiros
            </button>
            <button type="button" role="menuitem" className="danger" onClick={() => runAndClose(onLogout)}>
              <LogOut size={18} aria-hidden="true" /> Sair da conta
            </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
