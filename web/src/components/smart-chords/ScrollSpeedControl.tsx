import { useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import { SPEED_MAX, SPEED_MIN, SPEED_PRESETS, SPEED_STEP, clampSpeed, formatSpeed, stepSpeed } from './autoScrollSpeed';

interface Props {
  speed: number;
  onChange: (speed: number) => void;
  testId?: string;
}

/** Speed like the video players': the value, a slider, − and + at its ends, and the usual speeds one tap away. */
export function ScrollSpeedControl({ speed, onChange, testId = 'auto-scroll-speed' }: Props) {
  const label = `Velocidade ${formatSpeed(speed)}`;
  // The slider speaks through aria-valuetext; the buttons and presets (focus stays on them) speak through this region.
  const [spoken, setSpoken] = useState('');
  const change = (next: number) => { onChange(next); setSpoken(`Velocidade ${formatSpeed(next)}`); };
  return (
    <div className="sc-speed" role="group" aria-label="Velocidade da rolagem" data-testid={testId}>
      <p className="sc-speed__value" data-testid={`${testId}-value`}>
        <span aria-hidden="true">{formatSpeed(speed)}</span>
        <span className="sr-only">{label}</span>
      </p>
      <span className="sr-only" role="status" aria-live="polite" data-testid={`${testId}-spoken`}>{spoken}</span>
      <div className="sc-speed__row">
        <button type="button" className="sc-speed__step" aria-label="Diminuir velocidade" data-testid={`${testId}-minus`} disabled={speed <= SPEED_MIN} onClick={() => change(stepSpeed(speed, -1))}><Minus size={18} aria-hidden="true" /></button>
        <input
          type="range" className="sc-speed__range" data-testid={`${testId}-range`}
          min={SPEED_MIN} max={SPEED_MAX} step={SPEED_STEP} value={speed}
          aria-label="Velocidade da rolagem" aria-valuetext={label}
          onChange={(event) => onChange(clampSpeed(Number(event.target.value)))}
        />
        <button type="button" className="sc-speed__step" aria-label="Aumentar velocidade" data-testid={`${testId}-plus`} disabled={speed >= SPEED_MAX} onClick={() => change(stepSpeed(speed, 1))}><Plus size={18} aria-hidden="true" /></button>
      </div>
      <div className="sc-speed__presets" role="group" aria-label="Velocidades usuais">
        {SPEED_PRESETS.map((preset) => (
          <button key={preset} type="button" className={`sc-chip${speed === preset ? ' is-on' : ''}`} aria-pressed={speed === preset} data-testid={`${testId}-preset-${String(preset).replace('.', '-')}`} onClick={() => change(preset)}>{formatSpeed(preset)}</button>
        ))}
      </div>
    </div>
  );
}
