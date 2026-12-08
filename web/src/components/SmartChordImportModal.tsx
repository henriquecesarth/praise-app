import { FileText, Image as ImageIcon } from 'lucide-react';
import React, { useState, useEffect, useRef } from 'react';
import { api, SmartChord, SmartChordImportDraft, ImportWarning } from '../api';
import { Song, SmartChordSongVersionSummary } from '../types';

const resolveImportSongVersions = (song?: Song): SmartChordSongVersionSummary[] => {
  if (!song?.id) return [];
  const rawVersions = Array.isArray(song.versions) ? song.versions : [];
  if (rawVersions.length > 0) {
    return rawVersions.map((v, idx) => ({
      id: v.id || (idx === 0 ? `${song.id}_v1` : `${song.id}_v${idx + 1}`),
      name: v.name || (idx === 0 ? 'Original' : `Versão ${idx + 1}`),
      key: v.key || song.originalKey || '',
    }));
  }
  return [];
};
import { hasBarProgression, parseBarProgressionLine, isTablatureLine, renderSmartChordLine } from '../utils/smart_chord';
import { useRepertoireDialog } from './useRepertoireDialog';

interface SmartChordImportModalProps {
  isOpen: boolean;
  ministryId?: string;
  currentUserId?: string;
  repertoireSongs?: Song[];
  onClose: () => void;
  onSuccess: (savedChord: SmartChord) => void;
}

const STANDARD_KEYS = [
  'C', 'C#', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B',
  'Cm', 'C#m', 'Dm', 'D#m', 'Ebm', 'Em', 'Fm', 'F#m', 'Gm', 'G#m', 'Abm', 'Am', 'Bbm', 'Bm',
];

export const SmartChordImportModal: React.FC<SmartChordImportModalProps> = ({
  isOpen,
  ministryId,
  currentUserId,
  repertoireSongs = [],
  onClose,
  onSuccess,
}) => {
  const [step, setStep] = useState<'input' | 'extracting' | 'preview' | 'link_prompt'>('input');
  const [activeTab, setActiveTab] = useState<'pdf' | 'text' | 'url' | 'image'>('pdf');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [selectedImageFile, setSelectedImageFile] = useState<File | null>(null);
  const [pastedText, setPastedText] = useState('');
  const [pastedHtml, setPastedHtml] = useState<string | null>(null);
  const pendingRichPasteRef = useRef<{ expectedText: string; html: string } | null>(null);
  const [inputUrl, setInputUrl] = useState('');
  const [requiresManualPaste, setRequiresManualPaste] = useState(false);
  const [sourceUrl, setSourceUrl] = useState<string | null>(null);
  const [displayedKey, setDisplayedKey] = useState<string | null>(null);
  const [capo, setCapo] = useState<number | null>(null);
  const [previewTab, setPreviewTab] = useState<'edit' | 'rendered'>('edit');
  const imageInputRef = useRef<HTMLInputElement>(null);

  // Draft fields
  const [title, setTitle] = useState('');
  const [artistName, setArtistName] = useState('');
  const [originalKey, setOriginalKey] = useState('');
  const [content, setContent] = useState('');
  const [warnings, setWarnings] = useState<ImportWarning[]>([]);

  // Loading & error states
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isNormalizing, setIsNormalizing] = useState(false);

  // Link prompt state
  const [savedChord, setSavedChord] = useState<SmartChord | null>(null);
  const [selectedSongId, setSelectedSongId] = useState('');
  const [selectedVersionId, setSelectedVersionId] = useState('');
  const [isLinking, setIsLinking] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);

  const selectedSong = repertoireSongs.find((s) => s.id === selectedSongId);
  const selectedSongVersions = resolveImportSongVersions(selectedSong);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const generationRef = useRef(0);

  // Include authoritative user identity and the canonical credential in every operation.
  const [, refreshSession] = useState(0);
  const authToken = localStorage.getItem('praise_auth_token');
  const contextRef = useRef({ isOpen, ministryId, currentUserId, authToken });
  contextRef.current = { isOpen, ministryId, currentUserId, authToken };
  const mountedRef = useRef(false);
  const isCurrent = (generation: number) => mountedRef.current &&
    generation === generationRef.current && contextRef.current.isOpen &&
    contextRef.current.ministryId === ministryId &&
    contextRef.current.currentUserId === currentUserId &&
    contextRef.current.authToken === authToken &&
    localStorage.getItem('praise_auth_token') === authToken;

  useEffect(() => {
    mountedRef.current = true;
    const onStorage = (event: StorageEvent) => {
      if (event.key === 'praise_auth_token' || event.key === null) {
        generationRef.current += 1;
        refreshSession(value => value + 1);
      }
    };
    window.addEventListener('storage', onStorage);
    return () => {
      mountedRef.current = false;
      generationRef.current += 1;
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  // Reset state when opening/closing or switching ministry/session
  useEffect(() => {
    generationRef.current += 1;
    if (isOpen) {
      setStep('input');
      setActiveTab('pdf');
      setSelectedFile(null);
      setSelectedImageFile(null);
      setPastedText('');
      setPastedHtml(null);
      pendingRichPasteRef.current = null;
      setInputUrl('');
      setRequiresManualPaste(false);
      setSourceUrl(null);
      setDisplayedKey(null);
      setCapo(null);
      setPreviewTab('edit');
      setTitle('');
      setArtistName('');
      setOriginalKey('');
      setContent('');
      setWarnings([]);
      setErrorMessage(null);
      setIsSaving(false);
      setIsNormalizing(false);
      setSavedChord(null);
      setSelectedSongId('');
      setSelectedVersionId('');
      setIsLinking(false);
      setLinkError(null);
    }
  }, [isOpen, ministryId, currentUserId, authToken]);

  const handleSafeClose = () => {
    generationRef.current += 1;
    onClose();
  };

  useRepertoireDialog(dialogRef, isOpen, () => {
    if (!isSaving && !isLinking) {
      handleSafeClose();
    }
  });

  if (!isOpen) return null;

  const handleTabSwitch = (tab: 'pdf' | 'text' | 'url' | 'image') => {
    generationRef.current += 1;
    setErrorMessage(null);
    setActiveTab(tab);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    generationRef.current += 1;
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 3 * 1024 * 1024) {
      setErrorMessage('Arquivo PDF excede o limite máximo permitido de 3 MB.');
      setSelectedFile(null);
      return;
    }

    setErrorMessage(null);
    setSelectedFile(file);
  };

  const handleExtractPdf = async () => {
    if (!selectedFile) {
      setErrorMessage('Selecione um arquivo PDF para importar.');
      return;
    }

    const currentGen = ++generationRef.current;
    setErrorMessage(null);
    setStep('extracting');

    try {
      const draft = await api.importSmartChordPdf(selectedFile);
      if (!isCurrent(currentGen)) return;
      applyDraft(draft);
      setStep('preview');
    } catch (err: any) {
      if (!isCurrent(currentGen)) return;
      console.error('Erro na extração do PDF:', err);
      setErrorMessage(err?.message || 'Falha ao processar o arquivo PDF. Verifique se é um PDF de texto válido.');
      setStep('input');
    }
  };

  const handleExtractText = async () => {
    if (!pastedText.trim()) {
      setErrorMessage('Cole o texto da cifra para importar.');
      return;
    }

    const currentGen = ++generationRef.current;
    setErrorMessage(null);
    setStep('extracting');

    try {
      const draft = pastedHtml ? await api.importSmartChordText(pastedText, pastedHtml) : await api.importSmartChordText(pastedText);
      if (!isCurrent(currentGen)) return;
      applyDraft(draft);
      setStep('preview');
    } catch (err: any) {
      if (!isCurrent(currentGen)) return;
      console.error('Erro na normalização do texto:', err);
      setErrorMessage(err?.message || 'Falha ao normalizar o texto fornecido.');
      setStep('input');
    }
  };

  const applyDraft = (draft: SmartChordImportDraft) => {
    setTitle(draft.title || 'Nova Cifra');
    setArtistName(draft.artistName || '');
    setOriginalKey(draft.originalKey || '');
    setDisplayedKey(draft.displayedKey ?? null);
    setCapo(draft.capo ?? null);
    setContent(draft.content || '');
    setWarnings(draft.warnings || []);
    setRequiresManualPaste(Boolean(draft.requiresManualPaste));
    setSourceUrl(draft.sourceUrl || null);
  };

  const handleExtractUrl = async () => {
    if (!inputUrl.trim()) {
      setErrorMessage('Informe a URL da cifra para importar.');
      return;
    }

    const currentGen = ++generationRef.current;
    setErrorMessage(null);
    setStep('extracting');

    try {
      const draft = await api.importSmartChordUrl(inputUrl.trim());
      if (!isCurrent(currentGen)) return;
      applyDraft(draft);
      setStep('preview');
    } catch (err: any) {
      if (!isCurrent(currentGen)) return;
      console.error('Erro na extração da URL:', err);
      setErrorMessage(err?.message || 'Falha ao processar o link fornecido.');
      setStep('input');
    }
  };

  const handleImageFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    generationRef.current += 1;
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 5 * 1024 * 1024) {
      setErrorMessage('Arquivo de imagem excede o limite máximo permitido de 5 MB.');
      setSelectedImageFile(null);
      return;
    }

    setErrorMessage(null);
    setSelectedImageFile(file);
  };

  const handleExtractImage = async () => {
    if (!selectedImageFile) {
      setErrorMessage('Selecione um arquivo de imagem para importar.');
      return;
    }

    const currentGen = ++generationRef.current;
    setErrorMessage(null);
    setStep('extracting');

    try {
      const draft = await api.importSmartChordImage(selectedImageFile);
      if (!isCurrent(currentGen)) return;
      applyDraft(draft);
      setStep('preview');
    } catch (err: any) {
      if (!isCurrent(currentGen)) return;
      console.error('Erro na extração da imagem:', err);
      setErrorMessage(err?.message || 'Falha ao processar a imagem.');
      setStep('input');
    }
  };

  const handlePasteClipboard = async (target: 'text' | 'url' | 'content') => {
    const currentGen = ++generationRef.current;
    try {
      if (!navigator.clipboard?.readText) {
        setErrorMessage('Cole o texto manualmente no campo. A área de transferência não está disponível.');
        return;
      }
      const text = await navigator.clipboard.readText();
      if (!isCurrent(currentGen)) return;
      if (text.length > (target === 'url' ? 1000 : 100000)) {
        setErrorMessage('O conteúdo da área de transferência excede o limite permitido.');
        return;
      }
      if (target === 'url') setInputUrl(text.trim());
      else if (target === 'content') {
        setContent(text);
        pendingRichPasteRef.current = null;
        setPastedHtml(null);
      } else {
        setPastedText(text);
        pendingRichPasteRef.current = null;
        setPastedHtml(null);
      }
      setErrorMessage(null);
    } catch (err) {
      if (!isCurrent(currentGen)) return;
      setErrorMessage('Não foi possível ler a área de transferência. Cole o texto manualmente no campo.');
    }
  };

  const handleNormalizeManualContent = async () => {
    if (!content.trim() || isNormalizing) return;
    const currentGen = ++generationRef.current;
    setIsNormalizing(true);
    setErrorMessage(null);
    try {
      const draft = pastedHtml ? await api.importSmartChordText(content, pastedHtml) : await api.importSmartChordText(content);
      if (!isCurrent(currentGen)) return;
      // Keep the reviewed URL/image metadata and normalize only the pasted body.
      setContent(draft.content);
      setOriginalKey(current => current || draft.originalKey || '');
      setDisplayedKey(draft.displayedKey ?? null);
      setCapo(draft.capo ?? null);
      setWarnings(draft.warnings || []);
      setRequiresManualPaste(false);
    } catch (err: any) {
      if (!isCurrent(currentGen)) return;
      setErrorMessage(err?.message || 'Falha ao normalizar o texto. Tente novamente.');
    } finally {
      if (isCurrent(currentGen)) setIsNormalizing(false);
    }
  };

  const handleSaveChord = async () => {
    if (!isCurrent(generationRef.current) || isSaving || isLinking || isNormalizing || savedChord) return;
    if (requiresManualPaste) {
      setErrorMessage('Cole o conteúdo e normalize o texto antes de salvar.');
      return;
    }
    if (!title.trim()) {
      setErrorMessage('O título da cifra é obrigatório.');
      return;
    }
    if (!content.trim()) {
      setErrorMessage('O conteúdo da cifra não pode ser vazio.');
      return;
    }
    if (!originalKey.trim()) {
      setErrorMessage('Tom não identificado. Selecione o tom original após revisar a fonte.');
      return;
    }

    const currentGen = ++generationRef.current;
    setIsSaving(true);
    setErrorMessage(null);

    try {
      const created = await api.createSmartChord({
        title: title.trim(),
        artistName: artistName.trim() || null,
        originalKey: originalKey.trim(),
        content,
        ...(sourceUrl ? { sourceUrl } : {}),
        ...(displayedKey ? { displayedKey } : {}),
        ...(capo != null ? { capo } : {}),
      });

      if (!isCurrent(currentGen)) return;

      // If active ministry exists with repertoire songs, offer optional linking
      if (ministryId && repertoireSongs.length > 0) {
        setSavedChord(created);
        // Pre-select first song or matching title
        const match = repertoireSongs.find(s => s.title.toLowerCase() === title.trim().toLowerCase());
        const initialSong = match || repertoireSongs[0];
        setSelectedSongId(initialSong?.id || '');
        const initialVersions = resolveImportSongVersions(initialSong);
        setSelectedVersionId(initialVersions.length === 1 ? initialVersions[0].id : '');
        setStep('link_prompt');
      } else {
        onSuccess(created);
      }
    } catch (err: any) {
      if (!isCurrent(currentGen)) return;
      console.error('Erro ao salvar cifra:', err);
      setErrorMessage(err?.message || 'Não foi possível salvar a cifra inteligente.');
    } finally {
      if (isCurrent(currentGen)) setIsSaving(false);
    }
  };

  const handleConfirmLink = async () => {
    if (!isCurrent(generationRef.current) || isLinking || !savedChord || !ministryId || !selectedSongId) {
      return;
    }

    const currentGen = ++generationRef.current;
    setIsLinking(true);
    setLinkError(null);

    if (selectedSongVersions.length > 1 && !selectedVersionId) {
      setLinkError('Esta música possui múltiplas versões. Selecione a versão exata antes de vincular.');
      return;
    }
    try {
      const versionToSend =
        selectedSongVersions.length === 1
          ? selectedSongVersions[0].id
          : selectedSongVersions.length > 1
            ? selectedVersionId
            : undefined;
      if (versionToSend) {
        await api.setSmartChordRepertoireLink(ministryId, savedChord.id, selectedSongId, versionToSend);
      } else {
        await api.setSmartChordRepertoireLink(ministryId, savedChord.id, selectedSongId);
      }
      if (!isCurrent(currentGen)) return;
      onSuccess(savedChord);
    } catch (err: any) {
      if (!isCurrent(currentGen)) return;
      console.error('Erro ao vincular ao repertório:', err);
      // Partial success safety: chord is already saved!
      setLinkError(err?.message || 'Cifra salva, mas ocorreu uma falha ao vincular ao repertório.');
    } finally {
      if (isCurrent(currentGen)) setIsLinking(false);
    }
  };

  const handleSkipLink = () => {
    if (!isCurrent(generationRef.current) || isLinking) return;
    if (savedChord) {
      onSuccess(savedChord);
    } else {
      onClose();
    }
  };

  return (
    <div
      className="modal-backdrop"
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: 'rgba(0,0,0,0.6)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 1000,
        padding: '16px',
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSaving && !isLinking) {
          handleSafeClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="smart-chord-import-modal-title"
        tabIndex={-1}
        className="glass-panel"
        style={{
          width: '100%',
          maxWidth: step === 'preview' ? '800px' : '550px',
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
          borderRadius: 'var(--shape-list)',
          overflow: 'hidden',
          backgroundColor: 'var(--bg-surface)',
          color: 'var(--text-primary)',
          border: '1px solid var(--border-subtle)',
          boxShadow: 'var(--shadow-lg)',
        }}
      >
        {/* Header */}
        <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--border-subtle)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <h3 id="smart-chord-import-modal-title" style={{ margin: 0, fontFamily: 'var(--font-display)', fontSize: '1.25rem', fontWeight: 600, color: 'var(--text-primary)' }}>
            {step === 'link_prompt' ? 'Vincular ao Repertório' : 'Importar Cifra'}
          </h3>
          <button
            type="button"
            className="btn btn-icon"
            onClick={handleSafeClose}
            disabled={isSaving || isLinking}
            aria-label="Fechar modal de importação"
            style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '1.2rem', minWidth: '44px', minHeight: '44px' }}
          >
            ✕
          </button>
        </div>

        {/* Content Body */}
        <div style={{ padding: '20px', overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {errorMessage && (
            <div role="alert" style={{ padding: '12px', borderRadius: 'var(--shape-control)', backgroundColor: 'var(--status-danger-bg)', border: '1px solid var(--status-danger-border)', color: 'var(--status-danger-text)', fontSize: '0.9rem' }}>
              {errorMessage}
            </div>
          )}

          {/* STEP 1: INPUT SOURCE (PDF or Plain-Text) */}
          {step === 'input' && (
            <>
              {/* Source Tabs */}
              <div style={{ display: 'flex', flexWrap: 'wrap', borderBottom: '1px solid var(--border-subtle)', gap: '8px' }}>
                <button
                  type="button"
                  style={{
                    padding: '8px 14px',
                    minHeight: '44px',
                    border: 'none',
                    borderBottom: activeTab === 'pdf' ? '2px solid var(--action-primary-bg)' : '2px solid transparent',
                    background: 'none',
                    color: activeTab === 'pdf' ? 'var(--chord-text)' : 'var(--text-muted)',
                    cursor: 'pointer',
                    fontWeight: 600,
                  }}
                  onClick={() => handleTabSwitch('pdf')}
                >
                  Documento PDF
                </button>
                <button
                  type="button"
                  style={{
                    padding: '8px 14px',
                    minHeight: '44px',
                    border: 'none',
                    borderBottom: activeTab === 'text' ? '2px solid var(--action-primary-bg)' : '2px solid transparent',
                    background: 'none',
                    color: activeTab === 'text' ? 'var(--chord-text)' : 'var(--text-muted)',
                    cursor: 'pointer',
                    fontWeight: 600,
                  }}
                  onClick={() => handleTabSwitch('text')}
                >
                  Colar Texto
                </button>
                <button
                  type="button"
                  style={{
                    padding: '8px 14px',
                    minHeight: '44px',
                    border: 'none',
                    borderBottom: activeTab === 'url' ? '2px solid var(--action-primary-bg)' : '2px solid transparent',
                    background: 'none',
                    color: activeTab === 'url' ? 'var(--chord-text)' : 'var(--text-muted)',
                    cursor: 'pointer',
                    fontWeight: 600,
                  }}
                  onClick={() => handleTabSwitch('url')}
                >
                  Link / URL
                </button>
                <button
                  type="button"
                  style={{
                    padding: '8px 14px',
                    minHeight: '44px',
                    border: 'none',
                    borderBottom: activeTab === 'image' ? '2px solid var(--action-primary-bg)' : '2px solid transparent',
                    background: 'none',
                    color: activeTab === 'image' ? 'var(--chord-text)' : 'var(--text-muted)',
                    cursor: 'pointer',
                    fontWeight: 600,
                  }}
                  onClick={() => handleTabSwitch('image')}
                >
                  Imagem / transcrição
                </button>
              </div>

              {activeTab === 'pdf' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', alignItems: 'center', padding: '20px 0' }}>
                  <div
                    role="button"
                    tabIndex={0}
                    aria-label="Selecionar arquivo PDF da cifra"
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        fileInputRef.current?.click();
                      }
                    }}
                    style={{
                      border: '2px dashed var(--border-strong)',
                      borderRadius: 'var(--shape-control)',
                      padding: '32px 20px',
                      width: '100%',
                      textAlign: 'center',
                      cursor: 'pointer',
                      backgroundColor: 'var(--bg-surface-subtle)',
                    }}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".pdf,application/pdf"
                      style={{ display: 'none' }}
                      onChange={handleFileChange}
                    />
                    <FileText size={30} strokeWidth={1.8} style={{ marginBottom: '8px' }} aria-hidden="true" />
                    {selectedFile ? (
                      <div>
                        <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{selectedFile.name}</div>
                        <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                          {(selectedFile.size / 1024).toFixed(1)} KB (Máximo: 3 MB)
                        </div>
                      </div>
                    ) : (
                      <div>
                        <div style={{ fontWeight: 500, color: 'var(--text-primary)' }}>Clique para selecionar um arquivo PDF</div>
                        <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                          PDF com texto digital de até 3 MB (máx. 10 páginas)
                        </div>
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={!selectedFile}
                    onClick={handleExtractPdf}
                    style={{ minHeight: '44px', width: '100%' }}
                  >
                    Analisar e Pré-visualizar PDF
                  </button>
                </div>
              )}

              {activeTab === 'text' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                    <label style={{ fontSize: '0.9rem', color: 'var(--text-secondary)' }}>
                      Cole o conteúdo da cifra:
                    </label>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => handlePasteClipboard('text')}
                      style={{ fontSize: '0.8rem', padding: '4px 10px', minHeight: '44px' }}
                    >
                      📋 Colar da Área de Transferência
                    </button>
                  </div>
                  <textarea
                    rows={10}
                    className="form-control"
                    placeholder={"G            D/F#        Em\nGraças Te dou pelo Teu amor\n\nIntro:\n||: A9 | A7M/9 | D9 | % :||"}
                    value={pastedText}
                    maxLength={100000}
                    onChange={(e) => {
                      generationRef.current += 1;
                      const value = e.target.value;
                      setPastedText(value);
                      const pendingRichPaste = pendingRichPasteRef.current;
                      pendingRichPasteRef.current = null;
                      if (pendingRichPaste?.expectedText === value) {
                        setPastedHtml(pendingRichPaste.html);
                      } else {
                        setPastedHtml(null);
                      }
                    }}
                    onPaste={(e) => {
                      const html = e.clipboardData?.getData("text/html");
                      const plainText = e.clipboardData?.getData('text/plain');
                      if (html) {
                        const target = e.currentTarget;
                        const normalizedText = (plainText || '').replace(/\r\n?/g, '\n');
                        pendingRichPasteRef.current = {
                          expectedText:
                            target.value.slice(0, target.selectionStart) +
                            normalizedText +
                            target.value.slice(target.selectionEnd),
                          html,
                        };
                        setPastedHtml(html);
                      } else {
                        pendingRichPasteRef.current = null;
                        setPastedHtml(null);
                      }
                    }}
                    style={{ fontFamily: 'monospace', fontSize: '0.9rem', minHeight: '180px', whiteSpace: 'pre' }}
                  />
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={!pastedText.trim()}
                    onClick={handleExtractText}
                    style={{ minHeight: '44px', width: '100%' }}
                  >
                    Analisar e Pré-visualizar Texto
                  </button>
                </div>
              )}

              {activeTab === 'url' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', padding: '12px 0' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                    <label style={{ fontSize: '0.9rem', color: 'var(--text-secondary)' }}>
                      Link do Cifra Club:
                    </label>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => handlePasteClipboard('url')}
                      style={{ fontSize: '0.8rem', padding: '4px 10px', minHeight: '44px' }}
                    >
                      📋 Colar Link
                    </button>
                  </div>
                  <input
                    type="url"
                    className="form-control"
                    placeholder="https://www.cifraclub.com.br/gabriela-rocha/lugar-secreto/"
                    value={inputUrl}
                    maxLength={1000}
                    onChange={(e) => { generationRef.current += 1; setInputUrl(e.target.value); }}
                    style={{ minHeight: '44px', fontSize: '0.9rem' }}
                  />
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                    Preenchemos título e artista a partir do link do Cifra Club. Depois, cole o texto da cifra para normalizar e revisar.
                  </div>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={!inputUrl.trim()}
                    onClick={handleExtractUrl}
                    style={{ minHeight: '44px', width: '100%' }}
                  >
                    Analisar e Pré-visualizar URL
                  </button>
                </div>
              )}

              {activeTab === 'image' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', alignItems: 'center', padding: '20px 0' }}>
                  <input
                    ref={imageInputRef}
                    type="file"
                    accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
                    style={{ display: 'none' }}
                    onChange={handleImageFileChange}
                  />
                  <div
                    style={{
                      border: '2px dashed var(--border-strong)',
                      borderRadius: 'var(--shape-control)',
                      padding: '32px 20px',
                      width: '100%',
                      textAlign: 'center',
                      cursor: 'pointer',
                      backgroundColor: 'var(--bg-surface-subtle)',
                    }}
                    onClick={() => imageInputRef.current?.click()}
                    role="button"
                    tabIndex={0}
                    aria-label="Selecionar imagem da cifra"
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        imageInputRef.current?.click();
                      }
                    }}
                  >
                    <ImageIcon size={30} strokeWidth={1.8} style={{ marginBottom: '8px' }} aria-hidden="true" />
                    {selectedImageFile ? (
                      <div>
                        <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{selectedImageFile.name}</div>
                        <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                          {(selectedImageFile.size / 1024).toFixed(1)} KB (Máximo: 5 MB)
                        </div>
                      </div>
                    ) : (
                      <div>
                        <div style={{ fontWeight: 500, color: 'var(--text-primary)' }}>Clique para selecionar uma imagem da cifra</div>
                        <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                          Formatos PNG, JPEG ou WEBP de até 5 MB
                        </div>
                      </div>
                    )}
                  </div>

                  <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                    A leitura automática de imagens ainda não está disponível. Transcreva ou cole o texto para revisar antes de salvar.
                  </p>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={!selectedImageFile}
                    onClick={handleExtractImage}
                    style={{ minHeight: '44px', width: '100%' }}
                  >
                    Continuar com transcrição manual
                  </button>
                </div>
              )}
            </>
          )}

          {/* STEP 2: EXTRACTING SPINNER */}
          {step === 'extracting' && (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '40px 0', gap: '16px' }}>
              <div className="spinner" style={{ width: '40px', height: '40px', border: '3px solid var(--border-subtle)', borderTopColor: 'var(--action-primary-bg)', borderRadius: '50%', animation: 'spin 1s linear infinite' }} />
              <div style={{ color: 'var(--text-secondary)', fontSize: '0.95rem' }}>Analisando estrutura harmônica e alinhamento...</div>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  generationRef.current += 1;
                  setStep('input');
                }}
                style={{
                  minHeight: '44px',
                  padding: '8px 16px',
                }}
              >
                Cancelar Extração
              </button>
            </div>
          )}

          {/* STEP 3: PREVIEW & EDIT DRAFT */}
          {step === 'preview' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              {requiresManualPaste && (
                <div style={{ padding: '12px', borderRadius: 'var(--shape-control)', backgroundColor: 'var(--status-info-bg)', border: '1px solid var(--status-info-border)', color: 'var(--status-info-text)', fontSize: '0.85rem' }}>
                  <strong>Extração assistida:</strong> {sourceUrl ? 'Revise os metadados sugeridos pelo link (' + sourceUrl + '). ' : 'A leitura automática de imagens ainda não está disponível. '}Cole ou transcreva o texto da cifra no editor e normalize antes de salvar.
                </div>
              )}
              {warnings.length > 0 && (
                <div style={{ padding: '12px', borderRadius: 'var(--shape-control)', backgroundColor: 'var(--status-warning-bg)', border: '1px solid var(--status-warning-border)', color: 'var(--status-warning-text)', fontSize: '0.85rem' }}>
                  <div style={{ fontWeight: 600, marginBottom: '4px' }}>Avisos da Importação:</div>
                  <ul style={{ margin: 0, paddingLeft: '18px' }}>
                    {warnings.map((w, idx) => (
                      <li key={idx}>{w.message}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Editable Metadata Fields */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px' }}>
                <div>
                  <label htmlFor="import-chord-title" style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Título da Cifra *</label>
                  <input
                    id="import-chord-title"
                    type="text"
                    aria-label="Título da Cifra"
                    className="form-control"
                    value={title}
                    disabled={isSaving || isLinking}
                    onChange={(e) => setTitle(e.target.value)}
                    style={{ minHeight: '44px' }}
                  />
                </div>
                <div>
                  <label htmlFor="import-chord-artist" style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Artista / Banda</label>
                  <input
                    id="import-chord-artist"
                    type="text"
                    aria-label="Artista / Banda"
                    className="form-control"
                    value={artistName}
                    disabled={isSaving || isLinking}
                    placeholder="Opcional"
                    onChange={(e) => setArtistName(e.target.value)}
                    style={{ minHeight: '44px' }}
                  />
                </div>
                <div>
                  <label style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Tom Original</label>
                  <select
                    className="form-control"
                    value={originalKey}
                    aria-label="Tom Original"
                    disabled={isSaving || isLinking}
                    onChange={(e) => setOriginalKey(e.target.value)}
                    style={{ minHeight: '44px' }}
                  >
                    <option value="">Tom não identificado</option>
                    {STANDARD_KEYS.map((k) => (
                      <option key={k} value={k}>{k}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* View/Edit Mode Tabs */}
              {!originalKey && <p>Tom não identificado. Selecione o tom original após conferir a fonte.</p>}
              {(displayedKey || capo != null) && <p>
                {displayedKey && `Tom exibido na fonte: ${displayedKey}. `}
                {capo != null && `Capotraste: casa ${capo}.`}
              </p>}
              <div style={{ display: 'flex', flexWrap: 'wrap', borderBottom: '1px solid var(--border-subtle)', gap: '8px' }}>
                <button
                  type="button"
                  style={{
                    padding: '6px 14px',
                    minHeight: '44px',
                    border: 'none',
                    borderBottom: previewTab === 'edit' ? '2px solid var(--action-primary-bg)' : '2px solid transparent',
                    background: 'none',
                    color: previewTab === 'edit' ? 'var(--chord-text)' : 'var(--text-muted)',
                    cursor: 'pointer',
                    fontSize: '0.9rem',
                    fontWeight: 600,
                  }}
                  onClick={() => setPreviewTab('edit')}
                >
                  Editar Texto (Formato Colchetes)
                </button>
                <button
                  type="button"
                  style={{
                    padding: '6px 14px',
                    minHeight: '44px',
                    border: 'none',
                    borderBottom: previewTab === 'rendered' ? '2px solid var(--action-primary-bg)' : '2px solid transparent',
                    background: 'none',
                    color: previewTab === 'rendered' ? 'var(--chord-text)' : 'var(--text-muted)',
                    cursor: 'pointer',
                    fontSize: '0.9rem',
                    fontWeight: 600,
                  }}
                  onClick={() => setPreviewTab('rendered')}
                >
                  Visualização Alinhada
                </button>
              </div>

              {/* Editor Tab */}
              {requiresManualPaste && (
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <button type="button" className="btn btn-secondary" disabled={isNormalizing} onClick={() => handlePasteClipboard('content')}>
                    Colar conteúdo da cifra
                  </button>
                  <button type="button" className="btn btn-primary" disabled={!content.trim() || isNormalizing} onClick={handleNormalizeManualContent}>
                    {isNormalizing ? 'Normalizando...' : 'Normalizar texto colado'}
                  </button>
                </div>
              )}
              {previewTab === 'edit' && (
                <textarea
                  aria-label="Conteúdo da cifra"
                  rows={12}
                  className="form-control"
                  value={content}
                  maxLength={100000}
                  disabled={isNormalizing || isSaving || isLinking}
                  onChange={(e) => {
                    if (isNormalizing || isSaving || isLinking) return;
                    generationRef.current += 1;
                    pendingRichPasteRef.current = null;
                    setPastedHtml(null);
                    setContent(e.target.value);
                  }}
                  style={{ fontFamily: 'monospace', fontSize: '0.9rem', minHeight: '220px', lineHeight: 1.4 }}
                />
              )}

              {/* Rendered Preview Tab */}
              {previewTab === 'rendered' && (
                <div
                  style={{
                    padding: '16px',
                    borderRadius: 'var(--shape-control)',
                    backgroundColor: 'var(--bg-surface-subtle)',
                    border: '1px solid var(--border-subtle)',
                    fontFamily: 'monospace',
                    fontSize: '0.9rem',
                    maxHeight: '300px',
                    overflowY: 'auto',
                    whiteSpace: 'pre-wrap',
                    lineHeight: 1.4,
                  }}
                >
                  {content.split('\n').map((lineText, idx) => {
                    if (isTablatureLine(lineText)) {
                      return (
                        <div key={idx} style={{ color: 'var(--text-primary)', whiteSpace: 'pre', overflowX: 'auto', fontFamily: 'monospace', minHeight: '1.2em' }}>
                          {lineText}
                        </div>
                      );
                    }
                    if (hasBarProgression(lineText)) {
                      const tokens = parseBarProgressionLine(lineText);
                      return (
                        <div key={idx} data-musical-progression style={{ marginBottom: '8px', color: 'var(--text-primary)', whiteSpace: 'pre', overflowX: 'auto' }}>
                          {tokens.map((token, tIdx) => {
                            if (token.type === 'bracket_open' || token.type === 'bracket_close') return null;
                            if (token.type === 'chord') {
                              return <span key={tIdx} style={{ color: 'var(--chord-text)', fontWeight: 'bold' }}>{token.value}</span>;
                            }
                            if (token.type === 'delimiter') {
                              return <span key={tIdx} style={{ color: token.value === '%' ? 'var(--chord-text)' : 'var(--text-muted)', fontWeight: 'bold' }}>{token.value}</span>;
                            }
                            if (token.type === 'whitespace') {
                              return <span key={tIdx} style={{ whiteSpace: 'pre' }}>{token.value}</span>;
                            }
                            return <span key={tIdx}>{token.value}</span>;
                          })}
                        </div>
                      );
                    }
                    const rendered = renderSmartChordLine(lineText, 0);
                    if (!rendered.chordLine.trim()) {
                      return <div key={idx} style={{ color: 'var(--text-secondary)', minHeight: '1.2em', whiteSpace: 'pre', overflowX: 'auto', fontFamily: 'monospace' }}>{rendered.lyricsLine}</div>;
                    }
                    return (
                      <div key={idx} style={{ marginBottom: '8px', whiteSpace: 'pre', overflowX: 'auto', fontFamily: 'monospace' }}>
                        <div style={{ color: 'var(--chord-text)', fontWeight: 'bold' }}>
                          {rendered.chordLine}
                        </div>
                        <div style={{ color: 'var(--text-primary)' }}>
                          {rendered.lyricsLine}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* STEP 4: OPTIONAL REPERTOIRE LINK */}
          {step === 'link_prompt' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div style={{ padding: '12px', borderRadius: 'var(--shape-control)', backgroundColor: 'var(--status-success-bg)', border: '1px solid var(--status-success-border)', color: 'var(--status-success-text)', fontSize: '0.9rem' }}>
                ✓ Cifra salva com sucesso na sua biblioteca pessoal!
              </div>

              {linkError && (
                <div role="alert" style={{ padding: '12px', borderRadius: 'var(--shape-control)', backgroundColor: 'var(--status-danger-bg)', border: '1px solid var(--status-danger-border)', color: 'var(--status-danger-text)', fontSize: '0.9rem' }}>
                  {linkError}
                </div>
              )}

              <p style={{ color: 'var(--text-secondary)', fontSize: '0.95rem', margin: 0 }}>
                Deseja vincular esta cifra a uma música do repertório do ministério atual?
              </p>

              <div>
                <label style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>Música do Repertório:</label>
                <select
                  className="form-control"
                  value={selectedSongId}
                  onChange={(e) => {
                    const nextSongId = e.target.value;
                    setSelectedSongId(nextSongId);
                    const nextSong = repertoireSongs.find((s) => s.id === nextSongId);
                    const nextVersions = resolveImportSongVersions(nextSong);
                    setSelectedVersionId(nextVersions.length === 1 ? nextVersions[0].id : '');
                    setLinkError(null);
                  }}
                  style={{ minHeight: '44px', marginTop: '4px' }}
                >
                  {repertoireSongs.map((song) => (
                    <option key={song.id} value={song.id}>
                      {song.title} {song.artist ? `(${song.artist})` : ''}
                    </option>
                  ))}
                </select>
              </div>

              {selectedSongVersions.length > 1 && (
                <div>
                  <label
                    htmlFor="smart-chord-import-version-select"
                    style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}
                  >
                    Versão do Repertório (Obrigatória):
                  </label>
                  <select
                    id="smart-chord-import-version-select"
                    data-testid="smart-chord-import-version-select"
                    className="form-control"
                    value={selectedVersionId}
                    onChange={(e) => {
                      setSelectedVersionId(e.target.value);
                      setLinkError(null);
                    }}
                    style={{ minHeight: '44px', marginTop: '4px' }}
                  >
                    <option value="">-- Selecione a versão --</option>
                    {selectedSongVersions.map((ver) => (
                      <option key={ver.id} value={ver.id}>
                        {ver.name} {ver.key ? `(Tom ${ver.key})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                O vínculo é pessoal e privado. Os demais membros do ministério não terão acesso à sua cifra.
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div style={{ padding: '16px 20px', borderTop: '1px solid var(--border-subtle)', display: 'flex', justifyContent: 'flex-end', flexWrap: 'wrap', gap: '12px' }}>
          {step === 'input' && (
            <button type="button" className="btn btn-secondary" onClick={handleSafeClose} style={{ minHeight: '44px' }}>
              Cancelar
            </button>
          )}

          {step === 'preview' && (
            <>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  generationRef.current += 1;
                  setStep('input');
                }}
                disabled={isSaving || isNormalizing}
                style={{ minHeight: '44px' }}
              >
                Voltar
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleSaveChord}
                disabled={isSaving || isNormalizing || requiresManualPaste || !originalKey.trim()}
                style={{ minHeight: '44px' }}
              >
                {isSaving ? 'Salvando...' : 'Salvar Cifra Pessoal'}
              </button>
            </>
          )}

          {step === 'link_prompt' && (
            <>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={handleSkipLink}
                disabled={isLinking}
                style={{ minHeight: '44px' }}
              >
                Concluir sem Vincular
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleConfirmLink}
                disabled={isLinking || !selectedSongId || (selectedSongVersions.length > 1 && !selectedVersionId)}
                style={{ minHeight: '44px' }}
              >
                {isLinking ? 'Vinculando...' : 'Vincular ao Repertório'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
