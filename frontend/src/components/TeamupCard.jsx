import { Badge, Card } from 'react-bootstrap';
import { Link } from 'react-router-dom';
import Avatar from './Avatar.jsx';
import { IconLabel } from './GroupIcon.jsx';
import { teamupStates } from '../lib/teamups.js';
import '../styles/groups.css';
import '../styles/teamups.css';

export default function TeamupCard({ post, detail = false, children }) {
  const state = teamupStates[post.status];
  const course = [post.group_code, post.group_name].filter(Boolean).join(' – ');
  return (
    <Card as="article" className={detail ? 'grp-hero-card' : 'grp-card h-100'}>
      <Card.Body className="d-flex flex-column gap-3 p-3 p-sm-4 text-break">
        <div className="d-flex justify-content-between align-items-start gap-2">
          {detail ? <Link to={'/groups/' + post.group_id + '?tab=teamups'} className="small fw-bold">{course}</Link>
            : <span className="small fw-bold text-primary-emphasis">{course}</span>}
          <Badge pill bg={state.color + '-subtle'} text={state.color + '-emphasis'}>
            <IconLabel name={state.icon}>{state.label}</IconLabel>
          </Badge>
        </div>
        <div>
          {detail ? <h1 className="h4">{post.title}</h1> : (
            <h2 className="h5"><Link className="stretched-link text-body text-decoration-none"
              to={'/teamups/' + post.id}>{post.title}</Link></h2>
          )}
          <p className={'mb-0 text-body-secondary teamup-copy' + (detail ? '' : ' grp-desc-clamp')}>{post.description}</p>
        </div>
        <div className="d-flex flex-wrap gap-2">
          {post.roles_needed.map((role) => (
            <span key={role} className="small fw-semibold bg-body-tertiary border rounded-2 px-2 py-1">{role}</span>
          ))}
        </div>
        <div className="mt-auto d-flex flex-wrap gap-2 gap-sm-3 small">
          <IconLabel name="members" className="fw-bold">
            {post.status === 'closed' ? 'Đã nhận ' + post.accepted_count : 'Còn ' + post.remaining + '/' + post.slots + ' chỗ'}
          </IconLabel>
          {post.deadline && <IconLabel name="calendar">
            Hạn {new Date(post.deadline).toLocaleString('vi-VN', { timeStyle: 'short', dateStyle: 'short' })}
          </IconLabel>}
        </div>
        <div className="d-flex align-items-center border-top pt-3 gap-2 small">
          <Avatar name={post.author?.full_name} src={post.author?.avatar_url} size={30} decorative />
          <span className="fw-semibold">{post.author?.full_name ?? 'Sinh viên'}</span>
          {!detail && <IconLabel className="ms-auto text-primary" name="arrowRight">Chi tiết</IconLabel>}
        </div>
        {children}
      </Card.Body>
    </Card>
  );
}
