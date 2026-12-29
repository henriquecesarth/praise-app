import React, { useState, useEffect } from 'react';
import { Download, WifiOff, X, Sparkles } from 'lucide-react';
import { PWA_OFFLINE_READY_EVENT } from '../pwa';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export const InstallPWAPrompt: React.FC = () => {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isVisible, setIsVisible] = useState(false);
  const [notice, setNotice] = useState<'offline' | null>(null);

  useEffect(() => {
    const isDismissed = localStorage.getItem('praise_pwa_prompt_dismissed');
    if (isDismissed === 'true') return;

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
      setIsVisible(true);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    };
  }, []);

  useEffect(() => {
    const handleOfflineReady = () => {
      if (!sessionStorage.getItem('praise_offline_notified')) {
        sessionStorage.setItem('praise_offline_notified', 'true');
        setNotice('offline');
      }
    };

    window.addEventListener(PWA_OFFLINE_READY_EVENT, handleOfflineReady);
    return () => {
      window.removeEventListener(PWA_OFFLINE_READY_EVENT, handleOfflineReady);
    };
  }, []);

  useEffect(() => {
    if (notice === 'offline') {
      const timer = setTimeout(() => {
        setNotice(null);
      }, 4000);
      return () => clearTimeout(timer);
    }
  }, [notice]);

  const handleInstallClick = async () => {
    if (!deferredPrompt) return;

    try {
      await deferredPrompt.prompt();
      const choiceResult = await deferredPrompt.userChoice;
      if (choiceResult.outcome === 'accepted') {
        setIsVisible(false);
      }
    } catch (err) {
      console.warn('Erro ao disparar instalador PWA:', err);
    } finally {
      setDeferredPrompt(null);
    }
  };

  const handleDismiss = () => {
    setIsVisible(false);
    localStorage.setItem('praise_pwa_prompt_dismissed', 'true');
  };

  const showInstall = isVisible && deferredPrompt;
  if (!showInstall && !notice) return null;

  const handlePrimaryAction = async () => {
    if (notice === 'offline') {
      setNotice(null);
      return;
    }
    await handleInstallClick();
  };

  const title = notice === 'offline' ? 'Fallback offline preparado' : 'Instalar o LouvAIO';
  const description = notice === 'offline'
    ? 'Sem conexão, uma tela segura será exibida sem dados privados do ministério.'
    : 'Instale o app para acesso rápido e prático ao LouvAIO.';

  return (
    <div className={`pwa-install-banner ${notice === 'offline' ? 'pwa-toast-offline' : ''}`}>
      <div className="pwa-install-content">
        <div className="pwa-install-icon">
          {notice === 'offline' ? <WifiOff size={20} /> : <Sparkles size={20} />}
        </div>
        <div className="pwa-install-text">
          <div className="pwa-install-title">{title}</div>
          <div className="pwa-install-desc">{description}</div>
        </div>
      </div>
      <div className="pwa-install-actions">
        <button className="btn btn-primary pwa-install-btn" onClick={handlePrimaryAction}>
          {notice === 'offline' ? <WifiOff size={15} /> : <Download size={15} />}
          {notice === 'offline' ? 'Entendi' : 'Instalar'}
        </button>
        <button
          type="button"
          className="action-icon-btn pwa-dismiss-btn"
          onClick={notice ? () => setNotice(null) : handleDismiss}
          title="Fechar"
          aria-label="Fechar aviso do aplicativo"
        >
          <X size={16} />
        </button>
      </div>
    </div>
  );
};
