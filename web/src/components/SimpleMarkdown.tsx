import React from 'react';

/**
 * The small subset used by weekly studies: headings, lists, paragraphs, **bold** and *italic*.
 * Everything becomes React text nodes, so authored HTML is shown literally and never executed.
 */
const inline = (text: string): React.ReactNode[] =>
  text.split(/(\*\*[^*]+\*\*|\*[^*\s][^*]*\*)/g).map((part, i) => {
    if (/^\*\*[^*]+\*\*$/.test(part)) return <strong key={i}>{part.slice(2, -2)}</strong>;
    if (/^\*[^*\s][^*]*\*$/.test(part)) return <em key={i}>{part.slice(1, -1)}</em>;
    return part;
  });

const BULLET = /^\s*[-*]\s+/;
const NUMBER = /^\s*\d+[.)]\s+/;
const HEADING = /^\s*#{1,3}\s+/;

export const SimpleMarkdown: React.FC<{ text: string }> = ({ text }) => {
  const lines = text.replace(/\r/g, '').split('\n');
  const blocks: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const list = BULLET.test(line) ? BULLET : NUMBER.test(line) ? NUMBER : null;
    if (!line.trim()) {
      i += 1;
    } else if (HEADING.test(line)) {
      blocks.push(<h3 key={i} className="lv-md__heading">{inline(line.replace(HEADING, ''))}</h3>);
      i += 1;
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
      while (i < lines.length && lines[i].trim() && !BULLET.test(lines[i]) && !NUMBER.test(lines[i]) && !HEADING.test(lines[i])) {
        paragraph.push(lines[i]);
        i += 1;
      }
      blocks.push(<p key={start}>{inline(paragraph.join(' '))}</p>);
    }
  }

  return <div className="lv-md">{blocks}</div>;
};
