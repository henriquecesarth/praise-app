import { ReportRepository } from '../../repositories/ReportRepository';
import { AppError } from '../../middleware/error-handler';
import { buildReport, songIdOf } from './report.aggregate';
import { buildPersonReport } from './report.person';

async function load(ministryId: string, from: string, to: string, repository: ReportRepository) {
  const [{ schedules, truncated }, { members, ownerUserId }] = await Promise.all([
    repository.getSchedules(ministryId, from, to),
    repository.getMembers(ministryId),
  ]);
  const songIds = [...new Set(schedules.flatMap((s) => (s.songs ?? []).map(songIdOf)))];
  const songs = await repository.getSongs(ministryId, songIds);
  return { schedules, truncated, members, ownerUserId, songs };
}

export async function getReport(
  ministryId: string,
  from: string,
  to: string,
  repository: ReportRepository = new ReportRepository()
) {
  const { truncated, ...data } = await load(ministryId, from, to, repository);
  return { from, to, truncated, ...buildReport(data) };
}

export async function getPersonReport(
  ministryId: string,
  personId: string,
  from: string,
  to: string,
  repository: ReportRepository = new ReportRepository()
) {
  const id = personId.trim();
  if (!id || id.length > 200) throw new AppError(404, 'Pessoa não encontrada neste ministério.');
  const { truncated, ...data } = await load(ministryId, from, to, repository);
  return { from, to, truncated, ...buildPersonReport({ personId: id, ...data }) };
}
