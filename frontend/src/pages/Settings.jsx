// Trang cài đặt – phụ trách: Khang. Mỗi mục là một component riêng để các issue sau thêm mục mà không đụng nhau:
// đổi mật khẩu (FR-AUTH-05), cài đặt Pomodoro (FR-STU-02, Minh Trọng).
import { useCallback, useEffect, useState } from 'react';
import { Container } from 'react-bootstrap';
import AsyncState from '../components/AsyncState.jsx';
import ChangePassword from '../components/ChangePassword.jsx';
import PomodoroSettings from '../components/PomodoroSettings.jsx';
import ProfileSettings from '../components/ProfileSettings.jsx';
import ThemeSettings from '../components/ThemeSettings.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { api } from '../lib/api.js';

export default function Settings() {
  const { setProfile: syncNavbarProfile } = useAuth();
  const [profile, setProfile] = useState(null);
  const [error, setError] = useState(null);

  const load = useCallback(() => {
    setError(null);
    api('/me').then((me) => setProfile(me.profile)).catch(setError);
  }, []);
  useEffect(load, [load]);

  return (
    <Container className="py-4" style={{ maxWidth: 720 }}>
      <h1 className="h3 mb-4">Cài đặt</h1>
      <AsyncState loading={!profile && !error} error={error} onRetry={load} errorTitle="Không tải được hồ sơ">
        {profile && <ProfileSettings profile={profile} onChange={(p) => { setProfile(p); syncNavbarProfile(p); }} />}
        {profile && <PomodoroSettings settings={profile.pomodoro_settings} className="mb-4" />}
      </AsyncState>
      <ThemeSettings />
      <ChangePassword />
    </Container>
  );
}
