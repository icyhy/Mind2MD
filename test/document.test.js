import test from 'node:test';
import assert from 'node:assert/strict';
import { History, outline, rename, add, remove, move, textareaEdit } from '../src/editor/document.js';

const original = ['# 笔记','## 重名','第一段 [链接](路径)','## 重名','| 项目 | 值 |','| --- | --- |','| A | 1 |','- 清单','  - 子项','## 归档','保留  ',''].join('\r\n');
test('rename the second duplicate, reparent its whole branch, undo twice and redo', () => {
  const history = new History(original);
  history.apply(rename(history.text,3,'已整理'));
  assert.equal(history.text,original.replace('## 重名\r\n|','## 已整理\r\n|'));
  history.apply(move(history.text,3,9));
  assert.equal(history.text, ['# 笔记','## 重名','第一段 [链接](路径)','## 归档','保留  ','### 已整理','| 项目 | 值 |','| --- | --- |','| A | 1 |','- 清单','  - 子项',''].join('\r\n'));
  const moved = history.text;
  history.undo(); history.undo();
  assert.equal(history.text,original);
  history.redo(); history.redo(); assert.equal(history.text,moved);
});

test('code, HTML, quoted material and front matter stay opaque', () => {
  const text = '---\n- YAML\n---\n# Main\n> # Quoted\n\n~~~md\n# Code\n- Code\n~~~\n\n<div>\n# HTML\n</div>\n\n    # code\n- real';
  assert.deepEqual([...outline(text).nodes.values()].map(n=>n.title), ['Main','real']);
});
test('marker, checkbox, ATX suffix, mixed EOL and EOF survive rename', () => {
  const text = '#  one ###  \r\n\n+ [x] two  \r  * three';
  assert.equal(rename(text,0,'A'),text.replace('one','A'));
  assert.equal(rename(text,2,'B'),text.replace('two','B'));
  assert.equal(textareaEdit(text, text.replace(/\r\n?/g,'\n').replace('three','C')),text.replace('three','C'));
});
test('setext rename and demote, including multiline title', () => {
  const text = '# A\n## B\nFirst\nsecond\n======\nbody';
  assert.equal(rename(text,2,'New'),'# A\n## B\nNew\n======\nbody');
  assert.equal(move(text,2,1),'# A\n## B\n### First second\nbody');
});
test('reorder list branches and change list parent while retaining continuation blocks', () => {
  const text = '# A\n- a\n  paragraph\n  - child\n- b\n';
  assert.equal(move(text,1,4,'after'),'# A\n- b\n- a\n  paragraph\n  - child\n');
  assert.equal(move(text,1,4),'# A\n- b\n  - a\n    paragraph\n    - child\n');
  assert.throws(()=>move(text,1,3), /子节点/);
});
test('insert/delete ordered peer and child, and a first heading in an empty document', () => {
  const text = '# A\n1. one\n';
  const child = add(text,1,'child','two');
  assert.equal(child.text,'# A\n1. one\n   1. two\n');
  assert.equal(remove(child.text,child.id),text);
  assert.equal(add('',-1,'child','start').text,'# start\n');
  assert.equal(add(text,1,'after','two').text,'# A\n1. one\n1. two\n');
});
test('a heading branch can move under a list item with its text and sublist', () => {
  const text = '# A\n- target\n## B\nparagraph\n- old\n';
  assert.equal(move(text,2,1),'# A\n- target\n  - B\n    paragraph\n    - old\n');
});
test('a list inserted into a section precedes nested headings', () => {
  assert.equal(move('# A\n- one\n# B\n## Sub\n',1,2),'# A\n# B\n- one\n## Sub\n');
});

test('moving the last branch preserves the missing final newline', () => {
  assert.equal(move('# A\r\n## 甲\r\n## 乙', 2, 1, 'before'), '# A\r\n## 乙\r\n## 甲');
});
test('renaming an empty heading preserves its closing marker', () => {
  assert.equal(rename('# ###  \n', 0, '新标题'), '# 新标题 ###  \n');
});
