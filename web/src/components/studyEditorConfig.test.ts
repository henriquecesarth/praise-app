import { afterEach, describe, expect, it } from 'vitest';
import { Editor } from '@tiptap/core';
import { cleanPastedHtml, isHttpUrl, normalizeTypedUrl, prepareStudyMarkdown, studyExtensions } from './studyEditorConfig';

// jsdom has no clipboard classes, and ProseMirror's `pasteHTML` builds a real paste event.
class FakeDataTransfer {
  private data = new Map<string, string>();
  files: File[] = [];
  items: unknown[] = [];
  get types() { return [...this.data.keys()]; }
  setData(type: string, value: string) { this.data.set(type, value); }
  getData(type: string) { return this.data.get(type) ?? ''; }
}
class FakeClipboardEvent extends Event {
  clipboardData: FakeDataTransfer | null;
  constructor(type: string, init: { clipboardData?: FakeDataTransfer } = {}) {
    super(type, { bubbles: true, cancelable: true });
    this.clipboardData = init.clipboardData ?? null;
  }
}
Object.assign(globalThis, { DataTransfer: FakeDataTransfer, ClipboardEvent: FakeClipboardEvent });

const editors: Editor[] = [];
const open = (markdown: string) => {
  const editor = new Editor({ extensions: studyExtensions(), content: prepareStudyMarkdown(markdown), contentType: 'markdown' });
  editors.push(editor);
  return editor;
};
const paste = (editor: Editor, html: string) => {
  editor.commands.clearContent();
  editor.view.pasteHTML(cleanPastedHtml(html));
  return editor.getMarkdown();
};

afterEach(() => editors.splice(0).forEach((e) => e.destroy()));

describe('study markdown in the editor', () => {
  const paragraph = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
  const write = (node: object) => {
    const editor = new Editor({ extensions: studyExtensions(), content: { type: 'doc', content: [node] } });
    editors.push(editor);
    return editor.getMarkdown();
  };

  it.each([
    ['1. Primeiro', '1\\. Primeiro'],
    ['12) Doze', '12\\) Doze'],
    ['2026. Um ano', '2026\\. Um ano'],
    ['- traço', '\\- traço'],
    ['+ mais', '\\+ mais'],
    ['# cerquilha', '\\# cerquilha'],
  ])('keeps a paragraph that starts like a block as text: %s', (text, markdown) => {
    expect(write(paragraph(text))).toBe(markdown);
    expect(write({ type: 'blockquote', content: [paragraph(text)] })).toBe(`> ${markdown}`);

    const back = open(markdown);
    expect(back.getJSON().content?.map((n) => n.type)).toEqual(['paragraph']);
    expect(back.getText()).toBe(text);
    expect(back.getMarkdown()).toBe(markdown);
  });

  it.each([
    ['  1. recuado', '1\\. recuado'],
    [' - recuado', '\\- recuado'],
    ['   # recuado', '\\# recuado'],
  ])('escapes a marker typed after spaces: %s', (text, markdown) => {
    expect(write(paragraph(text))).toBe(markdown);
    expect(open(markdown).getJSON().content?.map((n) => n.type)).toEqual(['paragraph']);
  });

  it('leaves numbers inside a sentence and real lists as they are', () => {
    expect(write(paragraph('Salmo 1. Versículo'))).toBe('Salmo 1. Versículo');
    expect(write(paragraph('1.5 vezes'))).toBe('1.5 vezes');
    expect(write({ type: 'orderedList', content: [{ type: 'listItem', content: [paragraph('um')] }] })).toBe('1. um');
  });
  it('round-trips every format the toolbar offers', () => {
    const source = [
      '# Título',
      '',
      '## Subtítulo',
      '',
      'Texto com **negrito**, *itálico* e [um link](https://igreja.com/estudo).',
      '',
      '- um',
      '- dois',
      '',
      '1. primeiro',
      '2. segundo',
      '',
      '> Lâmpada para os meus pés',
    ].join('\n');
    expect(open(source).getMarkdown()).toBe(source);
  });

  it('opens studies written by hand in the old textarea', () => {
    const legacy = '# Tema da semana\nUm parágrafo com **força** e *leveza*.\n\n- primeiro ponto\n- segundo ponto\n\n### Aplicação\nOrar todos os dias.';
    const out = open(legacy).getMarkdown();
    expect(out).toContain('# Tema da semana');
    expect(out).toContain('**força**');
    expect(out).toContain('*leveza*');
    expect(out).toContain('- primeiro ponto');
    expect(out).toContain('## Aplicação');
    expect(out).toContain('Orar todos os dias.');
  });

  it('keeps the text of old studies: joined lines, hard breaks, backticks and lists after a paragraph', () => {
    const out = open('linha a\nlinha b  \nlinha c\n\nuse `isto` aqui\n- item\nsolta depois\n\n1) um\n2) dois').getMarkdown();
    expect(out).toContain('linha a linha b linha c');
    expect(out).toContain('use isto aqui');
    expect(out).toContain('- item');
    expect(out).toContain('solta depois');
    expect(out).toContain('1. um\n2. dois');
    expect(out).not.toMatch(/`|linha a\nlinha/);
  });

  it('keeps the text of old studies that use indentation, fences, images, strike-through or underscores', () => {
    const out = open(
      '    texto recuado com quatro espaços\n\n```\ncódigo cercado\n```\n\nveja ![capa](https://x.com/a.png) aqui\n\n~~riscado~~ e _itálico_ e __forte__\n\n---\n\n  - item recuado\n    - item mais recuado',
    ).getMarkdown();
    for (const kept of ['texto recuado com quatro espaços', 'código cercado', 'capa', 'aqui', 'riscado', '*itálico*', '**forte**', 'item recuado', 'item mais recuado']) {
      expect(out).toContain(kept);
    }
    expect(out).not.toMatch(/```|~~|!\[/);
  });

  it('keeps lists on one level: nested pasted lists are lifted', () => {
    const editor = open('');
    const out = paste(editor, '<ul><li>a<ul><li>a1</li><li>a2</li></ul></li><li>b<ol><li>b1</li></ol></li></ul>');
    expect(out.trim()).toBe('- a\n- a1\n- a2\n- b\n- b1');
  });

  it('shows authored HTML as inert text or drops it, never as markup', () => {
    const editor = open('Antes <img src=x onerror=alert(1)> depois\n\n<script>alert(1)</script>');
    expect(editor.getHTML()).not.toMatch(/<img|<script|onerror/i);
  });
});

describe('pasting', () => {
  it('keeps bold, italic, lists and headings from Word on the web and drops the rest', () => {
    const editor = open('');
    const out = paste(
      editor,
      '<h1 style="color:red;font-family:Arial">Tema</h1><h3>Ponto</h3>' +
        '<p class="MsoNormal" style="font-size:20pt">Texto <b>forte</b> e <i>leve</i> <u>sublinhado</u> <span style="background:yellow">marcado</span></p>' +
        '<ul><li>um</li><li>dois</li></ul><ol><li>a</li></ol>',
    );
    expect(out).toContain('# Tema');
    expect(out).toContain('## Ponto');
    expect(out).toContain('**forte**');
    expect(out).toContain('*leve*');
    expect(out).toContain('sublinhado marcado');
    expect(out).toContain('- um');
    expect(out).toContain('1. a');
    expect(out).not.toMatch(/font|color|background|<u>|style/i);
  });

  it('turns Word desktop list paragraphs into real lists', () => {
    const editor = open('');
    const out = paste(
      editor,
      '<p style="mso-list:l0 level1 lfo1"><span style="mso-list:Ignore">·<span>&nbsp;&nbsp;</span></span>primeiro</p>' +
        '<p style="mso-list:l0 level1 lfo1"><span style="mso-list:Ignore">·<span>&nbsp;&nbsp;</span></span>segundo</p>' +
        '<p style="mso-list:l1 level1 lfo2"><span style="mso-list:Ignore">1.<span>&nbsp;</span></span>passo um</p>',
    );
    expect(out).toContain('- primeiro');
    expect(out).toContain('- segundo');
    expect(out).toContain('1. passo um');
    expect(out).not.toContain('·');
  });

  it('keeps Google Docs styled spans as bold/italic and ignores its wrapper tag', () => {
    const editor = open('');
    const out = paste(
      editor,
      '<meta charset="utf-8"><b style="font-weight:normal" id="docs-internal-guid-1"><p dir="ltr"><span style="font-weight:700">negrito</span> <span style="font-style:italic">itálico</span> normal</p></b>',
    );
    expect(out).toContain('**negrito**');
    expect(out).toContain('*itálico*');
    expect(out).toContain('normal');
    expect(out).not.toMatch(/\*\*[^*]*normal/);
  });

  it('keeps links whose address has parentheses or spaces, encoded', () => {
    const editor = open('');
    const out = paste(editor, '<p><a href="https://pt.wikipedia.org/wiki/Salmo_(poesia)">Salmo</a> <a href="https://x.com/a b">espaço</a></p>');
    expect(out).toContain('[Salmo](https://pt.wikipedia.org/wiki/Salmo_%28poesia%29)');
    expect(out).toContain('[espaço](https://x.com/a%20b)');
  });

  it('pastes only http and https links', () => {
    const editor = open('');
    const out = paste(
      editor,
      '<p><a href="https://ok.com/a">seguro</a> <a href="javascript:alert(1)">perigo</a> <a href="mailto:x@y.com">mail</a> <a href="/interno">rel</a></p>',
    );
    expect(out).toContain('[seguro](https://ok.com/a)');
    expect(out).toContain('perigo');
    expect(out).not.toMatch(/javascript|mailto|\(\/interno\)/);
  });
});

describe('links typed by a person', () => {
  it('accepts http/https, adds https to bare domains and refuses everything else', () => {
    expect(normalizeTypedUrl('https://igreja.com/estudo')).toBe('https://igreja.com/estudo');
    expect(normalizeTypedUrl('igreja.com/estudo')).toBe('https://igreja.com/estudo');
    expect(normalizeTypedUrl('http://igreja.com')).toBe('http://igreja.com/');
    for (const bad of ['', '   ', 'javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,x', 'mailto:a@b.com', 'ftp://x.com', 'tel:123', 'https://a b.com']) {
      expect(normalizeTypedUrl(bad)).toBeNull();
    }
    expect(isHttpUrl('https://x.com/a(b)')).toBe(false);
    expect(normalizeTypedUrl('https://x.com/a(b)')).toBe('https://x.com/a%28b%29');
  });
});
