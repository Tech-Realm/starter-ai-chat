// A small tokenizer for code blocks: comments, strings, numbers, keywords and call names.
// It returns [type, text] pairs; the renderer wraps them in spans, so code is never parsed as HTML.
const WORDS = (list) => new Set(list.split(' '));

const JS = WORDS('async await break case catch class const continue default delete do else export extends false finally for from function if import in instanceof let new null of return static super switch this throw true try typeof undefined var void while yield');
const PY = WORDS('and as assert async await break class continue def del elif else except False finally for from global if import in is lambda None nonlocal not or pass raise return True try while with yield');
const SQL = WORDS('select from where join left right inner outer on as and or not null insert into values update set delete create table index drop alter group by order limit having distinct union max min count sum avg desc asc primary key references default');
const SH = WORDS('if then else elif fi for in do done while case esac function return export local echo cd exit set');
const GO = WORDS('break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var nil true false');

const LANGS = {
  js: { words: JS, line: '//', block: true },
  json: { words: WORDS('true false null'), line: null, block: false },
  py: { words: PY, line: '#', block: false },
  sql: { words: SQL, line: '--', block: true, nocase: true },
  sh: { words: SH, line: '#', block: false },
  go: { words: GO, line: '//', block: true },
  css: { words: new Set(), line: null, block: true },
};
const ALIAS = { javascript: 'js', jsx: 'js', ts: 'js', tsx: 'js', typescript: 'js', mjs: 'js', python: 'py', bash: 'sh', shell: 'sh', zsh: 'sh', yaml: 'sh', yml: 'sh', toml: 'sh', c: 'go', cpp: 'go', java: 'go', rust: 'go', rs: 'go', scss: 'css' };

export function languageOf(name = '') {
  const key = name.trim().toLowerCase();
  return LANGS[key] ? key : ALIAS[key] || null;
}

export function highlight(code, name) {
  const key = languageOf(name);
  if (!key || code.length > 20000) return [['plain', code]];
  const lang = LANGS[key];
  const parts = [];
  if (lang.block) parts.push('(?<comment>/\\*[\\s\\S]*?(?:\\*/|$))');
  if (lang.line) parts.push(`(?<line>${lang.line.replace(/[/#-]/g, '\\$&')}[^\\n]*)`);
  parts.push('(?<string>"(?:\\\\.|[^"\\\\\\n])*"?|\'(?:\\\\.|[^\'\\\\\\n])*\'?|`(?:\\\\.|[^`\\\\])*`?)');
  parts.push('(?<number>\\b\\d[\\d_.]*(?:e[+-]?\\d+)?\\b)');
  parts.push('(?<word>[A-Za-z_$][\\w$]*)');
  const pattern = new RegExp(parts.join('|'), 'g');
  const out = [];
  let last = 0;
  let match;
  const push = (type, text) => {
    if (!text) return;
    const prev = out[out.length - 1];
    if (prev && prev[0] === type) prev[1] += text;
    else out.push([type, text]);
  };
  while ((match = pattern.exec(code))) {
    push('plain', code.slice(last, match.index));
    const g = match.groups;
    const text = match[0];
    if (g.comment || g.line) push('comment', text);
    else if (g.string) push('string', text);
    else if (g.number) push('number', text);
    else if (lang.words.has(lang.nocase ? text.toLowerCase() : text)) push('keyword', text);
    else if (code[pattern.lastIndex] === '(') push('call', text);
    else push('plain', text);
    last = pattern.lastIndex;
    if (text === '') pattern.lastIndex += 1;
  }
  push('plain', code.slice(last));
  return out;
}
