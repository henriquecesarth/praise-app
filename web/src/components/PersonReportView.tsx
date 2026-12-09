import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { PersonReport, ReportItemStatus, ReportRate } from '../types';
import { Bars, Kpi, TYPES, brDate, percent } from './ReportParts';
import '../styles/home-schedules.css';
import '../styles/reports.css';

const STATUS: Record<ReportItemStatus, { text: string; mark: string }> = {
  confirmed: { text: 'Confirmou', mark: '✓' },
  declined: { text: 'Recusou', mark: '✕' },
  pending: { text: 'Sem resposta', mark: '…' },
  not_asked: { text: 'Não solicitado', mark: '—' },
};

/** The mark and the words carry the status, so it never depends on colour alone. */
const Status: React.FC<{ status: ReportItemStatus | undefined }> = ({ status }) =>
  status ? (
    <span className={`lv-report__status lv-report__status--${status}`}>
      <span aria-hidden="true">{STATUS[status].mark}</span> {STATUS[status].text}
    </span>
  ) : (
    <span className="lv-prep__meta" aria-label="Sem evento">—</span>
  );

const rateKpi = (rate: ReportRate, label: string) => {
  const share = percent(rate.confirmed, rate.total);
  return (
    <Kpi
      key={label}
      value={share === null ? '—' : `${share}%`}
      label={label}
      detail={rate.total ? `${rate.confirmed} de ${rate.total}${rate.declined ? ` · ${rate.declined} recusou` : ''}` : 'Sem convites'}
    />
  );
};

interface PersonReportViewProps {
  groupId: string;
  ministryName: string;
  personId: string;
  /** Shown while the sheet loads. */
  personName: string;
  from: string;
  to: string;
  onBack: () => void;
  headerActions?: React.ReactNode;
}

export const PersonReportView: React.FC<PersonReportViewProps> = ({
  groupId, ministryName, personId, personName, from, to, onBack, headerActions,
}) => {
  const [sheet, setSheet] = useState<PersonReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [historyOpen, setHistoryOpen] = useState(true);
  const request = useRef(0);

  const load = useCallback(async () => {
    const current = ++request.current;
    setLoading(true);
    setError(null);
    setSheet(null);
    try {
      const data = await api.getPersonReport(groupId, personId, from, to);
      if (current === request.current) setSheet(data);
    } catch (err: any) {
      if (current === request.current) setError(err?.message || 'Erro ao carregar a ficha.');
    } finally {
      if (current === request.current) setLoading(false);
    }
  }, [groupId, personId, from, to]);

  useEffect(() => {
    void load();
    return () => { request.current += 1; };
  }, [load]);

  const name = sheet?.person.name ?? personName;
  const title = `Ficha de ${name}`;
  const period = `${brDate(from)} a ${brDate(to)}`;

  // The browser proposes the document title as the PDF name and prints it in the page header.
  useEffect(() => {
    const before = document.title;
    const set = () => { document.title = `${title} — ${period}`; };
    const restore = () => { document.title = before; };
    window.addEventListener('beforeprint', set);
    window.addEventListener('afterprint', restore);
    return () => {
      window.removeEventListener('beforeprint', set);
      window.removeEventListener('afterprint', restore);
      document.title = before;
    };
  }, [title, period]);

  return (
    <div className="lv-page lv-report lv-report--person">
      <header className="lv-head">
        <div className="lv-head__titles">
          <span className="lv-eyebrow">{ministryName}</span>
          <h1 className="lv-title">{title}</h1>
        </div>
        <div className="lv-head__account no-print">{headerActions}</div>
        <div className="lv-head__actions no-print">
          <button type="button" className="lv-btn" onClick={onBack}>← Voltar aos relatórios</button>
          <button type="button" className="lv-btn" disabled={!sheet} onClick={() => window.print()}>Exportar PDF</button>
        </div>
      </header>

      <p className="lv-prep__meta">Período: {period}</p>
      {error && (
        <div className="lv-alert no-print" role="alert">
          {error}{' '}
          <button type="button" className="lv-btn" onClick={() => void load()}>Tentar novamente</button>
        </div>
      )}
      {loading && <p className="lv-prep__meta" role="status">Carregando a ficha...</p>}

      {sheet && (
        <>
          {sheet.truncated && (
            <div className="lv-alert" role="alert">
              Relatório truncado: o período tem mais escalas do que o limite, e só as mais recentes entraram.
            </div>
          )}

          <div className="lv-report__kpis lv-report__kpis--person">
            <Kpi
              value={String(sheet.timesScheduled)}
              label={sheet.timesScheduled === 1 ? 'Vez escalada' : 'Vezes escalada'}
              detail={sheet.person.roles.length ? sheet.person.roles.join(' · ') : undefined}
            />
            {sheet.person.noAccount ? (
              <div className="lv-card lv-report__kpi">
                <span className="lv-chip">sem conta</span>
                <span className="lv-prep__meta">Não tem conta no app, então não responde a convites: não há taxas para mostrar.</span>
              </div>
            ) : (
              <>
                {rateKpi(sheet.schedule, 'Confirmação nas escalas')}
                {rateKpi(sheet.rehearsal, 'Presença em ensaios')}
                {rateKpi(sheet.run_through, 'Presença em repasses')}
                {rateKpi(sheet.alignment, 'Presença em reuniões')}
              </>
            )}
          </div>

          <section className="lv-card lv-report__block">
            <h2 className="lv-section__title lv-report__fold-title">
              <button
                type="button"
                className="lv-report__fold-btn"
                aria-expanded={historyOpen}
                aria-controls="lv-person-history"
                onClick={() => setHistoryOpen((v) => !v)}
              >
                <span>Histórico de escalas</span>
                <span className="lv-prep__meta no-print">
                  {sheet.history.length} {sheet.history.length === 1 ? 'escala' : 'escalas'} · {historyOpen ? 'Minimizar' : 'Expandir'}
                </span>
              </button>
            </h2>
            {/* Only hidden on screen: the printed sheet always carries the full history. */}
            <div id="lv-person-history" className={historyOpen ? undefined : 'lv-report__fold--closed'}>
            {sheet.history.length === 0 ? (
              <p className="lv-prep__meta">Não foi escalada neste período.</p>
            ) : (
              <div className="lv-report__scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Data</th>
                      <th>Escala e função</th>
                      {!sheet.person.noAccount && TYPES.map(([, label]) => <th key={label}>{label}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {sheet.history.map((item) => (
                      <tr key={item.scheduleId}>
                        <th scope="row">
                          <strong>{brDate(item.date)}</strong>
                        </th>
                        <td className="lv-report__what">
                          {item.title || 'Escala'}
                          {item.roles.length > 0 && <span className="lv-prep__meta"> · {item.roles.join(', ')}</span>}
                        </td>
                        {!sheet.person.noAccount && (
                          <>
                            <td data-label="Escala"><Status status={item.status} /></td>
                            {TYPES.slice(1).map(([key, label]) => {
                              const event = item.events.find((e) => e.type === key);
                              return <td key={key} data-label={label}><Status status={event?.status} /></td>;
                            })}
                          </>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {!sheet.person.noAccount && (
              <p className="lv-prep__meta">Ensaio, repasse e reunião só são pedidos a quem confirmou a escala. Mais antigas primeiro.</p>
            )}
            </div>
          </section>

          <section className="lv-card lv-report__block">
            <h2 className="lv-section__title">Músicas que tocou</h2>
            <Bars
              rows={sheet.songs.slice(0, 10).map((s) => ({ label: s.title, detail: s.artist, count: s.count }))}
              empty="Nenhuma música nas escalas em que participou."
            />
          </section>
        </>
      )}
    </div>
  );
};
