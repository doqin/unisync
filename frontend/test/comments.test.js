import test from 'node:test';
import assert from 'node:assert/strict';
import { countRoots } from '../src/lib/comments.js';

test('countRoots: phản hồi đi kèm không tính, phản hồi mất bình luận gốc tính là gốc', () => {
  assert.equal(countRoots([]), 0);
  assert.equal(countRoots([{ id: 'a' }, { id: 'b', parent_id: 'a' }, { id: 'c', parent_id: 'cu' }]), 2);
});
