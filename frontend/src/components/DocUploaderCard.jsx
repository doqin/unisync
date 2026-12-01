// Thẻ người đăng ở trang chi tiết tài liệu – phụ trách: Đức Trọng (ImDT06).
// Nút theo dõi dùng lại FollowButton của module mạng xã hội (FR-SOC-05).
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from 'react-bootstrap';
import { api } from '../lib/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import Avatar from './Avatar.jsx';
import FollowButton from './FollowButton.jsx';

export default function DocUploaderCard({ uploader, onToast }) {
  const { user } = useAuth();
  const isSelf = user?.id === uploader.id;
  const [follow, setFollow] = useState(null); // null: chưa biết trạng thái, chưa hiện nút

  useEffect(() => {
    if (isSelf) return undefined;
    let alive = true;
    setFollow(null);
    api(`/follows/${uploader.id}/status`)
      .then((s) => alive && setFollow(s))
      .catch(() => {}); // nút theo dõi chỉ là phần phụ: lỗi thì ẩn
    return () => { alive = false; };
  }, [uploader.id, isSelf]);

  const meta = [
    uploader.major,
    uploader.document_count != null ? `${uploader.document_count} tài liệu` : null,
  ].filter(Boolean).join(' • ');

  return (
    <section className="card lib-panel p-3 mb-3" aria-label="Thông tin người đăng">
      <h2 className="h6 fw-bold mb-3">Thông tin người đăng</h2>
      <div className="d-flex align-items-center gap-3 mb-3">
        <Avatar src={uploader.avatar_url} name={uploader.full_name} size={48} decorative />
        <div className="lib-min-w-0">
          <div className="fw-bold text-break">{uploader.full_name}</div>
          {meta && <div className="small text-muted">{meta}</div>}
        </div>
      </div>
      <div className="lib-action-row">
        <Button as={Link} to={`/u/${uploader.id}`} variant="outline-secondary" className="lib-action lib-action-sm">
          Trang cá nhân
        </Button>
        {!isSelf && follow && (
          <FollowButton userId={uploader.id} fullName={uploader.full_name} size="sm" className="lib-action lib-action-sm"
            isFollowing={follow.is_following} isFollowedBy={follow.is_followed_by}
            onChanged={setFollow} onToast={onToast} />
        )}
      </div>
    </section>
  );
}
