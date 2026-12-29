import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactElement } from 'react';
import { Sheet, SheetCell, SheetLine, SheetWord, sheetSizeStyle } from './ChordSheet';
import { SheetSection } from './SheetSection';
import { useDragToClose } from './useDragToClose';
import { Trash2 } from 'lucide-react';
import { createPortal } from 'react-dom';
import { getSectionLabel, groupBarMeasures, isTablatureLine, parseBarProgressionLine } from '../../utils/smart_chord';
import {
  ANNOTATION_SUGGESTIONS, addAnnotation, addChord, commitHistory, createHistory, getLineAnnotation, getPartAnnotation, harmonicField, isLabelLine,
  lineToRaw, moveMark, normalizeAnnotationInput, normalizeChordInput, parseLine, redoHistory, removeMark, replaceMark,
  setLineAnnotation, setPartAnnotation, shiftMarkBySyllable, syllableStarts, undoHistory,
  type EditableLine, type EditHistory, type LineMark,
} from '../../utils/smart_chord_editing';
import { useChordLeadPads } from '../../utils/chord_sheet_layout';
import './visual-editor.css';

interface Props {
  content: string;
  originalKey: string;
  onChange: (content: string) => void;
  /** When given, undo/redo become icons rendered there (the bar of the screen) instead of a row of their own. */
  historySlot?: HTMLElement | null;
}

interface SourceLine { body: string; eol: string }
interface Selection { line: number; offset: number; markIndex: number | null }
interface Segment { start: number; end: number }

// The "\r" of a CRLF line stays out of the line that is edited and is put back when saving.
function splitContent(content: string): SourceLine[] {
  return content.split('\n').map(line => (line.endsWith('\r') ? { body: line.slice(0, -1), eol: '\r' } : { body: line, eol: '' }));
}
function joinContent(lines: SourceLine[]): string {
  return lines.map(line => line.body + line.eol).join('\n');
}

/**
 * Cells of a lyric line: every syllable, every whitespace run, and every place that already holds a mark.
 * A label such as "Intro:" is one cell, never split into syllables.
 */
function segmentsOf(line: EditableLine): Segment[] {
  const text = line.text;
  const bounds = new Set<number>([0]);
  if (!isLabelLine(text)) {
    for (const start of syllableStarts(text)) bounds.add(start);
    for (const run of text.matchAll(/\s+/g)) {
      bounds.add(run.index!);
      bounds.add(run.index! + run[0].length);
    }
  }
  for (const mark of line.marks) bounds.add(mark.offset);
  bounds.delete(text.length);
  const sorted = [...bounds].filter(b => b >= 0 && b < text.length).sort((a, b) => a - b);
  return sorted.map((start, i) => ({ start, end: sorted[i + 1] ?? text.length }));
}

/** A bracketed bar progression ("[| G7M | D |]"): a stretch of the line, not a chord over a syllable. */
const isBarMark = (mark: LineMark) => mark.kind === 'chord' && /[|%]/.test(mark.value);

function NoteIcon() {
  return (
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 4h16v10l-6 6H4z" />
      <path d="M14 20v-6h6" />
    </svg>
  );
}

type AnnotScope = 'here' | 'line' | 'part';

/** Tapping a syllable opens this: a chord, or an annotation placed here, on the line or on the part. */
function ChordPicker({ syllable, mark, annotMark, partAvailable, field, error, anchorLeft, onApply, onShift, onRemove, onApplyAnnotation, onRemoveAnnotation, onClose }: {
  syllable: string;
  mark: LineMark | null;
  annotMark: LineMark | null;
  partAvailable: boolean;
  field: ReturnType<typeof harmonicField>;
  error: string | null;
  /** Wide screens: horizontal offset of the popover so it opens next to the tapped syllable. */
  anchorLeft: number;
  onApply: (chord: string) => void;
  onShift: (direction: -1 | 1) => void;
  onRemove: () => void;
  onApplyAnnotation: (text: string, scope: AnnotScope) => void;
  onRemoveAnnotation: () => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<'chord' | 'annotation'>(annotMark ? 'annotation' : 'chord');
  const [scope, setScope] = useState<AnnotScope>('here');
  const [annotTyped, setAnnotTyped] = useState(annotMark?.value.replace(/^\^/, '') ?? '');
  const annotInvalid = annotTyped.trim() !== '' && normalizeAnnotationInput(annotTyped) === null;
  const submitAnnotation = () => { if (annotTyped.trim() !== '' && !annotInvalid) onApplyAnnotation(annotTyped, scope); };
  const [typed, setTyped] = useState(mark?.kind === 'chord' ? mark.value : '');
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (!ref.current?.contains(document.activeElement)) ref.current?.focus({ preventScroll: true }); }, []);
  // Closes once, however it is asked: tap outside, scrim, drag down or Esc.
  const closed = useRef(false);
  const close = () => { if (closed.current) return; closed.current = true; onClose(); };
  const drag = useDragToClose(ref, close);
  useEffect(() => {
    // A tap on another syllable or chord of the sheet just moves the selection; any other tap outside closes.
    const outside = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (!target || ref.current?.contains(target) || target.closest('.sc-ve-line') || target.closest('.sc-ve-linerow') || target.closest('[data-testid="picker-scrim"]')) return;
      close();
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const invalid = typed.trim() !== '' && normalizeChordInput(typed) === null;
  const submit = () => { if (normalizeChordInput(typed) !== null) onApply(typed); };

  const [moreChords, setMoreChords] = useState(false);
  const isAnnotationTab = tab === 'annotation';
  const typedValue = isAnnotationTab ? annotTyped : typed;
  const typedInvalid = isAnnotationTab ? annotInvalid : invalid;
  const canSubmit = isAnnotationTab ? annotTyped.trim() !== '' && !annotInvalid : normalizeChordInput(typed) !== null;
  const submitTyped = isAnnotationTab ? submitAnnotation : submit;
  const fieldRow = (label: string, pick: (d: (typeof field)[number]) => string) => (
    <div className="sc-ve-field-row" key={label}>
      <span className="sc-ve-field-label">{label}</span>
      {field.map(degree => (
        <button
          type="button"
          key={label + degree.degree}
          className="sc-ve-btn sc-ve-field-btn"
          aria-label={`${pick(degree)} (${degree.degree})`}
          onClick={() => onApply(pick(degree))}
        >
          {pick(degree)}
        </button>
      ))}
    </div>
  );

  return (
    <>
      <div className="sc-pop__scrim sc-ve-picker-scrim" data-testid="picker-scrim" onClick={close} />
      <div
        ref={ref}
        tabIndex={-1}
        role="group"
        aria-label={annotMark ? `Editar anotação ${annotMark.value}` : mark ? `Editar acorde ${mark.value}` : 'Escolher acorde'}
        className="sc-ve-picker"
        style={{ ['--sc-pop-left' as string]: `${anchorLeft}px` }}
        onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); close(); } }}
      >
        <div className="sc-pop__grab" aria-hidden="true" {...drag} />
        <div className="sc-ve-picker-head">
          <span className="sc-ve-picker-where">{annotMark ? 'Anotação' : 'Acorde'} {syllable.trim() ? `em “${syllable.trim()}”` : 'neste ponto'}</span>
          <strong>{annotMark ? annotMark.value.replace(/^\^/, '') : mark ? mark.value : 'Novo'}</strong>
          {(isAnnotationTab ? annotMark : mark?.kind === 'chord' ? mark : null) && (
            <button type="button" className="sc-ve-trash" aria-label={isAnnotationTab ? 'Remover anotação' : 'Remover acorde'} title={isAnnotationTab ? 'Remover anotação' : 'Remover acorde'} onClick={isAnnotationTab ? onRemoveAnnotation : onRemove}>
              <Trash2 size={20} aria-hidden="true" />
            </button>
          )}
        </div>
        <div className="sc-ve-typed">
          <input
            className="form-control sc-ve-input"
            aria-label={isAnnotationTab ? 'Digitar anotação' : 'Digitar acorde'}
            aria-invalid={typedInvalid}
            placeholder={isAnnotationTab ? 'Ex: Entra a bateria' : 'Digitar acorde (ex.: Am7/G)'}
            value={typedValue}
            autoCapitalize="off"
            autoComplete="off"
            spellCheck={false}
            onChange={event => (isAnnotationTab ? setAnnotTyped(event.target.value) : setTyped(event.target.value))}
            onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); submitTyped(); } }}
          />
          <button type="button" className="sc-ve-btn sc-ve-primary" disabled={!canSubmit} onClick={submitTyped}>
            {annotMark || (mark && !isAnnotationTab) ? 'Trocar' : 'Adicionar'}
          </button>
        </div>
        <div className="sc-ve-tabs" role="tablist" aria-label="O que colocar aqui">
          {([['chord', 'Acorde'], ['annotation', 'Anotação']] as const).map(([id, label]) => (
            <button type="button" role="tab" key={id} aria-selected={tab === id} className={`sc-ve-tab-btn${tab === id ? ' is-on' : ''}`} onClick={() => setTab(id)}>{label}</button>
          ))}
        </div>
        {!isAnnotationTab && mark?.kind === 'chord' && (
          // For screen readers on a phone, where there is neither a keyboard nor a way to drag.
          <div className="sc-ve-sr-move" role="group" aria-label="Mover acorde">
            <button type="button" onClick={() => onShift(-1)}>Mover acorde para a sílaba anterior</button>
            <button type="button" onClick={() => onShift(1)}>Mover acorde para a sílaba seguinte</button>
          </div>
        )}
        {isAnnotationTab ? (
          <>
            {!annotMark && (
              <div className="sc-ve-scope" role="radiogroup" aria-label="Onde vale a anotação">
                {([['here', 'Aqui'], ['line', 'Linha'], ['part', 'Parte']] as const).map(([id, label]) => (
                  <button
                    type="button" role="radio" key={id} aria-checked={scope === id}
                    disabled={id === 'part' && !partAvailable}
                    className={`sc-ve-btn${scope === id ? ' is-on' : ''}`}
                    onClick={() => setScope(id)}
                  >{label}</button>
                ))}
              </div>
            )}
            <div className="sc-ve-field" aria-label="Sugestões de anotação">
              <div className="sc-ve-field-row">
                {ANNOTATION_SUGGESTIONS.map(suggestion => (
                  <button type="button" key={suggestion} className="sc-ve-btn" onClick={() => onApplyAnnotation(suggestion, scope)}>{suggestion}</button>
                ))}
              </div>
            </div>
            {annotInvalid && <p className="sc-ve-hint" role="status">Esse texto não pode ser salvo como anotação.</p>}
            {error && <p className="sc-ve-hint" role="alert">{error}</p>}
          </>
        ) : (
          <>
            {field.length > 0 && (
              <div className="sc-ve-field" aria-label="Campo harmônico do tom">
                {fieldRow('Tríades do tom', d => d.triad)}
                <button type="button" className="sc-ve-btn sc-ve-more" aria-expanded={moreChords} onClick={() => setMoreChords(value => !value)}>
                  {moreChords ? 'Menos acordes' : 'Mais acordes (7M, 7, sus, com baixo)'}
                </button>
                {moreChords && fieldRow('Com sétima', d => d.seventh)}
              </div>
            )}
            {invalid && <p className="sc-ve-hint" role="status">Acorde não reconhecido.</p>}
            {error && <p className="sc-ve-hint" role="alert">{error}</p>}
          </>
        )}
      </div>
    </>
  );
}

function AnnotationPicker({ title, value, error, onApply, onRemove, onClose }: {
  title: string;
  value: string | null;
  error: string | null;
  onApply: (text: string) => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const [typed, setTyped] = useState(value ?? '');
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.focus({ preventScroll: true }); }, []);
  const invalid = typed.trim() !== '' && normalizeAnnotationInput(typed) === null;
  const submit = () => { if (typed.trim() !== '' && normalizeAnnotationInput(typed) !== null) onApply(typed); };

  return (
    <div
      ref={ref}
      tabIndex={-1}
      role="group"
      aria-label={title}
      className="sc-ve-picker sc-ve-picker--inline"
      onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); onClose(); } }}
    >
      <div className="sc-ve-picker-head">
        <strong>{title}</strong>
        <span className="sc-ve-picker-where">{value ? `atual: “${value}”` : 'sem anotação'}</span>
      </div>
      <div className="sc-ve-field" aria-label="Sugestões">
        <div className="sc-ve-field-row">
          {ANNOTATION_SUGGESTIONS.map(suggestion => (
            <button type="button" key={suggestion} className="sc-ve-btn" onClick={() => onApply(suggestion)}>{suggestion}</button>
          ))}
        </div>
      </div>
      <div className="sc-ve-typed">
        <input
          className="form-control sc-ve-input"
          aria-label="Digitar anotação"
          aria-invalid={invalid}
          placeholder="Ex: Entra a bateria"
          value={typed}
          autoComplete="off"
          onChange={event => setTyped(event.target.value)}
          onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); submit(); } }}
        />
        <button type="button" className="sc-ve-btn sc-ve-primary" disabled={typed.trim() === '' || invalid} onClick={submit}>
          {value ? 'Trocar' : 'Adicionar'}
        </button>
      </div>
      {invalid && <p className="sc-ve-hint" role="status">Esse texto não pode ser salvo como anotação.</p>}
      {error && <p className="sc-ve-hint" role="alert">{error}</p>}
      <div className="sc-ve-actions">
        {value && <button type="button" className="sc-ve-btn sc-ve-danger" onClick={onRemove}>Remover</button>}
        <button type="button" className="sc-ve-btn" onClick={onClose}>Fechar</button>
      </div>
    </div>
  );
}

/** Chords above the syllable they sit on. Edits the same bracket text the Text mode edits. */
export function SmartChordVisualEditor({ content, originalKey, onChange, historySlot }: Props) {
  const lines = useMemo(() => splitContent(content), [content]);
  const field = useMemo(() => harmonicField(originalKey), [originalKey]);
  const [history, setHistory] = useState<EditHistory<string>>(() => createHistory(content));
  const [selected, setSelected] = useState<Selection | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [dropAt, setDropAt] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  // Chords are drawn over their syllable and never widen it. After each render the natural widths are measured and
  // space is opened before a cell only where two chords would touch (same rule as the Android editor).
  const pads = useChordLeadPads(rootRef, 2);

  // When the picker goes away, focus goes back to the cell it came from (keyboard and screen-reader users keep their place).
  const focusAfter = useRef<{ line: number; offset: number; chord?: boolean } | 'root' | null>(null);
  useEffect(() => {
    const target = focusAfter.current;
    if (!target) return;
    focusAfter.current = null;
    if (target === 'root') { rootRef.current?.focus({ preventScroll: true }); return; }
    if (target.chord) {
      const chords = rootRef.current?.querySelectorAll<HTMLElement>(`[data-sc-line="${target.line}"] [data-sc-key="${target.line}:${target.offset}"] .sc-ve-chord`);
      const last = chords && chords[chords.length - 1];
      if (last) { last.focus({ preventScroll: true }); return; }
    }
    const cells = [...(rootRef.current?.querySelectorAll<HTMLElement>(`[data-sc-line="${target.line}"] [data-sc-cell]`) ?? [])];
    let best: HTMLElement | undefined;
    for (const cell of cells) if (Number(cell.dataset.scOffset) <= target.offset) best = cell;
    (best ?? cells[0])?.focus({ preventScroll: true });
  });

  // Annotation being edited: a line (its text at offset 0) or a part (the line below its header).
  const [annot, setAnnot] = useState<{ kind: 'line' | 'part'; line: number } | null>(null);
  const openAnnot = (kind: 'line' | 'part', line: number) => { setNotice(null); setSelected(null); setAnnot({ kind, line }); };
  const closeAnnot = () => { focusAfter.current = 'root'; setAnnot(null); setNotice(null); };

  const select = (next: Selection) => { setNotice(null); setAnnot(null); setSelected(next); };
  const closePicker = (selection: Selection) => {
    focusAfter.current = { line: selection.line, offset: selection.offset };
    setSelected(null);
    setNotice(null);
  };

  // Wide screens open the picker as a popover; this puts it under the tapped syllable (a phone shows a bottom sheet).
  const [anchorLeft, setAnchorLeft] = useState(0);
  useLayoutEffect(() => {
    if (!selected) return;
    const cell = rootRef.current?.querySelector<HTMLElement>(`[data-sc-key="${selected.line}:${selected.offset}"]`);
    const block = cell?.closest<HTMLElement>('.sc-ve-block');
    if (!cell || !block) return;
    const room = block.getBoundingClientRect().width - 440;
    setAnchorLeft(Math.max(0, Math.min(cell.getBoundingClientRect().left - block.getBoundingClientRect().left, room)));
  }, [selected]);

  // Content changed from outside (another chord loaded, Text mode edit): start a fresh history.
  const presentRef = useRef(content);
  useEffect(() => {
    if (content === presentRef.current) return;
    presentRef.current = content;
    setHistory(createHistory(content));
    setSelected(null);
    setAnnot(null);
  }, [content]);

  const commit = useCallback((next: string) => {
    presentRef.current = next;
    setHistory(current => commitHistory(current, next));
    onChange(next);
  }, [onChange]);

  const applyToLine = (lineIndex: number, edit: (line: EditableLine) => EditableLine | null): EditableLine | null => {
    const result = edit(parseLine(lines[lineIndex].body));
    if (!result) {
      setNotice('Não foi possível aplicar essa alteração aqui.');
      return null;
    }
    setNotice(null);
    commit(joinContent(lines.map((line, i) => (i === lineIndex ? { ...line, body: lineToRaw(result) } : line))));
    return result;
  };

  const travel = (next: EditHistory<string>) => {
    presentRef.current = next.present;
    setHistory(next);
    setSelected(null);
    setAnnot(null);
    setNotice(null);
    focusAfter.current = 'root';
    onChange(next.present);
  };
  const undo = () => travel(undoHistory(history));
  const redo = () => travel(redoHistory(history));

  const onContainerKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).tagName === 'INPUT') return;
    const mod = event.ctrlKey || event.metaKey;
    if (!mod) return;
    const key = event.key.toLowerCase();
    if (key === 'z' && !event.shiftKey) { event.preventDefault(); undo(); }
    else if (key === 'y' || (key === 'z' && event.shiftKey)) { event.preventDefault(); redo(); }
  };

  const applyAnnotation = (target: { kind: 'line' | 'part'; line: number }, text: string) => {
    if (target.kind === 'line') {
      if (applyToLine(target.line, line => setLineAnnotation(line, text))) closeAnnot();
      return;
    }
    const bodies = lines.map(line => line.body);
    const result = setPartAnnotation(bodies, target.line, text);
    if (!result) { setNotice('Não foi possível aplicar essa alteração aqui.'); return; }
    const next = [...lines];
    const header = lines[target.line];
    if (result.length > bodies.length) {
      // A new line below the header; when the header was the last line it gets the line break instead.
      const isLast = target.line === lines.length - 1;
      next.splice(target.line + 1, 0, { body: result[target.line + 1], eol: isLast ? '' : header.eol });
      if (isLast) next[target.line] = { ...header, eol: content.includes('\r\n') ? '\r' : '' };
    } else if (result.length < bodies.length) {
      const removed = lines[target.line + 1];
      next.splice(target.line + 1, 1);
      next[target.line] = { ...header, eol: removed.eol };
    } else {
      next[target.line + 1] = { ...lines[target.line + 1], body: result[target.line + 1] };
    }
    setNotice(null);
    commit(joinContent(next));
    closeAnnot();
  };

  // Annotation from the syllable picker: here (inline at the syllable), the whole line, or the part the line belongs to.
  const applyInlineAnnotation = (selection: Selection, text: string, scope: AnnotScope) => {
    if (scope === 'line') {
      if (applyToLine(selection.line, line => setLineAnnotation(line, text))) closePicker(selection);
      return;
    }
    if (scope === 'part') {
      let header = -1;
      for (let i = selection.line - 1; i >= 0 && header < 0; i--) if (getSectionLabel(bodies[i])) header = i;
      if (header < 0) { setNotice('Esta linha não está em uma parte.'); return; }
      applyAnnotation({ kind: 'part', line: header }, text);
      focusAfter.current = { line: selection.line, offset: selection.offset };
      setSelected(null);
      return;
    }
    const result = applyToLine(selection.line, line => {
      const existing = selection.markIndex !== null ? line.marks[selection.markIndex] : undefined;
      return existing?.kind === 'annotation' ? replaceMark(line, selection.markIndex!, text) : addAnnotation(line, selection.offset, text);
    });
    if (result) closePicker(selection);
  };

  const applyChord = (selection: Selection, chord: string) => {
    const result = applyToLine(selection.line, line =>
      selection.markIndex !== null ? replaceMark(line, selection.markIndex, chord) : addChord(line, selection.offset, chord));
    if (result) closePicker(selection);
  };

  const moveChord = (lineIndex: number, markIndex: number, direction: -1 | 1) => {
    const previous = parseLine(lines[lineIndex].body).marks;
    const result = applyToLine(lineIndex, line => shiftMarkBySyllable(line, markIndex, direction));
    if (!result) return;
    const count = (marks: readonly LineMark[], offset: number) => marks.filter(mark => mark.offset === offset).length;
    const target = result.marks.find(mark => count(result.marks, mark.offset) > count(previous, mark.offset))?.offset;
    if (target !== undefined) focusAfter.current = { line: lineIndex, offset: target, chord: true };
  };

  const [moveNote, setMoveNote] = useState('');
  const focusMoveButton = useRef<number | null>(null);
  const shiftSelected = (selection: Selection, direction: -1 | 1) => {
    if (selection.markIndex === null) return;
    focusMoveButton.current = direction === -1 ? 0 : 1;
    const previous = parseLine(lines[selection.line].body).marks;
    const result = applyToLine(selection.line, line => shiftMarkBySyllable(line, selection.markIndex!, direction));
    if (!result) { setMoveNote(direction === -1 ? 'O acorde já está na primeira sílaba.' : 'O acorde já está na última sílaba.'); return; }
    // The moved mark lands at the end of the marks that share its new offset: the offset whose count grew.
    const count = (marks: readonly LineMark[], offset: number) => marks.filter(mark => mark.offset === offset).length;
    const target = result.marks.find(mark => count(result.marks, mark.offset) > count(previous, mark.offset))?.offset;
    let index = -1;
    result.marks.forEach((mark, i) => { if (mark.offset === target) index = i; });
    setSelected(index >= 0 ? { line: selection.line, offset: target!, markIndex: index } : null);
    const starts = syllableStarts(result.text);
    const next = starts.find(start => target !== undefined && start > target);
    const syllable = target === undefined ? '' : result.text.slice(target, next ?? result.text.length).trim();
    setMoveNote(`Acorde ${result.marks[index]?.value ?? ''} movido para ${syllable ? `a sílaba “${syllable}”` : 'o fim da linha'}.`);
  };
  useLayoutEffect(() => {
    const which = focusMoveButton.current;
    if (which === null) return;
    focusMoveButton.current = null;
    rootRef.current?.querySelector<HTMLElement>('.sc-ve-sr-move')?.querySelectorAll<HTMLElement>('button')[which]?.focus({ preventScroll: true });
  });

  // Moving a chord by dragging uses Pointer Events, so it works with a finger (Android, iOS Safari) and with a mouse:
  // a finger holds the chord for 300ms to pick it up (a quicker move is a scroll), a mouse picks it up as soon as it moves.
  type Gesture = { id: number; line: number; markIndex: number; value: string; x: number; y: number; touch: boolean; active: boolean; timer: number | null; ghost: HTMLElement | null; target: string | null; origin: string | null };
  const gesture = useRef<Gesture | null>(null);
  // Android retargets the click that follows a long press (touch adjustment), so a click is dropped for a moment after a drag, wherever it lands.
  const suppressUntil = useRef(0);
  const endGesture = () => {
    const g = gesture.current;
    if (g?.timer) window.clearTimeout(g.timer);
    g?.ghost?.remove();
    gesture.current = null;
    setDropAt(null);
  };
  useEffect(() => endGesture, []); // eslint-disable-line react-hooks/exhaustive-deps
  // `touch-action: pan-y` lets a finger that starts on a chord scroll the page; once the chord is picked up (after the hold)
  // the page must stay still, which only a non-passive touchmove can ask for.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return undefined;
    const hold = (event: TouchEvent) => { if (gesture.current?.active && event.cancelable) event.preventDefault(); };
    // Safety net: if the chord vanished mid-drag its pointerup never arrives; the last finger leaving frees the page.
    const release = (event: TouchEvent) => { if (event.touches.length === 0 && gesture.current?.active) endGesture(); };
    root.addEventListener('touchmove', hold, { passive: false });
    root.addEventListener('touchend', release);
    root.addEventListener('touchcancel', release);
    return () => {
      root.removeEventListener('touchmove', hold);
      root.removeEventListener('touchend', release);
      root.removeEventListener('touchcancel', release);
    };
  }, []);
  const cellUnder = (g: Gesture, x: number, y: number) => {
    const key = document.elementFromPoint(x, y)?.closest('[data-sc-key]')?.getAttribute('data-sc-key') ?? null;
    return key && key.startsWith(`${g.line}:`) ? key : null;
  };
  const pickUp = (g: Gesture, button: HTMLElement) => {
    g.active = true;
    try { button.setPointerCapture(g.id); } catch { /* no active pointer (synthetic events) */ }
    const ghost = document.createElement('span');
    ghost.className = 'sc-ve-ghost';
    ghost.textContent = g.value;
    ghost.style.left = `${g.x}px`;
    ghost.style.top = `${g.y - 36}px`;
    (rootRef.current ?? document.body).appendChild(ghost);
    g.ghost = ghost;
    navigator.vibrate?.(8);
    setDropAt(cellUnder(g, g.x, g.y));
  };
  const onChordPointerDown = (event: ReactPointerEvent<HTMLElement>, line: number, markIndex: number, value: string) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    endGesture();
    suppressUntil.current = 0;
    const g: Gesture = { id: event.pointerId, line, markIndex, value, x: event.clientX, y: event.clientY, touch: event.pointerType !== 'mouse', active: false, timer: null, ghost: null, target: null, origin: event.currentTarget.closest('[data-sc-key]')?.getAttribute('data-sc-key') ?? null };
    gesture.current = g;
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* synthetic event without an active pointer */ }
    if (g.touch) {
      const button = event.currentTarget;
      g.timer = window.setTimeout(() => { if (gesture.current === g) pickUp(g, button); }, 300);
    }
  };
  const onChordPointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    const g = gesture.current;
    if (!g || g.id !== event.pointerId) return;
    if (!g.active) {
      const moved = Math.hypot(event.clientX - g.x, event.clientY - g.y);
      if (g.touch && moved > 10) endGesture(); // the finger moved before the hold: it is a scroll, not a pick-up
      else if (!g.touch && moved > 6) pickUp(g, event.currentTarget);
      if (!gesture.current?.active) return;
    }
    g.x = event.clientX; g.y = event.clientY;
    if (g.ghost) { g.ghost.style.left = `${g.x}px`; g.ghost.style.top = `${g.y - 36}px`; }
    const key = cellUnder(g, g.x, g.y);
    g.target = key;
    setDropAt(key);
  };
  const onChordPointerUp = (event: ReactPointerEvent<HTMLElement>) => {
    const g = gesture.current;
    if (!g || g.id !== event.pointerId) return;
    if (g.active) {
      const key = cellUnder(g, event.clientX, event.clientY);
      const offset = key ? Number(key.split(':')[1]) : null;
      endGesture();
      suppressUntil.current = Date.now() + 500;
      if (key !== null && key !== g.origin && offset !== null && Number.isFinite(offset)) {
        applyToLine(g.line, line => moveMark(line, g.markIndex, offset));
        setSelected(null);
      } else {
        // Released where it was picked up (a slow tap): the chord is selected here, not through the click.
        select({ line: g.line, offset: Number(g.origin?.split(':')[1] ?? 0), markIndex: g.markIndex });
      }
      return;
    }
    endGesture();
  };

  const focusSibling = (target: HTMLElement, step: 1 | -1) => {
    const cells = [...(target.closest('.sc-ve-line')?.querySelectorAll<HTMLElement>('[data-sc-cell]') ?? [])];
    cells[cells.indexOf(target) + step]?.focus();
  };

  const renderMarks = (lineIndex: number, line: EditableLine, offset: number) =>
    line.marks.map((mark, markIndex) => ({ mark, markIndex })).filter(item => item.mark.offset === offset && !isBarMark(item.mark)).map(({ mark, markIndex }) =>
      mark.kind === 'chord' ? (
        <button
          type="button"
          key={`c${markIndex}`}
          className={`sc-ve-chord cs-chord${selected?.line === lineIndex && selected.markIndex === markIndex ? ' is-selected' : ''}`}
          aria-label={`Acorde ${mark.value}`}
          onPointerDown={event => onChordPointerDown(event, lineIndex, markIndex, mark.value)}
          onPointerMove={onChordPointerMove}
          onPointerUp={onChordPointerUp}
          onPointerCancel={() => endGesture()}
          onContextMenu={event => event.preventDefault()}
          onClick={() => select({ line: lineIndex, offset: mark.offset, markIndex })}
          onKeyDown={event => {
            if (event.key === 'Delete' || event.key === 'Backspace') {
              event.preventDefault();
              if (applyToLine(lineIndex, current => removeMark(current, markIndex))) {
                focusAfter.current = { line: lineIndex, offset: mark.offset };
              }
            } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
              // The focused chord moves one syllable at a time; the focus follows it.
              event.preventDefault();
              moveChord(lineIndex, markIndex, event.key === 'ArrowRight' ? 1 : -1);
            }
          }}
        >
          {mark.value}
        </button>
      ) : mark.offset === 0 && markIndex === line.marks.findIndex(item => item.offset === 0 && item.kind === 'annotation') ? (
        <button
          type="button"
          key={`a${markIndex}`}
          className="sc-ve-note sc-ve-note-btn"
          aria-label={`Anotação da linha: ${mark.value.replace(/^\^/, '')}. Editar`}
          onClick={() => openAnnot('line', lineIndex)}
        >
          {mark.value.replace(/^\^/, '')}
        </button>
      ) : (
        <button
          type="button"
          key={`a${markIndex}`}
          className={`sc-ve-note sc-ve-note-btn${selected?.line === lineIndex && selected.markIndex === markIndex ? ' is-selected' : ''}`}
          aria-label={`Anotação: ${mark.value.replace(/^\^/, '')}. Editar`}
          onClick={() => select({ line: lineIndex, offset: mark.offset, markIndex })}
          onKeyDown={event => {
            if (event.key === 'Delete' || event.key === 'Backspace') {
              event.preventDefault();
              if (applyToLine(lineIndex, current => removeMark(current, markIndex))) focusAfter.current = { line: lineIndex, offset: mark.offset };
            }
          }}
        >
          {mark.value.replace(/^\^/, '')}
        </button>
      ));

  const renderAnnotPicker = (kind: 'line' | 'part', line: number, value: string | null) =>
    annot?.kind === kind && annot.line === line ? (
      <AnnotationPicker
        key={`annot:${kind}:${line}`}
        title={kind === 'part' ? 'Anotação da parte' : 'Anotação da linha'}
        value={value}
        error={notice}
        onApply={text => applyAnnotation({ kind, line }, text)}
        onRemove={() => applyAnnotation({ kind, line }, '')}
        onClose={closeAnnot}
      />
    ) : null;

  const bodies = lines.map(line => line.body);
  // The note icon of a part shows only while one of its lines is being edited.
  let selectedPartHeader = -1;
  if (selected) for (let i = selected.line - 1; i >= 0 && selectedPartHeader < 0; i--) if (getSectionLabel(bodies[i])) selectedPartHeader = i;

  // A part with no line under it can never be "selected through a line": keep its note icon reachable.
  const isEmptyPart = (headerIndex: number) => {
    for (let i = headerIndex + 1; i < bodies.length; i++) {
      if (bodies[i].trim() === '') continue;
      return Boolean(getSectionLabel(bodies[i]));
    }
    return true;
  };

  const renderLine = (source: SourceLine, lineIndex: number) => {
    const body = source.body;
    if (body.trim() === '') return <div key={lineIndex} className="sc-ve-blank" aria-hidden="true" />;
    const header = getSectionLabel(body);
    if (header) {
      const partNote = getPartAnnotation(bodies, lineIndex);
      return (
        <div key={lineIndex} className="sc-ve-block">
          <div className="sc-ve-section-row">
            <SheetSection label={header} />
            {partNote === null && (selectedPartHeader === lineIndex || isEmptyPart(lineIndex) || (annot?.kind === 'part' && annot.line === lineIndex)) && (
              <button type="button" className="sc-ve-note-add" aria-label={`Adicionar anotação à parte ${header}`} onClick={() => openAnnot('part', lineIndex)}><NoteIcon /></button>
            )}
          </div>
          {partNote === null && renderAnnotPicker('part', lineIndex, null)}
        </div>
      );
    }
    // The line right below a header that holds only `{{text}}` is the annotation of that part.
    if (lineIndex > 0 && getSectionLabel(bodies[lineIndex - 1]) && getPartAnnotation(bodies, lineIndex - 1) !== null) {
      const text = getPartAnnotation(bodies, lineIndex - 1)!;
      return (
        <div key={lineIndex} className="sc-ve-block">
          <button type="button" className="sc-ve-note sc-ve-note-btn" aria-label={`Anotação da parte: ${text}. Editar`} onClick={() => openAnnot('part', lineIndex - 1)}>{text}</button>
          {renderAnnotPicker('part', lineIndex - 1, text)}
        </div>
      );
    }
    if (isTablatureLine(body)) return <pre key={lineIndex} className="sc-ve-tab">{body}</pre>;

    const line = parseLine(body);
    const lineNote = getLineAnnotation(line);
    const segments = segmentsOf(line);
    const selectedHere = selected?.line === lineIndex ? selected : null;
    const selectedMark = selectedHere && selectedHere.markIndex !== null ? line.marks[selectedHere.markIndex] ?? null : null;
    const cell = (start: number, label: string, text: string, extraClass = '') => {
      const here = line.marks.findIndex(mark => mark.kind === 'chord' && mark.offset === start && !isBarMark(mark));
      const key = `${lineIndex}:${start}`;
      const marks = renderMarks(lineIndex, line, start);
      return (
        <SheetCell
          key={key}
          data-sc-key={key}
          cellKey={key}
          pad={pads[key]}
          tier={marks.length > 0 ? marks : undefined}
          tierClassName="sc-ve-marks"
          className={`sc-ve-cell${marks.length > 0 ? ' has-marks' : ''}${dropAt === key ? ' is-drop' : ''}${selectedHere?.offset === start ? ' is-active' : ''}`}
        >
          <button
            type="button"
            data-sc-cell=""
            data-chord-text=""
            data-sc-offset={start}
            className={`sc-ve-syl cs-lyric ${extraClass}`}
            aria-label={label}
            onClick={() => select({ line: lineIndex, offset: start, markIndex: here >= 0 ? here : null })}
            onKeyDown={event => {
              if (event.key === 'ArrowRight') { event.preventDefault(); focusSibling(event.currentTarget, 1); }
              else if (event.key === 'ArrowLeft') { event.preventDefault(); focusSibling(event.currentTarget, -1); }
              else if ((event.key === 'Delete' || event.key === 'Backspace') && here >= 0) {
                event.preventDefault();
                applyToLine(lineIndex, current => removeMark(current, here));
              }
            }}
          >
            {text.replace(/ /g, ' ') || ' '}
          </button>
        </SheetCell>
      );
    };

    // Words stay whole: the syllables of a word sit side by side and are only separate touch targets.
    const items: ReactElement[] = [];
    let word: ReactElement[] = [];
    const flushWord = () => {
      if (word.length === 0) return;
      items.push(<SheetWord key={`w${word[0].key}`} className="sc-ve-word">{word}</SheetWord>);
      word = [];
    };
    const labelLine = isLabelLine(line.text);
    // A progression sits in the flow of the line, after the label, wrapping like text, with its bars inline.
    const bars = (offset: number) => {
      const found = line.marks.filter(mark => mark.offset === offset && isBarMark(mark));
      if (found.length === 0) return;
      flushWord();
      found.forEach((mark, i) => items.push(
        <span key={`bars${offset}-${i}`} className="sc-ve-bars" role="group" aria-label={`Progressão ${mark.value}`}>
          {groupBarMeasures(parseBarProgressionLine(mark.value)).map((group, g) => (
            // A line breaks before a bar line, never inside a measure.
            <span key={g} className="sc-ve-bars__meas">
              {group.map(({ token, tokenIdx: t }) => token.type === 'chord'
                ? <span key={t} className="sc-ve-bars__chord cs-chord">{token.value}</span>
                : token.type === 'delimiter' ? <span key={t} className="sc-ve-bars__bar">{token.value}</span>
                : <span key={t}>{token.value}</span>)}
            </span>
          ))}
        </span>,
      ));
    };
    for (const segment of segments) {
      const text = line.text.slice(segment.start, segment.end);
      bars(segment.start);
      if (text.trim() === '') {
        flushWord();
        items.push(cell(segment.start, `Espaço, posição ${segment.start}`, text, 'is-space'));
      } else {
        word.push(cell(segment.start, labelLine ? `Rótulo ${text.trim()}` : `Sílaba ${text}`, text));
      }
    }
    bars(line.text.length);
    // The end-of-line cell sticks to the last word, so it never wraps alone onto a row of its own.
    const endCell = cell(line.text.length, 'Fim da linha', '＋', 'is-end');
    const endInWord = word.length > 0;
    if (endInWord) word.push(endCell);
    flushWord();
    if (!endInWord) items.push(endCell);

    return (
      <div key={lineIndex} className="sc-ve-block">
        <div className={`sc-ve-linerow${selectedHere ? ' is-selected' : ''}`}>
          {/* Fixed column in the margin, outside the flow of the lyric: it never wraps and stays next to the label. */}
          <span className={`sc-ve-gutter${line.marks.length > 0 ? ' has-marks' : ''}`}>
            {lineNote === null && (selectedHere || (annot?.kind === 'line' && annot.line === lineIndex)) && (
              <button type="button" className="sc-ve-note-add" aria-label={`Adicionar anotação à linha ${lineIndex + 1}`} onClick={() => openAnnot('line', lineIndex)}><NoteIcon /></button>
            )}
          </span>
          <SheetLine className="sc-ve-line" data-sc-line={lineIndex}>{items}</SheetLine>
        </div>
        {renderAnnotPicker('line', lineIndex, lineNote)}
        {selectedHere && (
          <ChordPicker
            key={`${selectedHere.line}:${selectedHere.offset}:${selectedHere.markIndex}`}
            syllable={line.text.slice(selectedHere.offset, segments.find(s => s.start === selectedHere.offset)?.end ?? selectedHere.offset)}
            mark={selectedMark?.kind === 'chord' ? selectedMark : null}
            annotMark={selectedMark?.kind === 'annotation' ? selectedMark : null}
            partAvailable={bodies.slice(0, lineIndex).some(item => getSectionLabel(item))}
            field={field}
            error={notice}
            anchorLeft={anchorLeft}
            onApply={chord => applyChord(selectedHere, chord)}
            onShift={direction => shiftSelected(selectedHere, direction)}
            onRemove={() => { if (applyToLine(lineIndex, current => removeMark(current, selectedHere.markIndex!))) closePicker(selectedHere); }}
            onApplyAnnotation={(text, scope) => applyInlineAnnotation(selectedHere, text, scope)}
            onRemoveAnnotation={() => { if (applyToLine(lineIndex, current => removeMark(current, selectedHere.markIndex!))) closePicker(selectedHere); }}
            onClose={() => closePicker(selectedHere)}
          />
        )}
      </div>
    );
  };

  return (
    <div className={`sc-ve${selected || annot ? ' has-picker' : ''}`} ref={rootRef} tabIndex={-1} onKeyDown={onContainerKeyDown} onClickCapture={event => { if (Date.now() < suppressUntil.current && (event.target as Element).closest?.('.sc-ve-line')) { event.preventDefault(); event.stopPropagation(); } }} data-testid="visual-editor">
      {historySlot ? createPortal(
        <>
          <button type="button" className="btn btn-secondary sc-icon-btn" onClick={undo} disabled={history.past.length === 0} aria-label="Desfazer" title="Desfazer">↩</button>
          <button type="button" className="btn btn-secondary sc-icon-btn" onClick={redo} disabled={history.future.length === 0} aria-label="Refazer" title="Refazer">↪</button>
        </>,
        historySlot,
      ) : (
        <div className="sc-ve-toolbar">
          <button type="button" className="sc-ve-btn" onClick={undo} disabled={history.past.length === 0} aria-label="Desfazer">Desfazer</button>
          <button type="button" className="sc-ve-btn" onClick={redo} disabled={history.future.length === 0} aria-label="Refazer">Refazer</button>
        </div>
      )}
      <span className="sc-ve-sr-live" aria-live="polite" aria-atomic="true" data-testid="move-note">{moveNote}</span>
      {notice && !selected && !annot && <p className="sc-ve-hint" role="alert">{notice}</p>}
      {content.trim() === '' ? (
        <p className="sc-ve-empty">Ainda não há letra. Escreva ou cole a cifra no modo Texto e volte ao modo Visual para posicionar os acordes.</p>
      ) : (
        <Sheet className="sc-ve-sheet" size={sheetSizeStyle(17, 15)}>{lines.map(renderLine)}</Sheet>
      )}
    </div>
  );
}
