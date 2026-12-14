import { db } from '../lib/firebase';
import type { ReportMember, ReportSong } from '../features/reports/report.aggregate';
import type { ScheduleRecord } from './ScheduleRepository';
import { ProfileRepository } from './ProfileRepository';

export const REPORT_SCHEDULE_LIMIT = 500;
const MEMBER_LIMIT = 500;
const SONG_LIMIT = 1000;
const BATCH = 100;

export class ReportRepository {
  constructor(private readonly profiles: Pick<ProfileRepository, 'getNamesByUserId'> = new ProfileRepository()) {}

  async getSchedules(
    ministryId: string,
    from: string,
    to: string
  ): Promise<{ schedules: ScheduleRecord[]; truncated: boolean }> {
    const snap = await db
      .collection('schedules')
      .where('ministry_id', '==', ministryId)
      .where('date', '>=', from)
      .where('date', '<=', to)
      .orderBy('date', 'desc')
      .limit(REPORT_SCHEDULE_LIMIT + 1)
      .get();
    return {
      schedules: snap.docs.slice(0, REPORT_SCHEDULE_LIMIT).map((d) => ({ ...(d.data() as ScheduleRecord), id: d.id })),
      truncated: snap.docs.length > REPORT_SCHEDULE_LIMIT,
    };
  }

  async getMembers(ministryId: string): Promise<{ members: ReportMember[]; ownerUserId: string }> {
    const [members, ministry] = await Promise.all([
      db.collection('ministry_members').where('ministry_id', '==', ministryId).limit(MEMBER_LIMIT).get(),
      db.collection('ministries').doc(ministryId).get(),
    ]);
    const rows = members.docs.map((d) => ({ ...(d.data() as ReportMember), id: d.id }));
    // Same precedence as the member list: an active account shows its profile name.
    const linked = rows.filter((m) => m.status !== 'removed' && m.user_id);
    const names = await this.profiles.getNamesByUserId(linked.map((m) => m.user_id!));
    return {
      members: rows.map((m) => {
        const name = m.status !== 'removed' && m.user_id ? names.get(m.user_id) : undefined;
        return name ? { ...m, name } : m;
      }),
      ownerUserId: ministry.data()?.owner_user_id ?? '',
    };
  }

  private async getByIds(collection: string, ids: string[], ministryId: string): Promise<Map<string, any>> {
    const found = new Map<string, any>();
    // A "/" would address another path; such an id cannot be a document of this collection.
    const safe = ids.filter((id) => id && !id.includes('/')).slice(0, SONG_LIMIT);
    for (let i = 0; i < safe.length; i += BATCH) {
      const refs = safe.slice(i, i + BATCH).map((id) => db.collection(collection).doc(id));
      for (const doc of await db.getAll(...refs)) {
        const data = doc.data();
        // Schedules carry client-sent ids: never resolve a record of another ministry.
        if (data && data.ministry_id === ministryId) found.set(doc.id, data);
      }
    }
    return found;
  }

  async getSongs(ministryId: string, songIds: string[]): Promise<Map<string, ReportSong>> {
    const songs = await this.getByIds('songs', songIds, ministryId);
    if (songs.size === 0) return new Map();

    const artistIds = [...new Set([...songs.values()].map((s) => s.artist_id).filter(Boolean))] as string[];
    const [artists, classifications] = await Promise.all([
      this.getByIds('artists', artistIds, ministryId),
      db.collection('ministry_classifications').where('ministry_id', '==', ministryId).limit(200).get(),
    ]);
    const classificationNames = new Map(classifications.docs.map((d) => [d.id, d.data().name as string]));

    return new Map(
      [...songs.entries()].map(([id, song]) => [
        id,
        {
          title: song.title,
          artist: artists.get(song.artist_id)?.name || song.artist || song.artist_name || '',
          classification: classificationNames.get(song.classification_id),
        },
      ])
    );
  }
}
