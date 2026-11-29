// Nhãn, màu và biểu tượng trạng thái của người dùng trong nhóm, dùng chung cho danh sách và trang chi tiết.
export function statusMeta(group) {
  if (group?.my_status === 'approved') {
    if (group.my_role === 'manager') {
      return { label: 'Quản lý', icon: 'crown', bg: 'primary-subtle', text: 'primary-emphasis' };
    }
    return { label: 'Đã tham gia', icon: 'check', bg: 'success-subtle', text: 'success-emphasis' };
  }
  if (group?.my_status === 'pending') {
    return { label: 'Chờ duyệt', icon: 'clock', bg: 'warning-subtle', text: 'warning-emphasis' };
  }
  if (group?.my_status === 'rejected') {
    return { label: 'Bị từ chối', icon: 'ban', bg: 'danger-subtle', text: 'danger-emphasis' };
  }
  return null;
}

// Loại nhóm: biểu tượng + nhãn ngắn.
export function typeMeta(type) {
  return type === 'course'
    ? { label: 'Học phần', icon: 'course', bg: 'info-subtle', text: 'info-emphasis' }
    : { label: 'Ngành', icon: 'major', bg: 'secondary-subtle', text: 'secondary-emphasis' };
}
