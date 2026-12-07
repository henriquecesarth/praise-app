import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import type { Song } from '../types';

const EMPTY_FUNCTIONS = new Map<string, string>();

/** Musical functions of the ministry's members, keyed by member id, user id and name. */
export function useMemberFunctions(ministryId?: string): Map<string, string> {
  const [loaded, setLoaded] = useState<{ ministryId: string; functions: Map<string, string> }>({
    ministryId: '', functions: EMPTY_FUNCTIONS,
  });

  useEffect(() => {
    if (!ministryId || typeof api.getGroupMembers !== 'function' || typeof api.getRoles !== 'function') return;
    let active = true;
    Promise.all([api.getGroupMembers(ministryId), api.getRoles(ministryId)])
      .then(([members, roles]) => {
        if (!active) return;
        const names = new Map<string, string>();
        (roles || []).forEach((role: any) => names.set(role.id, role.name));

        const functions = new Map<string, string>();
        (members || []).forEach((member: any) => {
          const assigned: string[] = member.roleIds || member.role_ids || [];
          const display = assigned.map((id) => names.get(id)).filter(Boolean).join(' • ');
          [member.id, member.userId, member.user_id, member.name?.toLowerCase().trim()]
            .forEach((key) => { if (key) functions.set(key, display); });
        });
        setLoaded({ ministryId, functions });
      })
      .catch((err) => {
        if (active) console.warn('Erro ao carregar funções dos participantes:', err);
      });
    return () => { active = false; };
  }, [ministryId]);

  // Decided during render: another ministry never shows the previous answer.
  return loaded.ministryId === ministryId ? loaded.functions : EMPTY_FUNCTIONS;
}

export const scheduleSongVersionId = (song: Song): string | undefined =>
  song.versionId || (song as any).version_id || undefined;

export const scheduleSongKey = (song: Song) => `${song.id}::${scheduleSongVersionId(song) || ''}`;

const EMPTY_KEYS = new Set<string>();

/** Schedule songs that have a multitrack. Returns null when the audio library is off or not yet answered. */
export function useMultitrackSongs(enabled: boolean, ministryId: string | undefined, songs: Song[]): Set<string> | null {
  const wanted = songs.filter((song) => song.id);
  const scope = enabled && ministryId ? JSON.stringify([ministryId, wanted.map(scheduleSongKey)]) : '';
  const [loaded, setLoaded] = useState<{ scope: string; keys: Set<string> }>({ scope: '', keys: EMPTY_KEYS });
  const songsRef = useRef(wanted);
  songsRef.current = wanted;

  useEffect(() => {
    if (!scope || !ministryId) return;
    const controller = new AbortController();
    const has = async (songId: string, versionId?: string) => {
      const response = await api.ministryAudio.list(ministryId, { songId, versionId, limit: 1 }, controller.signal);
      return response.items.length > 0;
    };
    (async () => {
      const keys = new Set<string>();
      for (const song of songsRef.current) {
        const versionId = scheduleSongVersionId(song);
        try {
          // The version's own recording, then the one covering the whole song.
          if ((versionId && await has(song.id, versionId)) || await has(song.id)) keys.add(scheduleSongKey(song));
        } catch (err) {
          // A removed song or version must not hide the other marks.
          if (controller.signal.aborted) throw err;
          console.warn('Erro ao consultar multitrack da música:', err);
        }
      }
      if (!controller.signal.aborted) setLoaded({ scope, keys });
    })().catch((err) => {
      if (!controller.signal.aborted) console.warn('Erro ao consultar multitracks da escala:', err);
    });
    return () => controller.abort();
  }, [scope, ministryId]);

  return scope && loaded.scope === scope ? loaded.keys : null;
}
