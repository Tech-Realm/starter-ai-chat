// A small, safe markdown renderer for model output.
//
// Safety comes from the shape of the code, not from filtering: text is parsed into a plain
// tree and rendered with React.createElement, so nothing a model writes is ever treated as
// HTML. There is no raw-HTML node type, and links only keep http(s) and mailto addresses.
import { createElement as h, Fragment } from 'react';
import { highlight } from './highlight.js';

// ---------------------------------------------------------------- links

export function safeUrl(raw) {
  const url = String(raw || '').replace(/[\u0000-\u0020\u007f-\u009f\u200b-\u200f\u2028\u2029\ufeff]/g, '');
  if (/^https?:\/\/[^\s/]/i.test(url) || /^mailto:[^\s@]+@[^\s@]+$/i.test(url)) return url;
  return null;
}

// ---------------------------------------------------------------- inline

const INLINE = /(`+)([\s\S]*?)\1|\*\*([\s\S]+?)\*\*|~~([\s\S]+?)~~|\*([^\s*](?:[\s\S]*?[^\s*])?)\*|\b_([^\s_](?:[\s\S]*?[^\s_])?)_\b|\[([^\]\n]+)\]\(((?:[^()\s]|\([^()\s]*\))+)(?:\s+"[^"]*")?\)|(https?:\/\/[^\s<>()[\]]+[^\s<>()[\].,;:!?'"])/g;

export function parseInline(text, depth = 0) {
  const out = [];
  let last = 0;
  const pushText = (value) => value && out.push({ type: 'text', value });
  if (depth > 6) return [{ type: 'text', value: text }];
  for (const m of text.matchAll(INLINE)) {
    pushText(text.slice(last, m.index));
    last = m.index + m[0].length;
    if (m[1]) out.push({ type: 'code', value: m[2].trim() || m[2] });
    else if (m[3] !== undefined) out.push({ type: 'strong', children: parseInline(m[3], depth + 1) });
    else if (m[4] !== undefined) out.push({ type: 'del', children: parseInline(m[4], depth + 1) });
    else if (m[5] !== undefined) out.push({ type: 'em', children: parseInline(m[5], depth + 1) });
    else if (m[6] !== undefined) out.push({ type: 'em', children: parseInline(m[6], depth + 1) });
    else if (m[7] !== undefined) {
      const href = safeUrl(m[8]);
      if (href) out.push({ type: 'link', href, children: parseInline(m[7], depth + 1) });
      else pushText(m[7]); // unsafe address: keep the words, drop the link
    } else if (m[9]) {
      const href = safeUrl(m[9]);
      if (href) out.push({ type: 'link', href, children: [{ type: 'text', value: m[9] }] });
      else pushText(m[9]);
    }
  }
  pushText(text.slice(last));
  return out;
}

// ---------------------------------------------------------------- blocks

const FENCE = /^ {0,3}(```+|~~~+)\s*([\w+#.-]*)\s*$/;
const HEADING = /^ {0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const RULE = /^ {0,3}([-*_])(?:\s*\1){2,}\s*$/;
const ITEM = /^( *)([-*+]|\d{1,9}[.)])\s+(.*)$/;
const TABLE_SEP = /^\s*\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)*\|?\s*$/;

function cells(line) {
  return line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
}

export function parse(source, depth = 0) {
  const lines = String(source || '').replace(/\r\n?/g, '\n').split('\n');
  const blocks = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i += 1;
      continue;
    }
    const fence = FENCE.exec(line);
    if (fence) {
      const body = [];
      i += 1;
      while (i < lines.length && !new RegExp(`^ {0,3}${fence[1][0]}{${fence[1].length},}\\s*$`).test(lines[i])) body.push(lines[i++]);
      i += 1; // closing fence (or the end, while a reply is still streaming)
      blocks.push({ type: 'codeblock', lang: fence[2] || '', value: body.join('\n') });
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      blocks.push({ type: 'heading', level: heading[1].length, children: parseInline(heading[2]) });
      i += 1;
      continue;
    }
    if (RULE.test(line)) {
      blocks.push({ type: 'rule' });
      i += 1;
      continue;
    }
    if (/^ {0,3}>/.test(line) && depth < 4) {
      const body = [];
      while (i < lines.length && /^ {0,3}>/.test(lines[i])) body.push(lines[i++].replace(/^ {0,3}> ?/, ''));
      blocks.push({ type: 'quote', children: parse(body.join('\n'), depth + 1) });
      continue;
    }
    if (line.includes('|') && i + 1 < lines.length && TABLE_SEP.test(lines[i + 1]) && lines[i + 1].includes('-')) {
      const head = cells(line);
      const align = cells(lines[i + 1]).map((c) => (c.startsWith(':') && c.endsWith(':') ? 'center' : c.endsWith(':') ? 'right' : null));
      const rows = [];
      i += 2;
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) rows.push(cells(lines[i++]));
      blocks.push({
        type: 'table',
        align,
        head: head.map((c) => parseInline(c)),
        rows: rows.map((r) => head.map((_, k) => parseInline(r[k] || ''))),
      });
      continue;
    }
    const item = ITEM.exec(line);
    if (item && depth < 6) {
      const indent = item[1].length;
      const ordered = /\d/.test(item[2]);
      const items = [];
      while (i < lines.length) {
        const next = ITEM.exec(lines[i]);
        if (!next || next[1].length !== indent || /\d/.test(next[2]) !== ordered) break;
        const first = next[3];
        const rest = [];
        i += 1;
        // Lines indented past the marker belong to this item (nested lists, continuation text).
        while (i < lines.length && (/^\s*$/.test(lines[i]) ? /^ {2,}\S/.test(lines[i + 1] || '') && (lines[i + 1].match(/^ */)[0].length > indent) : lines[i].match(/^ */)[0].length > indent)) {
          rest.push(lines[i++].slice(Math.min(indent + 2, lines[i - 1].match(/^ */)[0].length)));
        }
        items.push({ children: [{ type: 'inline', children: parseInline(first) }, ...parse(rest.join('\n'), depth + 1).map((b) => (b.type === 'paragraph' ? { type: 'inline', children: b.children } : b))] });
      }
      blocks.push({ type: 'list', ordered, start: ordered ? parseInt(item[2], 10) : null, items });
      continue;
    }
    const para = [line.trim()];
    i += 1;
    while (i < lines.length && lines[i].trim() && !FENCE.test(lines[i]) && !HEADING.test(lines[i]) && !RULE.test(lines[i]) && !/^ {0,3}>/.test(lines[i]) && !ITEM.test(lines[i])) {
      para.push(lines[i++].trim());
    }
    blocks.push({ type: 'paragraph', children: parseInline(para.join('\n')) });
  }
  return blocks;
}

// ---------------------------------------------------------------- render

function inline(nodes) {
  return nodes.map((node, key) => {
    switch (node.type) {
      case 'code':
        return h('code', { key }, node.value);
      case 'strong':
        return h('strong', { key }, inline(node.children));
      case 'em':
        return h('em', { key }, inline(node.children));
      case 'del':
        return h('del', { key }, inline(node.children));
      case 'link':
        return h('a', { key, href: node.href, target: '_blank', rel: 'noopener noreferrer nofollow' }, inline(node.children));
      default:
        return h(Fragment, { key }, node.value);
    }
  });
}

function PlainCode({ lang, value }) {
  return h('pre', { 'data-lang': lang || undefined }, h('code', null, tokens(value, lang)));
}

export function tokens(value, lang) {
  return highlight(value, lang).map(([type, text], key) => (type === 'plain' ? h(Fragment, { key }, text) : h('span', { key, className: `tok-${type}` }, text)));
}

function block(node, key, options) {
  switch (node.type) {
    case 'heading':
      return h(`h${Math.min(node.level + 1, 6)}`, { key }, inline(node.children));
    case 'paragraph':
      return h('p', { key }, inline(node.children));
    case 'inline':
      return h('span', { key, className: 'li-text' }, inline(node.children));
    case 'rule':
      return h('hr', { key });
    case 'quote':
      return h('blockquote', { key }, node.children.map((child, k) => block(child, k, options)));
    case 'codeblock':
      return h(options.CodeBlock || PlainCode, { key, lang: node.lang.slice(0, 20), value: node.value });
    case 'list':
      return h(
        node.ordered ? 'ol' : 'ul',
        { key, start: node.ordered && node.start !== 1 ? node.start : undefined },
        node.items.map((item, k) => h('li', { key: k }, item.children.map((child, j) => block(child, j, options)))),
      );
    case 'table':
      return h(
        'div',
        { key, className: 'table-wrap', tabIndex: 0, role: 'region', 'aria-label': 'Table' },
        h(
          'table',
          null,
          h('thead', null, h('tr', null, node.head.map((cell, k) => h('th', { key: k, scope: 'col', className: node.align[k] ? `align-${node.align[k]}` : undefined }, inline(cell))))),
          h('tbody', null, node.rows.map((row, r) => h('tr', { key: r }, row.map((cell, k) => h('td', { key: k, className: node.align[k] ? `align-${node.align[k]}` : undefined }, inline(cell)))))),
        ),
      );
    default:
      return null;
  }
}

export function renderMarkdown(source, options = {}) {
  return parse(source).map((node, key) => block(node, key, options));
}
