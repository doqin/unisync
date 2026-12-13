import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRoles, localDeadline, courseLabel } from '../src/lib/teamups.js';

test('role normalization and course label', () => {
  assert.deepEqual(parseRoles(' Test, UI, , Test '), ['Test', 'UI']);
  assert.equal(courseLabel({ name: 'Cơ sở dữ liệu' }), 'Cơ sở dữ liệu');
});
test('deadline round-trips in the local time zone', () => {
  const iso = '2030-01-06T19:12:00.000Z';
  assert.equal(new Date(localDeadline(iso)).toISOString(), iso);
  assert.equal(localDeadline(null), '');
});
