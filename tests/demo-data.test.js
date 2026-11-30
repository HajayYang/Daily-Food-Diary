import test from 'node:test';
import assert from 'node:assert/strict';
import { createDemoSnapshot } from '../desktop/demo-data.mjs';
import { validSnapshot, planImport } from '../backup.js';
import { localDate } from '../records.js';
import { shiftDate } from '../wellbeing.js';
import { readFileSync } from 'node:fs';

test('downloadable demo snapshot spans 30 local dates across month/leap boundaries without future meal records', () => {
  for (const now of [new Date(2026, 10, 30), new Date(2028, 2, 1), new Date(2027, 0, 4)]) {
    const data = createDemoSnapshot(now);
    assert.equal(validSnapshot(data), true);
    assert.equal(data.records.length, 120);
    const dates = [...new Set(data.records.map(record => record.date))];
    assert.equal(dates.length, 30);
    assert.equal(dates[0], shiftDate(localDate(now), -29));
    assert.equal(dates.at(-1), localDate(now));
    assert.ok(data.records.every(record => record.source === 'demo' && record.note.includes('虚构')));
    assert.ok(data.records.some(record => record.calories === null));
    assert.ok(data.wellbeing.measurements.length >= 10);
    const withExisting = planImport({ version: 4, records: [{ ...data.records[0], id: 'personal', food: '我的午餐' }] }, data).snapshot;
    const twice = planImport(withExisting, createDemoSnapshot(now));
    assert.equal(twice.counts.records, 0);
    assert.equal(twice.snapshot.records.find(record => record.id === 'personal').food, '我的午餐');
  }
});
test('published demo_data.json is a valid backup with 30 days and no personal records',()=>{
 const data=JSON.parse(readFileSync(new URL('../demo_data.json',import.meta.url),'utf8'));
 assert.equal(validSnapshot(data),true);
 assert.equal(data.records.length,120);
 assert.equal(new Set(data.records.map(record=>record.date)).size,30);
 assert.ok(data.records.every(record=>record.source==='demo' && record.note.includes('虚构')));
});
