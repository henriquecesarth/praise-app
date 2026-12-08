import React, { useState } from 'react';
import { Eye, EyeOff, AlertCircle } from 'lucide-react';
import { api } from '../api';
import '../styles/login.css';

interface LoginPageProps {
  onLoginSuccess: (user: { id: string; email: string; name: string }) => void;
}

export const LoginPage: React.FC<LoginPageProps> = ({ onLoginSuccess }) => {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      if (mode === 'signup') {
        const res = await api.signUp(name, email, password);
        if (res.token) {
          localStorage.setItem('praise_auth_token', res.token);
        }
        onLoginSuccess(res.user);
      } else {
        const res = await api.login(email, password);
        if (res.token) {
          localStorage.setItem('praise_auth_token', res.token);
        }
        onLoginSuccess(res.user);
      }
    } catch (err: any) {
      setError(err.message || 'Falha ao realizar autenticação.');
    } finally {
      setLoading(false);
    }
  };

  const switchMode = () => {
    setMode(mode === 'login' ? 'signup' : 'login');
    setError(null);
    setNotice(null);
  };

  const handleForgotPassword = async () => {
    setError(null);
    setNotice(null);
    if (!email.trim()) {
      setError('Informe seu e-mail para receber o link de nova senha.');
      return;
    }
    setLoading(true);
    try {
      const res = await api.requestPasswordReset(email.trim());
      setNotice(res.message);
    } catch (err: any) {
      setError(err.message || 'Não foi possível enviar o e-mail.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="lv-auth">
      <header className="lv-auth__brand">
        <span className="lv-auth__mark">LouvAIO</span>
        <h1 className="lv-auth__title">Seu ministério, em harmonia.</h1>
        <p className="lv-auth__lead">Escalas, repertório, cifras e ensaio num só lugar.</p>
      </header>

      <main className="lv-auth__sheet">
        <div className="lv-auth__panel">
          {mode === 'signup' && <h2 className="lv-auth__heading">Criar nova conta</h2>}

          {error && (
            <div className="lv-auth__error" role="alert">
              <AlertCircle size={20} style={{ flexShrink: 0 }} aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          {notice && <p role="status" className="lv-auth__switch">{notice}</p>}

          <form onSubmit={handleSubmit} className="lv-auth__form">
            {mode === 'signup' && (
              <div className="lv-auth__field">
                <label htmlFor="signup-name">Seu Nome ou Nome do Ministério</label>
                <input
                  id="signup-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ex: Pr. Gabriel Santos"
                  className="lv-auth__input"
                  required
                />
              </div>
            )}

            <div className="lv-auth__field">
              <label htmlFor="login-email">E-mail</label>
              <input
                id="login-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="lider@igreja.com"
                className="lv-auth__input"
                required
              />
            </div>

            <div className="lv-auth__field">
              <label htmlFor="login-password">Senha</label>
              <div className="lv-auth__control">
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="lv-auth__input lv-auth__input--password"
                  required
                />
                <button
                  type="button"
                  aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                  onClick={() => setShowPassword(!showPassword)}
                  className="lv-auth__toggle"
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>

            <button type="submit" disabled={loading} className="lv-auth__submit">
              {loading ? 'Autenticando...' : mode === 'login' ? 'Entrar' : 'Cadastrar Meu Ministério'}
            </button>
          </form>

          {mode === 'login' && (
            <p className="lv-auth__switch">
              <button type="button" onClick={handleForgotPassword} disabled={loading}>
                Esqueci a senha
              </button>
            </p>
          )}

          <p className="lv-auth__switch">
            <span>{mode === 'login' ? 'Novo por aqui?' : 'Já tenho conta'}</span>
            <button type="button" onClick={switchMode}>
              {mode === 'login' ? 'Criar conta' : 'Entrar na conta'}
            </button>
          </p>

          <footer className="lv-auth__legal">
            <nav aria-label="Informações legais">
              <a href="/privacidade">Política de Privacidade</a>
              <a href="/exclusao-conta">Exclusão de Conta</a>
              <a href="/licencas">Licenças</a>
            </nav>
            <span>&copy; {new Date().getFullYear()} LouvAIO. Música e gestão para ministérios de louvor.</span>
          </footer>
        </div>
      </main>
    </div>
  );
};
