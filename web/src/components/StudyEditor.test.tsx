import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StudyEditor } from './StudyEditor';

// jsdom has no layout; ProseMirror asks for rectangles when it scrolls the caret into view.
const rect = { top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) };
Object.assign(Range.prototype, { getClientRects: () => [], getBoundingClientRect: () => rect });
Object.assign(Element.prototype, { getClientRects: () => [rect] });
Object.assign(Text.prototype, { getClientRects: () => [rect] });

const open = (initial = 'Olá mundo') => {
  const onChange = vi.fn();
  render(
    <>
      <span id="label">Texto</span>
      <StudyEditor initialMarkdown={initial} onChange={onChange} labelId="label" />
    </>,
  );
  return onChange;
};
const last = (spy: ReturnType<typeof vi.fn>) => spy.mock.calls[spy.mock.calls.length - 1]?.[0] as string;

describe('StudyEditor', () => {
  afterEach(cleanup);

  it('opens an existing study and offers every format with its shortcut', async () => {
    open('# Tema\n\nTexto com **negrito**');
    const area = await screen.findByRole('textbox', { name: 'Texto' });
    expect(area.querySelector('h1')?.textContent).toBe('Tema');
    expect(area.querySelector('strong')?.textContent).toBe('negrito');
    for (const name of ['Negrito', 'Itálico', 'Título', 'Subtítulo', 'Lista com marcadores', 'Lista numerada', 'Citação', 'Link']) {
      expect(screen.getByRole('button', { name })).toBeTruthy();
    }
    expect(screen.getByRole('button', { name: 'Negrito' }).getAttribute('title')).toContain('Ctrl+B');
    expect(screen.getByRole('button', { name: 'Itálico' }).getAttribute('title')).toContain('Ctrl+I');
  });

  it('saves what the toolbar applies as markdown', async () => {
    const onChange = open();
    await screen.findByRole('textbox', { name: 'Texto' });
    fireEvent.click(screen.getByRole('button', { name: 'Lista com marcadores' }));
    await waitFor(() => expect(last(onChange)).toBe('- Olá mundo'));
    fireEvent.click(screen.getByRole('button', { name: 'Lista com marcadores' }));
    fireEvent.click(screen.getByRole('button', { name: 'Citação' }));
    await waitFor(() => expect(last(onChange)).toBe('> Olá mundo'));
    fireEvent.click(screen.getByRole('button', { name: 'Citação' }));
    fireEvent.click(screen.getByRole('button', { name: 'Título' }));
    await waitFor(() => expect(last(onChange)).toBe('# Olá mundo'));
  });

  it('refuses links that are not http or https and does not submit the surrounding form', async () => {
    const onSubmit = vi.fn((e: React.FormEvent) => e.preventDefault());
    const onChange = vi.fn();
    render(
      <form onSubmit={onSubmit}>
        <span id="label">Texto</span>
        <StudyEditor initialMarkdown="Olá" onChange={onChange} labelId="label" />
      </form>,
    );
    await screen.findByRole('textbox', { name: 'Texto' });
    fireEvent.click(screen.getByRole('button', { name: 'Link' }));
    const field = screen.getByLabelText('Endereço do link');
    for (const bad of ['javascript:alert(1)', 'mailto:a@b.com', 'data:text/html,x', 'ftp://x.com']) {
      fireEvent.change(field, { target: { value: bad } });
      fireEvent.keyDown(field, { key: 'Enter' });
      expect((await screen.findByRole('alert')).textContent).toMatch(/http/);
    }
    expect(onSubmit).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('inserts a valid link, adding https to a bare domain', async () => {
    const onChange = open('Olá');
    await screen.findByRole('textbox', { name: 'Texto' });
    fireEvent.click(screen.getByRole('button', { name: 'Link' }));
    const field = screen.getByLabelText('Endereço do link');
    fireEvent.change(field, { target: { value: 'igreja.com/estudo' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    await waitFor(() => expect(last(onChange)).toContain('[https://igreja.com/estudo](https://igreja.com/estudo)'));
    expect(screen.queryByLabelText('Endereço do link')).toBeNull();
  });

  it('warns when the text goes over the limit the API accepts', async () => {
    open('a'.repeat(10001));
    expect((await screen.findByText(/passou do limite/)).textContent).toContain('10001');
  });
});
