import React, { useState } from 'react';
import { Plus } from 'lucide-react';
import { Song, GroupRole } from '../types';
import { ScheduleItem } from './CreateScheduleModal';
import { formatScheduleDateTimePtBR, formatTimePtBR } from '../utils/locale';
import {
  compareSchedules,
  dateBlock,
  findUserParticipant,
  isUpcomingSchedule,
  participantFunction,
  presenceStatus,
  type PresenceStatus,
} from '../utils/scheduleSummary';
import { useMemberFunctions } from './scheduleHooks';
import '../styles/home-schedules.css';

interface SchedulesViewProps {
  groupId: string;
  userRole: GroupRole;
  allSongs: Song[];
  schedules: ScheduleItem[];
  currentUserId?: string;
  currentUserName?: string;
  /** Theme toggle and account menu, shown beside the title. */
  headerActions?: React.ReactNode;
  onCreateSchedule: () => void;
  onSelectSchedule: (schedule: ScheduleItem) => void;
}

const STATUS_LABEL: Record<PresenceStatus, string> = {
  confirmed: 'Confirmado',
  declined: 'Recusado',
  pending: 'Pendente',
};

export const SchedulesView: React.FC<SchedulesViewProps> = ({
  groupId,
  userRole,
  schedules,
  currentUserId,
  currentUserName,
  headerActions,
  onCreateSchedule,
  onSelectSchedule,
}) => {
  const [activeTab, setActiveTab] = useState<'proximas' | 'anteriores'>('proximas');
  const functions = useMemberFunctions(groupId);

  const upcomingSchedules = schedules.filter((s) => isUpcomingSchedule(s.date)).sort(compareSchedules);
  const pastSchedules = schedules.filter((s) => !isUpcomingSchedule(s.date)).sort((a, b) => compareSchedules(b, a));
  const displayedSchedules = activeTab === 'proximas' ? upcomingSchedules : pastSchedules;

  return (
    <div className="lv-page lv-page--narrow">
      <header className="lv-head">
        <div className="lv-head__titles">
          <h1 className="lv-title">Escalas</h1>
        </div>
        <div className="lv-head__actions">
          {userRole === 'admin' && (
            <button
              type="button"
              className="lv-btn lv-btn--accent lv-btn--icon"
              onClick={onCreateSchedule}
              title="Criar Escala"
              aria-label="Criar Escala"
            >
              <Plus size={20} strokeWidth={1.8} />
            </button>
          )}
        </div>
        <div className="lv-head__account">{headerActions}</div>
      </header>

      <div className="lv-segmented" role="tablist" aria-label="Filtrar escalas">
        <button type="button" role="tab" aria-selected={activeTab === 'proximas'} onClick={() => setActiveTab('proximas')}>
          Próximas ({upcomingSchedules.length})
        </button>
        <button type="button" role="tab" aria-selected={activeTab === 'anteriores'} onClick={() => setActiveTab('anteriores')}>
          Passadas ({pastSchedules.length})
        </button>
      </div>

      {displayedSchedules.length > 0 ? (
        <ul className="lv-cards">
          {displayedSchedules.map((schedule, index) => {
            const block = dateBlock(schedule.date);
            const participant = findUserParticipant(schedule, currentUserId, currentUserName);
            const status = participant && schedule.requireConfirmation ? presenceStatus(participant) : null;
            const songCount = schedule.songs.length;
            const info = [
              formatTimePtBR(schedule.time),
              participant ? participantFunction(participant, functions) : '',
              songCount > 0 ? `${songCount} ${songCount === 1 ? 'música' : 'músicas'}` : '',
            ].filter(Boolean).join(' · ');
            const confirmations = schedule.requireConfirmation && schedule.participants.length > 0
              ? `${schedule.participants.filter((p) => presenceStatus(p) === 'confirmed').length}/${schedule.participants.length} confirmados`
              : '';

            return (
              <li key={schedule.id}>
                <button
                  type="button"
                  className="lv-schedule"
                  onClick={() => onSelectSchedule(schedule)}
                  aria-label={[
                    `Abrir escala ${schedule.title}, ${formatScheduleDateTimePtBR(schedule.date, schedule.time)}`,
                    status ? STATUS_LABEL[status] : '',
                    confirmations,
                    schedule.isVisible ? '' : 'Privado',
                  ].filter(Boolean).join(', ')}
                >
                  <span className={`lv-date ${activeTab === 'proximas' && index === 0 ? 'lv-date--next' : ''}`}>
                    <span className="lv-date__weekday">{block.weekday}</span>
                    <span className="lv-date__day">{block.day}</span>
                    <span className="lv-date__month">{block.month}</span>
                  </span>
                  <span className="lv-schedule__text">
                    <span className="lv-schedule__title">{schedule.title}</span>
                    <span className="lv-muted">{info}</span>
                    {confirmations && <span className="lv-muted">{confirmations}</span>}
                  </span>
                  <span className="lv-schedule__side">
                    {status && <span className={`lv-pill lv-pill--${status}`}>{STATUS_LABEL[status]}</span>}
                    {!schedule.isVisible && <span className="lv-chip">Privado</span>}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="lv-card lv-empty">
          <div className="lv-section__title">
            {activeTab === 'proximas' ? 'Nenhuma próxima escala agendada' : 'Nenhuma escala anterior registrada'}
          </div>
          <p className="lv-muted">
            {activeTab !== 'proximas'
              ? 'As escalas passadas ficarão arquivadas aqui para consulta.'
              : userRole === 'admin'
                ? 'Crie a escala do próximo culto.'
                : 'Quando a liderança publicar uma escala, ela aparece aqui.'}
          </p>
          {userRole === 'admin' && activeTab === 'proximas' && (
            <button type="button" className="lv-btn lv-btn--accent" onClick={onCreateSchedule}>
              Criar Escala Agora
            </button>
          )}
        </div>
      )}
    </div>
  );
};
