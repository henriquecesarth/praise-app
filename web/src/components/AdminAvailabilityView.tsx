import { useState, useEffect, useCallback, useRef } from 'react';
import { api } from '../api';
import { MinistrySubHeader } from './MinistrySubHeader';
import { Avatar } from '../profile/Avatar';
import { ConsolidatedAvailabilityItem } from '../types';
import {
  AlertCircle, RefreshCw
} from 'lucide-react';

interface Props {
  ministryId: string;
  onBack: () => void;
  showToast?: (msg: string, type?: 'success' | 'error') => void;
}

type PresetKey = '7d' | '15d' | '30d' | 'this_month' | 'custom';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatDateISO(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function addDaysToDate(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const date = new Date(y, m - 1, d + days);
  return formatDateISO(date);
}

function getPresetDates(preset: '7d' | '15d' | '30d' | 'this_month'): { from: string; to: string } {
  const now = new Date();
  const todayStr = formatDateISO(now);
  if (preset === '7d') {
    return { from: todayStr, to: addDaysToDate(todayStr, 6) };
  }
  if (preset === '15d') {
    return { from: todayStr, to: addDaysToDate(todayStr, 14) };
  }
  if (preset === '30d') {
    return { from: todayStr, to: addDaysToDate(todayStr, 29) };
  }
  // this_month
  const firstDay = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-01`;
  const nextMonthFirst = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const lastDayDate = new Date(nextMonthFirst.getTime() - 24 * 60 * 60 * 1000);
  const lastDay = formatDateISO(lastDayDate);
  return { from: firstDay, to: lastDay };
}

function formatDateBR(dateStr?: string | null): string {
  if (!dateStr) return '';
  const cleanStr = dateStr.split('T')[0];
  const parts = cleanStr.split('-');
  if (parts.length === 3) {
    const [year, month, day] = parts;
    return `${day.padStart(2, '0')}/${month.padStart(2, '0')}/${year}`;
  }
  return dateStr;
}

function calculateInclusiveDays(fromStr: string, toStr: string): number {
  if (!fromStr || !toStr) return 0;
  const [y1, m1, d1] = fromStr.split('-').map(Number);
  const [y2, m2, d2] = toStr.split('-').map(Number);
  const t1 = Date.UTC(y1, m1 - 1, d1);
  const t2 = Date.UTC(y2, m2 - 1, d2);
  if (t2 < t1) return -1;
  return Math.round((t2 - t1) / (24 * 60 * 60 * 1000)) + 1;
}

export function AdminAvailabilityView({ ministryId, onBack, showToast: _showToast }: Props) {
  const [items, setItems] = useState<ConsolidatedAvailabilityItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isQueryTooLarge, setIsQueryTooLarge] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  // Filter & Range State
  const [selectedPreset, setSelectedPreset] = useState<PresetKey>('30d');
  const initialDates = getPresetDates('30d');
  const [fromDate, setFromDate] = useState(initialDates.from);
  const [toDate, setToDate] = useState(initialDates.to);
  const [selectedMemberId, setSelectedMemberId] = useState<string>('');

  // Members list for dropdown
  const [members, setMembers] = useState<Array<{ id: string; name: string; avatarVersion?: string }>>([]);

  // Race condition protection token
  const requestIdRef = useRef(0);

  // Synchronously reset tenant-scoped state during render on ministry switch (FINDING-6D1-002)
  const [prevMinistryId, setPrevMinistryId] = useState(ministryId);
  if (ministryId !== prevMinistryId) {
    setPrevMinistryId(ministryId);
    setSelectedMemberId('');
    setMembers([]);
    setItems([]);
    setNextCursor(null);
    setError(null);
    setIsQueryTooLarge(false);
    setLoading(true);
  }

  // Load ministry members for dropdown filter
  useEffect(() => {
    let active = true;
    api.getMinistryMembers(ministryId)
      .then((data) => {
        if (active) {
          setMembers((data || []).map((m) => ({ id: m.id, name: m.name, avatarVersion: m.avatarVersion })));
        }
      })
      .catch((err) => {
        console.warn('Erro ao carregar integrantes para filtro:', err);
      });
    return () => {
      active = false;
    };
  }, [ministryId]);

  // Load consolidated availability
  const loadAvailability = useCallback(
    async (cursorToUse?: string) => {
      const isInitial = !cursorToUse;
      if (isInitial) {
        setLoading(true);
        setError(null);
        setIsQueryTooLarge(false);
      } else {
        setLoadingMore(true);
      }

      // Taken before validating, so a rejected range also drops pending answers.
      const reqId = ++requestIdRef.current;

      // Validação do intervalo
      const inclusiveDays = calculateInclusiveDays(fromDate, toDate);
      if (inclusiveDays < 0) {
        setLoading(false);
        setLoadingMore(false);
        setError('A data final não pode ser anterior à data inicial.');
        return;
      }
      if (inclusiveDays > 90) {
        setLoading(false);
        setLoadingMore(false);
        setError(`O período de consulta não pode exceder 90 dias civis (selecionado: ${inclusiveDays} dias).`);
        return;
      }

      try {
        const response = await api.getConsolidatedAvailability(ministryId, {
          from: fromDate,
          to: toDate,
          memberId: selectedMemberId || undefined,
          limit: 50,
          cursor: cursorToUse,
        });

        if (reqId !== requestIdRef.current) return;

        if (isInitial) {
          setItems(response.data || []);
        } else {
          setItems((prev) => [...prev, ...(response.data || [])]);
        }
        setNextCursor(response.nextCursor);
        setError(null);
        setIsQueryTooLarge(false);
      } catch (err: any) {
        if (reqId !== requestIdRef.current) return;
        const msg = err?.message || 'Erro ao carregar disponibilidades da equipe.';
        const errCode = err?.code || err?.details?.code;
        if (errCode === 'AVAILABILITY_QUERY_TOO_LARGE' || msg.includes('excedeu o limite máximo')) {
          setIsQueryTooLarge(true);
        }
        setError(msg);
      } finally {
        if (reqId === requestIdRef.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [ministryId, fromDate, toDate, selectedMemberId]
  );

  // Trigger load when range or member filter changes
  useEffect(() => {
    loadAvailability();
  }, [loadAvailability]);

  // Handle Preset Select
  const handleSelectPreset = (preset: PresetKey) => {
    setSelectedPreset(preset);
    if (preset !== 'custom') {
      const dates = getPresetDates(preset);
      setFromDate(dates.from);
      setToDate(dates.to);
    }
  };

  const handleCustomDateChange = (type: 'from' | 'to', value: string) => {
    setSelectedPreset('custom');
    if (type === 'from') {
      setFromDate(value);
    } else {
      setToDate(value);
    }
  };

  return (
    <div className="admin-availability-page lv-page lv-page--narrow ministry-screen">
      <MinistrySubHeader
        title="Disponibilidade da Equipe"
        description="Consulte períodos de ausência dos integrantes para planejamento de escalas."
        onBack={onBack}
        backLabel="Voltar para configurações do ministério"
      />

      <div className="ministry-chips" role="group" aria-label="Filtros rápidos de período">
        {([['7d', 'Próximos 7 dias'], ['15d', 'Próximos 15 dias'], ['30d', 'Próximos 30 dias'], ['this_month', 'Este mês']] as const).map(([preset, label]) => (
          <button
            key={preset}
            type="button"
            aria-pressed={selectedPreset === preset}
            onClick={() => handleSelectPreset(preset)}
            style={{ minHeight: '44px' }}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Intervalo Personalizado & Filtro por Integrante */}
      <div className="ministry-fields">
        <div>
          <label htmlFor="filter-from-date">Data Inicial</label>
          <input
            id="filter-from-date"
            type="date"
            value={fromDate}
            onChange={(e) => handleCustomDateChange('from', e.target.value)}
          />
        </div>
        <div>
          <label htmlFor="filter-to-date">Data Final</label>
          <input
            id="filter-to-date"
            type="date"
            value={toDate}
            onChange={(e) => handleCustomDateChange('to', e.target.value)}
          />
        </div>
        <div>
          <label htmlFor="filter-member-select">Filtrar por Integrante</label>
          <select
            id="filter-member-select"
            value={selectedMemberId}
            onChange={(e) => setSelectedMemberId(e.target.value)}
          >
            <option value="">Todos os integrantes</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Feedback de Erro com Ação de Tentar Novamente */}
      {error && (
        <div role="alert" className="ministry-error">
          <div className="ministry-error__title">
            <AlertCircle size={20} />
            <span>{isQueryTooLarge ? 'Consulta muito ampla' : 'Erro ao carregar indisponibilidades'}</span>
          </div>
          <p>
            {isQueryTooLarge
              ? 'A quantidade de registros para o período solicitado excedeu o limite seguro de visualização. Por favor, restrinja o intervalo de datas ou selecione um integrante específico.'
              : error}
          </p>
          {!isQueryTooLarge && (
            <button type="button" className="lv-btn" onClick={() => loadAvailability()}>
              <RefreshCw size={16} />
              Tentar novamente
            </button>
          )}
        </div>
      )}

      {/* Estado: Carregando (Skeleton) */}
      {loading && (
        <div data-testid="availability-loading" className="lv-section">
          {[1, 2, 3].map((n) => (
            <div key={n} className="shimmer member-card-shimmer" />
          ))}
        </div>
      )}

      {/* Estado: Vazio (Query completada sem nenhum registro) */}
      {!loading && !error && items.length === 0 && (
        <div data-testid="availability-empty" className="lv-card lv-empty">
          <strong>Nenhum integrante com indisponibilidade</strong>
          <span className="lv-muted">
            Todos os integrantes estão disponíveis para escalas no período de {formatDateBR(fromDate)} a {formatDateBR(toDate)}.
          </span>
        </div>
      )}

      {/* Estado: Lista de Ausências */}
      {!loading && !error && items.length > 0 && (
        <div className="lv-section" data-testid="availability-list">
          <div className="lv-muted">
            {items.length} período{items.length !== 1 ? 's' : ''} de indisponibilidade registrado{items.length !== 1 ? 's' : ''}:
          </div>

          <ul className="lv-list">
            {items.map((item) => {
              const isSingleDay = item.startDate === item.endDate;
              const periodLabel = isSingleDay
                ? formatDateBR(item.startDate)
                : `${formatDateBR(item.startDate)} até ${formatDateBR(item.endDate)}`;

              return (
                <li key={item.id} data-testid={`availability-item-${item.id}`}>
                  <div className="lv-row">
                    <Avatar name={item.memberName} memberId={item.memberId} version={members.find((m) => m.id === item.memberId)?.avatarVersion} className="lv-avatar" />
                    <div className="lv-row__text">
                      <strong className="lv-row__title">{item.memberName}</strong>
                      <span className="lv-row__meta">{periodLabel}</span>
                    </div>
                    {item.allDay ? (
                      <span className="lv-pill lv-pill--pending">Dia inteiro</span>
                    ) : (
                      <span className="lv-pill">{item.startTime} às {item.endTime}</span>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>

          {/* Botão Carregar Mais (Touch Target >= 44px) */}
          {nextCursor && (
            <div style={{ textAlign: 'center' }}>
              <button
                type="button"
                className="lv-btn"
                onClick={() => loadAvailability(nextCursor)}
                disabled={loadingMore}
                data-testid="load-more-btn"
                style={{ minHeight: '44px' }}
              >
                {loadingMore ? (
                  <>
                    <RefreshCw size={16} className="animate-spin" />
                    Carregando mais...
                  </>
                ) : (
                  'Carregar mais'
                )}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
