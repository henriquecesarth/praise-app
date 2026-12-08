import React from 'react';
import { ArrowLeft, Shield, Lock, Trash2, Mail, ExternalLink, Server, CheckCircle2 } from 'lucide-react';
import { louvaioTheme } from '../theme/louvaioTheme';
import { COMPLIANCE_CONFIG } from '../config/compliance.config';

interface PrivacyPolicyViewProps {
  onNavigateHome?: () => void;
  onNavigateDeletion?: () => void;
}

export const PrivacyPolicyView: React.FC<PrivacyPolicyViewProps> = ({
  onNavigateHome,
  onNavigateDeletion,
}) => {
  const supportEmail = COMPLIANCE_CONFIG.publicSupportEmail;
  const privacyEmail = COMPLIANCE_CONFIG.privacyContactEmail;
  const controllerName = COMPLIANCE_CONFIG.controllerDisplayName;

  const handleBack = () => {
    if (onNavigateHome) {
      onNavigateHome();
    } else {
      window.location.assign('/');
    }
  };

  const handleGoToDeletion = () => {
    if (onNavigateDeletion) {
      onNavigateDeletion();
    } else {
      window.location.assign('/exclusao-conta');
    }
  };

  return (
    <div
      className="privacy-page-container legal-page"
      style={{
        backgroundColor: 'var(--bg-color)',
        paddingTop: 'max(20px, var(--safe-area-top))',
        paddingBottom: 'max(32px, var(--safe-area-bottom))',
      }}
    >
      {/* Top Navbar */}
      <header
        className="legal-bar"
      >
        <div className="legal-bar__brand">
          <button
            type="button"
            onClick={handleBack}
            className="action-icon-btn legal-back"
            aria-label="Voltar para a página inicial"
          >
            <ArrowLeft size={20} />
          </button>
          <div className="legal-logo" onClick={handleBack}>
            <img
              src={louvaioTheme.assets.logoPrimary}
              alt="LouvAIO"
              className="light-only legal-logo__img"
            />
            <img
              src={louvaioTheme.assets.logoInverse}
              alt="LouvAIO"
              className="dark-only legal-logo__img"
            />
          </div>
        </div>

        <button
          type="button"
          onClick={handleGoToDeletion}
          className="lv-btn"
        >
          <Trash2 size={16} />
          <span>Exclusão de Conta</span>
        </button>
      </header>

      {/* Main Content Area */}
      <main className="legal-main">
        <article className="legal-article">
          {/* Header Title */}
          <div className="legal-intro">
            <div className="legal-badge">
              <Shield size={14} />
              <span>Transparência e Privacidade</span>
            </div>
            <h1 className="lv-title">
              Política de Privacidade
            </h1>
            <p className="legal-lead">
              Esta política descreve como o <strong className="text-[var(--text-primary)]">{controllerName}</strong>{' '}
              trata e protege as informações de usuários, integrantes e líderes no aplicativo e plataforma web LouvAIO.
            </p>
          </div>

          {/* Section 1: Dados Pessoais Coletados */}
          <section className="legal-card">
            <h2 className="legal-card__title">
              <CheckCircle2 size={20} className="text-[var(--primary-light)]" />
              1. Informações Coletadas e Processadas
            </h2>
            <p className="legal-text">
              O LouvAIO processa exclusivamente as informações necessárias para viabilizar a organização de equipes musicais, cultos e liturgias:
            </p>
            <ul className="legal-list">
              <li>
                <strong className="text-[var(--text-primary)]">Dados de cadastro e identificação:</strong> Nome de exibição, endereço de e-mail e identificador de usuário exclusivo (Firebase UID).
              </li>
              <li>
                <strong className="text-[var(--text-primary)]">Associações e vínculos:</strong> Papel de atuação no ministério (administrador ou integrante), funções ministeriais e musicais atribuídas (ex.: vocal, instrumentos), e vinculação a organizações.
              </li>
              <li>
                <strong className="text-[var(--text-primary)]">Escalas e confirmações:</strong> Histórico de participação em eventos, confirmações e recusas de presença em escalas de louvor.
              </li>
              <li>
                <strong className="text-[var(--text-primary)]">Comentários de escalas:</strong> Mensagens e observações operacionais registradas entre os integrantes em escalas específicas.
              </li>
              <li>
                <strong className="text-[var(--text-primary)]">Indisponibilidade autodeclarada:</strong> Períodos informados em que o integrante não pode ser escalado (data/hora de início e término, indicação de dia inteiro e justificativa informada pelo usuário).
              </li>
              <li>
                <strong className="text-[var(--text-primary)]">Repertório e conteúdo do ministério:</strong> Músicas cadastradas, versões, tonalidades, andamento (BPM), durações, letras, links de referência externa (como YouTube e plataformas de áudio/partituras), pastas temáticas, artistas, ordens de culto (liturgias) e cifras inteligentes criadas ou editadas.
              </li>
            </ul>
          </section>

          {/* Section 2: Infraestrutura e Serviços de Terceiros */}
          <section className="legal-card">
            <h2 className="legal-card__title">
              <Server size={20} className="text-[var(--primary-light)]" />
              2. Infraestrutura e Compartilhamento Operacional
            </h2>
            <p className="legal-text">
              O LouvAIO não comercializa nem vende dados pessoais. Para operar com confiabilidade, a plataforma utiliza serviços de tecnologia consolidados:
            </p>
            <div className="legal-grid">
              <div className="legal-tile">
                <h3 className="legal-tile__title">Firebase & Google Cloud</h3>
                <p className="legal-tile__text">
                  Autenticação criptográfica de usuários (Firebase Authentication) e armazenamento persistente dos dados da plataforma (Cloud Firestore).
                </p>
              </div>

              <div className="legal-tile">
                <h3 className="legal-tile__title">Hospedagem & Execução Web</h3>
                <p className="legal-tile__text">
                  Infraestrutura de nuvem segura (Vercel) para entrega da aplicação web, Progressive Web App (PWA) e rotas da API REST.
                </p>
              </div>

              <div className="legal-tile">
                <h3 className="legal-tile__title">Processamento de Faturamento (Asaas)</h3>
                <p className="legal-tile__text">
                  Para ministérios assinantes de planos pagos, transações, cobranças e notas são processadas pelo gateway financeiro Asaas sob padrões bancários seguros.
                </p>
              </div>

              <div className="legal-tile">
                <h3 className="legal-tile__title">Mensageria WhatsApp (Integração Condicional: Meta / Zernio)</h3>
                <p className="legal-tile__text">
                  O envio de notificações operacionais via WhatsApp é um recurso estritamente condicional: só ocorre quando ativado e configurado pela liderança da organização (conforme plano contratado). Conforme as credenciais e provedores homologados habilitados no ambiente, o disparo pode utilizar a API oficial WhatsApp Cloud (Meta Platforms) ou o provedor parceiro Zernio. Se a organização não ativar a integração, nenhum dado é transmitido ou processado por esses provedores.
                </p>
              </div>
            </div>
          </section>

          {/* Section 3: Segurança */}
          <section className="legal-card">
            <h2 className="legal-card__title">
              <Lock size={20} className="text-[var(--primary-light)]" />
              3. Práticas de Segurança e Proteção
            </h2>
            <p className="legal-text">
              Adotamos práticas técnicas comprovadas para manter suas informações protegidas:
            </p>
            <ul className="legal-list">
              <li>Tráfego de rede com o backend em produção protegido por conexões criptografadas HTTPS / TLS.</li>
              <li>Autenticação de usuários gerenciada via Firebase Authentication com verificação criptográfica de identidade.</li>
              <li>Controle de acesso por permissões (administradores e integrantes) e isolamento estrito entre ministérios e organizações (multi-tenant boundary) no servidor.</li>
              <li>No aplicativo móvel, tokens de acesso não são persistidos intencionalmente no armazenamento de preferências (SharedPreferences) do app.</li>
              <li>Criptografia simétrica robusta (AES-256-GCM) para credenciais e segredos de integração externa armazenados no servidor.</li>
            </ul>
          </section>

          {/* Section 4: Exclusão de Conta */}
          <section className="legal-card">
            <h2 className="legal-card__title">
              <Trash2 size={20} className="text-[var(--primary-light)]" />
              4. Exclusão de Conta e Direitos do Titular
            </h2>
            <p className="legal-text">
              Você tem total autonomia para encerrar seu vínculo e solicitar a exclusão definitiva da sua conta LouvAIO a qualquer momento.
            </p>
            <div className="legal-callout">
              <p className="legal-tile__title">
                Como solicitar a exclusão:
              </p>
              <p className="legal-text">
                Acesse nossa página dedicada de exclusão em{' '}
                <a
                  href="/exclusao-conta"
                  onClick={(e) => {
                    e.preventDefault();
                    handleGoToDeletion();
                  }}
                  className="font-semibold text-[var(--primary-light)] underline inline-flex items-center gap-1"
                >
                  louvaio.com/exclusao-conta
                  <ExternalLink size={14} />
                </a>
                . Após a autenticação segura e resolução de eventuais pendências de liderança ou faturamento, a exclusão da sua conta e dos seus dados pessoais é executada de forma definitiva.
              </p>
            </div>
          </section>

          {/* Section 5: Retenção e Anonimização */}
          <section className="legal-card">
            <h2 className="legal-card__title">
              <Shield size={20} className="text-[var(--primary-light)]" />
              5. Ressalvas de Retenção e Anonimização
            </h2>
            <p className="legal-text">
              Ao concluir a exclusão de uma conta:
            </p>
            <ul className="legal-list">
              <li>
                <strong className="text-[var(--text-primary)]">Dados pessoais e comentários:</strong> Seu perfil, credenciais de acesso, dados de contato, indisponibilidades cadastradas e todos os comentários de escalas de louvor de sua autoria são permanentemente excluídos.
              </li>
              <li>
                <strong className="text-[var(--text-primary)]">Participação em escalas:</strong> Suas confirmações e escalações em eventos futuros são canceladas e removidas. Nas escalas passadas já executadas, sua identidade é anonimizada (&ldquo;Usuário excluído&rdquo;).
              </li>
              <li>
                <strong className="text-[var(--text-primary)]">Conteúdo compartilhado da igreja:</strong> Recursos criados para a equipe (músicas cadastradas, versões, cifras inteligentes, liturgias/roteiros e avisos) permanecem preservados em benefício do ministério para não prejudicar o culto, tendo a autoria pessoal desassociada do seu nome e anonimizada.
              </li>
              <li>
                <strong className="text-[var(--text-primary)]">Registros fiscais e contábeis:</strong> Transações financeiras e faturas processadas pelo provedor de pagamento (Asaas) podem ser retidas nos termos e prazos estritamente exigidos pela legislação contábil e fiscal aplicável.
              </li>
            </ul>
          </section>

          {/* Section 6: Contato */}
          <section className="legal-card">
            <h2 className="legal-card__title">
              <Mail size={20} className="text-[var(--primary-light)]" />
              6. Canal de Atendimento e Privacidade
            </h2>
            <p className="legal-text">
              Dúvidas sobre o tratamento dos seus dados ou sobre esta política podem ser enviadas diretamente para a equipe LouvAIO:
            </p>
            <div className="legal-contacts">
              <a
                href={`mailto:${privacyEmail}`}
                className="legal-contact"
              >
                <Mail size={16} className="text-[var(--primary-light)]" />
                <span>Privacidade: {privacyEmail}</span>
              </a>
              {supportEmail !== privacyEmail && (
                <a
                  href={`mailto:${supportEmail}`}
                  className="legal-contact"
                >
                  <Mail size={16} className="text-[var(--primary-light)]" />
                  <span>Suporte: {supportEmail}</span>
                </a>
              )}
            </div>
          </section>
        </article>
      </main>

      {/* Footer */}
      <footer className="legal-footer">
        &copy; {new Date().getFullYear()} {controllerName}. Todos os direitos reservados.
      </footer>
    </div>
  );
};
