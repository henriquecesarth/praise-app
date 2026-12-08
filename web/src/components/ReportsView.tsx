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

const Rate: React.FC<{ value: ReportRate }> = ({ value }) =>
  value.total === 0
    ? <span className="lv-prep__meta">—</span>
    : (
      <>
        <strong>{Math.round((value.confirmed / value.total) * 100)}%</strong>
        <span className="lv-prep__meta"> {value.confirmed}/{value.total}</span>
      </>
    );

const Ranking: React.FC<{ title: string; rows: Array<{ label: string; detail?: string; count: number }> }> = ({ title, rows }) => (
  <section className="lv-card lv-report__block">
    <h2 className="lv-section__title">{title}</h2>
    {rows.length === 0 ? (
      <p className="lv-prep__meta">Sem dados no período.</p>
    ) : (
      <ol className="lv-report__ranking">
        {rows.map((row) => (
          <li key={`${row.label}-${row.detail ?? ''}`}>
            <span>
              {row.label}
              {row.detail && <span className="lv-prep__meta"> · {row.detail}</span>}
            </span>
            <strong>{row.count}×</strong>
            <span className="lv-report__bar" style={{ width: `${(row.count / rows[0].count) * 100}%` }} aria-hidden="true" />
          </li>
        ))}
      </ol>
    )}
  </section>
);

interface ReportsViewProps {
  /** Remount with `key={groupId}`: nothing here survives a ministry switch. */
  groupId: string;
  ministryName: string;
  headerActions?: React.ReactNode;
}

export const ReportsView: React.FC<ReportsViewProps> = ({ groupId, ministryName, headerActions }) => {
  const [from, setFrom] = useState(() => shifted(-90));
  const [to, setTo] = useState(() => shifted(30));
  const [report, setReport] = useState<LeaderReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const request = useRef(0);

  const load = useCallback(async (start: string, end: string) => {
    const current = ++request.current;
    setLoading(true);
    setError(null);
    setReport(null);
    try {
      const data = await api.getReport(groupId, start, end);
      if (current === request.current) setReport(data);
    } catch (err: any) {
      if (current === request.current) setError(err?.message || 'Erro ao gerar o relatório.');
    } finally {
      if (current === request.current) setLoading(false);
    }
  }, [groupId]);

  useEffect(() => {
    void load(from, to);
    return () => { request.current += 1; };
    // Only the first load is automatic; later periods wait for "Aplicar".
  }, [load]);

  return (
    <div className="lv-page lv-report">
      <header className="lv-head">
        <div className="lv-head__titles">
          <span className="lv-eyebrow">{ministryName}</span>
          <h1 className="lv-title">Relatórios</h1>
        </div>
        <div className="lv-head__account no-print">{headerActions}</div>
        <div className="lv-head__actions no-print">
          <button type="button" className="lv-btn" disabled={!report} onClick={() => window.print()}>
            Imprimir ou salvar em PDF
          </button>
        </div>
      </header>

      <form
        className="lv-report__filter no-print"
        onSubmit={(e) => { e.preventDefault(); void load(from, to); }}
      >
        <label>De<input className="input-field" type="date" required value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label>Até<input className="input-field" type="date" required value={to} onChange={(e) => setTo(e.target.value)} /></label>
        <button type="submit" className="lv-btn lv-btn--accent" disabled={loading}>Aplicar</button>
      </form>

      {error && <div className="lv-alert" role="alert">{error}</div>}
      {loading && <p className="lv-prep__meta">Gerando relatório...</p>}

      {report && (
        <>
          <p className="lv-prep__meta">
            {brDate(report.from)} a {brDate(report.to)} · {report.totalSchedules} {report.totalSchedules === 1 ? 'escala' : 'escalas'}
          </p>
          {report.truncated && (
            <div className="lv-alert" role="alert">
              Relatório truncado: o período tem mais escalas do que o limite, e só as mais recentes entraram. Reduza o período.
            </div>
          )}

          <section className="lv-card lv-report__block">
            <h2 className="lv-section__title">Confirmações por pessoa</h2>
            {report.confirmations.length === 0 ? (
              <p className="lv-prep__meta">Sem dados no período.</p>
            ) : (
              <div className="lv-report__scroll">
                <table>
                  <thead>
                    <tr><th>Pessoa</th><th>Escala</th><th>Ensaio</th><th>Repasse</th><th>Reunião</th></tr>
                  </thead>
                  <tbody>
                    {report.confirmations.map((row, i) => (
                      <tr key={`${row.name}-${i}`}>
                        <th scope="row">{row.name}</th>
                        {row.noAccount ? (
                          <td colSpan={4}><span className="lv-chip">sem conta</span></td>
                        ) : (
                          <>
                            <td><Rate value={row.schedule} /></td>
                            <td><Rate value={row.rehearsal} /></td>
                            <td><Rate value={row.run_through} /></td>
                            <td><Rate value={row.alignment} /></td>
                          </>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="lv-prep__meta">Ensaio, repasse e reunião contam só quem confirmou a escala.</p>
          </section>

          <div className="lv-grid">
            <Ranking
              title="Quem mais participou"
              rows={report.participation.slice(0, 15).map((p) => ({
                label: p.name,
                detail: p.roles.map((r) => `${r.name} ${r.count}`).join(', '),
                count: p.total,
              }))}
            />
            <section className="lv-card lv-report__block">
              <h2 className="lv-section__title">Por função</h2>
              {report.roles.length === 0 && <p className="lv-prep__meta">Sem dados no período.</p>}
              {report.roles.map((r) => (
                <p key={r.role}>
                  <strong>{r.role}</strong>
                  <span className="lv-prep__meta"> · {r.people.map((p) => `${p.name} (${p.count})`).join(', ')}</span>
                </p>
              ))}
            </section>
            <Ranking title="Músicas mais usadas" rows={report.songs.map((s) => ({ label: s.title, detail: s.artist, count: s.count }))} />
            <Ranking title="Artistas mais usados" rows={report.artists.map((a) => ({ label: a.name, count: a.count }))} />
            <Ranking title="Classificações mais usadas" rows={report.classifications.map((c) => ({ label: c.name, count: c.count }))} />
          </div>
        </>
      )}
    </div>
  );
};
