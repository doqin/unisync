// Báo khi chưa lưu được phiên tập trung (FR-STU-04) – phụ trách: Minh Trọng.
import ErrorAlert from './ErrorAlert.jsx';
import { usePomodoro } from '../context/PomodoroContext.jsx';

export default function StudySyncAlert() {
  const { pendingCount, error, retry, dismiss } = usePomodoro().sync;
  // Còn phiên chờ: đã giữ trên thiết bị, sẽ tự gửi lại. Không còn: server đã từ chối hẳn, chỉ báo cho biết.
  return pendingCount > 0
    ? <ErrorAlert error={error} onRetry={retry} title={`${pendingCount} phiên tập trung chưa lưu được, sẽ tự gửi lại`} />
    : <ErrorAlert error={error} onClose={dismiss} title="Có phiên tập trung không lưu được" />;
}
