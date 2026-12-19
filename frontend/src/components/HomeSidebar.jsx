// Cột phụ trang chủ Dashboard: thẻ hồ sơ nhanh, lối tắt màu sắc và gợi ý kết nối (FR-SOC-02, FR-SOC-05).
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, Card } from 'react-bootstrap';
import Avatar from './Avatar.jsx';
import FollowButton from './FollowButton.jsx';
import Icon from './Icon.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { api } from '../lib/api.js';

export const CAMPUS_SHORTCUTS = [
  { to: '/study', label: 'Góc học tập', icon: 'study' },
  { to: '/library', label: 'Thư viện', icon: 'library' },
  { to: '/groups', label: 'Nhóm học phần', icon: 'groups' },
  { to: '/teamups', label: 'Team-up', icon: 'teamup' },
];

function shortReason(u) {
  const r = u.reason;
  if (r?.follows_me) return 'Đang theo dõi bạn';
  if (r?.mutual_count > 0) return `${r.mutual_count} bạn chung`;
  if (r?.same_major) return 'Cùng ngành học';
  if (r?.same_school) return 'Cùng trường';
  return [u.major, u.school].filter(Boolean).join(' · ') || 'Sinh viên .edu.vn';
}

/** Gợi ý kết nối dùng chung cho cột phụ (desktop) và dải gợi ý (di động): chỉ gọi API một lần. */
export function useSuggestions() {
  const { user } = useAuth();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user?.id) return undefined;
    let alive = true;
    setLoading(true);
    api('/users?limit=4')
      .then((res) => {
        if (alive) setItems(Array.isArray(res?.items) ? res.items : []);
      })
      .catch(() => {
        if (alive) setItems([]);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => { alive = false; };
  }, [user?.id]);

  const onFollowChanged = (targetId, status) => {
    setItems((cur) => cur.map((u) => (u.id === targetId ? {
      ...u,
      is_following: Boolean(status.is_following),
      is_followed_by: Boolean(status.is_followed_by),
      is_mutual: Boolean(status.is_mutual),
    } : u)));
  };

  return { items, loading, onFollowChanged };
}

function toastFromFollow(onToast) {
  return (t) => onToast?.(t.text, t.error ? 'delete' : 'edit', t.error ? 'alert' : 'check');
}

/** Dải gợi ý kết nối cuộn ngang, chỉ dùng dưới 992 px (cột phụ bị ẩn). */
export function SuggestionStrip({ suggestions, onToast }) {
  const { items, onFollowChanged } = suggestions;
  if (items.length === 0) return null;
  return (
    <section className="soc-suggest-strip d-lg-none mb-3" aria-label="Gợi ý kết nối">
      <div className="d-flex align-items-center justify-content-between gap-2 mb-2">
        <h2 className="h6 fw-bold mb-0">Gợi ý kết nối</h2>
        <Link to="/search" className="small fw-semibold text-decoration-none">Xem thêm</Link>
      </div>
      <ul className="soc-suggest-strip-list list-unstyled mb-0">
        {items.map((u) => (
          <li key={u.id} className="soc-suggest-card">
            <Link to={`/u/${u.id}`} className="soc-suggest-card-link text-reset text-decoration-none">
              <Avatar src={u.avatar_url} name={u.full_name} size={44} decorative />
              <span className="small fw-semibold text-truncate w-100 text-center">{u.full_name}</span>
              <span className="soc-suggest-reason text-truncate w-100 text-center">{shortReason(u)}</span>
            </Link>
            <FollowButton
              size="sm"
              className="w-100 soc-suggest-btn"
              userId={u.id}
              fullName={u.full_name}
              isFollowing={u.is_following}
              isFollowedBy={u.is_followed_by}
              onChanged={(st) => onFollowChanged(u.id, st)}
              onToast={toastFromFollow(onToast)}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function HomeSidebar({ suggestions, onToast }) {
  const { user, profile } = useAuth();
  const { items: suggestionItems, loading: loadingSug, onFollowChanged: handleFollowChanged } = suggestions;

  const userId = profile?.id ?? user?.id;
  const displayName = profile?.full_name || user?.user_metadata?.full_name || 'Sinh viên';
  const metaText = [profile?.major, profile?.school, profile?.year ? `Năm ${profile.year}` : null]
    .filter(Boolean)
    .join(' · ');

  return (
    <div className="d-flex flex-column gap-3">
      <Card className="soc-post-card soc-side-card overflow-hidden">
        <div className="soc-side-band" aria-hidden="true" />
        <Card.Body className="pt-0">
          <div className="soc-side-profile-top">
            {/* Trùng link với tên ngay bên dưới: ẩn khỏi trình đọc màn hình và phím Tab để không có link trống. */}
            <Link to={userId ? `/u/${userId}` : '/settings'} className="text-decoration-none" aria-hidden="true" tabIndex={-1}>
              <Avatar src={profile?.avatar_url} name={displayName} size={56} className="soc-side-avatar" decorative />
            </Link>
          </div>
          <Link to={userId ? `/u/${userId}` : '/settings'} className="text-reset text-decoration-none">
            <div className="fw-bold text-truncate mt-2">{displayName}</div>
          </Link>
          {metaText ? (
            <div className="small text-body-secondary text-truncate">{metaText}</div>
          ) : (
            <Link to="/settings" className="small text-decoration-none">
              Bổ sung ngành &amp; trường →
            </Link>
          )}
          <div className="soc-side-edu mt-1">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"
              strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
              <circle cx="12" cy="12" r="9" />
              <path d="m8.5 12.5 2.5 2.5 4.5-5" />
            </svg>
            <span>Sinh viên .edu.vn</span>
          </div>
          <div className="d-flex gap-2 mt-3">
            {userId && (
              <Button as={Link} to={`/u/${userId}`} variant="outline-primary" size="sm" className="flex-grow-1">
                Hồ sơ
              </Button>
            )}
            <Button as={Link} to="/search" variant="light" size="sm" className="flex-grow-1 border">
              Tìm bạn bè
            </Button>
          </div>
        </Card.Body>
      </Card>

      <Card body className="soc-post-card">
        <h2 className="h6 fw-bold mb-2">Khám phá nhanh</h2>
        <div className="soc-quick-grid">
          {CAMPUS_SHORTCUTS.map((item) => (
            <Link key={item.to} to={item.to} className="soc-quick-tile">
              <span className="soc-quick-icon" aria-hidden="true">
                <Icon name={item.icon} size={18} />
              </span>
              <span className="soc-quick-label">{item.label}</span>
            </Link>
          ))}
        </div>
      </Card>

      {(loadingSug || suggestionItems.length > 0) && (
        <Card body className="soc-post-card">
          <div className="d-flex align-items-center justify-content-between gap-2 mb-2">
            <h2 className="h6 fw-bold mb-0">Gợi ý kết nối</h2>
            <Link to="/search" className="small fw-semibold text-decoration-none">
              Xem thêm
            </Link>
          </div>

          {loadingSug ? (
            <div className="d-flex flex-column gap-2" aria-hidden="true">
              {[0, 1, 2].map((i) => (
                <div key={i} className="d-flex align-items-center gap-2 py-1">
                  <span className="ui-skeleton ui-skeleton-circle flex-shrink-0" style={{ width: 36, height: 36 }} />
                  <div className="flex-grow-1">
                    <span className="ui-skeleton mb-1" style={{ height: 12, width: '70%' }} />
                    <span className="ui-skeleton" style={{ height: 10, width: '48%' }} />
                  </div>
                  <span className="ui-skeleton flex-shrink-0" style={{ width: 68, height: 28 }} />
                </div>
              ))}
            </div>
          ) : (
            <div className="d-flex flex-column gap-2">
              {suggestionItems.map((u) => (
                <div key={u.id} className="soc-suggest-row">
                  <Link
                    to={`/u/${u.id}`}
                    className="text-reset text-decoration-none d-flex align-items-center gap-2 flex-grow-1"
                    style={{ minWidth: 0 }}
                  >
                    <Avatar src={u.avatar_url} name={u.full_name} size={36} decorative />
                    <div style={{ minWidth: 0 }}>
                      <div className="small fw-semibold text-truncate">{u.full_name}</div>
                      <div className="soc-suggest-reason text-truncate">{shortReason(u)}</div>
                    </div>
                  </Link>
                  <FollowButton
                    size="sm"
                    className="flex-shrink-0 soc-suggest-btn"
                    userId={u.id}
                    fullName={u.full_name}
                    isFollowing={u.is_following}
                    isFollowedBy={u.is_followed_by}
                    onChanged={(s) => handleFollowChanged(u.id, s)}
                    onToast={toastFromFollow(onToast)}
                  />
                </div>
              ))}
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
