// Thẻ mục tiêu mỗi ngày ở trang thống kê học tập (FR-STU-08) – phụ trách: Minh Trọng.
import { useState } from 'react';
import { Button, Card, Modal } from 'react-bootstrap';
import StudyGoalBar from './StudyGoalBar.jsx';
import StudyGoalSettings from './StudyGoalSettings.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { weekGoalDays } from '../lib/studyStats.js';

/** @param {{ daily: { date: string, minutes: number }[] }} props 30 ngày gần nhất, cũ → mới */
export default function StudyGoalCard({ daily }) {
  const goal = useAuth().profile?.study_daily_goal ?? null;
  const [editing, setEditing] = useState(false);
  const week = goal ? weekGoalDays(daily, goal) : null;

  return (
    <Card body as="section" aria-labelledby="study-goal-title" className="mb-4">
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <h2 id="study-goal-title" className="h5 mb-0">Mục tiêu mỗi ngày</h2>
        <Button size="sm" variant="outline-primary" onClick={() => setEditing(true)}>
          {goal ? 'Đổi mục tiêu' : 'Đặt mục tiêu'}
        </Button>
      </div>
      {goal ? (
        <>
          <StudyGoalBar minutes={daily.at(-1).minutes} goal={goal} />
          <p className="small text-body-secondary mb-0 mt-2">
            Tuần này đạt mục tiêu <strong>{week.met}/{week.elapsed}</strong> ngày.
          </p>
        </>
      ) : (
        <p className="text-body-secondary mb-0">Đặt số phút muốn tập trung mỗi ngày để theo dõi tiến độ.</p>
      )}

      <Modal show={editing} onHide={() => setEditing(false)} centered>
        <Modal.Header closeButton closeLabel="Đóng">
          <Modal.Title as="h2" className="h5">Mục tiêu mỗi ngày</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <StudyGoalSettings className="study-modal-section" onSaved={() => setEditing(false)} />
        </Modal.Body>
      </Modal>
    </Card>
  );
}
