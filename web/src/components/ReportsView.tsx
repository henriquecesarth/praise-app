import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { LeaderReport, ReportRate } from '../types';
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

const brDate = (iso: string) => iso.split('-').reverse().join('/');

/** Every period runs to 30 days ahead, so the next schedules and their events are counted. */
const AHEAD_DAYS = 30;
/** The API accepts at most 366 days. */
const MAX_SPAN_DAYS = 365;

export const PERIODS = [
  { id: '30', label: '30 dias', days: 30 },
  { id: '90', label: '3 meses', days: 90 },
  { id: '365', label: '12 meses', days: 365 },
] as const;

export const periodRange = (days: number) => ({
  from: shifted(Math.max(-days, AHEAD_DAYS - MAX_SPAN_DAYS)),
  to: shifted(AHEAD_DAYS),
});

const percent = (part: number, total: number) => (total === 0 ? null : Math.round((part / total) * 100));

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

const Kpi: React.FC<{ value: string; label: string; detail?: string }> = ({ value, label, detail }) => (
  <div className="lv-card lv-report__kpi">
    <strong className="lv-report__kpi-value">{value}</strong>
    <span className="lv-report__kpi-label">{label}</span>
    {detail && <span className="lv-prep__meta">{detail}</span>}
  </div>
);

const Stack: React.FC<{ rate: ReportRate; label: string }> = ({ rate, label }) => {
  if (rate.total === 0) return <span className="lv-prep__meta" aria-label={`${label}: sem dados`}>—</span>;
  const none = Math.max(rate.total - rate.confirmed - rate.declined, 0);
  const width = (n: number) => `${(n / rate.total) * 100}%`;
  return (
    <div className="lv-report__cell">
      <div
        className="lv-report__stack"
        role="img"
        aria-label={`${label}: ${rate.confirmed} confirmou, ${rate.declined} recusou, ${none} sem resposta`}
      >
        <span className="lv-report__seg lv-report__seg--yes" style={{ width: width(rate.confirmed) }} />
        <span className="lv-report__seg lv-report__seg--no" style={{ width: width(rate.declined) }} />
        <span className="lv-report__seg lv-report__seg--none" style={{ width: width(none) }} />
      </div>
      <span className="lv-report__count" aria-hidden="true">{rate.confirmed}/{rate.total}</span>
    </div>
  );
};

const Bars: React.FC<{ rows: Array<{ label: string; detail?: string; count: number }>; empty?: string }> = ({ rows, empty }) =>
  rows.length === 0 ? (
    <p className="lv-prep__meta">{empty ?? 'Sem dados no período.'}</p>
  ) : (
    <ol className="lv-report__ranking">
      {rows.map((row) => (
        <li key={`${row.label}-${row.detail ?? ''}`}>
          <span className="lv-report__ranking-label">
            {row.label}
            {row.detail && <span className="lv-prep__meta"> · {row.detail}</span>}
          </span>
          <strong>{row.count}×</strong>
          <span className="lv-report__track" aria-hidden="true">
            <span className="lv-report__bar" style={{ width: `${(row.count / rows[0].count) * 100}%` }} />
          </span>
        </li>
      ))}
    </ol>
  );

const TYPES = [
  ['schedule', 'Escala'],
  ['rehearsal', 'Ensaio'],
  ['run_through', 'Repasse'],
  ['alignment', 'Reunião'],
] as const;

interface ReportsViewProps {
  /** Remount with `key={groupId}`: nothing here survives a ministry switch. */
  groupId: string;
  ministryName: string;
  headerActions?: React.ReactNode;
}

export const ReportsView: React.FC<ReportsViewProps> = ({ groupId, ministryName, headerActions }) => {
  const [periodId, setPeriodId] = useState<(typeof PERIODS)[number]['id']>('90');
  const [report, setReport] = useState<LeaderReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const request = useRef(0);

  const load = useCallback(async (days: number) => {
    const current = ++request.current;
    const { from, to } = periodRange(days);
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
    void load(PERIODS.find((p) => p.id === periodId)!.days);
    return () => { request.current += 1; };
  }, [load, periodId]);

  const totals = report ? summarize(report) : null;
  const shown = (value: number | null) => (value === null ? '—' : `${value}%`);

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
          <button type="button" className="lv-btn" disabled={!report} onClick={() => window.print()}>
            Exportar PDF
          </button>
        </div>
      </header>

      {error && (
        <div className="lv-alert no-print" role="alert">
          {error}{' '}
          <button type="button" className="lv-btn" onClick={() => void load(PERIODS.find((p) => p.id === periodId)!.days)}>
            Tentar novamente
          </button>
        </div>
      )}
      {loading && <p className="lv-prep__meta" role="status">Gerando relatório...</p>}

      {report && totals && (
        <>
          <p className="lv-prep__meta">
            {brDate(report.from)} a {brDate(report.to)} · inclui as escalas dos próximos {AHEAD_DAYS} dias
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
                            <strong>{row.name}</strong>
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
