import { Markmap } from 'markmap-view';
import { History, outline, textareaEdit, rename, remove, add, moveBranch } from './document.js';

const $ = selector => document.querySelector(selector);
const source = $('#source'), svg = $('#map'), bridge = window.chrome.webview;
const defaultHint = '双击节点改名，拖动节点调整层级';
const colors = ['#337766', '#57819b', '#a37048', '#78709a', '#618846'];
const mapOptions = { duration: 0, maxWidth: 280, paddingX: 6, spacingVertical: 12,
  spacingHorizontal: 58, fitRatio: .78, maxInitialScale: 1.3, color: n => colors[n.payload?.color ?? 0] };
const map = Markmap.create(svg, mapOptions);

let history = new History(''), saved = '', filename = '未命名.md', selected = -1;
let doc = outline(''), generation = 0, painted = -1, painting = false, shouldFit = true;
let busy = false, afterSave = null, dirtySent;
let dropLayout;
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
  // Markmap keys nodes by label HTML. Refresh its fold control when a branch becomes a leaf.
  if (n.children.length) label.dataset.branch = '';
  label.textContent = n.kind === 'root' ? (doc.nodes.size ? '文档' : '添加首个节点') : n.title || '空节点';
  return { content: label.outerHTML, payload: { color },
    children: n.children.map((child, i) => tree(child, n === doc.root || n.parent === doc.root ? i % colors.length : color)) };
}
function mapData() {
  const root = doc.root.children.length === 1 ? doc.root.children[0] : doc.root;
  const forest = doc.root.children.filter(n => n.depth === 1).length > 1;
  const data = tree(root);
  // Markmap lays out one tree. An empty layout root lets its children share the viewport.
  if (forest) data.content = '';
  return {data, forest};
}
async function paint() {
  if (painting) return;
  painting = true;
  try {
    while (painted !== generation) {
      const version = generation;
      const {data, forest} = mapData();
      if (forest !== svg.classList.contains('forest')) shouldFit = true;
      svg.classList.toggle('forest', forest);
      await map.setData(data);
      if (shouldFit && version === generation) { shouldFit = false; await map.fit(1.3); }
      if (dropLayout && version === generation) {
        // Markmap applies even zero-duration SVG transforms on the next frame.
        await new Promise(requestAnimationFrame);
        if (dropLayout && version === generation) animateDrop(dropLayout);
      }
      painted = version;
    }
  } catch (e) { hint(e.message, true); }
  finally { painting = false; clearDropLayout(); }
}
function clearDropLayout() {
  if (!dropLayout) return;
  dropLayout.source.classList.remove('drag-source');
  ghost.hidden = true;
  dropLayout = null;
}
function sync(fit = false, layout = null) {
  clearDropLayout();
  endDrag();
  for (const animation of svg.getAnimations({subtree:true})) animation.cancel();
  if (layout) {
    dropLayout = layout;
    layout.source.classList.add('drag-source');
    ghost.hidden = false;
  }
  doc = outline(history.text);
  if (!doc.nodes.has(selected)) selected = doc.root.children[0]?.start ?? -1;
  const normalized = history.text.replace(/\r\n?/g, '\n');
  if (source.value !== normalized) source.value = normalized;
  generation++;
  shouldFit ||= fit;
  refreshControls();
  requestAnimationFrame(paint);
}
function change(text, id = selected, layout = null) {
  if (history.apply(text)) { selected = id; sync(false, layout); }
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

async function exportPng() {
  busy = true;
  document.querySelector('main').inert = true;
  const drawing = document.createElementNS(svg.namespaceURI, 'svg');
  drawing.style.cssText = 'position:absolute;left:-10000px;pointer-events:none';
  document.body.append(drawing);
  const renderer = Markmap.create(drawing, mapOptions);
  try {
    const {data, forest} = mapData();
    drawing.classList.toggle('forest', forest);
    drawing.classList.add('export-map');
    await renderer.setData(data);
    // Zero-duration Markmap transitions still apply on the next animation frame.
    await new Promise(requestAnimationFrame);
    const bounds = renderer.g.node().getBBox();
    const width = Math.ceil(bounds.width + 32), height = Math.ceil(bounds.height + 32);
    const snapshot = drawing.cloneNode(true);
    const style = snapshot.querySelector('style');
    style.textContent += Array.from(document.querySelector('link[rel=stylesheet]').sheet.cssRules,
      rule => rule.cssText).join('\n');
    snapshot.style.cssText = drawing.style.cssText;
    snapshot.style.position = 'static';
    snapshot.style.width = width + 'px';
    snapshot.style.height = height + 'px';
    snapshot.style.fontFamily = getComputedStyle(svg).fontFamily;
    snapshot.setAttribute('width', width);
    snapshot.setAttribute('height', height);
    snapshot.setAttribute('viewBox', [bounds.x - 16, bounds.y - 16, width, height].join(' '));
    const image = new Image();
    image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(snapshot));
    await image.decode();
    const output = document.createElement('canvas');
    output.width = width;
    output.height = height;
    const context = output.getContext('2d');
    context.fillStyle = getComputedStyle(canvas).backgroundColor;
    context.fillRect(0, 0, width, height);
    context.drawImage(image, 0, 0);
    const url = output.toDataURL('image/png');
    if (!url.startsWith('data:image/png;base64,')) throw new Error('导图尺寸超出 PNG 导出范围。');
    send('exportPng', {png: url.slice(url.indexOf(',') + 1)});
  } catch (error) {
    busy = false;
    document.querySelector('main').inert = false;
    throw error;
  } finally {
    renderer.destroy();
    drawing.remove();
  }
}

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
      case 'exportPng': return await exportPng();
      case 'about': return $('#about').showModal();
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

const canvas = $('#canvas'), ghost = $('#drag-ghost'), marker = $('#drop-marker');
let drag;

function nodePositions() {
  const positions = new Map();
  for (const label of svg.querySelectorAll('.node-label')) {
    positions.set(Number(label.dataset.id), label.getBoundingClientRect());
  }
  return positions;
}

function animateDrop({ positions, previousIds }) {
  const timing = {duration: 240, easing: 'ease-out'};
  const scale = map.g.node().getScreenCTM().a;
  for (const label of svg.querySelectorAll('.node-label')) {
    const id = Number(label.dataset.id);
    const from = positions.get(previousIds.get(id) ?? id);
    if (!from) continue;
    const to = label.getBoundingClientRect();
    const dx = (from.left - to.left) / scale, dy = (from.top - to.top) / scale;
    if (Math.abs(dx) + Math.abs(dy) < .5) continue;
    label.closest('.markmap-node').animate([{translate: `${dx}px ${dy}px`}, {translate:'0 0'}], timing);
  }
  for (const link of svg.querySelectorAll('.markmap-link')) {
    link.animate([{opacity:0}, {opacity:1}], timing);
  }
  clearDropLayout();
}

svg.addEventListener('pointerdown', e => {
  const label = e.target.closest('.node-label');
  if (!label || e.button !== 0 || !e.isPrimary || painted !== generation) return;
  const id = Number(label.dataset.id);
  pick(id); svg.focus();
  if (id < 0) return;
  const rect = label.getBoundingClientRect();
  drag = { id, label, pointer:e.pointerId, x:e.clientX, y:e.clientY,
    offsetX:e.clientX - rect.left, offsetY:e.clientY - rect.top, active:false };
}, true);
svg.addEventListener('dblclick', e => {
  const label = e.target.closest('.node-label');
  if (!label) return;
  e.stopPropagation(); e.preventDefault();
  command(Number(label.dataset.id) === -1 ? 'child' : 'rename');
}, true);

// Hit-test underneath the preview, including touch input captured by the source.
function previewDrop(e) {
  const hit = document.elementFromPoint(e.clientX, e.clientY);
  const label = hit?.closest('.node-label');
  const rect = label?.getBoundingClientRect();
  const id = label ? Number(label.dataset.id) : -1;
  const ratio = rect ? (e.clientY - rect.top) / rect.height : .5;
  let mode = 'child';
  if (!hit || !svg.contains(hit)) mode = 'outside';
  else if (id >= 0 && ratio < .25) mode = 'before';
  else if (id >= 0 && ratio > .75) mode = 'after';

  // Parsing and validating the Markdown is only necessary when the destination changes.
  if (drag.target === hit && drag.mode === mode) return;
  drag.target = hit;
  drag.mode = mode;
  drag.result = null;
  marker.hidden = true;
  canvas.classList.remove('root-drop');
  if (mode === 'outside') { hint('移回画布以放置节点'); return; }
  try {
    const result = moveBranch(history.text, drag.id, id, mode);
    if (result.text === history.text) { hint('节点已在此位置'); return; }
    drag.result = result;
  } catch (error) { hint(error.message); return; }

  marker.hidden = false;
  marker.textContent = '';
  if (!rect) {
    const bounds = canvas.getBoundingClientRect();
    marker.className = 'root';
    marker.style.left = bounds.left + 16 + 'px';
    marker.style.top = bounds.bottom - 42 + 'px';
    marker.style.width = marker.style.height = '';
    marker.textContent = '文档顶层';
    canvas.classList.add('root-drop');
    hint('移动到文档顶层');
  } else {
    const child = mode === 'child';
    marker.className = child ? 'child' : 'sibling';
    marker.style.left = rect.left + 'px';
    marker.style.top = (mode === 'after' ? rect.bottom : rect.top) + 'px';
    marker.style.width = rect.width + 'px';
    marker.style.height = child ? rect.height + 'px' : '';
    hint({before:'放在目标节点之前', after:'放在目标节点之后', child:'移入目标节点'}[mode]);
  }
}

function endDrag() {
  if (!drag) return;
  const {label} = drag;
  drag = null;
  label.classList.remove('drag-source');
  canvas.classList.remove('dragging','root-drop');
  ghost.hidden = marker.hidden = true;
  hint();
}
window.addEventListener('pointermove', e => {
  if (drag?.pointer !== e.pointerId) return;
  if (!drag.active) {
    if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5) return;
    drag.active = true;
    drag.label.classList.add('drag-source');
    canvas.classList.add('dragging');
    ghost.textContent = drag.label.textContent;
    const style = getComputedStyle(drag.label);
    ghost.style.font = style.font;
    ghost.style.width = style.width;
    ghost.style.scale = String(map.g.node().getScreenCTM().a);
    ghost.hidden = false;
  }
  ghost.style.translate = `${e.clientX - drag.offsetX}px ${e.clientY - drag.offsetY}px`;
  previewDrop(e);
});
window.addEventListener('pointerup', e => {
  if (drag?.pointer !== e.pointerId) return;
  if (drag.active) previewDrop(e);
  const result = drag.result;
  let layout;
  if (result && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const positions = nodePositions();
    ghost.style.translate = `${e.clientX - drag.offsetX}px ${e.clientY - drag.offsetY}px`;
    positions.set(drag.id, ghost.getBoundingClientRect());
    layout = {positions, previousIds:result.previousIds, source:drag.label};
  }
  if (result) change(result.text, result.id, layout);
  else endDrag();
});
for (const event of ['pointercancel','lostpointercapture'])
  svg.addEventListener(event, e => { if (drag?.pointer === e.pointerId) endDrag(); });
window.addEventListener('pointerout', e => {
  if (!e.relatedTarget && drag?.pointer === e.pointerId) endDrag();
});
window.addEventListener('blur', endDrag);
document.addEventListener('keydown', e => { if (e.key === 'Escape') endDrag(); });

bridge.addEventListener('message', ({data}) => {
  if (data.type === 'version') {
    $('#version').textContent = data.text;
    $('[data-cmd="about"]').disabled = false;
    return;
  }
  if (data.type === 'requestClose') { command('close'); return; }
  busy = false; document.querySelector('main').inert = false;
  if (data.type === 'new' || data.type === 'opened') {
    history = new History(data.text ?? '# 中心主题\n');
    saved = history.text;
    filename = data.name || '未命名.md';
    selected = -1; dirtySent = undefined; hint(); sync(true);
  } else if (data.type === 'exported') {
    hint('已导出 ' + data.name);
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
