import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createSeededRng,
  getDailyLayoutForDate,
  getDailySeedCode,
  getTodayDailyDateUtc,
} from './seededRng';

test('createSeededRng produces identical deterministic sequences for identical seeds', () => {
  const a = createSeededRng('RIFT-ABC123');
  const b = createSeededRng('RIFT-ABC123');
  const c = createSeededRng('RIFT-XYZ789');

  const seqA = [a.next(), a.next(), a.int(1, 100), a.next()];
  const seqB = [b.next(), b.next(), b.int(1, 100), b.next()];
  const seqC = [c.next(), c.next(), c.int(1, 100), c.next()];

  assert.deepEqual(seqA, seqB);
  assert.notDeepEqual(seqA, seqC);
});

test('getDailySeedCode and getDailyLayoutForDate are stable per UTC date', () => {
  const code1 = getDailySeedCode('2026-11-29');
  const code2 = getDailySeedCode('2026-11-29');
  const codeNext = getDailySeedCode('2026-11-30');

  assert.equal(code1, code2);
  assert.notEqual(code1, codeNext);
  assert.match(code1, /^RIFT-[A-Z0-9]{6}$/);

  const layout1 = getDailyLayoutForDate('2026-11-29');
  const layout2 = getDailyLayoutForDate('2026-11-29');
  assert.deepEqual(layout1, layout2);
  assert.ok(layout1.pillars.length >= 4);
});

test('getTodayDailyDateUtc formats YYYY-MM-DD', () => {
  const formatted = getTodayDailyDateUtc(new Date('2026-04-05T14:22:00Z'));
  assert.equal(formatted, '2026-04-05');
});
