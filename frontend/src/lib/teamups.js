export const teamupStates = {
  open: { label: 'Đang mở', icon: 'check', color: 'success' },
  filled: { label: 'Đã đủ', icon: 'members', color: 'warning' },
  closed: { label: 'Đã đóng', icon: 'lock', color: 'secondary' },
};

export function localDeadline(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export function parseRoles(text) {
  return [...new Set(text.split(',').map((r) => r.trim()).filter(Boolean))];
}

export function courseLabel(group) {
  return [group.code, group.name].filter(Boolean).join(' – ');
}
