import { useState, useEffect, useRef } from 'react';
import { api } from '../api';
import { MinistrySubHeader } from './MinistrySubHeader';
import {
  Search, AtSign,
} from 'lucide-react';

interface MinistryMember {
  id: string;
  userId: string;
  name: string;
  email: string;
  role: string;
  birthDate?: string;
  isManual?: boolean;
}

interface Props {
  ministryId: string;
  currentUserId: string;
  isAdmin: boolean;
  onBack: () => void;
  showToast: (msg: string, type?: 'success' | 'error') => void;
}

export function AdminsView({ ministryId, currentUserId, isAdmin, onBack, showToast }: Props) {
  const [members, setMembers] = useState<MinistryMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const activeMinistryIdRef = useRef<string>(ministryId);
  activeMinistryIdRef.current = ministryId;
  const loadReqRef = useRef<number>(0);
  const isMountedRef = useRef<boolean>(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      loadReqRef.current += 1;
    };
  }, []);

  useEffect(() => {
    setMembers([]);
    loadMembers();
  }, [ministryId]);

  const loadMembers = async () => {
    const requestedMinistryId = ministryId;
    const reqId = ++loadReqRef.current;
    setLoading(true);
    try {
      const data = await api.getMinistryMembers(requestedMinistryId);
      if (!isMountedRef.current || loadReqRef.current !== reqId || activeMinistryIdRef.current !== requestedMinistryId) {
        return;
      }
      setMembers(data);
    } catch (err: any) {
      if (!isMountedRef.current || loadReqRef.current !== reqId || activeMinistryIdRef.current !== requestedMinistryId) {
        return;
      }
      showToast(err.message || 'Erro ao carregar membros.', 'error');
    } finally {
      if (isMountedRef.current && loadReqRef.current === reqId && activeMinistryIdRef.current === requestedMinistryId) {
        setLoading(false);
      }
    }
  };

  const handleToggleAdmin = async (member: MinistryMember) => {
    if (!isAdmin) return;
    const newRole: 'admin' | 'member' = member.role === 'admin' ? 'member' : 'admin';
    setUpdatingId(member.id);
    try {
      await api.updateMemberRole(ministryId, member.id, newRole);
      setMembers((prev) =>
        prev.map((m) => (m.id === member.id ? { ...m, role: newRole } : m))
      );
      showToast(
        newRole === 'admin'
          ? `"${member.name}" agora é Administrador(a).`
          : `"${member.name}" agora é Integrante.`
      );
    } catch (err: any) {
      showToast(err.message || 'Erro ao alterar permissão.', 'error');
    } finally {
      setUpdatingId(null);
    }
  };

  const getInitials = (name: string) =>
    name
      .split(' ')
      .slice(0, 2)
      .map((n) => n.charAt(0).toUpperCase())
      .join('');

  const filteredMembers = members.filter(
    (m) =>
      m.name.toLowerCase().includes(search.toLowerCase()) ||
      m.email.toLowerCase().includes(search.toLowerCase())
  );

  const adminCount = members.filter((m) => m.role === 'admin').length;

  return (
    <div className="admins-view lv-page lv-page--narrow ministry-screen">
      <MinistrySubHeader title="Administradores" onBack={onBack} />

      {/* Info card */}
      <div className="lv-card">
        <strong>Controle de Administradores</strong>
        <span className="lv-muted">
          Administradores têm permissão para criar, editar e excluir informações do ministério.
        </span>
        <span className="lv-muted">
          {adminCount} Administrador{adminCount !== 1 ? 'es' : ''} ativo{adminCount !== 1 ? 's' : ''}
        </span>
      </div>

      <div className="ministry-search">
        <Search size={18} aria-hidden="true" />
        <input
          type="text"
          placeholder="Buscar integrante por nome ou e-mail..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        {search && (
          <button type="button" className="lv-btn lv-btn--icon lv-btn--ghost" aria-label="Limpar busca" onClick={() => setSearch('')}>
            ✕
          </button>
        )}
      </div>

      {/* Members List with Toggle Switches */}
      {loading ? (
        <div className="lv-section">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="shimmer member-card-shimmer" />
          ))}
        </div>
      ) : filteredMembers.length === 0 ? (
        <div className="lv-card lv-empty">
          <strong>Nenhum integrante encontrado</strong>
          <span className="lv-muted">Tente alterar o termo da busca.</span>
        </div>
      ) : (
        <ul className="lv-list">
          {filteredMembers.map((member) => {
            const isMemberAdmin = member.role === 'admin';
            const isSelf = member.userId === currentUserId;
            const isUpdating = updatingId === member.id;

            return (
              <li key={member.id}>
                <div className="lv-row">
                  <span className="lv-avatar" aria-hidden="true">{getInitials(member.name)}</span>
                  <div className="lv-row__text">
                    <div className="lv-row__title">
                      <span>{member.name}</span>
                      {isSelf && <span className="lv-chip">Você</span>}
                      {member.isManual && <span className="lv-chip">Manual</span>}
                    </div>
                    <div className="lv-row__meta member-card-email admin-card-email">
                      <AtSign size={12} aria-hidden="true" />
                      <span>{member.email || '—'}</span>
                    </div>
                  </div>

                  <button
                    type="button"
                    className="ministry-switch"
                    aria-pressed={isMemberAdmin}
                    aria-label={`Administrador: ${member.name}`}
                    onClick={() => handleToggleAdmin(member)}
                    disabled={!isAdmin || isUpdating}
                    title={
                      isMemberAdmin
                        ? 'Clique para remover privilégios de admin'
                        : 'Clique para tornar administrador'
                    }
                  >
                    <span className="ministry-switch__track">
                      <span className="ministry-switch__knob">
                        {isUpdating && <span className="admin-spinner" />}
                      </span>
                    </span>
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

