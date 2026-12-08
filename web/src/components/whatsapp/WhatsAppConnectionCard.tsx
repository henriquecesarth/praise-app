import { useState, useEffect, useRef } from 'react';
import {
  Edit2,
  Check,
  X,
  Phone,
  Star,
  Building,
  AlertCircle,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { api } from '../../api';
import type { WhatsAppConnectionDto } from '../../whatsapp.types';
import { classifyWhatsAppError } from '../../whatsapp-errors';

export interface WhatsAppConnectionCardProps {
  connection: WhatsAppConnectionDto;
  organizationId: string;
  availableMinistries?: Array<{ id: string; name: string }>;
  onConnectionUpdated: (updated: WhatsAppConnectionDto) => void;
  onRequestDisconnect: (connection: WhatsAppConnectionDto) => void;
  onResume?: (connection: WhatsAppConnectionDto) => void;
  canResume?: boolean;
}

export function WhatsAppConnectionCard({
  connection,
  organizationId,
  availableMinistries = [],
  onConnectionUpdated,
  onRequestDisconnect,
  onResume,
  canResume = false,
}: WhatsAppConnectionCardProps) {
  const [isEditingName, setIsEditingName] = useState(false);
  const [nameInput, setNameInput] = useState(connection.displayName);
  const [nameError, setNameError] = useState<string | null>(null);
  const [savingName, setSavingName] = useState(false);

  const [savingDefault, setSavingDefault] = useState(false);
  const [savingAssignment, setSavingAssignment] = useState(false);
  const [selectedMinistryId, setSelectedMinistryId] = useState<string>(
    connection.assignedMinistryId || ''
  );
  const [cardError, setCardError] = useState<string | null>(null);

  const orgRef = useRef(organizationId);
  const connIdRef = useRef(connection.id);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    orgRef.current = organizationId;
    connIdRef.current = connection.id;
  }, [organizationId, connection.id]);

  // Sync state if props change externally
  useEffect(() => {
    setNameInput(connection.displayName);
    setSelectedMinistryId(connection.assignedMinistryId || '');
  }, [connection.displayName, connection.assignedMinistryId]);

  const isDisconnected = connection.status === 'disconnected';
  const isConnected = connection.status === 'connected';
  const isResumable =
    canResume && (connection.status === 'pending' || connection.status === 'connecting');

  // Status badge config
  const statusConfig = {
    connected: { label: 'Conectado', bg: 'var(--status-success-bg)', color: 'var(--success-color)' },
    connecting: { label: 'Conectando', bg: 'var(--status-info-bg)', color: 'var(--status-info-text)' },
    pending: { label: 'Pendente', bg: 'var(--status-warning-bg)', color: 'var(--status-warning-text)' },
    error: { label: 'Erro', bg: 'var(--status-danger-bg)', color: 'var(--error-color)' },
    disabled_by_user: { label: 'Desativado', bg: 'var(--surface-variant)', color: 'var(--text-secondary)' },
    disconnected: { label: 'Desconectado', bg: 'var(--surface-variant)', color: 'var(--text-secondary)' },
  }[connection.status] || {
    label: connection.status,
    bg: 'var(--surface-variant)',
    color: 'var(--text-secondary)',
  };

  const providerLabel = connection.provider === 'meta_cloud_api' ? 'Meta Cloud API' : 'Zernio';

  const assignedMinistryName = connection.assignedMinistryId
    ? availableMinistries.find((m) => m.id === connection.assignedMinistryId)?.name ||
      connection.assignedMinistryId
    : null;

  // Handle Save Display Name
  const handleSaveDisplayName = async () => {
    const trimmed = nameInput.trim();
    if (!trimmed) {
      setNameError('O nome de exibição não pode ficar vazio.');
      return;
    }
    if (trimmed.length > 100) {
      setNameError('O nome de exibição deve ter no máximo 100 caracteres.');
      return;
    }

    const targetOrg = organizationId;
    const targetConnId = connection.id;

    setSavingName(true);
    setNameError(null);
    setCardError(null);

    try {
      const updated = await api.updateWhatsAppConnection(targetOrg, targetConnId, {
        displayName: trimmed,
      });

      if (
        !isMountedRef.current ||
        targetOrg !== orgRef.current ||
        targetConnId !== connIdRef.current
      ) {
        return;
      }

      setIsEditingName(false);
      onConnectionUpdated(updated);
    } catch (err) {
      if (
        !isMountedRef.current ||
        targetOrg !== orgRef.current ||
        targetConnId !== connIdRef.current
      ) {
        return;
      }
      const msg = classifyWhatsAppError(err).userMessage;
      setNameError(msg);
    } finally {
      if (
        isMountedRef.current &&
        targetOrg === orgRef.current &&
        targetConnId === connIdRef.current
      ) {
        setSavingName(false);
      }
    }
  };

  // Handle Toggle Organization Default
  const handleToggleDefault = async (makeDefault: boolean) => {
    const targetOrg = organizationId;
    const targetConnId = connection.id;

    setSavingDefault(true);
    setCardError(null);

    try {
      const updated = await api.updateWhatsAppConnection(targetOrg, targetConnId, {
        isOrganizationDefault: makeDefault,
      });

      if (
        !isMountedRef.current ||
        targetOrg !== orgRef.current ||
        targetConnId !== connIdRef.current
      ) {
        return;
      }

      onConnectionUpdated(updated);
    } catch (err) {
      if (
        !isMountedRef.current ||
        targetOrg !== orgRef.current ||
        targetConnId !== connIdRef.current
      ) {
        return;
      }
      setCardError(classifyWhatsAppError(err).userMessage);
    } finally {
      if (
        isMountedRef.current &&
        targetOrg === orgRef.current &&
        targetConnId === connIdRef.current
      ) {
        setSavingDefault(false);
      }
    }
  };

  // Handle Save Ministry Assignment
  const handleSaveAssignment = async () => {
    const targetOrg = organizationId;
    const targetConnId = connection.id;

    setSavingAssignment(true);
    setCardError(null);

    try {
      const updated = await api.updateWhatsAppConnection(targetOrg, targetConnId, {
        assignedMinistryId: selectedMinistryId ? selectedMinistryId : null,
      });

      if (
        !isMountedRef.current ||
        targetOrg !== orgRef.current ||
        targetConnId !== connIdRef.current
      ) {
        return;
      }

      onConnectionUpdated(updated);
    } catch (err) {
      if (
        !isMountedRef.current ||
        targetOrg !== orgRef.current ||
        targetConnId !== connIdRef.current
      ) {
        return;
      }
      setCardError(classifyWhatsAppError(err).userMessage);
    } finally {
      if (
        isMountedRef.current &&
        targetOrg === orgRef.current &&
        targetConnId === connIdRef.current
      ) {
        setSavingAssignment(false);
      }
    }
  };

  return (
    <div
      className="card whatsapp-connection-card"
      data-testid={`whatsapp-connection-card-${connection.id}`}
      style={{
        padding: '20px',
        borderRadius: 'var(--shape-list)',
        background: 'var(--surface-color)',
        border: '1px solid var(--border-color)',
        marginBottom: '16px',
        opacity: isDisconnected ? 0.75 : 1,
      }}
    >
      {/* Top Header: Title, Edit, and Status */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '12px',
          marginBottom: '12px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flex: 1, minWidth: '240px' }}>
          {!isEditingName ? (
            <>
              <h3
                style={{
                  fontSize: '1.05rem',
                  fontWeight: 700,
                  margin: 0,
                  color: 'var(--text-primary)',
                }}
              >
                {connection.displayName}
              </h3>
              {!isDisconnected && (
                <button
                  type="button"
                  className="btn btn-icon min-h-[44px]"
                  data-testid={`edit-display-name-btn-${connection.id}`}
                  onClick={() => {
                    setNameInput(connection.displayName);
                    setNameError(null);
                    setIsEditingName(true);
                  }}
                  title="Editar nome de exibição"
                  aria-label="Editar nome de exibição"
                  style={{
                    minHeight: '44px',
                    minWidth: '44px',
                    padding: '8px',
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--text-secondary)',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Edit2 size={16} />
                </button>
              )}
            </>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', width: '100%', maxWidth: '400px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <input
                  type="text"
                  value={nameInput}
                  onChange={(e) => {
                    setNameInput(e.target.value);
                    if (nameError) setNameError(null);
                  }}
                  maxLength={100}
                  data-testid={`display-name-input-${connection.id}`}
                  className="input-field"
                  placeholder="Nome de exibição"
                  disabled={savingName}
                  style={{
                    flex: 1,
                    padding: '8px 12px',
                    borderRadius: 'var(--shape-control)',
                    border: nameError ? '1px solid var(--error-color)' : '1px solid var(--border-color)',
                    background: 'var(--surface-variant)',
                    color: 'var(--text-primary)',
                    minHeight: '44px',
                  }}
                />
                <button
                  type="button"
                  className="btn btn-primary min-h-[44px]"
                  data-testid={`save-display-name-btn-${connection.id}`}
                  onClick={handleSaveDisplayName}
                  disabled={savingName || !nameInput.trim() || nameInput.trim().length > 100}
                  aria-label="Salvar nome"
                  style={{
                    minHeight: '44px',
                    minWidth: '44px',
                    padding: '8px 12px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Check size={16} />
                </button>
                <button
                  type="button"
                  className="btn btn-secondary min-h-[44px]"
                  data-testid={`cancel-display-name-btn-${connection.id}`}
                  onClick={() => {
                    setIsEditingName(false);
                    setNameInput(connection.displayName);
                    setNameError(null);
                  }}
                  disabled={savingName}
                  aria-label="Cancelar edição"
                  style={{
                    minHeight: '44px',
                    minWidth: '44px',
                    padding: '8px 12px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <X size={16} />
                </button>
              </div>
              {nameError && (
                <span
                  data-testid={`display-name-error-${connection.id}`}
                  style={{ color: 'var(--error-color)', fontSize: '0.82rem' }}
                >
                  {nameError}
                </span>
              )}
            </div>
          )}
        </div>

        {/* Badges: Provider & Status */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <span
            data-testid={`connection-provider-badge-${connection.id}`}
            style={{
              fontSize: '0.8rem',
              padding: '4px 10px',
              borderRadius: 'var(--shape-list)',
              fontWeight: 600,
              background: 'var(--status-info-bg)',
              color: 'var(--status-info-text)',
              border: '1px solid var(--status-info-border)',
            }}
          >
            {providerLabel}
          </span>
          <span
            data-testid={`connection-status-badge-${connection.id}`}
            style={{
              fontSize: '0.8rem',
              padding: '4px 10px',
              borderRadius: 'var(--shape-list)',
              fontWeight: 600,
              background: statusConfig.bg,
              color: statusConfig.color,
            }}
          >
            {statusConfig.label}
          </span>
        </div>
      </div>

      {/* Details Row: Phone and Routing Badges */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '16px', flexWrap: 'wrap', marginBottom: '12px' }}>
        <div
          data-testid={`connection-phone-${connection.id}`}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            color: 'var(--text-secondary)',
            fontSize: '0.9rem',
          }}
        >
          <Phone size={15} style={{ color: 'var(--text-tertiary)' }} />
          <span>{connection.phoneNumber || 'Telefone não registrado'}</span>
        </div>

        {/* Organization Default Badge */}
        {connection.isOrganizationDefault && (
          <span
            data-testid={`connection-default-badge-${connection.id}`}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              fontSize: '0.78rem',
              padding: '3px 8px',
              borderRadius: 'var(--shape-control)',
              fontWeight: 600,
              background: 'var(--status-success-bg)',
              color: 'var(--success-color)',
              border: '1px solid var(--status-success-border)',
            }}
          >
            <Star size={12} />
            <span>Padrão da Organização</span>
          </span>
        )}

        {/* Ministry Assignment Badge */}
        {connection.assignedMinistryId && (
          <span
            data-testid={`connection-assigned-badge-${connection.id}`}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              fontSize: '0.78rem',
              padding: '3px 8px',
              borderRadius: 'var(--shape-control)',
              fontWeight: 600,
              background: 'var(--status-info-bg)',
              color: 'var(--status-info-text)',
              border: '1px solid var(--status-info-border)',
            }}
          >
            <Building size={12} />
            <span>Atribuído ao ministério: {assignedMinistryName}</span>
          </span>
        )}
      </div>

      {/* Status Reason / Warning */}
      {connection.statusReason && (
        <div
          data-testid={`connection-status-reason-${connection.id}`}
          style={{
            padding: '8px 12px',
            borderRadius: 'var(--shape-control)',
            background: 'var(--status-danger-bg)',
            border: '1px solid var(--status-danger-border)',
            color: 'var(--error-color)',
            fontSize: '0.84rem',
            marginBottom: '14px',
          }}
        >
          {connection.statusReason}
        </div>
      )}

      {/* Card Error Alert (if any configuration action failed) */}
      {cardError && (
        <div
          role="alert"
          data-testid={`card-error-${connection.id}`}
          style={{
            padding: '8px 12px',
            borderRadius: 'var(--shape-control)',
            background: 'var(--status-danger-bg)',
            border: '1px solid var(--error-color)',
            color: 'var(--error-color)',
            fontSize: '0.85rem',
            marginBottom: '14px',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
          }}
        >
          <AlertCircle size={16} style={{ flexShrink: 0 }} />
          <span>{cardError}</span>
        </div>
      )}

      {/* Resume CTA (if pending/connecting and authorized) */}
      {isResumable && onResume && (
        <div style={{ marginBottom: '14px' }}>
          <button
            type="button"
            className="btn btn-secondary min-h-[44px]"
            data-testid={`resume-connection-btn-${connection.id}`}
            onClick={() => onResume(connection)}
            style={{
              minHeight: '44px',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              padding: '8px 16px',
              fontWeight: 600,
            }}
          >
            <RefreshCw size={16} />
            <span>Retomar configuração</span>
          </button>
        </div>
      )}

      {/* Configuration Controls (Default, Assignment, Disconnect) */}
      {!isDisconnected && (
        <div
          style={{
            borderTop: '1px solid var(--border-color)',
            paddingTop: '14px',
            marginTop: '10px',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
          }}
        >
          {/* Row: Default and Ministry Assignment */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '14px',
            }}
          >
            {/* Organization Default Button */}
            <div>
              {connection.isOrganizationDefault ? (
                <button
                  type="button"
                  className="btn btn-secondary min-h-[44px]"
                  data-testid={`remove-default-btn-${connection.id}`}
                  onClick={() => handleToggleDefault(false)}
                  disabled={savingDefault}
                  style={{
                    minHeight: '44px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '8px 14px',
                    fontSize: '0.88rem',
                  }}
                >
                  <Star size={15} />
                  <span>Remover como padrão</span>
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-secondary min-h-[44px]"
                  data-testid={`set-default-btn-${connection.id}`}
                  onClick={() => handleToggleDefault(true)}
                  disabled={
                    savingDefault ||
                    !isConnected ||
                    connection.assignedMinistryId !== null
                  }
                  title={
                    connection.assignedMinistryId !== null
                      ? 'Uma conexão atribuída a um ministério não pode ser definida como padrão.'
                      : !isConnected
                      ? 'Apenas conexões ativas podem ser configuradas como padrão.'
                      : 'Definir como conexão padrão da organização'
                  }
                  style={{
                    minHeight: '44px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '8px 14px',
                    fontSize: '0.88rem',
                  }}
                >
                  <Star size={15} />
                  <span>Definir como padrão</span>
                </button>
              )}
            </div>

            {/* Ministry Assignment Control */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <label
                htmlFor={`assign-select-${connection.id}`}
                style={{ fontSize: '0.86rem', color: 'var(--text-secondary)' }}
              >
                Ministério:
              </label>
              <select
                id={`assign-select-${connection.id}`}
                data-testid={`assign-ministry-select-${connection.id}`}
                value={selectedMinistryId}
                onChange={(e) => setSelectedMinistryId(e.target.value)}
                disabled={
                  savingAssignment ||
                  !isConnected ||
                  connection.isOrganizationDefault
                }
                title={
                  connection.isOrganizationDefault
                    ? 'A conexão padrão não pode ser atribuída exclusivamente.'
                    : !isConnected
                    ? 'Apenas conexões ativas podem ser atribuídas exclusivamente.'
                    : 'Selecione o ministério para atribuição exclusiva'
                }
                className="input-field"
                style={{
                  minHeight: '44px',
                  padding: '8px 12px',
                  borderRadius: 'var(--shape-control)',
                  border: '1px solid var(--border-color)',
                  background: 'var(--surface-variant)',
                  color: 'var(--text-primary)',
                  fontSize: '0.88rem',
                }}
              >
                <option value="">Nenhum (Disponível para a organização)</option>
                {availableMinistries.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>

              <button
                type="button"
                className="btn btn-secondary min-h-[44px]"
                data-testid={`save-assignment-btn-${connection.id}`}
                onClick={handleSaveAssignment}
                disabled={
                  savingAssignment ||
                  !isConnected ||
                  connection.isOrganizationDefault ||
                  selectedMinistryId === (connection.assignedMinistryId || '')
                }
                style={{
                  minHeight: '44px',
                  padding: '8px 14px',
                  fontSize: '0.88rem',
                }}
              >
                {savingAssignment ? 'Salvando…' : 'Salvar atribuição'}
              </button>
            </div>

            {/* Disconnect Action */}
            <div style={{ marginLeft: 'auto' }}>
              <button
                type="button"
                className="btn min-h-[44px]"
                data-testid={`disconnect-connection-btn-${connection.id}`}
                onClick={() => onRequestDisconnect(connection)}
                style={{
                  minHeight: '44px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '8px 14px',
                  fontSize: '0.88rem',
                  color: 'var(--error-color)',
                  background: 'transparent',
                  border: '1px solid var(--status-danger-border)',
                  borderRadius: 'var(--shape-control)',
                  cursor: 'pointer',
                }}
              >
                <Trash2 size={15} />
                <span>Desconectar</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
