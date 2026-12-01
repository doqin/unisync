// Trang cài đặt – phụ trách: Khang. Mỗi mục là một component riêng để các issue sau thêm mục mà không đụng nhau:
// đổi mật khẩu (FR-AUTH-05), cài đặt Pomodoro (FR-STU-02, Minh Trọng).
import { useCallback, useEffect, useState } from 'react';
import { Container } from 'react-bootstrap';
import AsyncState from '../components/AsyncState.jsx';
import BackButton from '../components/BackButton.jsx';
import ChangePassword from '../components/ChangePassword.jsx';
import PomodoroSettings from '../components/PomodoroSettings.jsx';
import ProfileSettings from '../components/ProfileSettings.jsx';
import ThemeSettings from '../components/ThemeSettings.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { api } from '../lib/api.js';

export default function Settings() {
  const { user, setProfile: syncNavbarProfile } = useAuth();
  const backTo = user ? `/u/${user.id}` : '/home';
  const [profile, setProfile] = useState(null);
  const [error, setError] = useState(null);

  const load = useCallback(() => {
    setError(null);
    api('/me').then((me) => setProfile(me.profile)).catch(setError);
  }, []);
  useEffect(load, [load]);

  return (
    <Container className="py-4" style={{ maxWidth: 720 }}>
      {/* Về trang vừa đứng (ví dụ trang hồ sơ khi bấm "Sửa hồ sơ"); mở thẳng link thì về hồ sơ của mình. */}
      {/* Tiêu đề thẳng lề trái với nội dung; từ 768px nút quay lại nằm ngoài lề bên trái tiêu đề,
          màn hình nhỏ không đủ lề thì nút nằm ngay trước tiêu đề. */}
      <div className="position-relative d-flex align-items-center gap-2 mb-4">
        <BackButton fallback={backTo} iconOnly className="d-md-none" />
        <BackButton fallback={backTo} iconOnly className="d-none d-md-inline-flex"
          style={{ position: 'absolute', right: '100%', marginRight: '0.5rem' }} />
        <h1 className="h3 mb-0">Cài đặt</h1>
      </div>
      <AsyncState loading={!profile && !error} error={error} onRetry={load} errorTitle="Không tải được hồ sơ">
        {profile && <ProfileSettings profile={profile} onChange={(p) => { setProfile(p); syncNavbarProfile(p); }} />}
        {profile && <PomodoroSettings settings={profile.pomodoro_settings} className="mb-4" />}
      </AsyncState>
      <ThemeSettings />
      <ChangePassword />
    </Container>
  );
}
