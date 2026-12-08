import MarkdownIt from 'markdown-it';

const markdown = new MarkdownIt({ html: true });
const headingMarker = /^([ \t]{0,3})(#{1,6})(?:([ \t]+)|$)/;
const compactRootMarker = /^( {0,3})(#)(?=[^#\s])/;
const listMarker = /^([ \t]*)([-*+]|\d{1,9}[.)])([ \t]+|$)/;
const linePattern = /([^\r\n]*)(\r\n|\r|\n|$)/g;
const whitespace = text => text.match(/^[ \t]*/)[0];
const width = text => [...text].reduce((col, c) => col + (c === '\t' ? 4 - col % 4 : 1), 0);

function readLines(text) {
  return Array.from(text.matchAll(linePattern), m => ({ body: m[1], eol: m[2] })).slice(0, -1);
}

export function outline(text) {
  const lines = readLines(text);
  const root = { kind: 'root', start: -1, end: lines.length, children: [], depth: 0 };
  const nodes = new Map();
  const headings = [root], items = [];
  let quoted = 0;
  // Hide front matter from the block parser while retaining its original line numbers.
  let frontEnd = -1;
  if (lines[0]?.body === '---') frontEnd = lines.findIndex((l, i) => i > 0 && /^(---|\.\.\.)\s*$/.test(l.body));
  // Expand compact H1 markers only in the parser input. Edits use the original lines.
  const input = lines.map((l, i) => i <= frontEnd ? '' : l.body.replace(compactRootMarker, '$& ')).join('\n') + '\n';
  for (const token of markdown.parse(input, {})) {
    if (token.type === 'blockquote_open') quoted++;
    if (token.type === 'blockquote_close') quoted--;
    if (quoted || token.type.startsWith('blockquote_')) continue;
    if (token.type === 'list_item_close') { items.pop(); continue; }
    const isItem = token.type === 'list_item_open';
    if (!isItem && (token.type !== 'heading_open' || items.length)) continue;
    const [start, stop] = token.map;
    const first = lines[start].body;
    const marker = isItem ? first.match(listMarker) : first.match(headingMarker) || first.match(compactRootMarker);
    // Compact "- - item" shares one line between two items. Keep its outer source span.
    if (isItem && (!marker || nodes.has(start))) { items.push(items.at(-1) || headings.at(-1)); continue; }
    const setext = !isItem && !marker;
    const depth = isItem ? 0 : Number(token.tag.slice(1));
    if (!isItem) {
      while (headings.at(-1).depth >= depth) headings.pop().end = start;
    }
    const parent = items.at(-1) || headings.at(-1);
    const from = marker?.[0].length ?? whitespace(first).length;
    const after = first.slice(from);
    const task = isItem ? after.match(/^\[[ xX]\]\s+/)?.[0] || '' : '';
    const title = (isItem || setext ? after : after.replace(/(?:^|[ \t]+)#+[ \t]*$/, '')).slice(task.length).trimEnd();
    const node = { kind: isItem ? 'item' : 'heading', depth, start, end: isItem ? stop : lines.length,
      title, from: from + task.length, marker, setext, underline: setext ? stop - 1 : null,
      indent: width(whitespace(first)), contentIndent: isItem ? width(marker[0]) : 0, parent, children: [] };
    if (setext && stop > start + 2) node.title = lines.slice(start, stop - 1).map(l => l.body.trim()).join(' ');
    node.sourceLine = lines[start];
    nodes.set(start, node);
    parent.children.push(node);
    (isItem ? items : headings).push(node);
  }
  return { lines, root, nodes, eol: lines.find(l => l.eol)?.eol || '\n' };
}

function serialize(lines, eol) {
  return lines.map((l, i) => l.body + (l.eol || (i < lines.length - 1 ? eol : ''))).join('');
}

function replaceIndent(body, delta) {
  if (!body || !delta) return body;
  if (delta > 0) return ' '.repeat(delta) + body;
  const prefix = whitespace(body);
  if (!prefix.includes('\t')) return body.slice(Math.min(prefix.length, -delta));
  return ' '.repeat(Math.max(0, width(prefix) + delta)) + body.slice(prefix.length);
}

export function rename(text, id, title) {
  if (!title.trim() || /[\r\n]/.test(title)) throw Error('请输入单行节点名称。');
  const { lines, nodes, eol } = outline(text);
  const n = nodes.get(id);
  if (!n) throw Error('请先选择节点。');
  if (n.title === title) return text;
  const line = lines[n.start];
  if (n.setext && n.underline > n.start + 1) {
    line.body = line.body.slice(0, n.from) + title;
    lines.splice(n.start + 1, n.underline - n.start - 1);
  } else {
    let prefix = line.body.slice(0, n.from);
    if (n.marker && !n.marker[3] && !prefix.endsWith(' ') && (!n.title || title.startsWith('#'))) prefix += ' ';
    const suffix = line.body.slice(n.from + n.title.length);
    const separator = n.kind === 'heading' && !n.title && suffix.startsWith('#') ? ' ' : '';
    line.body = prefix + title + separator + suffix;
  }
  return serialize(lines, eol);
}

export function remove(text, id) {
  const { lines, nodes, eol } = outline(text);
  const n = nodes.get(id);
  if (!n) return text;
  lines.splice(n.start, n.end - n.start);
  return serialize(lines, eol);
}

function destination(doc, target, mode, kind) {
  const parent = mode === 'child' ? target : target.parent;
  let at = mode === 'before' ? target.start : target.end;
  if (mode === 'child' && kind === 'item' && parent.kind !== 'item') {
    // Lists belong before the first subheading of their section.
    at = parent.children.find(n => n.kind === 'heading')?.start ?? at;
  }
  const peer = mode === 'child' ? parent.children.findLast(n => n.kind === kind) : target;
  const indent = parent.kind === 'item' ? (peer?.indent ?? parent.contentIndent) : (peer?.kind === 'item' ? peer.indent : 0);
  const depth = peer?.kind === 'heading' ? peer.depth : parent.depth + 1;
  return { parent, at, depth, indent, peer };
}

export function add(text, id, mode, title = '新节点') {
  const doc = outline(text), target = doc.nodes.get(id) || doc.root;
  if (target === doc.root) mode = 'child';
  let kind = target.kind === 'item' || (mode === 'child' && target.depth === 6) ? 'item' : 'heading';
  if (mode === 'child' && target.children.length) kind = target.children.at(-1).kind;
  const dest = destination(doc, target, mode, kind);
  const mark = kind === 'heading' ? '#'.repeat(dest.depth) : ' '.repeat(dest.indent) + (dest.peer?.marker?.[2] || (target.kind === 'item' ? target.marker[2] : '-'));
  const insert = [{ body: mark + ' ' + title, eol: doc.eol }];
  // An ordered list starting above 1 cannot interrupt a paragraph.
  if (kind === 'item' && dest.at > 0 && doc.lines[dest.at - 1].body.trim() && !dest.peer && target.kind !== 'item') insert.unshift({body:'', eol:doc.eol});
  doc.lines.splice(dest.at, 0, ...insert);
  return { text: serialize(doc.lines, doc.eol), id: dest.at + insert.length - 1 };
}

function rewriteBranch(doc, node, kind, indent, depth) {
  const first = doc.lines[node.start], original = first.body;
  let bodyDelta = kind === 'item' ? indent - node.indent : -node.indent;
  let childIndent = indent;
  if (kind === 'item') {
    if (node.kind === 'item') {
      first.body = replaceIndent(original, bodyDelta);
      childIndent += node.contentIndent - node.indent;
    } else {
      first.body = ' '.repeat(indent) + '- ' + node.title;
      childIndent += 2;
      bodyDelta = childIndent;
    }
  } else if (node.kind === 'item') {
    first.body = '#'.repeat(depth) + ' ' + original.slice(node.marker[0].length);
    bodyDelta = -node.contentIndent;
  } else if (depth !== node.depth) {
    if (node.setext && depth <= 2) {
      doc.lines[node.underline].body = doc.lines[node.underline].body.replace(/[=-]/g, depth === 1 ? '=' : '-');
    } else if (node.setext) first.body = '#'.repeat(depth) + ' ' + node.title;
    else first.body = node.marker[1] + '#'.repeat(depth) + (node.marker[3] || (node.title ? ' ' : '')) + original.slice(node.from);
  }
  const skipUnderline = node.setext && (kind === 'item' || depth > 2);
  let cursor = node.start + 1;
  function bodyUntil(end) {
    for (; cursor < end; cursor++) {
      if (skipUnderline && cursor <= node.underline) doc.lines[cursor].omit = true;
      else doc.lines[cursor].body = replaceIndent(doc.lines[cursor].body, bodyDelta);
    }
  }
  for (const child of node.children) {
    bodyUntil(child.start);
    const childDepth = depth + Math.max(1, child.depth - node.depth);
    const childKind = kind === 'item' || childDepth > 6 ? 'item' : child.kind;
    const nextIndent = kind === 'item' ? childIndent + Math.max(0, child.indent - node.contentIndent) : child.indent + bodyDelta;
    rewriteBranch(doc, child, childKind, Math.max(0, nextIndent), childDepth);
    cursor = child.end;
  }
  bodyUntil(node.end);
}

export function move(text, id, targetId, mode = 'child') {
  return moveBranch(text, id, targetId, mode).text;
}

export function moveBranch(text, id, targetId, mode = 'child') {
  const doc = outline(text), node = doc.nodes.get(id), target = doc.nodes.get(targetId) || (targetId === -1 ? doc.root : null);
  if (!node || !target || (target === doc.root && mode !== 'child')) return { text };
  for (let p = target; p; p = p.parent) if (p === node) throw Error('不能将节点移动到自身或其子节点。');
  const kind = mode === 'child' ? (target.kind === 'item' || target.depth === 6 ? 'item' : node.kind) : target.kind;
  const dest = destination(doc, target, mode, kind);
  if (dest.parent === node.parent && (dest.at === node.start || dest.at === node.end)) return { text };
  rewriteBranch(doc, node, kind, dest.indent, dest.depth);
  const branch = doc.lines.splice(node.start, node.end - node.start).filter(l => !l.omit);
  const at = dest.at > node.start ? dest.at - (node.end - node.start) : dest.at;
  doc.lines.splice(at, 0, ...branch);
  // A moved last line needs a separator in the middle. Keep the document's EOF convention.
  if (doc.lines.length && !/[\r\n]$/.test(text)) doc.lines.at(-1).eol = '';
  const result = serialize(doc.lines, doc.eol);
  // Verify source identities after reparsing (duplicate labels are valid).
  const rebuilt = outline(result);
  const byLine = new Map(doc.lines.map((line, i) => [line, i]));
  const previousIds = new Map();
  for (const n of doc.nodes.values()) {
    const newNode = rebuilt.nodes.get(byLine.get(n.sourceLine));
    const expected = n === node ? dest.parent : n.parent;
    const expectedId = expected === doc.root ? -1 : byLine.get(expected.sourceLine);
    if (!newNode || newNode.parent.start !== expectedId) {
      throw Error('此位置会改变其他节点的归属。请调整目标位置或在源码区编辑。');
    }
    previousIds.set(newNode.start, n.start);
  }
  return { text: result, id: at, previousIds };
}

// Textareas expose LF offsets. Translate only the edited range back to the original line endings.
export function textareaEdit(raw, next) {
  const old = raw.replace(/\r\n?/g, '\n');
  if (old === next) return raw;
  let left = 0, right = 0;
  while (left < old.length && left < next.length && old[left] === next[left]) left++;
  while (right < old.length - left && right < next.length - left && old[old.length - 1 - right] === next[next.length - 1 - right]) right++;
  const start = rawOffset(raw, left), end = rawOffset(raw, old.length - right);
  const eol = raw.match(/\r\n|\r|\n/)?.[0] || '\n';
  return raw.slice(0, start) + next.slice(left, next.length - right).replace(/\n/g, eol) + raw.slice(end);
}

function rawOffset(raw, normalized) {
  let index = 0;
  while (normalized-- > 0) {
    if (raw[index] === '\r' && raw[index + 1] === '\n') index++;
    index++;
  }
  return index;
}

export class History {
  constructor(text) { this.text = text; this.past = []; this.future = []; }
  apply(text) {
    if (text === this.text) return false;
    this.past.push(this.text);
    this.future.length = 0;
    this.text = text;
    return true;
  }
  undo() {
    if (this.past.length) { this.future.push(this.text); this.text = this.past.pop(); }
  }
  redo() {
    if (this.future.length) { this.past.push(this.text); this.text = this.future.pop(); }
  }
}
