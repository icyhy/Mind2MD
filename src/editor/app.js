import { Markmap } from 'markmap-view';
import { History, outline, textareaEdit, rename, remove, add, move } from './document.js';

const $ = selector => document.querySelector(selector);
const source = $('#source'), svg = $('#map'), bridge = window.chrome.webview;
const defaultHint = '双击节点改名，拖动节点调整层级';
const colors = ['#337766', '#57819b', '#a37048', '#78709a', '#618846'];
const map = Markmap.create(svg, { duration: 0, maxWidth: 280, paddingX: 6, spacingVertical: 12,
  spacingHorizontal: 58, fitRatio: .78, maxInitialScale: 1.3, color: n => colors[n.payload?.color ?? 0] });

let history = new History(''), saved = '', filename = '未命名.md', selected = -1;
let doc = outline(''), generation = 0, painted = -1, painting = false, shouldFit = true;
let busy = false, afterSave = null, dirtySent;
const send = (action, extra = {}) => bridge.postMessage({ action, ...extra });
const dirty = () => history.text !== saved;

function hint(message = defaultHint, error = false) {
  $('#hint').textContent = message;
  $('#hint').classList.toggle('error', error);
}
function refreshControls() {
  const editable = doc.nodes.has(selected);
  for (const cmd of ['rename','delete','sibling']) $('[data-cmd="'+cmd+'"]').disabled = !editable;
  $('[data-cmd="undo"]').disabled = !history.past.length;
  $('[data-cmd="redo"]').disabled = !history.future.length;
  $('#count').textContent = doc.nodes.size + ' 个节点';
  $('#filename').textContent = filename;
  $('#state').textContent = dirty() ? '有未保存的更改' : filename === '未命名.md' ? '就绪' : '已保存';
  if (dirtySent !== dirty()) { dirtySent = dirty(); send('title', {dirty: dirtySent}); }
}
function tree(n, color = 0) {
  const label = document.createElement('span');
  label.className = 'node-label' + (n.start === selected ? ' selected' : '');
  label.dataset.id = n.start;
  label.textContent = n.kind === 'root' ? (doc.nodes.size ? '文档' : '添加首个节点') : n.title || '空节点';
  return { content: label.outerHTML, payload: { color },
    children: n.children.map((child, i) => tree(child, n === doc.root || n.parent === doc.root ? i % colors.length : color)) };
}
async function paint() {
  if (painting) return;
  painting = true;
  try {
    while (painted !== generation) {
      const version = generation;
      const root = doc.root.children.length === 1 ? doc.root.children[0] : doc.root;
      await map.setData(tree(root));
      if (shouldFit && version === generation) { shouldFit = false; await map.fit(1.3); }
      painted = version;
    }
  } catch (e) { hint(e.message, true); }
  finally { painting = false; }
}
function sync(fit = false) {
  doc = outline(history.text);
  if (!doc.nodes.has(selected)) selected = doc.root.children[0]?.start ?? -1;
  const normalized = history.text.replace(/\r\n?/g, '\n');
  if (source.value !== normalized) source.value = normalized;
  generation++;
  shouldFit ||= fit;
  refreshControls();
  requestAnimationFrame(paint);
}
function change(text, id = selected) {
  if (history.apply(text)) { selected = id; sync(); }
}
function pick(id) {
  selected = id;
  for (const label of svg.querySelectorAll('.node-label'))
    label.classList.toggle('selected', Number(label.dataset.id) === id);
  refreshControls();
}
function ask(dialog) {
  dialog.returnValue = 'cancel';
  dialog.showModal();
  return new Promise(resolve => dialog.addEventListener('close', () => resolve(dialog.returnValue), {once:true}));
}
async function editName(action) {
  const n = doc.nodes.get(selected);
  const field = $('#name');
  field.value = action === 'rename' ? n.title : '新节点';
  const answer = ask($('#edit'));
  field.focus(); field.select();
  if (await answer !== 'ok' || !field.value.trim()) return;
  if (action === 'rename') change(rename(history.text, selected, field.value));
  else {
    const result = add(history.text, selected, action === 'sibling' ? 'after' : 'child', field.value);
    change(result.text, result.id);
  }
  svg.focus();
}
$('#name').addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.isComposing && $('#name').value.trim()) {
    e.preventDefault(); $('#edit').close('ok');
  }
});

function fileRequest(action) {
  busy = true; document.querySelector('main').inert = true;
  send(action, action.startsWith('save') ? {text: history.text} : {});
}
async function fileCommand(action) {
  if (['new','open','close'].includes(action) && dirty()) {
    $('#unsaved').textContent = filename + ' 有未保存的更改。';
    const reply = await ask($('#confirm'));
    if (reply === 'cancel') return;
    if (reply === 'save') { afterSave = action; fileRequest('save'); return; }
  }
  fileRequest(action);
}
async function command(action) {
  if (!action || busy || document.querySelector('dialog[open]')) return;
  hint();
  try {
    switch (action) {
      case 'new': case 'open': case 'save': case 'saveAs': case 'close': return await fileCommand(action);
      case 'child': return await editName(action);
      case 'sibling': case 'rename': if (doc.nodes.has(selected)) await editName(action); break;
      case 'delete': change(remove(history.text, selected), doc.nodes.get(selected)?.parent.start ?? -1); break;
      case 'undo': history.undo(); sync(); break;
      case 'redo': history.redo(); sync(); break;
      case 'fit': await map.fit(1.3); break;
      case 'minus': await map.rescale(.8); break;
      case 'plus': await map.rescale(1.25); break;
    }
  } catch (e) { hint(e.message, true); }
}
document.addEventListener('click', e => command(e.target.closest('[data-cmd]')?.dataset.cmd));
source.addEventListener('input', () => change(textareaEdit(history.text, source.value)));
source.addEventListener('beforeinput', e => {
  if (['historyUndo','historyRedo'].includes(e.inputType)) { e.preventDefault(); command(e.inputType === 'historyUndo' ? 'undo' : 'redo'); }
});
document.addEventListener('keydown', e => {
  if (e.isComposing || document.querySelector('dialog[open]')) return;
  let action;
  if (e.ctrlKey || e.metaKey) {
    const key = e.key.toLowerCase();
    action = { n:'new', o:'open', s:e.shiftKey ? 'saveAs' : 'save', z:e.shiftKey ? 'redo' : 'undo', y:'redo' }[key];
  } else if (document.activeElement === svg) {
    action = {F2:'rename', Delete:'delete', Insert:'child', Enter:'sibling'}[e.key];
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const ids = [...svg.querySelectorAll('.node-label')].map(l => Number(l.dataset.id));
      pick(ids[Math.max(0, Math.min(ids.length-1, ids.indexOf(selected) + (e.key === 'ArrowUp' ? -1 : 1)))]);
      e.preventDefault();
    }
  }
  if (action) { e.preventDefault(); command(action); }
});

function labelAt(e) { return document.elementFromPoint(e.clientX, e.clientY)?.closest('.node-label'); }
let drag, drop;
svg.addEventListener('pointerdown', e => {
  const label = e.target.closest('.node-label');
  if (!label || e.button !== 0 || painted !== generation) return;
  const id = Number(label.dataset.id);
  pick(id); svg.focus();
  drag = { id, x:e.clientX, y:e.clientY, active:false };
}, true);
svg.addEventListener('dblclick', e => {
  const label = e.target.closest('.node-label');
  if (!label) return;
  e.stopPropagation(); e.preventDefault();
  command(Number(label.dataset.id) === -1 ? 'child' : 'rename');
}, true);
function clearDrop() {
  drop?.element?.classList.remove('over-before','over-after','over-child');
  drop = null;
}
window.addEventListener('pointermove', e => {
  if (!drag || drag.id < 0) return;
  if (!drag.active && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5) return;
  drag.active = true;
  clearDrop();
  const element = labelAt(e);
  if (!element) {
    if (e.target === svg) { drop = { id:-1, mode:'child' }; hint('移动到文档顶层'); }
    return;
  }
  const id = Number(element.dataset.id);
  if (id === drag.id) return;
  const rect = element.getBoundingClientRect(), ratio = (e.clientY - rect.top) / rect.height;
  const mode = id === -1 ? 'child' : ratio < .25 ? 'before' : ratio > .75 ? 'after' : 'child';
  drop = {id, mode, element};
  element.classList.add('over-' + mode);
  hint({before:'放在目标节点之前', after:'放在目标节点之后', child:'移入目标节点'}[mode]);
});
window.addEventListener('pointerup', () => {
  const from = drag, to = drop;
  drag = null; clearDrop();
  if (!from?.active) return;
  hint();
  if (to) try { change(move(history.text, from.id, to.id, to.mode), -1); } catch(e) { hint(e.message, true); }
});
window.addEventListener('pointercancel', () => { drag = null; clearDrop(); hint(); });

bridge.addEventListener('message', ({data}) => {
  if (data.type === 'requestClose') { command('close'); return; }
  busy = false; document.querySelector('main').inert = false;
  if (data.type === 'new' || data.type === 'opened') {
    history = new History(data.text ?? '# 中心主题\n');
    saved = history.text;
    filename = data.name || '未命名.md';
    selected = -1; dirtySent = undefined; hint(); sync(true);
  } else if (data.type === 'saved') {
    saved = history.text; filename = data.name; dirtySent = undefined;
    refreshControls();
    if (afterSave) { const next = afterSave; afterSave = null; fileRequest(next); }
  } else {
    afterSave = null;
    if (data.type === 'error') hint(data.message, true);
  }
});
sync();
send('ready');
