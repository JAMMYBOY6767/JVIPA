// The Markdown NEXUS writes (MENTOR lessons and feedback, SCOUT reports), as blocks the phone can
// draw with plain Text views. Only what NEXUS uses: headings, paragraphs, lists, quotes, code
// blocks, and **bold**, *italic*, `code` and [links](url) inside a line. No React Native imports.

export type Span = { text: string; bold?: boolean; italic?: boolean; code?: boolean; href?: string };

export type Block =
  | { kind: 'heading'; level: 1 | 2 | 3; spans: Span[] }
  | { kind: 'para'; spans: Span[] }
  | { kind: 'item'; ordered: boolean; n: number; depth: number; spans: Span[] }
  | { kind: 'quote'; spans: Span[] }
  | { kind: 'code'; lang: string; text: string }
  | { kind: 'rule' };

const INLINE = /(\*\*[^*]+\*\*|__[^_]+__|`[^`]+`|\[[^\]]+\]\([^)\s]+\)|\*[^*\s][^*]*\*|_[^_\s][^_]*_)/;

export function spans(line: string): Span[] {
  const out: Span[] = [];
  for (const part of line.split(INLINE)) {
    if (!part) continue;
    if (/^(\*\*|__).+(\*\*|__)$/.test(part)) out.push({ text: part.slice(2, -2), bold: true });
    else if (/^`.+`$/.test(part)) out.push({ text: part.slice(1, -1), code: true });
    else if (/^\[.+\]\(.+\)$/.test(part)) {
      const m = part.match(/^\[(.+)\]\((.+)\)$/)!;
      out.push(/^https?:\/\//.test(m[2]!) ? { text: m[1]!, href: m[2]! } : { text: m[1]! });
    } else if (/^[*_].+[*_]$/.test(part) && part.length > 2) out.push({ text: part.slice(1, -1), italic: true });
    else out.push({ text: part });
  }
  return out;
}

export function parseMarkdown(src: string): Block[] {
  const lines = src.replace(/\r\n?/g, '\n').split('\n');
  const blocks: Block[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length) blocks.push({ kind: 'para', spans: spans(para.join(' ')) });
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const fence = line.match(/^\s*```\s*([\w+-]*)/);
    if (fence) {
      flush();
      const body: string[] = [];
      for (i++; i < lines.length && !/^\s*```/.test(lines[i]!); i++) body.push(lines[i]!);
      blocks.push({ kind: 'code', lang: fence[1] ?? '', text: body.join('\n') });
      continue;
    }
    if (!line.trim()) { flush(); continue; }
    const h = line.match(/^(#{1,6})\s+(.*)$/);
    if (h) {
      flush();
      blocks.push({ kind: 'heading', level: Math.min(3, h[1]!.length) as 1 | 2 | 3, spans: spans(h[2]!.replace(/\s#+$/, '')) });
      continue;
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { flush(); blocks.push({ kind: 'rule' }); continue; }
    const li = line.match(/^(\s*)([-*+]|(\d+)[.)])\s+(.*)$/);
    if (li) {
      flush();
      blocks.push({
        kind: 'item', ordered: li[3] !== undefined, n: li[3] ? Number(li[3]) : 0,
        depth: Math.min(2, Math.floor(li[1]!.replace(/\t/g, '  ').length / 2)), spans: spans(li[4]!),
      });
      continue;
    }
    const q = line.match(/^>\s?(.*)$/);
    if (q) { flush(); blocks.push({ kind: 'quote', spans: spans(q[1]!) }); continue; }
    para.push(line.trim());
  }
  flush();
  return blocks;
}
