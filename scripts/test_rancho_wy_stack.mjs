import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';

const html = readFileSync(new URL('../field-sites/rancho/index.html', import.meta.url), 'utf8');
const functions = html.slice(html.indexOf('    function addWaterYearCumulative'), html.indexOf('    function renderWaterYearStack'));
const stack = vm.runInNewContext(functions + '\n(rows, today, range) => waterYearStack(addWaterYearCumulative(rows), today, range)');
const today = '2026-12-26';
const rows = [];
for (let t = Date.parse('2021-10-01'); t <= Date.parse(today); t += 86400000) {
  rows.push({ date: new Date(t).toISOString().slice(0, 10), precip_in: 1 });
}

test('stack has five Oct–Sep traces, aligned across leap years, with no future current-year values', () => {
  const { years, labels, current } = stack(rows, today, '5y');
  assert.equal(current, 2027);
  assert.deepEqual(Array.from(years, y => y.year), [2027, 2026, 2025, 2024, 2023]);
  assert.equal(labels[0], 'Oct 1');
  assert.equal(labels.at(-1), 'Sep 30');
  for (const { year, values } of years) {
    assert.equal(values[0], 1);
    const n = year === 2027 ? 87 : year === 2024 ? 366 : 365;
    assert.equal(values.filter(v => v != null).length, n);
    assert.equal(values.filter(v => v != null).at(-1), n);
    assert.equal(values[labels.indexOf('Feb 29')], year === 2024 ? 152 : null);
    assert.equal(values[labels.indexOf('Mar 1')], year === 2027 ? null : year === 2024 ? 153 : 152);
    assert.ok(values.every((v, i) => v == null || i === 0 || values[i - 1] == null || v >= values[i - 1]));
  }
  assert.equal(years[0].values[labels.indexOf('Dec 27')], null);
});

test('exclude incomplete prior years from traces and medians, stop at missing current inputs, retain zero', () => {
  const input = rows.slice(1).map(row => {
    if (['2023-02-02', '2026-12-22'].includes(row.date)) return { ...row, precip_in: null };
    if (row.date.startsWith('2026-10')) return { ...row, precip_in: 0 };
    if (row.date === '2025-11-01') return { ...row, precip_in: 10 };
    return row;
  });
  const { years, omitted, labels, median, priorCount } = stack(input, today, 'all');
  assert.deepEqual(Array.from(omitted), [2022, 2023]);
  assert.equal(priorCount, 3);
  assert.equal(median[labels.indexOf('Dec 26')], 87);
  assert.equal(median[labels.indexOf('Feb 29')], null);
  assert.equal(years[0].values[0], 0);
  assert.equal(years[0].values[labels.indexOf('Dec 21')], 51);
  assert.equal(years[0].values[labels.indexOf('Dec 26')], null);
});
