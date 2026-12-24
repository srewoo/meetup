import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CostLedger, dayOf } from '../src/main/costLedger';

const tmpFile = (): string => join(mkdtempSync(join(tmpdir(), 'meetup-cost-')), 'cost.json');

describe('CostLedger', () => {
  it('adds each session’s increase to today’s total', () => {
    const ledger = new CostLedger(null);
    expect(ledger.today()).toBeNull();
    ledger.apply('a', 1.5);
    ledger.apply('a', 2);
    ledger.apply('b', 0.25);
    expect(ledger.today()).toBeCloseTo(2.25);
  });

  it('ignores repeats and treats a lower total as a restarted counter', () => {
    const ledger = new CostLedger(null);
    ledger.apply('a', 3);
    expect(ledger.apply('a', 3)).toBe(false);
    ledger.apply('a', 0.5); // resumed in a new process
    expect(ledger.today()).toBeCloseTo(3.5);
    expect(ledger.apply('a', Number.NaN)).toBe(false);
    expect(ledger.apply('a', -1)).toBe(false);
  });

  it('starts a new total on a new day but remembers session totals', () => {
    let now = new Date(2026, 11, 1, 23, 50).getTime();
    const ledger = new CostLedger(null, () => now);
    ledger.apply('a', 4);
    now = new Date(2026, 11, 2, 0, 10).getTime();
    expect(ledger.today()).toBeNull();
    ledger.apply('a', 5); // only the dollar spent after midnight counts
    expect(ledger.today()).toBeCloseTo(1);
  });

  it('survives a restart on the same day without double counting', () => {
    const file = tmpFile();
    const first = new CostLedger(file);
    first.apply('a', 2);
    first.flush();
    const second = new CostLedger(file);
    expect(second.today()).toBeCloseTo(2);
    second.apply('a', 2.5);
    expect(second.today()).toBeCloseTo(2.5);
  });

  it('drops yesterday’s total and ignores an invalid file', () => {
    const file = tmpFile();
    writeFileSync(file, JSON.stringify({ day: '2000-01-01', totalUsd: 9, sessions: { a: 9 } }));
    const ledger = new CostLedger(file);
    expect(ledger.today()).toBeNull();
    ledger.apply('a', 10);
    expect(ledger.today()).toBeCloseTo(1);
    ledger.flush();
    expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({ day: dayOf(Date.now()), totalUsd: 1 });
    writeFileSync(file, '{"day":"nope"}');
    expect(new CostLedger(file).today()).toBeNull();
  });
});

describe('CostLedger file writes', () => {
  it('does not write the file when nothing changed', () => {
    const file = tmpFile();
    new CostLedger(file).flush();
    expect(() => readFileSync(file)).toThrow();
  });
});

describe('CostLedger: sessions older than today, and history', () => {
  const noon = new Date(2026, 11, 2, 12).getTime();
  const HOUR = 3_600_000;

  it('takes a baseline for a session that started before today instead of counting its whole total', () => {
    const ledger = new CostLedger(null, () => noon);
    expect(ledger.apply('old', 40, { durationMs: 30 * HOUR })).toBe(false); // began yesterday: $40 is not today's
    expect(ledger.today()).toBeNull();
    ledger.apply('old', 41.5, { durationMs: 30 * HOUR });
    ledger.apply('new', 2, { durationMs: 2 * HOUR }); // began today: all of it counts
    ledger.apply('unknown', 1); // no duration reported: counted, as before
    expect(ledger.today()).toBeCloseTo(4.5);
  });

  it('keeps spend and finished turns per day and repository, most expensive first', () => {
    let now = noon;
    const ledger = new CostLedger(null, () => now);
    ledger.apply('a', 3, { repo: 'Api' });
    ledger.apply('b', 5, { repo: 'Web' });
    ledger.recordTurn('Api');
    ledger.recordTurn('Api');
    ledger.recordTurn(null);
    now += 24 * HOUR;
    ledger.apply('a', 4, { repo: 'Api' });
    const [today, yesterday] = ledger.history();
    expect(today).toMatchObject({ day: dayOf(now), turns: 0, repos: [{ repo: 'Api', turns: 0 }] });
    expect(today?.usd).toBeCloseTo(1);
    expect(yesterday).toMatchObject({ day: dayOf(noon), turns: 3 });
    expect(yesterday?.repos.map((r) => [r.repo, r.usd, r.turns])).toEqual([['Web', 5, 0], ['Api', 3, 2], ['Other', 0, 1]]);
  });

  it('survives a restart, reads a file written before history existed, and keeps 30 days', () => {
    const file = tmpFile();
    let now = noon;
    const first = new CostLedger(file, () => now);
    for (let day = 0; day < 35; day++) {
      first.apply('a', day + 1, { repo: 'Api' });
      now += 24 * HOUR;
    }
    first.flush();
    const again = new CostLedger(file, () => now);
    expect(again.history()).toHaveLength(30);
    expect(again.history()[0]?.day).toBe(dayOf(now - 24 * HOUR));

    const legacy = tmpFile();
    writeFileSync(legacy, JSON.stringify({ day: dayOf(noon), totalUsd: 7, sessions: { a: 7 } }));
    const old = new CostLedger(legacy, () => noon);
    expect(old.today()).toBe(7);
    expect(old.history()).toEqual([]);
  });
});
