import React, { useEffect, useState } from 'react';
import { api } from '../api';
import { Song } from '../types';
import { compareSchedules, findUserParticipant, formatLongScheduleDate, isUpcomingSchedule } from '../utils/scheduleSummary';
import type { ScheduleItem } from './CreateScheduleModal';
import { scheduleSongVersionId } from './scheduleHooks';
import '../styles/home-schedules.css';

const MAX_SONGS = 15;

/** Songs of the schedules the person is on in the next seven days, without repeats. */
export function songsToStudy(schedules: ScheduleItem[], userId?: string, userName?: string, now = new Date()) {
  const limit = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 7, 23, 59, 59);
  const seen = new Set<string>();
  return schedules
    .filter((s) => {
      const [y, m, d] = s.date.split('-').map(Number);
      const participant = findUserParticipant(s, userId, userName);
      return isUpcomingSchedule(s.date, now) && new Date(y, m - 1, d) <= limit
        && participant !== null && participant.confirmed !== false;
    })
    .sort(compareSchedules)
    .flatMap((schedule) => (schedule.songs || []).map((song) => ({ song, schedule })))
    .filter(({ song }) => {
      if (!song.id || seen.has(song.id)) return false;
      seen.add(song.id);
      return true;
    })
    .slice(0, MAX_SONGS);
}

interface StudyThisWeekProps {
  /** Remount with `key={groupId}`. */
  groupId: string;
  schedules: ScheduleItem[];
  userId?: string;
  userName?: string;
  onOpenSong: (song: Song, context: { versionId?: string; fromScheduleId: string }) => void;
}

export const StudyThisWeek: React.FC<StudyThisWeekProps> = ({ groupId, schedules, userId, userName, onOpenSong }) => {
  const entries = songsToStudy(schedules, userId, userName);
  const idsKey = entries.map((e) => e.song.id).join(',');
  const [youtube, setYoutube] = useState<Record<string, string>>({});

  // The copy kept inside the schedule has no links, so they come from the repertoire.
  useEffect(() => {
    if (!idsKey) return;
    let active = true;
    Promise.all(
      idsKey.split(',').map((id) =>
        api.getSongById(id, groupId).then((song) => [id, song.youtubeUrl || ''] as const).catch(() => [id, ''] as const),
      ),
    ).then((links) => {
      if (active) setYoutube(Object.fromEntries(links));
    });
    return () => { active = false; };
  }, [idsKey, groupId]);

  if (entries.length === 0) return null;

  return (
    <section className="lv-section">
      <h2 className="lv-section__title">Estudar esta semana</h2>
      <ul className="lv-prep">
        {entries.map(({ song, schedule }) => (
          <li key={song.id} className="lv-prep__item">
            <div>
              <p className="lv-prep__title">{song.title}</p>
              <p className="lv-prep__meta">
                {[song.artistName || (song as any).artist, schedule.title, formatLongScheduleDate(schedule.date)].filter(Boolean).join(' · ')}
              </p>
            </div>
            <div className="lv-prep__actions">
              <button
                type="button"
                className="lv-btn lv-btn--accent"
                aria-label={`Abrir música ${song.title}`}
                onClick={() => onOpenSong(song, { versionId: scheduleSongVersionId(song), fromScheduleId: schedule.id })}
              >
                Abrir
              </button>
              {/^https?:\/\//i.test(youtube[song.id] || '') && (
                <a className="lv-btn" href={youtube[song.id]} target="_blank" rel="noopener noreferrer">YouTube</a>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
};
