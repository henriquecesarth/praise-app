import React, { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { PrepEvent, PrepEventType } from '../types';
import { formatLongScheduleDate } from '../utils/scheduleSummary';
import type { ScheduleItem } from './CreateScheduleModal';
import '../styles/home-schedules.css';

type Participant = ScheduleItem['participants'][number];

export const PREP_EVENT_LABELS: Record<PrepEventType, string> = {
  rehearsal: 'Ensaio',
  run_through: 'Repasse / Passagem de som',
  alignment: 'Reunião de alinhamento',
};

const PREP_EVENT_TYPES = Object.keys(PREP_EVENT_LABELS) as PrepEventType[];

export const isPrepEventPast = (event: PrepEvent, now = new Date()) =>
  new Date(`${event.date}T${event.time}`) < now;

/** "Sáb, 12/12": short enough to keep an event on one line. */
const shortDay = (date: string) => {
  const [y, m, d] = date.split('-').map(Number);
  const weekday = new Date(y, m - 1, d).toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '');
  return `${weekday.charAt(0).toUpperCase()}${weekday.slice(1)}, ${date.slice(8)}/${date.slice(5, 7)}`;
};

/** Events the person still has to answer. Only whoever confirmed the schedule is asked. */
export const pendingPrepEvents = (schedule: ScheduleItem, participant: Participant | null): PrepEvent[] =>
  participant?.confirmed === true
    ? (schedule.prepEvents || []).filter((e) => !e.responses?.[participant.id] && !isPrepEventPast(e))
    : [];

/** Drops the result of a request if the person already moved to another ministry or schedule. */
function useCurrentContext(key: string) {
  const ref = useRef<string | null>(key);
  ref.current = key;
  useEffect(() => () => { ref.current = null; }, []);
  return (requested: string) => ref.current === requested;
}

interface AnswersProps {
  schedule: ScheduleItem;
  groupId: string;
  participant: Participant | null;
  events: PrepEvent[];
  onUpdated: (schedule: ScheduleItem) => void;
  /** Admin view: who answered what. */
  showNames?: boolean;
  /** Schedule detail: one line per event, with the buttons only while there is something to choose. */
  compact?: boolean;
}

export const PrepEventList: React.FC<AnswersProps> = ({
  schedule,
  groupId,
  participant,
  events,
  onUpdated,
  showNames,
  compact,
}) => {
  const [changing, setChanging] = useState<PrepEventType | null>(null);
  const [expanded, setExpanded] = useState<PrepEventType | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const contextKey = `${groupId}::${schedule.id}`;
  const isCurrent = useCurrentContext(contextKey);

  const answer = async (event: PrepEvent, confirmed: boolean) => {
    setBusy(true);
    setError(null);
    try {
      const updated = await api.answerPrepEvent(groupId, schedule.id, event.type, {
        confirmed,
        date: event.date,
        time: event.time,
      });
      if (!isCurrent(contextKey)) return;
      setChanging(null);
      onUpdated(updated);
    } catch (err: any) {
      if (isCurrent(contextKey)) setError(err?.message || 'Erro ao registrar sua resposta.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {error && <div className="lv-alert" role="alert">{error}</div>}
      <ul className="lv-prep">
        {events.map((event) => {
          const mine = participant ? event.responses?.[participant.id]?.status : undefined;
          const canAnswer = participant?.confirmed === true && !isPrepEventPast(event);
          const invited = schedule.participants.filter((p) => p.confirmed === true);
          const names = (status?: 'confirmed' | 'declined') =>
            invited.filter((p) => event.responses?.[p.id]?.status === status).map((p) => p.name);
          const going = names('confirmed');
          const notGoing = names('declined');
          const waiting = names(undefined);
          const label = PREP_EVENT_LABELS[event.type];
          const when = [formatLongScheduleDate(event.date, event.time), event.location].filter(Boolean).join(' · ');
          const summary = `${going.length} confirmados · ${notGoing.length} não vão · ${waiting.length} pendentes`;
          const namesList = (
            <>
              {going.length > 0 && <p>Vão: {going.join(', ')}</p>}
              {notGoing.length > 0 && <p>Não vão: {notGoing.join(', ')}</p>}
              {waiting.length > 0 && <p>Pendentes: {waiting.join(', ')}</p>}
            </>
          );
          const buttons = canAnswer && (!compact || !mine || changing === event.type) && (
            <div className="lv-prep__actions no-print">
              <button
                type="button"
                className={`lv-btn ${mine === 'confirmed' ? 'lv-btn--accent' : ''}`}
                disabled={busy}
                aria-pressed={mine === 'confirmed'}
                aria-label={`Vou: ${label}`}
                onClick={() => answer(event, true)}
              >
                Vou
              </button>
              <button
                type="button"
                className={`lv-btn ${mine === 'declined' ? 'lv-btn--danger' : ''}`}
                disabled={busy}
                aria-pressed={mine === 'declined'}
                aria-label={`Não vou: ${label}`}
                onClick={() => answer(event, false)}
              >
                Não vou
              </button>
            </div>
          );

          if (compact) {
            const line = [shortDay(event.date), event.time, event.location].filter(Boolean).join(' · ');
            const status = mine === 'confirmed' ? 'Vou' : mine === 'declined' ? 'Não vou' : isPrepEventPast(event) ? 'Sem resposta' : 'Pendente';
            return (
              <li key={event.type} className="lv-prep__row">
                <p className="lv-prep__line" title={`${label} · ${when}`}>
                  <strong>{label}</strong> · {line}
                </p>
                <div className="lv-prep__end">
                  {participant?.confirmed === true && (
                    <span className={`lv-chip lv-prep__status lv-prep__status--${mine || 'pending'}`}>{status}</span>
                  )}
                  {buttons}
                  {canAnswer && mine && changing !== event.type && (
                    <button type="button" className="lv-link no-print" aria-label={`Alterar resposta: ${label}`}
                      onClick={() => setChanging(event.type)}>
                      Alterar
                    </button>
                  )}
                  {canAnswer && mine && changing === event.type && (
                    <button type="button" className="lv-link no-print" aria-label={`Cancelar alteração: ${label}`}
                      disabled={busy} onClick={() => setChanging(null)}>
                      Cancelar
                    </button>
                  )}
                  {showNames && (
                    <button type="button" className="lv-link no-print" aria-expanded={expanded === event.type}
                      aria-label={`Respostas de ${label}: ${summary}`}
                      onClick={() => setExpanded(expanded === event.type ? null : event.type)}>
                      {going.length}/{invited.length}
                    </button>
                  )}
                </div>
                {showNames && expanded === event.type && (
                  <div className="lv-prep__meta lv-prep__names">
                    <p>{summary}</p>
                    {namesList}
                  </div>
                )}
              </li>
            );
          }

          return (
            <li key={event.type} className="lv-prep__item">
              <div>
                <p className="lv-prep__title">{label}</p>
                <p className="lv-prep__meta">{when}</p>
                {participant && mine && (
                  <p className="lv-prep__meta">{mine === 'confirmed' ? 'Você vai' : 'Você não vai'}</p>
                )}
              </div>
              {buttons}
            </li>
          );
        })}
      </ul>
    </>
  );
};

type Draft = Record<PrepEventType, { enabled: boolean; date: string; time: string; location: string }>;

const draftFrom = (schedule: ScheduleItem): Draft =>
  Object.fromEntries(
    PREP_EVENT_TYPES.map((type) => {
      const event = schedule.prepEvents?.find((e) => e.type === type);
      return [type, {
        enabled: Boolean(event),
        date: event?.date || schedule.date,
        time: event?.time || '19:30',
        location: event?.location || '',
      }];
    }),
  ) as Draft;

interface SectionProps {
  schedule: ScheduleItem;
  groupId: string;
  participant: Participant | null;
  isAdmin: boolean;
  onUpdated: (schedule: ScheduleItem) => void;
}

export const PrepEventsSection: React.FC<SectionProps> = ({ schedule, groupId, participant, isAdmin, onUpdated }) => {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const contextKey = `${groupId}::${schedule.id}`;
  const isCurrent = useCurrentContext(contextKey);
  const events = schedule.prepEvents || [];

  useEffect(() => {
    setDraft(null);
    setError(null);
  }, [contextKey]);

  if (events.length === 0 && !isAdmin) return null;

  const change = (type: PrepEventType, patch: Partial<Draft[PrepEventType]>) =>
    setDraft((prev) => (prev ? { ...prev, [type]: { ...prev[type], ...patch } } : prev));

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft) return;
    setSaving(true);
    setError(null);
    try {
      const updated = await api.saveSchedulePrepEvents(
        groupId,
        schedule.id,
        PREP_EVENT_TYPES.filter((type) => draft[type].enabled).map((type) => ({
          type,
          date: draft[type].date,
          time: draft[type].time,
          location: draft[type].location.trim(),
        })),
      );
      if (!isCurrent(contextKey)) return;
      onUpdated(updated);
      setDraft(null);
    } catch (err: any) {
      if (isCurrent(contextKey)) setError(err?.message || 'Erro ao salvar os eventos.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="lv-section">
      <div className="lv-section__head">
        <h2 className="lv-section__title">Preparação</h2>
        {isAdmin && !draft && (
          <button type="button" className="lv-link no-print" onClick={() => setDraft(draftFrom(schedule))}>
            {events.length > 0 ? 'Editar eventos' : 'Adicionar ensaio ou reunião'}
          </button>
        )}
      </div>

      {draft ? (
        <form className="lv-prep-form" onSubmit={save}>
          {PREP_EVENT_TYPES.map((type) => (
            <fieldset key={type} className="lv-prep__item lv-prep__fieldset">
              <label className="lv-prep__toggle">
                <input type="checkbox" checked={draft[type].enabled} onChange={(e) => change(type, { enabled: e.target.checked })} />
                {PREP_EVENT_LABELS[type]}
              </label>
              {draft[type].enabled && (
                <div className="lv-prep__fields">
                  <label className="lv-prep__field">
                    <span>Data</span>
                    <input type="date" required className="input-field" aria-label={`Data: ${PREP_EVENT_LABELS[type]}`}
                      value={draft[type].date} onChange={(e) => change(type, { date: e.target.value })} />
                  </label>
                  <label className="lv-prep__field">
                    <span>Horário</span>
                    <input type="time" required className="input-field" aria-label={`Horário: ${PREP_EVENT_LABELS[type]}`}
                      value={draft[type].time} onChange={(e) => change(type, { time: e.target.value })} />
                  </label>
                  <label className="lv-prep__field lv-prep__field--place">
                    <span>Local</span>
                    <input type="text" maxLength={200} className="input-field" aria-label={`Local: ${PREP_EVENT_LABELS[type]}`}
                      value={draft[type].location} onChange={(e) => change(type, { location: e.target.value })} />
                  </label>
                </div>
              )}
            </fieldset>
          ))}
          <p className="lv-prep__meta">Mudar a data ou o horário de um evento pede a confirmação de novo.</p>
          {error && <div className="lv-alert" role="alert">{error}</div>}
          <div className="lv-prep__actions">
            <button type="submit" className="lv-btn lv-btn--accent" disabled={saving}>Salvar eventos</button>
            <button type="button" className="lv-btn" disabled={saving} onClick={() => setDraft(null)}>Cancelar</button>
          </div>
        </form>
      ) : events.length > 0 ? (
        <>
          {participant && participant.confirmed !== true && (
            <p className="lv-prep__meta">Confirme a escala para responder aos eventos.</p>
          )}
          <PrepEventList
            key={contextKey}
            schedule={schedule}
            groupId={groupId}
            participant={participant}
            events={events}
            onUpdated={onUpdated}
            showNames={isAdmin}
            compact
          />
        </>
      ) : (
        <p className="lv-prep__meta">Nenhum ensaio, repasse ou reunião marcado.</p>
      )}
    </section>
  );
};
