import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Button, Col, Container, Form, Row } from 'react-bootstrap';
import AsyncState from '../components/AsyncState.jsx';
import ErrorAlert from '../components/ErrorAlert.jsx';
import LoadMore from '../components/LoadMore.jsx';
import TeamupCard from '../components/TeamupCard.jsx';
import TeamupForm from '../components/TeamupForm.jsx';
import GroupIcon from '../components/GroupIcon.jsx';
import usePagedList from '../hooks/usePagedList.js';
import { api } from '../lib/api.js';
import { courseLabel, teamupStates } from '../lib/teamups.js';
import { useAuth } from '../context/AuthContext.jsx';

export default function Teamups() {
  const [params, setParams] = useSearchParams();
  const { profile } = useAuth();
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
  const groupId = params.get('group_id') ?? '';
  const status = params.get('status') ?? '';
  const q = params.get('q') ?? '';
  const [search, setSearch] = useState(q);
  const groups = usePagedList(() => api('/groups?type=course'), []);
  const mine = groups.items.filter((g) => g.my_status === 'approved');
  const courses = profile?.role === 'admin' ? groups.items : mine;
  const list = usePagedList((page) => {
    const query = new URLSearchParams({ page });
    if (groupId) query.set('group_id', groupId);
    if (status) query.set('status', status);
    if (q) query.set('q', q);
    return api('/teamups?' + query);
  }, [groupId, status, q]);

  useEffect(() => { setSearch(q); }, [q]);
  function filter(key, value) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next);
  }
  const filtered = Boolean(q || groupId || status);
  return (
    <Container className="page-wide py-4">
      <div className="d-flex justify-content-between align-items-center flex-wrap gap-3 mb-4">
        <div>
          <h1 className="h4 mb-1 d-flex align-items-center gap-2">
            <GroupIcon name="puzzle" size={23} className="text-primary" />Tìm đồng đội
          </h1>
          <p className="small text-body-secondary mb-0">Bài tuyển trong các nhóm học phần của bạn.</p>
        </div>
        {mine.length > 0 && <Button onClick={() => setCreating(true)}>Đăng bài tuyển</Button>}
      </div>
      <ErrorAlert error={groups.error} onRetry={groups.retry} />
      <Form onSubmit={(e) => { e.preventDefault(); filter('q', search.trim()); }} className="mb-4">
        <Row className="g-2">
          <Col md={5} className="d-flex gap-2">
            <Form.Control type="search" placeholder="Tên bài, vai trò, môn học…" aria-label="Từ khóa"
              value={search} maxLength={200} onChange={(e) => setSearch(e.target.value)} />
            <Button type="submit" variant="outline-primary">Tìm</Button>
          </Col>
          <Col md={4}>
            <Form.Select value={groupId} aria-label="Lọc học phần" onChange={(e) => filter('group_id', e.target.value)}>
              <option value="">Tất cả học phần</option>
              {courses.map((g) => <option key={g.id} value={g.id}>{courseLabel(g)}</option>)}
            </Form.Select>
          </Col>
          <Col md={3}>
            <Form.Select value={status} aria-label="Lọc trạng thái" onChange={(e) => filter('status', e.target.value)}>
              <option value="">Mọi trạng thái</option>
              {Object.entries(teamupStates).map(([key, s]) => <option value={key} key={key}>{s.label}</option>)}
            </Form.Select>
          </Col>
        </Row>
        {filtered && <Button className="px-0 pb-0" variant="link" size="sm"
          onClick={() => { setParams({}); setSearch(''); }}>Xóa bộ lọc</Button>}
      </Form>
      <AsyncState loading={list.loading} empty={!list.items.length} error={list.error} onRetry={list.retry}
        emptyTitle={filtered ? 'Không có bài phù hợp' : 'Chưa có bài tuyển'}
        emptyMessage={filtered ? 'Thử đổi từ khóa hoặc bộ lọc.' : mine.length
          ? 'Đăng bài để tìm đồng đội đầu tiên.' : 'Tham gia nhóm học phần để xem và đăng bài tuyển.'}
        emptyAction={!mine.length && <Button as={Link} to="/groups">Tìm nhóm học phần</Button>}>
        <div className="teamup-grid">
          {list.items.map((post) => <TeamupCard post={post} key={post.id} />)}
        </div>
        <LoadMore hasMore={list.hasMore} loading={list.loadingMore} onLoadMore={list.loadMore} />
      </AsyncState>
      {creating && <TeamupForm courses={mine} groupId={groupId} onHide={() => setCreating(false)}
        onSaved={(post) => navigate('/teamups/' + post.id)} />}
    </Container>
  );
}
