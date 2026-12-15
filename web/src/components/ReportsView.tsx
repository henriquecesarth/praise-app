import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { LeaderReport, ReportRate } from '../types';
import { Bars, Kpi, Stack, TYPES, brDate, percent } from './ReportParts';
import { PersonReportView } from './PersonReportView';
import '../styles/home-schedules.css';
import '../styles/reports.css';

const isoDate = (date: Date) => {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

const shifted = (days: number) => {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return isoDate(date);
};

/** A period ends today; the next schedules and their events are counted only when asked for. */
const AHEAD_DAYS = 30;
/** The API accepts at most 366 days. */
const MAX_SPAN_DAYS = 365;

export const PERIODS = [
  { id: '30', label: '30 dias', days: 30 },
  { id: '90', label: '3 meses', days: 90 },
  { id: '365', label: '12 meses', days: 365 },
] as const;

export const periodRange = (days: number, includeUpcoming = false) => {
  const ahead = includeUpcoming ? AHEAD_DAYS : 0;
  return { from: shifted(Math.max(-days, ahead - MAX_SPAN_DAYS)), to: shifted(ahead) };
};

/** The four headline numbers. People without an account never answer, so they stay out of the rates. */
export function summarize(report: LeaderReport) {
  const answering = report.confirmations.filter((row) => !row.noAccount);
  const sum = (pick: (row: LeaderReport['confirmations'][number]) => ReportRate) =>
    answering.reduce(
      (acc, row) => ({ confirmed: acc.confirmed + pick(row).confirmed, total: acc.total + pick(row).total }),
      { confirmed: 0, total: 0 },
    );
  const schedule = sum((row) => row.schedule);
  const rehearsal = sum((row) => row.rehearsal);
  return {
    schedules: report.totalSchedules,
    overall: { ...schedule, percent: percent(schedule.confirmed, schedule.total) },
    rehearsals: { ...rehearsal, percent: percent(rehearsal.confirmed, rehearsal.total) },
    people: report.participation.length,
  };
}

interface ReportsViewProps {
  /** Remount with `key={groupId}`: nothing here survives a ministry switch. */
  groupId: string;
  ministryName: string;
  headerActions?: React.ReactNode;
}

export const ReportsView: React.FC<ReportsViewProps> = ({ groupId, ministryName, headerActions }) => {
  const [periodId, setPeriodId] = useState<(typeof PERIODS)[number]['id']>('90');
  const [upcoming, setUpcoming] = useState(false);
  const [report, setReport] = useState<LeaderReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [person, setPerson] = useState<{ id: string; name: string } | null>(null);
  const request = useRef(0);

  const load = useCallback(async (days: number, includeUpcoming: boolean) => {
    const current = ++request.current;
    const { from, to } = periodRange(days, includeUpcoming);
    setLoading(true);
    setError(null);
    setReport(null);
    try {
      const data = await api.getReport(groupId, from, to);
      if (current === request.current) setReport(data);
    } catch (err: any) {
      if (current === request.current) setError(err?.message || 'Erro ao gerar o relatório.');
    } finally {
      if (current === request.current) setLoading(false);
    }
  }, [groupId]);

  useEffect(() => {
    void load(PERIODS.find((p) => p.id === periodId)!.days, upcoming);
    return () => { request.current += 1; };
  }, [load, periodId, upcoming]);

  const totals = report ? summarize(report) : null;
  const shown = (value: number | null) => (value === null ? '—' : `${value}%`);

  // The sheet covers exactly the period the team report was built for; going back keeps the report on screen.
  if (person && report) {
    return (
      <PersonReportView
        groupId={groupId}
        ministryName={ministryName}
        personId={person.id}
        personName={person.name}
        from={report.from}
        to={report.to}
        onBack={() => setPerson(null)}
        headerActions={headerActions}
      />
    );
  }

  return (
    <div className="lv-page lv-report">
      <header className="lv-head">
        <div className="lv-head__titles">
          <span className="lv-eyebrow">{ministryName}</span>
          <h1 className="lv-title">Relatórios</h1>
        </div>
        <div className="lv-head__account no-print">{headerActions}</div>
        <div className="lv-head__actions no-print">
          <div className="lv-report__chips" role="group" aria-label="Período">
            {PERIODS.map((p) => (
              <button
                key={p.id}
                type="button"
                className={`lv-btn ${p.id === periodId ? 'lv-btn--accent' : ''}`}
                aria-pressed={p.id === periodId}
                disabled={loading && p.id !== periodId}
                onClick={() => setPeriodId(p.id)}
              >
                {p.label}
              </button>
            ))}
          </div>
          <label className="lv-report__upcoming">
            <input type="checkbox" checked={upcoming} onChange={(e) => setUpcoming(e.target.checked)} />
            Incluir próximos {AHEAD_DAYS} dias
          </label>
          <button type="button" className="lv-btn" disabled={!report} onClick={() => window.print()}>
            Exportar PDF
          </button>
        </div>
      </header>

      {error && (
        <div className="lv-alert no-print" role="alert">
          {error}{' '}
          <button type="button" className="lv-btn" onClick={() => void load(PERIODS.find((p) => p.id === periodId)!.days, upcoming)}>
            Tentar novamente
          </button>
        </div>
      )}
      {loading && <p className="lv-prep__meta" role="status">Gerando relatório...</p>}

      {report && totals && (
        <>
          <p className="lv-prep__meta">
            {brDate(report.from)} a {brDate(report.to)} · {upcoming ? `inclui as escalas dos próximos ${AHEAD_DAYS} dias` : 'escalas até hoje'}
          </p>
          {report.truncated && (
            <div className="lv-alert" role="alert">
              Relatório truncado: o período tem mais escalas do que o limite, e só as mais recentes entraram. Escolha um período menor.
            </div>
          )}

          <div className="lv-report__kpis">
            <Kpi value={String(totals.schedules)} label={totals.schedules === 1 ? 'Escala no período' : 'Escalas no período'} />
            <Kpi
              value={shown(totals.overall.percent)}
              label="Confirmação geral"
              detail={totals.overall.total ? `${totals.overall.confirmed} de ${totals.overall.total} convites` : undefined}
            />
            <Kpi
              value={shown(totals.rehearsals.percent)}
              label="Presença em ensaios"
              detail={totals.rehearsals.total ? `${totals.rehearsals.confirmed} de ${totals.rehearsals.total} convites` : undefined}
            />
            <Kpi value={String(totals.people)} label={totals.people === 1 ? 'Pessoa escalada' : 'Pessoas escaladas'} />
          </div>

          <section className="lv-card lv-report__block">
            <div className="lv-report__block-head">
              <h2 className="lv-section__title">Compromisso da equipe</h2>
              <ul className="lv-report__legend" aria-label="Legenda">
                <li><span className="lv-report__swatch lv-report__seg--yes" />Confirmou</li>
                <li><span className="lv-report__swatch lv-report__seg--no" />Recusou</li>
                <li><span className="lv-report__swatch lv-report__seg--none" />Sem resposta</li>
              </ul>
            </div>
            {report.confirmations.length === 0 ? (
              <p className="lv-prep__meta">Sem dados no período.</p>
            ) : (
              <div className="lv-report__scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Pessoa</th>
                      {TYPES.map(([, label]) => <th key={label}>{label}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {report.confirmations.map((row, i) => (
                      <tr key={`${row.name}-${i}`}>
                        <th scope="row">
                          <span className="lv-report__person">
                            <button
                              type="button"
                              className="lv-link lv-report__name"
                              aria-label={`Abrir ficha de ${row.name}`}
                              onClick={() => setPerson({ id: row.id, name: row.name })}
                            >
                              {row.name}
                            </button>
                            {row.noAccount && <span className="lv-chip">sem conta</span>}
                          </span>
                          {row.roles.length > 0 && <span className="lv-prep__meta">{row.roles.join(' · ')}</span>}
                        </th>
                        {row.noAccount ? (
                          <td colSpan={TYPES.length} />
                        ) : (
                          TYPES.map(([key, label]) => (
                            <td key={key} data-label={label}><Stack rate={row[key]} label={`${row.name}, ${label}`} /></td>
                          ))
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="lv-prep__meta">Ensaio, repasse e reunião contam só quem confirmou a escala.</p>
          </section>

          <div className="lv-report__pair">
            <section className="lv-card lv-report__block">
              <h2 className="lv-section__title">Músicas mais tocadas</h2>
              <Bars rows={report.songs.slice(0, 8).map((s) => ({ label: s.title, detail: s.artist, count: s.count }))} />
            </section>
            <section className="lv-card lv-report__block">
              <h2 className="lv-section__title">Artistas e estilos</h2>
              <h3 className="lv-report__sub">Artistas</h3>
              <Bars rows={report.artists.slice(0, 5).map((a) => ({ label: a.name, count: a.count }))} />
              <h3 className="lv-report__sub">Estilos</h3>
              <Bars rows={report.classifications.slice(0, 5).map((c) => ({ label: c.name, count: c.count }))} />
            </section>
          </div>
        </>
      )}
    </div>
  );
};
