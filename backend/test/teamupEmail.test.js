import assert from 'node:assert/strict';
import { test } from 'node:test';
import { notifyTeamup } from '../src/lib/teamupEmail.js';

const config = { BREVO_API_KEY: 'test', BREVO_SENDER_EMAIL: 'test@example.com', FRONTEND_URL: 'https://test.example.com' };

function fixture({ credits = 50, timeout = false, missing = false, status = 201, lookup, accountTimeout = false } = {}) {
  const receipts = new Map(), payloads = [];
  function query(data) {
    return { abortSignal(signal) {
      assert.ok(signal instanceof AbortSignal);
      return { data };
    } };
  }
  const sb = {
    rpc(name, { p_request, p_event, p_failure, p_credits }) {
      assert.equal(name, 'reserve_teamup_mail');
      const key = p_request + p_event;
      if (receipts.has(key)) return query(false);
      const reason = p_failure || (!p_credits && 'quota');
      receipts.set(key, { reason });
      return query(!reason);
    },
    auth: { admin: { getUserById: lookup ?? ((id) => ({ data: { user: { email: id + '@example.com' } } })) } },
    from: () => ({ update: (row) => ({ eq: (_,id) => ({ eq: (_,event) => {
      receipts.set(id + event, row);
      return query(null);
    } }) }) }),
  };
  async function http(url, options) {
    if (url.endsWith('/account')) {
      if (accountTimeout) throw new Error('timeout');
      return Response.json({ plan: [{ creditsType: 'sendLimit', credits }] });
    }
    payloads.push(JSON.parse(options.body));
    if (timeout) throw new Error('timeout');
    return new Response(null, { status });
  }
  const send = (event) => notifyTeamup(sb, {
    request: { id: 'r', user_id: 'student', status: event },
    post: { id: 'p', author_id: 'owner', title: 'Lập trình web' }, actor: { full_name: 'Ngọc' },
  }, { http, config: missing ? {} : config });
  return { receipts, payloads, send };
}

test('mail goes to the correct party, once per event, never on cancellation', async () => {
  const { send, payloads, receipts } = fixture();
  for (const status of ['pending','pending','cancelled','accepted','declined']) await send(status);
  assert.deepEqual(payloads.map((p) => p.to[0].email), ['owner@example.com','student@example.com','student@example.com']);
  assert.ok(payloads.every((p) => p.textContent.includes('Ngọc') && p.textContent.includes('https://test.example.com/teamups/p')));
  assert.equal(receipts.get('raccepted').outcome, 'submitted');
});

test('quota, missing key, timeout and rejection do not cause retries or rollbacks', async () => {
  for (const [options, reason] of [[{ credits: 0 },'quota'],[{ missing: true },'config'],
    [{ accountTimeout: true },'account_unavailable'],[{ timeout: true },'transport'],[{ status: 429 },'brevo_429']]) {
    const { send, receipts, payloads } = fixture(options);
    await send('pending');
    await send('pending');
    assert.equal(receipts.get('rpending').reason, reason);
    assert.equal(payloads.length, options.timeout || options.status ? 1 : 0);
  }
});

test('slow Auth cannot delay the request indefinitely or send after the deadline', async () => {
  let finish;
  const lookup = () => new Promise((resolve) => { finish = resolve; });
  const { send, receipts, payloads } = fixture({ lookup });
  await send('pending');
  assert.deepEqual(receipts.get('rpending'), { outcome: 'failed', reason: 'recipient' });
  finish({ data: { user: { email: 'late@example.com' } } });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(payloads.length, 0);
});

test('late Auth rejection after timeout does not cause an unhandled rejection', async () => {
  let rejectLookup;
  const lookup = () => new Promise((_, reject) => { rejectLookup = reject; });
  const { send, receipts, payloads } = fixture({ lookup });
  await send('pending');
  assert.deepEqual(receipts.get('rpending'), { outcome: 'failed', reason: 'recipient' });
  rejectLookup(new Error('late auth failure'));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(payloads.length, 0);
});
