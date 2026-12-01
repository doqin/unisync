/**
 * Số bình luận gốc trong một đợt server trả về (mốc cho đợt sau). Giống cách server tính:
 * phản hồi mà bình luận gốc không có trong đợt cũng được tính là gốc.
 */
export function countRoots(items) {
  const ids = new Set(items.map((c) => c.id));
  return items.filter((c) => !c.parent_id || !ids.has(c.parent_id)).length;
}
