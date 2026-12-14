// Bảng xếp hạng thời gian học giữa các thành viên cùng nhóm (FR-STU-09) – phụ trách: Minh Trọng.
// Nhóm và kỳ (tuần/tháng) nằm trên URL (?group=&period=) để chia sẻ và quay lại được.
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Button, ButtonGroup, Card, Container, Form } from 'react-bootstrap';
import AsyncState from '../components/AsyncState.jsx';
import Avatar from '../components/Avatar.jsx';
import StudyTabs from '../components/StudyTabs.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { api } from '../lib/api.js';
import { formatMinutes } from '../lib/time.js';
import '../styles/study.css';

const PERIODS = [['week', 'Tuần này'], ['month', 'Tháng này']];
const PERIOD_TEXT = { week: 'tuần này', month: 'tháng này' };

const groupLabel = (g) => [g.code, g.name].filter(Boolean).join(' – ');

function BoardRow({ item, isMe }) {
  return (
    <li className={`study-board-row${isMe ? ' is-me' : ''}`} aria-current={isMe ? 'true' : undefined}>
      <span className={`study-board-rank${item.rank <= 3 ? ` is-top is-top-${item.rank}` : ''}`}>
        <span className="visually-hidden">Hạng </span>{item.rank}
      </span>
      <Avatar src={item.user.avatar_url} name={item.user.full_name} size={40} className="study-board-avatar" decorative />
      <span className="study-board-name">
        <Link to={`/u/${item.user.id}`} className="text-reset text-decoration-none fw-semibold text-break">
          {item.user.full_name}
        </Link>
        {isMe && <span className="study-board-me">Bạn</span>}
      </span>
      <span className="study-board-time">
        <strong>{formatMinutes(item.minutes)}</strong>
        <span className="small text-body-secondary">{item.sessions} phiên</span>
      </span>
    </li>
  );
}

export default function StudyLeaderboard() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const period = params.get('period') === 'month' ? 'month' : 'week';
  const [groups, setGroups] = useState(null);
  const [groupsError, setGroupsError] = useState(null);
  const [groupsKey, setGroupsKey] = useState(0);
  const [board, setBoard] = useState(null);
  const [boardError, setBoardError] = useState(null);
  const [boardKey, setBoardKey] = useState(0);

  useEffect(() => {
    let alive = true;
    setGroupsError(null);
    api('/groups?mine=1')
      .then((res) => alive && setGroups((res.items ?? []).filter((g) => g.my_status === 'approved')))
      .catch((e) => alive && setGroupsError(e));
    return () => { alive = false; };
  }, [groupsKey]);

  const groupId = groups?.some((g) => g.id === params.get('group')) ? params.get('group') : groups?.[0]?.id;

  useEffect(() => {
    if (!groupId) return undefined;
    let alive = true;
    setBoard(null);
    setBoardError(null);
    api(`/study/leaderboard?${new URLSearchParams({ group_id: groupId, period })}`)
      .then((res) => alive && setBoard(res))
      .catch((e) => alive && setBoardError(e));
    return () => { alive = false; };
  }, [groupId, period, boardKey]);

  const update = (key, value) => {
    const next = new URLSearchParams(params);
    next.set(key, value);
    setParams(next, { replace: true });
  };

  const meShown = board?.items.some((i) => i.user.id === user.id);

  return (
    <Container className="page-wide study-page py-4">
      <h1 className="visually-hidden">Bảng xếp hạng thời gian học</h1>
      <StudyTabs />
      <AsyncState loading={!groups && !groupsError} error={groupsError} onRetry={() => setGroupsKey((k) => k + 1)}
        errorTitle="Không tải được danh sách nhóm" empty={groups?.length === 0}
        emptyTitle="Bạn chưa tham gia nhóm nào"
        emptyMessage="Tham gia nhóm học phần hoặc nhóm ngành để so thời gian học với các bạn cùng nhóm."
        emptyAction={<Button as={Link} to="/groups">Tìm nhóm</Button>}>
        {groups && groupId && (
          <Card body as="section" aria-labelledby="study-board-title" className="study-board-card">
            <div className="study-board-head">
              <h2 id="study-board-title" className="h5 mb-0">Xếp hạng {PERIOD_TEXT[period]}</h2>
              <ButtonGroup aria-label="Khoảng thời gian">
                {PERIODS.map(([key, label]) => (
                  <Button key={key} variant={key === period ? 'primary' : 'outline-primary'} aria-pressed={key === period}
                    onClick={() => update('period', key)}>
                    {label}
                  </Button>
                ))}
              </ButtonGroup>
            </div>
            <Form.Group controlId="study-board-group" className="mb-3">
              <Form.Label className="small fw-semibold">Nhóm</Form.Label>
              <Form.Select value={groupId} onChange={(e) => update('group', e.target.value)}>
                {groups.map((g) => <option key={g.id} value={g.id}>{groupLabel(g)}</option>)}
              </Form.Select>
            </Form.Group>

            <AsyncState loading={!board && !boardError} error={boardError} onRetry={() => setBoardKey((k) => k + 1)}
              errorTitle="Không tải được bảng xếp hạng" empty={board?.items.length === 0}
              emptyTitle={`Chưa ai trong nhóm học ${PERIOD_TEXT[period]}`}
              emptyMessage="Hoàn thành một phiên Pomodoro để là người đầu tiên lên bảng."
              emptyAction={<Button as={Link} to="/study">Bắt đầu học</Button>}>
              {board && (
                <>
                  <ol className="study-board" aria-label={`Xếp hạng ${PERIOD_TEXT[period]}`}>
                    {board.items.map((item) => <BoardRow key={item.user.id} item={item} isMe={item.user.id === user.id} />)}
                  </ol>
                  {board.me && !meShown && (
                    <p className="study-board-mine mb-0">
                      {board.me.rank
                        ? <>Bạn đứng hạng <strong>{board.me.rank}</strong>/{board.total} với {formatMinutes(board.me.minutes)}.</>
                        : <>Bạn chưa có phiên nào {PERIOD_TEXT[period]}. <Link to="/study">Học một phiên</Link> để lên bảng.</>}
                    </p>
                  )}
                  <p className="small text-body-secondary mb-0 mt-3">
                    Chỉ tính thành viên đã được duyệt và có học. Tính theo giờ Việt Nam, tuần bắt đầu từ thứ Hai.
                  </p>
                </>
              )}
            </AsyncState>
          </Card>
        )}
      </AsyncState>
    </Container>
  );
}
