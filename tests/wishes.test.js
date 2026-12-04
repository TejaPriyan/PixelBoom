// The birthday message writer: every language, tone and length gives usable text, names and details are filled in, nothing is left as a placeholder.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeWishes, fillName, cardText, fullText, LANGUAGES, LENGTHS, RELATIONSHIPS, tonesFor, CARD_TITLES } from '../public/js/data/wishes.js';

const BAD = /\{|\}|undefined|null|NaN|\[object/;

test('every language x tone x length x relationship produces clean messages', () => {
  for (const [lang] of LANGUAGES) for (const [tone] of tonesFor(lang)) for (const [length] of LENGTHS) for (const [rel] of RELATIONSHIPS) {
    const list = writeWishes({ relationship: rel, tone, language: lang, length, age: '40', memory: 'our trip', loves: 'cake', from: 'Sam', seed: 3 });
    assert.ok(list.length >= 1, `${lang}/${tone}/${length}/${rel} gave nothing`);
    for (const w of list) {
      assert.ok(w.body.length > 3, 'body is empty');
      assert.doesNotMatch(cardText(w), BAD, `${lang}/${tone}/${length}: ${cardText(w)}`);
      assert.doesNotMatch(fullText(w, 'Maya'), BAD);
      assert.match(fullText(w, 'Maya'), /Maya/);
      assert.match(fullText(w, 'Maya'), /Sam/);
    }
  }
});

test('English gives four different messages for the common choices', () => {
  for (const tone of ['warm', 'funny', 'heartfelt', 'cheerful', 'formal']) for (const length of ['short', 'medium', 'long']) {
    const list = writeWishes({ tone, length, language: 'en', seed: 5 });
    assert.equal(list.length, 4, `${tone}/${length}`);
    assert.equal(new Set(list.map((w) => w.body)).size, 4);
    assert.ok(new Set(list.map((w) => w.greeting)).size >= 3, 'greetings should vary');
  }
});

test('the same seed repeats and a new seed changes the ideas', () => {
  const a = writeWishes({ seed: 1 }), b = writeWishes({ seed: 1 }), c = writeWishes({ seed: 2 });
  assert.deepEqual(a, b);
  assert.notDeepEqual(a.map((w) => w.body), c.map((w) => w.body));
});

test('personal details appear in the message when asked for (medium and long)', () => {
  const m = writeWishes({ length: 'medium', age: '30', seed: 9 }).map((w) => w.body).join(' ');
  assert.match(m, /30/);
  const l = writeWishes({ length: 'long', memory: 'the lake trip', loves: 'music', seed: 9 }).map((w) => w.body).join(' ');
  assert.match(l, /lake trip/); assert.match(l, /music/);
  const none = writeWishes({ length: 'medium', seed: 9 }).map((w) => w.body).join(' ');
  assert.doesNotMatch(none, /\d{2}/);
});

test('the relationship changes the English wording', () => {
  const mom = writeWishes({ relationship: 'mom', tone: 'warm', length: 'medium', seed: 4 }).map((w) => w.body).join(' ');
  assert.match(mom, /family|love|patience|support/i);
  const boss = writeWishes({ relationship: 'boss', tone: 'formal', length: 'medium', seed: 4 }).map((w) => w.body).join(' ');
  assert.match(boss, /guidance/i);
});

test('an age of 1 or a non-number is ignored rather than written as "1 years"', () => {
  for (const age of ['1', 'abc', '', '  ', '1000']) {
    const text = writeWishes({ length: 'long', age, seed: 2, count: 6 }).map((w) => w.body).join(' ');
    assert.doesNotMatch(text, /\b1 years|abc|1000/);
  }
});

test('the greeting keeps its name placeholder; with no name the comma and placeholder disappear', () => {
  assert.equal(fillName('Happy birthday, {name}!', 'Maya'), 'Happy birthday, Maya!');
  assert.equal(fillName('Happy birthday, {name}!', ''), 'Happy birthday!');
  assert.equal(fillName('Happy birthday, {name}!', '   '), 'Happy birthday!');
  assert.equal(fillName('जन्मदिन मुबारक हो, {name}!', ''), 'जन्मदिन मुबारक हो!');
  assert.equal(fillName('Joyeux anniversaire, {name} !', ''), 'Joyeux anniversaire !');
  for (const [lang] of LANGUAGES) for (const tone of ['warm', 'funny', 'formal']) for (const w of writeWishes({ language: lang, tone, seed: 1 })) {
    const g = fillName(w.greeting, '');
    assert.doesNotMatch(g, /\{|,\s*[!.।]|\s{2,}/, g); assert.ok(g.length > 5);
  }
});

test('the sign-off appears only when there is a name to sign with', () => {
  const a = writeWishes({ from: '', seed: 1 })[0], b = writeWishes({ from: 'Priya', seed: 1 })[0];
  assert.equal(a.closing, ''); assert.equal(a.from, ''); assert.doesNotMatch(cardText(a), /,$/);
  assert.ok(b.closing); assert.match(cardText(b), /Priya$/);
});

test('names with special characters are kept as typed and never read as markup or patterns', () => {
  const w = writeWishes({ seed: 1 })[0];
  assert.match(fillName(w.greeting, 'Zoë $& <b>'), /Zoë \$& <b>/);
  assert.match(fillName(w.greeting, "O'Brien"), /O'Brien/);
  const t = writeWishes({ length: 'long', memory: 'the $& trip $1', loves: "$' and $`", seed: 2, count: 6 }).map((x) => x.body).join(' ');
  assert.match(t, /the \$& trip \$1/); assert.match(t, /\$' and \$`/);
});

test('card titles exist for every language', () => { for (const [lang] of LANGUAGES) assert.ok(CARD_TITLES[lang]); });
