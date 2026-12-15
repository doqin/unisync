// Thanh tab của Góc học tập: Tập trung / Thống kê & Lịch sử / Xếp hạng – phụ trách: Minh Trọng.
import { NavLink } from 'react-router-dom';
import Icon from './Icon.jsx';

// Nhãn ngắn dùng trên điện thoại để cả ba tab vừa màn hình 360px.
const TABS = [
  ['/study', 'Tập trung', 'study'],
  ['/study/stats', 'Thống kê & Lịch sử', 'chart', 'Thống kê'],
  ['/study/leaderboard', 'Xếp hạng', 'trophy'],
];

export default function StudyTabs() {
  return (
    <nav className="study-tabs" aria-label="Góc học tập">
      {TABS.map(([to, label, icon, short]) => (
        <NavLink key={to} to={to} end className="study-tab">
          <Icon name={icon} size={20} />
          {short ? <>
            <span className="d-none d-sm-inline">{label}</span>
            <span className="d-sm-none">{short}</span>
          </> : <span>{label}</span>}
        </NavLink>
      ))}
    </nav>
  );
}
