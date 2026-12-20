import assert from 'node:assert/strict';
import { createDialogue } from '../src/systems/dialogue.js';
import { createSubtitles } from '../src/systems/subtitles.js';


function node() {
  const classes = new Set();
  return { style: {}, classList: { add: name => classes.add(name), remove: name => classes.delete(name),
    contains: name => classes.has(name) } };
}
const ids = ['classic', 'plain', 'subtitle', 'talk', 'journal', 'ambient-whisper', 'mystery-note', 'onboarding-toast'];
const nodes = Object.fromEntries(ids.map(id => [id, node()]));
const body = node();
body.classList.add('curtain-open');
globalThis.document = { body, getElementById: id => nodes[id], querySelector: () => null, hasFocus: () => true };
const points = ['山有小口', '豁然开朗', '土地平旷'].map((classic, i) => ({
  id: String(i), manual: true, classic, plain: '译' + i
}));
const logged = [];
const dialogue = createDialogue({ points, hold: 1000 }, p => logged.push(p.id));
dialogue.trigger('0');
dialogue.update({}, 0.4);
body.classList.add('talk-open');
nodes.talk.classList.add('show');
dialogue.trigger('1');
dialogue.update({}, 3);
assert.deepEqual(logged, ['0', '1'], '交谈不阻塞游记记录');
assert.equal(nodes.classic.textContent, '山有小口', '交谈期间不读秒');
nodes.talk.classList.remove('show');
body.classList.remove('talk-open');
dialogue.update({}, 0.5);
assert.equal(nodes.plain.textContent, '译0');
dialogue.update({}, 0.11);
assert.equal(nodes.classic.textContent, '豁然开朗');
assert.equal(nodes.plain.textContent, '译1');
for (const state of ['ui-hidden', 'cruise-active', 'hud-reading']) {
  body.classList.add(state);
  dialogue.update({}, 3);
  assert.ok(nodes.plain.classList.contains('show'), state);
  body.classList.remove(state);
}
dialogue.trigger('2');
dialogue.reset();
dialogue.update({}, 3);
assert.ok(!nodes.plain.classList.contains('show'), '重置时清空待显原文');

let tick;
globalThis.setInterval = cb => { tick = cb; return 1; };
globalThis.clearInterval = () => {};
let opens = 0;
const sub = createSubtitles({ text: '晋太元中', delay: 0, fadeIn: 50, hold: 1000, fadeOut: 50 }, () => opens++);
nodes.journal.open = true;
tick();
nodes.journal.open = false;
body.classList.add('talk-open');
tick();
assert.equal(opens, 0, '对白或书页挡住开篇时不提前记入游记');
body.classList.remove('talk-open');
tick(); tick();
assert.equal(opens, 1);
sub.dispose();

console.log('入画：交谈抢占、原译同读、重置与开篇计时通过。');
