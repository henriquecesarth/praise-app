import React from 'react';
import { MinistrySubscriptionSummary } from '../types';
import { AlertTriangle, Clock, ShieldAlert, ArrowRight } from 'lucide-react';

interface Props {
  summary: MinistrySubscriptionSummary | null;
  onNavigateToPlans?: () => void;
}

export const RestrictedBanner: React.FC<Props> = ({ summary, onNavigateToPlans }) => {
  if (!summary) return null;

  const { accessMode, administrativelySuspended, suspensionReason } = summary.subscription;

  // Em modo normal, não renderiza banner
  if (accessMode === 'normal' && !administrativelySuspended) {
    return null;
  }

  // 1. Suspensão Administrativa
  if (accessMode === 'suspended' || administrativelySuspended) {
    return (
      <aside
        role="alert"
        aria-live="polite"
        className="restricted-banner suspended animate-fade-in"
        style={{
          background: 'var(--status-danger-bg)',
          border: 'none',
          borderRadius: 'var(--shape-list)',
          padding: '14px 16px',
          marginBottom: '16px',
          display: 'flex',
          flexDirection: 'column',
          gap: '10px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px' }}>
          <div
            style={{
              padding: '6px',
              borderRadius: 'var(--shape-control)',
              background: 'var(--action-primary-bg)',
              color: 'var(--text-on-accent)',
              display: 'flex',
              flexShrink: 0,
            }}
          >
            <ShieldAlert size={18} aria-hidden="true" />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <h4
              style={{
                margin: 0,
                fontFamily: 'var(--font-display)',
                fontSize: '1.05rem',
                fontWeight: 600,
                color: 'var(--text-primary)',
              }}
            >
              Ministério suspenso
            </h4>
            <p
              style={{
                margin: '4px 0 0 0',
                fontSize: '0.85rem',
                color: 'var(--text-secondary)',
                lineHeight: 1.4,
              }}
            >
              Este ministério está temporariamente suspenso pela plataforma. As operações estão
              indisponíveis no momento.
              {suspensionReason ? ` Motivo: ${suspensionReason}` : ''}
            </p>
          </div>
        </div>

        {onNavigateToPlans && (
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button
              type="button"
              onClick={onNavigateToPlans}
              style={{
                minHeight: '44px',
                padding: '8px 16px',
                borderRadius: 'var(--shape-control)',
                background: 'transparent',
                border: '1px solid var(--status-danger-text)',
                color: 'var(--status-danger-text)',
                fontSize: '0.85rem',
                fontWeight: 600,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <span>Ver detalhes da assinatura</span>
              <ArrowRight size={14} aria-hidden="true" />
            </button>
          </div>
        )}
      </aside>
    );
  }

  // 2. Período de Graça (Grace)
  if (accessMode === 'grace') {
    const days = summary.graceDaysRemaining ?? 0;
    const isPaymentFailure = summary.graceReason === 'payment_failure' || summary.paymentStatus?.state === 'past_due';

    return (
      <aside
        role="alert"
        aria-live="polite"
        className="restricted-banner grace animate-fade-in"
        style={{
          background: 'var(--status-warning-bg)',
          border: 'none',
          borderRadius: 'var(--shape-list)',
          padding: '14px 16px',
          marginBottom: '16px',
          display: 'flex',
          flexDirection: 'column',
          gap: '10px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px' }}>
          <div
            style={{
              padding: '6px',
              borderRadius: 'var(--shape-control)',
              background: 'var(--status-warning-text)',
              color: 'var(--status-warning-bg)',
              display: 'flex',
              flexShrink: 0,
            }}
          >
            <Clock size={18} aria-hidden="true" />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <h4
              style={{
                margin: 0,
                fontFamily: 'var(--font-display)',
                fontSize: '1.05rem',
                fontWeight: 600,
                color: 'var(--text-primary)',
              }}
            >
              {isPaymentFailure ? 'Regularização de pagamento pendente' : 'Período de adaptação ativo'}
            </h4>
            <p
              style={{
                margin: '4px 0 0 0',
                fontSize: '0.85rem',
                color: 'var(--text-secondary)',
                lineHeight: 1.4,
              }}
            >
              {isPaymentFailure ? (
                <>
                  Não conseguimos confirmar a renovação da assinatura. Você tem{' '}
                  <strong>
                    {days} {days === 1 ? 'dia restante' : 'dias restantes'}
                  </strong>{' '}
                  no período de regularização enquanto seu acesso continua disponível. Seus dados continuam 100% preservados.
                </>
              ) : (
                <>
                  Seu ministério está acima dos limites do plano atual. Você tem{' '}
                  <strong>
                    {days} {days === 1 ? 'dia restante' : 'dias restantes'}
                  </strong>{' '}
                  para ajustar sua utilização antes que novas operações sejam restringidas.
                </>
              )}
            </p>

            {!isPaymentFailure && (
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: '8px',
                  marginTop: '8px',
                }}
              >
                {summary.overLimitDetails.membersOver && (
                  <span
                    style={{
                      fontSize: '0.75rem',
                      padding: '2px 8px',
                      borderRadius: '4px',
                      background: 'var(--surface-color)',
                      color: 'var(--status-warning-text)',
                      fontWeight: 600,
                    }}
                  >
                    Membros: {summary.usage.membersCount} / {summary.quotas.members}
                  </span>
                )}
                {summary.overLimitDetails.songsOver && (
                  <span
                    style={{
                      fontSize: '0.75rem',
                      padding: '2px 8px',
                      borderRadius: '4px',
                      background: 'var(--surface-color)',
                      color: 'var(--status-warning-text)',
                      fontWeight: 600,
                    }}
                  >
                    Músicas: {summary.usage.songsCount} / {summary.quotas.songs}
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        {onNavigateToPlans && (
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button
              type="button"
              onClick={onNavigateToPlans}
              style={{
                minHeight: '44px',
                padding: '8px 16px',
                borderRadius: 'var(--shape-control)',
                background: 'var(--action-primary-bg)',
                border: 'none',
                color: 'var(--text-on-accent)',
                fontSize: '0.85rem',
                fontWeight: 600,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <span>{isPaymentFailure ? 'Regularizar pagamento' : 'Ver plano e utilização'}</span>
              <ArrowRight size={14} aria-hidden="true" />
            </button>
          </div>
        )}
      </aside>
    );
  }

  // 3. Modo Restrito por Excesso de Uso / Pendência Financeira (Restricted Over Limit)
  if (accessMode === 'restricted_over_limit') {
    const isPaymentRestricted = summary.paymentStatus?.state === 'past_due' || summary.subscription.billingStatus === 'past_due';

    return (
      <aside
        role="alert"
        aria-live="polite"
        className="restricted-banner over-limit animate-fade-in"
        style={{
          background: 'var(--status-danger-bg)',
          border: 'none',
          borderRadius: 'var(--shape-list)',
          padding: '14px 16px',
          marginBottom: '16px',
          display: 'flex',
          flexDirection: 'column',
          gap: '10px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px' }}>
          <div
            style={{
              padding: '6px',
              borderRadius: 'var(--shape-control)',
              background: 'var(--action-primary-bg)',
              color: 'var(--text-on-accent)',
              display: 'flex',
              flexShrink: 0,
            }}
          >
            <AlertTriangle size={18} aria-hidden="true" />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <h4
              style={{
                margin: 0,
                fontFamily: 'var(--font-display)',
                fontSize: '1.05rem',
                fontWeight: 600,
                color: 'var(--text-primary)',
              }}
            >
              {isPaymentRestricted ? 'Acesso restrito por pendência financeira' : 'Uso acima do limite do plano'}
            </h4>
            <p
              style={{
                margin: '4px 0 0 0',
                fontSize: '0.85rem',
                color: 'var(--text-secondary)',
                lineHeight: 1.4,
              }}
            >
              {isPaymentRestricted ? (
                <>
                  O período de regularização expirou. Seus dados continuam 100% preservados para consulta.
                  Regularize o pagamento da assinatura para restaurar o acesso completo.
                </>
              ) : (
                <>
                  Seu ministério está acima dos limites do plano atual. Seus dados continuam disponíveis
                  para consulta. Para retomar as operações do ministério, reduza a utilização até os
                  limites do plano ou altere o plano quando essa opção estiver disponível.
                </>
              )}
            </p>

            {!isPaymentRestricted && (
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: '8px',
                  marginTop: '8px',
                }}
              >
                {summary.overLimitDetails.membersOver && (
                  <span
                    style={{
                      fontSize: '0.75rem',
                      padding: '2px 8px',
                      borderRadius: '4px',
                      background: 'var(--surface-color)',
                      color: 'var(--status-danger-text)',
                      fontWeight: 600,
                    }}
                  >
                    Membros: {summary.usage.membersCount} / {summary.quotas.members}
                  </span>
                )}
                {summary.overLimitDetails.songsOver && (
                  <span
                    style={{
                      fontSize: '0.75rem',
                      padding: '2px 8px',
                      borderRadius: '4px',
                      background: 'var(--surface-color)',
                      color: 'var(--status-danger-text)',
                      fontWeight: 600,
                    }}
                  >
                    Músicas: {summary.usage.songsCount} / {summary.quotas.songs}
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        {onNavigateToPlans && (
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button
              type="button"
              onClick={onNavigateToPlans}
              style={{
                minHeight: '44px',
                padding: '8px 16px',
                borderRadius: 'var(--shape-control)',
                background: 'var(--action-primary-bg)',
                border: 'none',
                color: 'var(--text-on-accent)',
                fontSize: '0.85rem',
                fontWeight: 600,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <span>{isPaymentRestricted ? 'Regularizar pagamento' : 'Ver detalhes'}</span>
              <ArrowRight size={14} aria-hidden="true" />
            </button>
          </div>
        )}
      </aside>
    );
  }

  return null;
};
