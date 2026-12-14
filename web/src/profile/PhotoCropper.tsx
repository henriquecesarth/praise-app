import { useEffect, useRef, useState } from 'react';
import { Crop, cropSquare, encodeCrop, MAX_ZOOM } from './crop';

const PREVIEW = 280;

interface PhotoCropperProps {
  image: ImageBitmap;
  busy: boolean;
  onCancel: () => void;
  onConfirm: (photo: Blob) => void | Promise<void>;
}

/** Drag or use the arrow keys to position the square; the slider zooms. */
export function PhotoCropper({ image, busy, onCancel, onConfirm }: PhotoCropperProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [crop, setCrop] = useState<Crop>({ zoom: 1, x: image.width / 2, y: image.height / 2 });
  const [error, setError] = useState<string | null>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);
  // Also covers the encoding, before the upload itself is under way.
  const [preparing, setPreparing] = useState(false);
  const working = busy || preparing;

  useEffect(() => canvasRef.current?.focus(), []);
  const square = cropSquare(image.width, image.height, crop);

  useEffect(() => {
    const context = canvasRef.current?.getContext('2d');
    context?.clearRect(0, 0, PREVIEW, PREVIEW);
    context?.drawImage(image, square.left, square.top, square.side, square.side, 0, 0, PREVIEW, PREVIEW);
  }, [image, square.left, square.top, square.side]);

  /** Moves by screen pixels of the preview. Clamped so it never drifts past the edge. */
  const move = (dx: number, dy: number) =>
    setCrop((current) => {
      const kept = cropSquare(image.width, image.height, current);
      const scale = kept.side / PREVIEW;
      const next = cropSquare(image.width, image.height, {
        zoom: current.zoom,
        x: kept.left + kept.side / 2 - dx * scale,
        y: kept.top + kept.side / 2 - dy * scale,
      });
      return { zoom: current.zoom, x: next.left + next.side / 2, y: next.top + next.side / 2 };
    });

  const onKeyDown = (event: React.KeyboardEvent) => {
    const step = 12;
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [step, 0],
      ArrowRight: [-step, 0],
      ArrowUp: [0, step],
      ArrowDown: [0, -step],
    };
    const delta = moves[event.key];
    if (!delta) return;
    event.preventDefault();
    move(...delta);
  };

  const confirm = async () => {
    setError(null);
    setPreparing(true);
    try {
      await onConfirm(await encodeCrop(image, crop));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível preparar a foto.');
    } finally {
      setPreparing(false);
    }
  };

  return (
    <div className="profile-cropper">
      <canvas
        ref={canvasRef}
        width={PREVIEW}
        height={PREVIEW}
        tabIndex={0}
        role="application"
        aria-label="Recorte da foto. Arraste ou use as setas para posicionar."
        onKeyDown={onKeyDown}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture?.(event.pointerId);
          drag.current = { x: event.clientX, y: event.clientY };
        }}
        onPointerMove={(event) => {
          if (!drag.current) return;
          // The canvas may be drawn smaller than its own size on narrow screens.
          const ratio = PREVIEW / (event.currentTarget.clientWidth || PREVIEW);
          move((event.clientX - drag.current.x) * ratio, (event.clientY - drag.current.y) * ratio);
          drag.current = { x: event.clientX, y: event.clientY };
        }}
        onPointerUp={() => { drag.current = null; }}
        onPointerCancel={() => { drag.current = null; }}
      />
      <label className="profile-cropper__zoom">
        Zoom
        <input
          type="range"
          min={1}
          max={MAX_ZOOM}
          step={0.05}
          value={crop.zoom}
          onChange={(e) => setCrop((current) => ({ ...current, zoom: Number(e.target.value) }))}
        />
      </label>
      <div className="profile-photo__actions">
        <button type="button" className="lv-btn lv-btn--ghost" disabled={working} onClick={onCancel}>Cancelar</button>
        <button type="button" className="lv-btn lv-btn--accent" disabled={working} onClick={() => void confirm()}>
          {working ? 'Enviando...' : 'Usar esta foto'}
        </button>
      </div>
      {error && <p className="profile-message profile-message--error" role="alert">{error}</p>}
    </div>
  );
}
