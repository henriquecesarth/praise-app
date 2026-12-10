import React from 'react';

/**
 * The subset written by the study editor (and by the old textarea): headings, lists, quotes, paragraphs,
 * **bold**, *italic* and [links](https://…). Everything becomes React elements and text nodes, so authored
 * HTML is shown literally and never executed; a link that is not http/https is shown as plain text.
 */

// Markdown escapes (`\*`, `\_`…) are swapped for private-use characters while matching, then restored.
const ESCAPE = /\\([\\`*_{}[\]()#+\-.!>~|])/g;
const HIDDEN = /[\uE000-\uE07F]/g;
const hide = (text: string) => text.replace(ESCAPE, (_, char: string) => String.fromCharCode(0xe000 + char.charCodeAt(0)));
const show = (text: string) => text.replace(HIDDEN, (char) => String.fromCharCode(char.charCodeAt(0) - 0xe000));

// The study editors store typed &, < and > as entities; the web one also stores an empty paragraph as "&nbsp;"
// and indentation before bold/italic/link text as "&#32;" or "&#9;". Decoding happens last, in a single pass,
// and the result is only ever a React text node: it is never markup.
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', '#32': ' ', '#9': '\t' };
const plain = (text: string) => show(text).replace(/&(amp|lt|gt|#32|#9);/g, (_, name: string) => ENTITIES[name]);
const EMPTY_PARAGRAPH = /^(\s*(?:>\s*)?)&nbsp;\s*$/;

// Any address is matched so that a non-http one (javascript:, mailto:, data:) is shown as its label only.
const TOKEN = /(\[[^\][]{1,300}\]\((?:[^\s()]|\([^\s()]*\))+\)|\*\*\*(?!\s)[^*]+\*\*\*|\*\*(?!\s)(?:(?!\*\*)[\s\S])+?\*\*|\*(?![\s*])[^*]*[^*\s]\*)/g;
const LINK = /^\[([^\][]{1,300})\]\(((?:[^\s()]|\([^\s()]*\))+)\)$/;

const safeHref = (url: string): string | null => {
  try {
    const parsed = new URL(plain(url));
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.href : null;
  } catch {
    return null;
  }
};

const inline = (text: string, depth = 0): React.ReactNode[] =>
  text.split(TOKEN).map((part, i) => {
    if (depth < 4) {
      const link = LINK.exec(part);
      if (link) {
        const href = safeHref(link[2]);
        return href ? (
          <a key={i} href={href} target="_blank" rel="noopener noreferrer">{inline(link[1], depth + 1)}</a>
        ) : (
          plain(link[1])
        );
      }
      if (/^\*\*\*[^*]+\*\*\*$/.test(part)) return <strong key={i}><em>{inline(part.slice(3, -3), depth + 1)}</em></strong>;
      if (/^\*\*[\s\S]+\*\*$/.test(part) && part.length > 4) return <strong key={i}>{inline(part.slice(2, -2), depth + 1)}</strong>;
      if (/^\*[^*\s](?:[^*]*[^*\s])?\*$/.test(part)) return <em key={i}>{inline(part.slice(1, -1), depth + 1)}</em>;
    }
    return plain(part);
  });

const BULLET = /^\s*[-*]\s+/;
const NUMBER = /^\s*\d+[.)]\s+/;
const HEADING = /^\s*(#{1,6})\s+/;
const QUOTE = /^\s*>\s?/;
const startsBlock = (line: string) => BULLET.test(line) || NUMBER.test(line) || HEADING.test(line) || QUOTE.test(line);

export const SimpleMarkdown: React.FC<{ text: string }> = ({ text }) => {
  const lines = hide(text.replace(/\r/g, '')).split('\n').map((line) => line.replace(EMPTY_PARAGRAPH, '$1'));
  const blocks: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const list = BULLET.test(line) ? BULLET : NUMBER.test(line) ? NUMBER : null;
    const heading = HEADING.exec(line);
    if (!line.trim()) {
      i += 1;
    } else if (heading) {
      const content = inline(line.replace(HEADING, ''));
      blocks.push(
        heading[1].length === 1
          ? <h3 key={i} className="lv-md__heading">{content}</h3>
          : <h4 key={i} className="lv-md__subheading">{content}</h4>,
      );
      i += 1;
    } else if (QUOTE.test(line)) {
      const start = i;
      const paragraphs: string[][] = [[]];
      while (i < lines.length && QUOTE.test(lines[i])) {
        const content = lines[i].replace(QUOTE, '').trim();
        if (content) paragraphs[paragraphs.length - 1].push(content);
        else if (paragraphs[paragraphs.length - 1].length) paragraphs.push([]);
        i += 1;
      }
      blocks.push(
        <blockquote key={start}>
          {paragraphs.filter((p) => p.length).map((p, n) => <p key={n}>{inline(p.join(' '))}</p>)}
        </blockquote>,
      );
    } else if (list) {
      const start = i;
      const items: React.ReactNode[] = [];
      while (i < lines.length && list.test(lines[i])) {
        items.push(<li key={i}>{inline(lines[i].replace(list, ''))}</li>);
        i += 1;
      }
      blocks.push(list === BULLET ? <ul key={start}>{items}</ul> : <ol key={start}>{items}</ol>);
    } else {
      const start = i;
      const paragraph: string[] = [];
      while (i < lines.length && lines[i].trim() && !startsBlock(lines[i])) {
        paragraph.push(lines[i]);
        i += 1;
      }
      blocks.push(<p key={start}>{inline(paragraph.join(' '))}</p>);
    }
  }

  return <div className="lv-md">{blocks}</div>;
};
