import React, { useEffect, useId, useRef, useState } from 'react';
import {
  AudioLines,
  BarChart3,
  BookOpen,
  Building2,
  Calendar,
  ChevronDown,
  FilePenLine,
  HardDrive,
  Home,
  KeyRound,
  Menu,
  Music,
  Plus,
  UserPlus,
} from 'lucide-react';
import type { Group, GroupRole } from '../types';
import type { MainModuleType } from '../routing';
import { localRehearsalPackagesEnabled } from '../config/features';
import { Avatar } from '../profile/Avatar';
import '../styles/app-nav.css';

export type SidebarDestination = MainModuleType | 'packages';

interface AppSidebarProps {
  open: boolean;
  onToggle: () => void;
  user: { name: string; email: string; avatarVersion?: string };
  onOpenProfile?: () => void;
  groups: Group[];
  activeGroup: Group | null;
  userRole: GroupRole;
  current: SidebarDestination;
  onNavigate: (destination: SidebarDestination) => void;
  onSelectGroup: (group: Group) => void;
  onCreateGroup: () => void;
  onJoinGroup: () => void;
  onGenerateInvite: () => void;
  onLogout: () => void;
  onShowLicenses: () => void;
}

const ITEMS: Array<{ id: SidebarDestination; label: string; icon: typeof Home; testId?: string }> = [
  { id: 'dashboard', label: 'Início', icon: Home },
  { id: 'schedules', label: 'Escalas', icon: Calendar },
  { id: 'repertoire', label: 'Repertório', icon: Music },
  { id: 'cifrador', label: 'Cifras', icon: FilePenLine },
  { id: 'vocal', label: 'Ensaio', icon: AudioLines },
  { id: 'preparation', label: 'Estudos', icon: BookOpen },
  { id: 'reports', label: 'Relatórios', icon: BarChart3 },
  { id: 'packages', label: 'Pacotes de ensaio', icon: HardDrive, testId: 'sidebar-rehearsal-packages-btn' },
  { id: 'ministry', label: 'Ministério', icon: Building2 },
];

const initials = (name: string) =>
  name.trim().split(/\s+/).slice(0, 2).map((word) => word.charAt(0)).join('').toUpperCase();

export function AppSidebar({
  open,
  onToggle,
  user,
  groups,
  activeGroup,
  userRole,
  current,
  onNavigate,
  onSelectGroup,
  onCreateGroup,
  onJoinGroup,
  onGenerateInvite,
  onLogout,
  onShowLicenses,
  onOpenProfile,
}: AppSidebarProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuId = useId();
  const menuRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setMenuOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen]);

  const runAndClose = (action: () => void) => {
    setMenuOpen(false);
    action();
  };

  const handleLicenses = (event: React.MouseEvent) => {
    // Modified clicks keep opening a new tab or window.
    if (event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    onShowLicenses();
  };

  return (
    <aside className={`app-sidebar no-print ${open ? '' : 'app-sidebar--collapsed'}`}>
      <div className="app-sidebar__inner">
      <div className="app-sidebar__brand">
        {open && <span className="app-sidebar__wordmark">LouvAIO</span>}
        <button
          type="button"
          className="app-sidebar__toggle"
          onClick={onToggle}
          title={open ? 'Recolher Menu' : 'Expandir Menu'}
          aria-label={open ? 'Recolher menu lateral' : 'Expandir menu lateral'}
        >
          <Menu size={20} strokeWidth={1.8} />
        </button>
      </div>

      {open && (
        <div className="app-sidebar__ministry" ref={menuRef}>
          <button
            ref={triggerRef}
            type="button"
            className="app-sidebar__ministry-trigger"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-controls={menuOpen ? menuId : undefined}
            onClick={() => setMenuOpen((value) => !value)}
          >
            <span className="app-sidebar__badge" aria-hidden="true">
              {activeGroup ? initials(activeGroup.name) : '+'}
            </span>
            <span className="app-sidebar__ministry-text">
              <strong>{activeGroup?.name || 'Nenhum ministério'}</strong>
              {activeGroup && <span>{userRole === 'admin' ? 'Administrador' : 'Integrante'}</span>}
            </span>
            <ChevronDown size={16} strokeWidth={1.8} aria-hidden="true" />
          </button>
          {menuOpen && (
            <div id={menuId} className="app-sidebar__menu" role="menu" aria-label="Ministério">
              {groups.map((group) => (
                <button
                  key={group.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={group.id === activeGroup?.id}
                  onClick={() => runAndClose(() => { if (group.id !== activeGroup?.id) onSelectGroup(group); })}
                >
                  <span className="app-sidebar__menu-name">{group.name}</span>
                </button>
              ))}
              {groups.length > 0 && <hr />}
              <button type="button" role="menuitem" onClick={() => runAndClose(onCreateGroup)}>
                <Plus size={16} strokeWidth={1.8} aria-hidden="true" /> Criar Ministério
              </button>
              <button type="button" role="menuitem" onClick={() => runAndClose(onJoinGroup)}>
                <KeyRound size={16} strokeWidth={1.8} aria-hidden="true" /> Entrar com Código
              </button>
              {activeGroup && userRole === 'admin' && (
                <button type="button" role="menuitem" onClick={() => runAndClose(onGenerateInvite)}>
                  <UserPlus size={16} strokeWidth={1.8} aria-hidden="true" /> Gerar Convite
                </button>
              )}
            </div>
          )}
        </div>
      )}

      <nav className="app-sidebar__nav" aria-label="Principal">
        {ITEMS.filter((item) =>
          (item.id !== 'packages' || localRehearsalPackagesEnabled())
          // Reports are for leaders; the API enforces it too.
          && (item.id !== 'reports' || userRole === 'admin'),
        ).map(({ id, label, icon: Icon, testId }) => (
          <button
            key={id}
            type="button"
            className="app-sidebar__item"
            data-testid={testId}
            aria-current={current === id ? 'page' : undefined}
            title={open ? undefined : label}
            onClick={() => onNavigate(id)}
          >
            <Icon size={20} strokeWidth={1.8} aria-hidden="true" />
            {open && <span>{label}</span>}
          </button>
        ))}
      </nav>

      {open && (
        <div className="app-sidebar__account">
          <div className="app-sidebar__user" title={user.email}>
            <button type="button" className="app-sidebar__profile" onClick={onOpenProfile} aria-label={`Meu perfil, ${user.name}`} title="Meu perfil">
              <Avatar own name={user.name} version={user.avatarVersion} className="app-sidebar__avatar" />
              <span className="app-sidebar__user-name">{user.name}</span>
            </button>
            <button type="button" className="app-sidebar__text-btn" onClick={onLogout} aria-label="Sair da Conta">
              Sair
            </button>
          </div>
          <a className="app-sidebar__text-btn" href="/licencas" onClick={handleLicenses}>
            Licenças de terceiros
          </a>
        </div>
      )}
      </div>
    </aside>
  );
}
