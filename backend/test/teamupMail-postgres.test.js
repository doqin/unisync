import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';

const connectionString = process.env.TEAMUP_TEST_DATABASE_URL;
test('reserve mail once across concurrent clients and log depleted balance', { skip: !connectionString }, async () => {
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(new URL(connectionString).hostname));
  const db = new pg.Pool({ connectionString });
  const id = randomUUID();
  try {
    const reserve = () => db.query("select reserve_teamup_mail($1,'pending',100,null) ok", [id]);
    const results = await Promise.all([reserve(), reserve()]);
    assert.equal(results.filter((r) => r.rows[0].ok).length, 1);
    await db.query("select reserve_teamup_mail($1,'accepted',0,null)", [id]);
    const result = await db.query("select reason from teamup_mail_log where request_id=$1 and event='accepted'", [id]);
    assert.equal(result.rows[0].reason, 'quota');
  } finally {
    await db.query('delete from teamup_mail_log where request_id=$1', [id]);
    await db.end();
  }
});
