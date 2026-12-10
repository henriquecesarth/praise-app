import { cleanup, render } from '@testing-library/react';
import { Editor, type JSONContent } from '@tiptap/core';
import { afterEach, describe, expect, it } from 'vitest';
import { SimpleMarkdown } from './SimpleMarkdown';
import { studyExtensions } from './studyEditorConfig';

/** What the web editor saves for a study typed as these blocks. */
const savedByWeb = (content: JSONContent[]) => {
  const editor = new Editor({ extensions: studyExtensions() });
  editor.commands.setContent({ type: 'doc', content });
  const markdown = editor.getMarkdown();
  editor.destroy();
  return markdown;
};
const paragraph = (text: string): JSONContent => ({ type: 'paragraph', content: [{ type: 'text', text }] });

const show = (markdown: string) => render(<SimpleMarkdown text={markdown} />).container;
const blocks = (container: HTMLElement) => Array.from(container.querySelector('.lv-md')!.children).map((el) => el.textContent);

const TYPED = [
  'Eu & você',
  '1 < 2 > 0',
  'Ele disse "vem" e \'vai\'',
  '<script>alert(1)</script>',
  '<img src=x onerror=alert(1)>',
  'digitei &amp; e &lt; assim',
  '> não é citação',
];

describe('study text as the author wrote it', () => {
  afterEach(cleanup);

  it('shows a study saved by the web editor, with no markup created', () => {
    const container = show(savedByWeb(TYPED.map(paragraph)));
    expect(blocks(container)).toEqual(TYPED);
    expect(container.querySelector('script, img, blockquote')).toBeNull();
  });

  it('shows a study saved by the Android app, with no markup created', () => {
    // Output of mobile/lib/features/studies/domain/study_markdown.dart for TYPED plus two last lines.
    const container = show(
      'Eu & você\n\n1 < 2 > 0\n\nEle disse "vem" e \'vai\'\n\n&lt;script>alert(1)&lt;/script>\n\n' +
        '&lt;img src=x onerror=alert(1)>\n\ndigitei &amp;amp; e &amp;lt; assim\n\n\\> não é citação\n\n' +
        '1\\. não é lista\n\n[Fé & obras](https://x.com/?a=1&b=2)',
    );
    expect(blocks(container)).toEqual([...TYPED, '1. não é lista', 'Fé & obras']);
    expect(container.querySelector('script, img, blockquote, ol')).toBeNull();
    expect(container.querySelector('a')?.getAttribute('href')).toBe('https://x.com/?a=1&b=2');
  });

  it('decodes inside headings, lists, quotes, formatting and link labels', () => {
    const text = (value: string, marks?: JSONContent['marks']) => ({ type: 'text', text: value, marks });
    const container = show(
      savedByWeb([
        { type: 'heading', attrs: { level: 1 }, content: [text('Fé & obras')] },
        { type: 'bulletList', content: [{ type: 'listItem', content: [paragraph('a < b')] }] },
        { type: 'blockquote', content: [paragraph('c > d')] },
        { type: 'paragraph', content: [text('P&B', [{ type: 'bold' }]), text(' e '), text('R&D', [{ type: 'link', attrs: { href: 'https://x.com/?a=1&b=2' } }])] },
      ]),
    );
    expect(container.querySelector('h3')?.textContent).toBe('Fé & obras');
    expect(container.querySelector('li')?.textContent).toBe('a < b');
    expect(container.querySelector('blockquote')?.textContent).toBe('c > d');
    expect(container.querySelector('strong')?.textContent).toBe('P&B');
    expect(container.querySelector('a')?.textContent).toBe('R&D');
    expect(container.querySelector('a')?.getAttribute('href')).toBe('https://x.com/?a=1&b=2');
  });

  it('shows nothing for the empty paragraphs the web editor stores', () => {
    const markdown = savedByWeb([paragraph('a'), { type: 'paragraph' }, { type: 'paragraph' }, paragraph('b')]);
    expect(markdown).toContain('&nbsp;');
    expect(blocks(show(markdown))).toEqual(['a', 'b']);
  });

  it('shows indentation before formatted text as space, not as a code', () => {
    const indented = (text: string): JSONContent => ({
      type: 'paragraph',
      content: [{ type: 'text', text }, { type: 'text', text: 'recuado', marks: [{ type: 'bold' }] }],
    });
    const container = show(savedByWeb([indented('    '), indented('\t')]));
    expect(blocks(container).map((line) => line?.trim())).toEqual(['recuado', 'recuado']);
  });

  it('never turns an encoded address into a runnable link', () => {
    const container = show('[x](javascript:alert&lt;1&gt;) &lt;a href="javascript:alert(1)">y&lt;/a>');
    expect(container.querySelector('a')).toBeNull();
    expect(container.textContent).toContain('<a href="javascript:alert(1)">y</a>');
  });
});
