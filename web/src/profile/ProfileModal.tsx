import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { api, getFriendlyErrorMessage } from '../api';
import { useRepertoireDialog } from '../components/useRepertoireDialog';
import { Avatar } from './Avatar';
import { PhotoCropper } from './PhotoCropper';
import { PHOTO_MAX_INPUT_BYTES } from './crop';
import './profile.css';

interface ProfileModalProps {
  user: { name: string; email: string; avatarVersion?: string };
  onClose: () => void;
  /** Only what changed. */
  onSaved: (changes: { name?: string; avatarVersion?: string | undefined }) => void;
}

export function ProfileModal({ user, onClose, onSaved }: ProfileModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const [name, setName] = useState(user.name);
  const [image, setImage] = useState<ImageBitmap | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);
  useRepertoireDialog(dialogRef, true, onClose);

  useEffect(() => () => image?.close(), [image]);

  // Closing the cropper removes what had focus; give it back to the file input.
  const fileRef = useRef<HTMLInputElement>(null);
  const wasCropping = useRef(false);
  useEffect(() => {
    if (wasCropping.current && !image && !busy) {
      wasCropping.current = false;
      fileRef.current?.focus();
    }
    if (image) wasCropping.current = true;
  }, [image, busy]);

  const run = async (action: () => Promise<string>) => {
    setBusy(true);
    setMessage(null);
    try {
      setMessage({ error: false, text: await action() });
    } catch (err) {
      setMessage({ error: true, text: getFriendlyErrorMessage(err) });
    } finally {
      setBusy(false);
    }
  };

  const saveName = (event: React.FormEvent) => {
    event.preventDefault();
    void run(async () => {
      const profile = await api.updateMyName(name);
      setName(profile.name);
      onSaved({ name: profile.name });
      return 'Nome atualizado.';
    });
  };

  const choose = (file: File | undefined) => {
    if (!file) return;
    if (file.size > PHOTO_MAX_INPUT_BYTES) {
      setMessage({ error: true, text: 'Escolha uma imagem de até 10 MB.' });
      return;
    }
    void run(async () => {
      try {
        // Applies the camera's orientation before the metadata is left behind.
        setImage(await createImageBitmap(file, { imageOrientation: 'from-image' }));
      } catch {
        throw new Error('Não foi possível abrir esta imagem. Use uma foto JPEG ou PNG.');
      }
      return '';
    });
  };

  const upload = (photo: Blob) =>
    run(async () => {
      // No cache to drop: a new picture has a new version, hence a new key.
      const { avatarVersion } = await api.uploadMyAvatar(photo);
      setImage(null);
      onSaved({ avatarVersion });
      return 'Foto atualizada.';
    });

  const remove = () =>
    run(async () => {
      await api.removeMyAvatar();
      onSaved({ avatarVersion: undefined });
      return 'Foto removida.';
    });

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="profile-modal-title"
        tabIndex={-1}
        className="modal-content profile-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h2 id="profile-modal-title">Meu perfil</h2>
          <button type="button" className="lv-btn lv-btn--icon lv-btn--ghost" aria-label="Fechar" onClick={onClose}>
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        {image ? (
          <PhotoCropper image={image} busy={busy} onCancel={() => setImage(null)} onConfirm={upload} />
        ) : (
          <div className="profile-photo">
            <Avatar own name={user.name} version={user.avatarVersion} className="profile-photo__picture" />
            <div className="profile-photo__actions">
              <label className="lv-btn profile-photo__choose">
                {user.avatarVersion ? 'Trocar foto' : 'Escolher foto'}
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  disabled={busy}
                  onChange={(event) => {
                    choose(event.target.files?.[0]);
                    event.target.value = '';
                  }}
                />
              </label>
              {user.avatarVersion && (
                <button type="button" className="lv-btn lv-btn--ghost" disabled={busy} onClick={() => void remove()}>
                  Remover foto
                </button>
              )}
            </div>
            <p className="profile-hint">A foto é opcional e só as pessoas dos seus ministérios podem vê-la.</p>
          </div>
        )}

        <form className="profile-name" onSubmit={saveName}>
          <label htmlFor="profile-name-input">Nome de exibição</label>
          <input
            id="profile-name-input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            minLength={2}
            maxLength={80}
            required
            autoComplete="name"
          />
          <p className="profile-hint">Aparece nas escalas, relatórios e avisos. E-mail: {user.email}</p>
          <button type="submit" className="lv-btn lv-btn--accent" disabled={busy || !name.trim() || name.trim() === user.name}>
            Salvar nome
          </button>
        </form>

        {message?.text && (
          <p className={message.error ? 'profile-message profile-message--error' : 'profile-message'} role={message.error ? 'alert' : 'status'}>
            {message.text}
          </p>
        )}
      </div>
    </div>
  );
}
