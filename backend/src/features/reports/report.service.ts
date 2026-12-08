import { ReportRepository } from '../../repositories/ReportRepository';
import { buildReport, songIdOf } from './report.aggregate';

export async function getReport(
  ministryId: string,
  from: string,
  to: string,
  repository: ReportRepository = new ReportRepository()
) {
  const [{ schedules, truncated }, { members, ownerUserId }] = await Promise.all([
    repository.getSchedules(ministryId, from, to),
    repository.getMembers(ministryId),
  ]);
  const songIds = [...new Set(schedules.flatMap((s) => (s.songs ?? []).map(songIdOf)))];
  const songs = await repository.getSongs(ministryId, songIds);

  return { from, to, truncated, ...buildReport({ schedules, members, ownerUserId, songs }) };
}
