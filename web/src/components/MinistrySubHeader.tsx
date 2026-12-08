import { createContext, useContext, type ReactNode } from 'react';
import { ChevronLeft } from 'lucide-react';

/** Tema e conta, que as telas de ministério mostram no próprio cabeçalho. */
export const MinistryAccountActions = createContext<ReactNode>(null);

interface MinistrySubHeaderProps {
  title: string;
  description?: string;
  onBack: () => void;
  backLabel?: string;
  backTitle?: string;
  action?: ReactNode;
}

export function MinistrySubHeader({
  title,
  description,
  onBack,
  backLabel = 'Voltar',
  backTitle = 'Voltar',
  action,
}: MinistrySubHeaderProps) {
  const accountActions = useContext(MinistryAccountActions);

  return (
    <header className="ministry-subhead">
      <div className="lv-bar">
        <button type="button" className="lv-btn lv-btn--icon" style={{ minHeight: '44px', minWidth: '44px' }} onClick={onBack} aria-label={backLabel} title={backTitle}>
          <ChevronLeft size={22} aria-hidden="true" />
        </button>
        <div className="lv-bar__actions">
          {action}
          <div className="lv-head__account">{accountActions}</div>
        </div>
      </div>
      <h1 className="lv-title">{title}</h1>
      {description && <p className="lv-muted">{description}</p>}
    </header>
  );
}
