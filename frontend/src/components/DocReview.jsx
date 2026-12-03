// Một đánh giá tài liệu kiểu CH Play – phụ trách: Đức Trọng (ImDT06).
// Dòng 1: ảnh, tên (nhãn "Bạn", nút Sửa). Dòng 2: sao và ngày. Dòng 3: nhận xét.
// Dòng 4: "N người thấy đánh giá này hữu ích" và hỏi "Có / Không" (không hỏi trên đánh giá của chính mình).
import { Link } from 'react-router-dom';
import { formatFullDateTime } from '../lib/time.js';
import Avatar from './Avatar.jsx';
import StarRating from './StarRating.jsx';

const formatDate = (iso) => new Date(iso).toLocaleDateString('vi-VN', { day: 'numeric', month: 'long', year: 'numeric' });

/**
 * @param {object} props
 * @param {object} props.review { user_id, stars, comment, created_at, updated_at, author, helpful_count, my_vote }
 * @param {boolean} [props.mine]
 * @param {() => void} [props.onEdit] có: hiện nút Sửa (đánh giá của mình)
 * @param {(helpful: boolean | null) => void} [props.onVote]
 * @param {string} [props.emptyNote] chữ hiện khi không có nhận xét
 */
export default function DocReview({ review: r, mine = false, onEdit, onVote, emptyNote }) {
  const name = r.author?.full_name ?? 'Người dùng';
  const at = r.updated_at ?? r.created_at;
  const helpful = r.helpful_count ?? 0;
  const vote = (value) => onVote?.(r.my_vote === value ? null : value); // bấm lại lựa chọn đang chọn thì bỏ phiếu

  return (
    <li className={`lib-review-item ${mine ? 'is-mine' : ''}`}>
      <div className="d-flex align-items-center gap-2">
        <Link to={`/u/${r.user_id}`} className="flex-shrink-0 lh-1" aria-hidden="true" tabIndex={-1}>
          <Avatar src={r.author?.avatar_url} name={name} size={32} decorative />
        </Link>
        <Link to={`/u/${r.user_id}`} className="lib-review-name text-truncate">{name}</Link>
        {mine && <span className="lib-you-badge">Bạn</span>}
        {onEdit && (
          <button type="button" className="lib-review-edit ms-auto" onClick={onEdit}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" />
            </svg>
            Sửa
          </button>
        )}
      </div>

      <div className="lib-review-meta">
        <span className="lib-review-stars"><StarRating value={r.stars} /></span>
        {at && (
          <time dateTime={at} title={formatFullDateTime(at)}>
            {formatDate(at)}{r.updated_at && ' · đã chỉnh sửa'}
          </time>
        )}
      </div>

      {r.comment
        ? <p className="lib-review-text text-break">{r.comment}</p>
        : emptyNote && <p className="lib-review-text small text-muted fst-italic">{emptyNote}</p>}

      {r.comment && helpful > 0 && (
        <div className="lib-review-helpful-count">{helpful} người thấy đánh giá này hữu ích</div>
      )}
      {r.comment && !mine && onVote && (
        <div className="lib-review-vote">
          <span>Đánh giá này có hữu ích không?</span>
          <button type="button" className={`lib-vote-btn ${r.my_vote === true ? 'active' : ''}`}
            aria-pressed={r.my_vote === true} onClick={() => vote(true)}>Có</button>
          <button type="button" className={`lib-vote-btn ${r.my_vote === false ? 'active' : ''}`}
            aria-pressed={r.my_vote === false} onClick={() => vote(false)}>Không</button>
        </div>
      )}
    </li>
  );
}
