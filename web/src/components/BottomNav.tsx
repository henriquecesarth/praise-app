import React from 'react';
import { AudioLines, Calendar, Home, Music } from 'lucide-react';
import type { MainModuleType } from '../routing';
import '../styles/app-nav.css';

export type { MainModuleType } from '../routing';

interface BottomNavProps {
  currentModule: MainModuleType;
  onSelectModule: (module: MainModuleType) => void;
  upcomingSchedulesCount?: number;
  /** The "Perfil" tab: the account menu with a tab-shaped trigger. */
  profileTab: React.ReactNode;
}

export const BottomNav: React.FC<BottomNavProps> = ({
  currentModule,
  onSelectModule,
  upcomingSchedulesCount = 0,
  profileTab,
}) => {
  const items: Array<{
    id: MainModuleType;
    label: string;
    icon: React.ReactNode;
    badge?: number;
  }> = [
    { id: 'dashboard', label: 'Início', icon: <Home size={22} strokeWidth={1.8} /> },
    {
      id: 'schedules',
      label: 'Escalas',
      icon: <Calendar size={22} strokeWidth={1.8} />,
      badge: upcomingSchedulesCount > 0 ? upcomingSchedulesCount : undefined,
    },
    { id: 'repertoire', label: 'Repertório', icon: <Music size={22} strokeWidth={1.8} /> },
    // Vocal exercises work in production; this becomes the rehearsal hub once the audio library is on.
    { id: 'vocal', label: 'Ensaio', icon: <AudioLines size={22} strokeWidth={1.8} /> },
  ];

  return (
    <nav className="bottom-nav no-print">
      <div className="bottom-nav-container">
        {items.map((item) => {
          const isActive = currentModule === item.id;
          return (
            <button
              type="button"
              key={item.id}
              className={`bottom-nav-item ${isActive ? 'active' : ''}`}
              onClick={() => onSelectModule(item.id)}
              aria-label={item.label}
              aria-current={isActive ? 'page' : undefined}
            >
              <div className="bottom-nav-icon-wrapper">
                {item.icon}
                {item.badge !== undefined && (
                  <span className="bottom-nav-badge">{item.badge}</span>
                )}
              </div>
              <span className="bottom-nav-label">{item.label}</span>
            </button>
          );
        })}
        {profileTab}
      </div>
    </nav>
  );
};
