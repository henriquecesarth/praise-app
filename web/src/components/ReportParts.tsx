import React, { useEffect, useId, useRef, useState } from 'react';
import { ReportRate } from '../types';

export const brDate = (iso: string) => iso.split('-').reverse().join('/');

export const percent = (part: number, total: number) => (total === 0 ? null : Math.round((part / total) * 100));

export const TYPES = [
  ['schedule', 'Escala'],
  ['rehearsal', 'Ensaio'],
  ['run_through', 'Repasse/Som'],
  ['alignment', 'Reunião'],
] as const;

export const Kpi: React.FC<{ value: string; label: string; detail?: string }> = ({ value, label, detail }) => (
  <div className="lv-card lv-report__kpi">
    <strong className="lv-report__kpi-value">{value}</strong>
    <span className="lv-report__kpi-label">{label}</span>
    {detail && <span className="lv-prep__meta">{detail}</span>}
  </div>
);

/**
 * Stacked bar (confirmou / recusou / sem resposta). Hover, keyboard focus and a tap on a phone all show the
 * same balloon; screen readers get the same sentence as the bar's name. The balloon is `position: fixed`
 * so the table's own scrolling never clips it, and it is never printed.
 */
export const Stack: React.FC<{ rate: ReportRate; label: string }> = ({ rate, label }) => {
  const [tip, setTip] = useState<{ x: number; y: number } | null>(null);
  const bar = useRef<HTMLDivElement>(null);
  const touched = useRef(false);
  const tipId = useId();

  const open = tip !== null;
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const keepOpen = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = null;
  };
  /** A short delay lets the pointer travel from the bar onto the balloon (WCAG 1.4.13: hoverable). */
  const closeSoon = () => {
    keepOpen();
    closeTimer.current = setTimeout(() => setTip(null), 150);
  };
  useEffect(() => keepOpen, []);

  const show = () => {
    keepOpen();
    const box = bar.current?.getBoundingClientRect();
    if (!box) return;
    // Keep the balloon (at most ~280px wide) inside the window.
    const half = Math.min(140, window.innerWidth / 2 - 8);
    setTip({ x: Math.min(Math.max(box.left + box.width / 2, half + 8), window.innerWidth - half - 8), y: box.top });
  };

  useEffect(() => {
    if (!open) return;
    // The balloon is fixed: it follows its bar when the page or the table scrolls (a phone scrolls the bar
    // into view on tap) or the window changes size.
    const follow = () => show();
    // Esc dismisses it wherever the focus is (a mouse hover leaves the focus elsewhere).
    const dismiss = (e: KeyboardEvent) => { if (e.key === 'Escape') { keepOpen(); setTip(null); } };
    window.addEventListener('scroll', follow, true);
    window.addEventListener('resize', follow);
    document.addEventListener('keydown', dismiss);
    return () => {
      window.removeEventListener('scroll', follow, true);
      window.removeEventListener('resize', follow);
      document.removeEventListener('keydown', dismiss);
    };
    // `show` only reads refs and the window.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (rate.total === 0) return <span className="lv-prep__meta" aria-label={`${label}: sem dados`}>—</span>;

  const none = Math.max(rate.total - rate.confirmed - rate.declined, 0);
  const share = percent(rate.confirmed, rate.total);
  const counts = `Confirmou ${rate.confirmed} · Recusou ${rate.declined} · Sem resposta ${none}`;
  const summary = `${share}% confirmaram`;
  const width = (n: number) => `${(n / rate.total) * 100}%`;

  return (
    <div className="lv-report__cell">
      <div
        ref={bar}
        className="lv-report__stack"
        role="img"
        tabIndex={0}
        aria-label={`${label}: ${counts}. ${summary}.`}
        aria-describedby={tip ? tipId : undefined}
        onPointerDown={(e) => { touched.current = e.pointerType === 'touch'; }}
        onMouseEnter={show}
        // After a tap the browser sends a mouse "leave" right away; on touch the balloon stays until focus moves.
        onMouseLeave={() => { if (!touched.current) closeSoon(); }}
        onFocus={show}
        onBlur={() => { touched.current = false; keepOpen(); setTip(null); }}
      >
        <span className="lv-report__seg lv-report__seg--yes" style={{ width: width(rate.confirmed) }} />
        <span className="lv-report__seg lv-report__seg--no" style={{ width: width(rate.declined) }} />
        <span className="lv-report__seg lv-report__seg--none" style={{ width: width(none) }} />
      </div>
      <span className="lv-report__count" aria-hidden="true">{rate.confirmed}/{rate.total}</span>
      {tip && (
        <span
          id={tipId}
          role="tooltip"
          className="lv-report__tip no-print"
          style={{ left: tip.x, top: tip.y }}
          onMouseEnter={keepOpen}
          onMouseLeave={closeSoon}
        >
          <span>{counts}</span>
          <strong>{summary}</strong>
        </span>
      )}
    </div>
  );
};

export const Bars: React.FC<{ rows: Array<{ label: string; detail?: string; count: number }>; empty?: string }> = ({ rows, empty }) =>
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
