// Unit test for the markdown renderer: hostile input must come out as inert text.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { renderMarkdown, safeUrl, parse } from '../src/markdown.js';

const html = (source) => renderToStaticMarkup(createElement('div', null, renderMarkdown(source)));
// Any real tag other than the ones the renderer itself produces means something got through.
const ALLOWED = new Set(['div', 'p', 'h2', 'h3', 'h4', 'h5', 'h6', 'strong', 'em', 'del', 'code', 'pre', 'span', 'a', 'ul', 'ol', 'li', 'blockquote', 'hr', 'table', 'thead', 'tbody', 'tr', 'th', 'td']);
const tags = (markup) => [...markup.matchAll(/<([a-zA-Z][\w-]*)/g)].map((m) => m[1].toLowerCase());
const attrs = (markup) => [...markup.matchAll(/<[a-zA-Z][^>]*?\s([\w-]+)=/g)].map((m) => m[1].toLowerCase());

const ATTACKS = [
  '<script>alert(1)</script>',
  '<img src=x onerror=alert(1)>',
  '<svg/onload=alert(1)>',
  '<iframe src="javascript:alert(1)"></iframe>',
  '<a href="javascript:alert(1)">x</a>',
  '[click](javascript:alert(1))',
  '[click](JaVaScRiPt:alert(1))',
  '[click](java\tscript:alert(1))',
  '[click](&#106;avascript:alert(1))',
  '[click](data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==)',
  '[click](vbscript:msgbox(1))',
  '[click](//evil.example/x)',
  '[click](https://ok.example/" onmouseover="alert(1))',
  '[<img src=x onerror=alert(1)>](https://ok.example)',
  '![x](javascript:alert(1))',
  '**<script>alert(1)</script>**',
  '`<script>alert(1)</script>`',
  '```html\n<script>alert(1)</script>\n```',
  '```"><script>alert(1)</script>\ncode\n```',
  '| a | b |\n|---|---|\n| <img src=x onerror=alert(1)> | [x](javascript:alert(1)) |',
  '> <style>*{display:none}</style>',
  '- <details open ontoggle=alert(1)>',
  '# <h1 onclick=alert(1)>title</h1>',
  'https://ok.example/<script>alert(1)</script>',
  '<!-- comment --><math><mtext></mtext></math>',
  '<form action="https://evil.example"><input name=password></form>',
];

test('hostile markdown renders as inert text', () => {
  for (const attack of ATTACKS) {
    const out = html(attack);
    for (const tag of tags(out)) assert.ok(ALLOWED.has(tag), `unexpected <${tag}> for ${attack}\n${out}`);
    for (const attr of attrs(out)) assert.ok(['href', 'target', 'rel', 'class', 'role', 'tabindex', 'aria-label', 'scope', 'data-lang', 'start'].includes(attr), `unexpected attribute ${attr} for ${attack}\n${out}`);
    for (const [, href] of out.matchAll(/href="([^"]*)"/g)) assert.match(href, /^(https?:\/\/|mailto:)/, `unsafe href ${href} for ${attack}`);
  }
});

test('links are restricted and hardened', () => {
  assert.equal(safeUrl('https://example.com/a?b=1'), 'https://example.com/a?b=1');
  assert.equal(safeUrl('mailto:someone@example.com'), 'mailto:someone@example.com');
  for (const bad of ['javascript:alert(1)', ' javascript:alert(1)', 'java\nscript:alert(1)', 'data:text/html,x', 'file:///etc/passwd', '//example.com', '/relative', 'blob:https://x', 'https://', '']) {
    assert.equal(safeUrl(bad), null, bad);
  }
  const out = html('[docs](https://example.com/docs) and https://example.com/auto.');
  assert.equal((out.match(/rel="noopener noreferrer nofollow"/g) || []).length, 2);
  assert.equal((out.match(/target="_blank"/g) || []).length, 2);
  assert.ok(out.includes('href="https://example.com/auto"'), 'trailing full stop is not part of the link');
  assert.equal(html('[click](javascript:alert(1))'), '<div><p>click</p></div>');
});

test('the formatting the demo assistant uses renders', () => {
  const out = html('## Title\n\nSome **bold**, *italic*, ~~gone~~ and `code`.\n\n- one\n  - nested\n- two\n\n1. first\n2. second\n\n> quoted\n\n| a | b |\n|---|:-:|\n| 1 | 2 |\n\n```js\nconst x = "y"; // note\n```\n\n---\n');
  for (const piece of ['<h3>Title</h3>', '<strong>bold</strong>', '<em>italic</em>', '<del>gone</del>', '<code>code</code>', '<ul><li><span class="li-text">one</span><ul><li>', '<ol><li>', '<blockquote><p>quoted</p></blockquote>', '<th scope="col">a</th>', '<td class="align-center">2</td>', '<span class="tok-keyword">const</span>', '<span class="tok-comment">// note</span>', '<hr/>']) {
    assert.ok(out.includes(piece), `missing ${piece}\n${out}`);
  }
});

test('a reply that is still streaming renders without errors', () => {
  const full = 'Intro **bold\n\n```python\ndef f():\n    return 1\n```\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n[link](https://example.com)';
  for (let n = 0; n <= full.length; n += 1) html(full.slice(0, n));
  assert.equal(parse('```py\nx = 1')[0].type, 'codeblock', 'an unclosed fence is already a code block');
});
