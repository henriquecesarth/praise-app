import StarterKit from '@tiptap/starter-kit';
import { Markdown } from '@tiptap/markdown';
import { ListItem } from '@tiptap/extension-list';
import { Paragraph } from '@tiptap/extension-paragraph';

/**
 * Lists have one level: the reader shows them flat, so Tab/Shift+Tab must not nest (and Tab keeps moving
 * focus instead of trapping it). Enter still splits the item.
 */
const FlatListItem = ListItem.extend({
  addKeyboardShortcuts() {
    return {
      Enter: () => this.editor.commands.splitListItem(this.name),
    };
  },
});

const HEADING_LIKE = /^#{1,6}(?=\s|$)/;
const BULLET_LIKE = /^(?:[-+](?=\s|$)|-{3,}$)/;
const NUMBER_LIKE = /^(\d{1,9})([.)])(?=\s|$)/;

/**
 * Typed text that happens to start like a block ("1. ", "- ", "#") stays text: the serializer only
 * escapes inline marks. Same rule as the Android editor; both readers drop the backslash.
 */
const escapeLineStart = (text: string): string => {
  // Both readers accept a block marker after spaces, so the indentation goes, as in the Android editor.
  const line = text.trimStart();
  return HEADING_LIKE.test(line) || BULLET_LIKE.test(line) ? `\\${line}` : line.replace(NUMBER_LIKE, '$1\\$2');
};

// The paragraph's own serializer reads nothing from `this`.
const renderParagraph = Paragraph.config.renderMarkdown as (
  ...args: Parameters<NonNullable<typeof Paragraph.config.renderMarkdown>>
) => string;

const TextParagraph = Paragraph.extend({
  renderMarkdown: (node, helpers, context) => escapeLineStart(renderParagraph(node, helpers, context)),
});

/** Strict: only absolute http/https addresses. Used for pasted links and the stored markdown. */
export const isHttpUrl = (value: string | undefined): boolean => {
  if (!value || /[\s()]/.test(value)) return false;
  try {
    const url = new URL(value);
    return (url.protocol === 'http:' || url.protocol === 'https:') && url.hostname !== '';
  } catch {
    return false;
  }
};

/** What a person types in the link box: "igreja.com/estudo" becomes https, "javascript:..." is refused. */
export const normalizeTypedUrl = (raw: string): string | null => {
  const value = raw.trim();
  if (!value) return null;
  const candidate = /^[a-z][a-z0-9+.-]*:\/\//i.test(value) || /^(javascript|data|vbscript|mailto|tel|file):/i.test(value)
    ? value
    : `https://${value}`;
  // Parentheses would end a markdown link early, so they are sent percent-encoded.
  const encoded = candidate.replace(/\(/g, '%28').replace(/\)/g, '%29');
  if (!isHttpUrl(encoded)) return null;
  return new URL(encoded).href;
};

/**
 * The editor only knows what the markdown renderer can show: bold, italic, two heading levels,
 * bullet and numbered lists, quotes and http(s) links. Anything else pasted is dropped by the schema.
 */
export const studyExtensions = () => [
  StarterKit.configure({
    heading: { levels: [1, 2] },
    code: false,
    codeBlock: false,
    strike: false,
    underline: false,
    horizontalRule: false,
    hardBreak: false,
    listItem: false,
    paragraph: false,
    link: {
      openOnClick: false,
      autolink: false,
      defaultProtocol: 'https',
      protocols: ['http', 'https'],
      isAllowedUri: (url: string) => isHttpUrl(url),
    },
  }),
  FlatListItem,
  TextParagraph,
  Markdown,
];

const BLOCK_START = /^\s*(?:[-*]\s+|\d+[.)]\s+|#{1,6}\s+|>)/;

/**
 * Studies saved from the old textarea open the way the old reader showed them: indentation is dropped (4
 * spaces would be read as a code block, which the editor does not have), lines of one paragraph are joined
 * with a space, a list/heading/quote ends the paragraph before it, "###" or deeper becomes the second
 * heading level, and `code`, ``` fences and ![images](…) keep their text but lose the unsupported syntax.
 */
export const prepareStudyMarkdown = (markdown: string): string => {
  const out: string[] = [];
  let previous: 'blank' | 'text' | 'block' = 'blank';
  for (const raw of markdown.replace(/\r/g, '').split('\n')) {
    if (/^\s*(```|~~~)/.test(raw)) continue;
    const line = raw
      .replace(/!\[([^\]]*)\]\([^)\s]*\)/g, '$1')
      .replace(/`([^`]*)`/g, '$1')
      .replace(/~~([^~]+)~~/g, '$1')
      .trim();
    if (!line) {
      out.push('');
      previous = 'blank';
    } else if (BLOCK_START.test(line)) {
      if (previous === 'text') out.push('');
      out.push(line.replace(/^#{3,6}\s+/, '## '));
      previous = 'block';
    } else if (previous === 'text') {
      out[out.length - 1] = `${out[out.length - 1]} ${line}`;
    } else {
      if (previous === 'block') out.push('');
      out.push(line);
      previous = 'text';
    }
  }
  return out.join('\n');
};

const ORDERED_MARKER = /^\(?(\d+|[a-zA-Z]|[ivxIVX]+)[.)]$/;

/**
 * Word desktop writes lists as paragraphs with an `mso-list` style and a fake marker span, and any
 * source can nest lists; headings go from h3 down to the second level; link addresses get their
 * parentheses and spaces percent-encoded so the markdown link survives. Styles, classes, fonts and the
 * Google Docs `<b style="font-weight:normal">` wrapper are handled by the schema itself (Bold ignores
 * a normal weight, and only styled spans with bold/italic weight map to marks).
 */
export const cleanPastedHtml = (html: string): string => {
  if (typeof DOMParser === 'undefined') return html;
  const doc = new DOMParser().parseFromString(html, 'text/html');

  doc.querySelectorAll('style, script, meta, link, xml, o\\:p').forEach((node) => node.remove());
  doc.querySelectorAll('a[href]').forEach((anchor) => {
    const href = anchor.getAttribute('href') ?? '';
    if (/^https?:\/\//i.test(href)) {
      anchor.setAttribute('href', href.trim().replace(/\(/g, '%28').replace(/\)/g, '%29').replace(/\s/g, '%20'));
    }
  });
  doc.querySelectorAll('h3, h4, h5, h6').forEach((heading) => {
    const level2 = doc.createElement('h2');
    level2.innerHTML = heading.innerHTML;
    heading.replaceWith(level2);
  });

  const listParagraphs = Array.from(doc.body.querySelectorAll('p')).filter((p) =>
    /mso-list/i.test(p.getAttribute('style') ?? ''),
  );
  let list: HTMLElement | null = null;
  for (const p of listParagraphs) {
    const marker = p.querySelector('span[style*="mso-list:Ignore" i], span[style*="mso-list: Ignore" i]');
    const markerText = (marker?.textContent ?? '').replace(/\u00a0/g, '').trim();
    marker?.remove();
    // "1." "2)" "a." "iv." are numbered; bullets arrive as symbols such as "·" or "o".
    const tag = ORDERED_MARKER.test(markerText) ? 'ol' : 'ul';
    if (!list || list.tagName.toLowerCase() !== tag || p.previousElementSibling !== list) {
      list = doc.createElement(tag);
      p.before(list);
    }
    const item = doc.createElement('li');
    item.innerHTML = p.innerHTML;
    list.append(item);
    p.remove();
  }

  // One list level only: nested items move up next to their parent, in order.
  for (let nested = doc.body.querySelector('li > ul, li > ol'); nested; nested = doc.body.querySelector('li > ul, li > ol')) {
    const parent = nested.parentElement as HTMLElement;
    let anchor: Element = parent;
    Array.from(nested.children).forEach((child) => {
      anchor.after(child);
      anchor = child;
    });
    nested.remove();
  }

  return doc.body.innerHTML;
};
