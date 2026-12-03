// Kiểm thử cache huy hiệu phía client: gộp yêu cầu, TTL, giữ giá trị cũ khi làm mới, lùi khi lỗi.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BADGE_TTL_MS, MAX_IDS_PER_REQUEST, createBadgeCache } from '../src/lib/badgeCache.js';

const tick = () => new Promise((resolve) => { setTimeout(resolve, 5); });
const badge = (key) => ({ key, track: 'focus', tier: 1, label: key, description: key });

/** Cache với fetch giả: ghi lại từng lô id; `data` quyết định kết quả, thiếu id → null. */
function setup(data = {}) {
  let t = 1_000_000;
  const calls = [];
  const state = { fail: false };
  const cache = createBadgeCache({
    fetchBadges: async (ids) => {
      calls.push(ids);
      if (state.fail) throw new Error('mạng lỗi');
      return Object.fromEntries(ids.map((id) => [id, data[id] ?? []]));
    },
    now: () => t,
  });
  return { cache, calls, state, advance: (ms) => { t += ms; } };
}

test('chưa biết → undefined; yêu cầu nhiều id trong cùng một nhịp chỉ gọi mạng một lần', async () => {
  const { cache, calls } = setup({ a: [badge('x')] });
  assert.equal(cache.peek('a'), undefined);
  cache.request('a'); cache.request('b'); cache.request('a');
  await tick();
  assert.deepEqual(calls, [['a', 'b']]);
  assert.deepEqual(cache.peek('a'), [badge('x')]);
  assert.deepEqual(cache.peek('b'), []); // đã biết là không có huy hiệu
});

test('trong TTL không gọi lại; hết TTL gọi lại nhưng vẫn trả giá trị cũ trong lúc làm mới', async () => {
  const { cache, calls, advance } = setup({ a: [badge('x')] });
  cache.request('a'); await tick();
  advance(BADGE_TTL_MS - 1);
  cache.request('a'); await tick();
  assert.equal(calls.length, 1);
  advance(2);
  cache.request('a');
  assert.deepEqual(cache.peek('a'), [badge('x')]); // giá trị cũ còn đó, không nhấp nháy
  await tick();
  assert.equal(calls.length, 2);
});

test('đang gọi dở thì không gọi trùng', async () => {
  const { cache, calls } = setup();
  cache.request('a'); await tick();
  cache.request('a'); cache.request('a'); await tick();
  assert.equal(calls.length, 1);
  const slow = createBadgeCache({ fetchBadges: (ids) => { calls.push(ids); return new Promise(() => {}); } });
  slow.request('z'); await tick();
  slow.request('z'); await tick();
  assert.equal(calls.filter((c) => c[0] === 'z').length, 1);
});

test('chia lô khi vượt giới hạn mỗi lần gọi', async () => {
  const { cache, calls } = setup();
  const ids = Array.from({ length: MAX_IDS_PER_REQUEST + 5 }, (_, i) => `u${i}`);
  ids.forEach((id) => cache.request(id));
  await tick();
  assert.deepEqual(calls.map((c) => c.length), [MAX_IDS_PER_REQUEST, 5]);
});

test('lỗi mạng: không ném, không ghi cache, chờ một lúc rồi mới thử lại', async () => {
  const { cache, calls, state, advance } = setup({ a: [badge('x')] });
  state.fail = true;
  cache.request('a'); await tick();
  assert.equal(cache.peek('a'), undefined);
  cache.request('a'); await tick();
  assert.equal(calls.length, 1); // còn trong thời gian chờ
  state.fail = false;
  advance(31_000);
  cache.request('a'); await tick();
  assert.deepEqual(cache.peek('a'), [badge('x')]);
});

test('prime ghi sẵn giá trị (hồ sơ đã có huy hiệu) nên không phải gọi mạng', async () => {
  const { cache, calls } = setup();
  cache.prime('a', [badge('x')]);
  cache.request('a'); await tick();
  assert.equal(calls.length, 0);
  assert.deepEqual(cache.peek('a'), [badge('x')]);
});

test('subscribe: được báo khi có dữ liệu mới, hủy đăng ký thì thôi', async () => {
  const { cache } = setup({ a: [badge('x')] });
  let n = 0;
  const off = cache.subscribe(() => { n += 1; });
  cache.request('a'); await tick();
  assert.equal(n, 1);
  off();
  cache.prime('b', []);
  assert.equal(n, 1);
});
