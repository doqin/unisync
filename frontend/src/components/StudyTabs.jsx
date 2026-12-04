// Thanh tab của Góc học tập: Tập trung / Thống kê & Lịch sử – phụ trách: Minh Trọng.
import { NavLink } from 'react-router-dom';
import Icon from './Icon.jsx';

const TABS = [
  ['/study', 'Tập trung', 'study'],
  ['/study/stats', 'Thống kê & Lịch sử', 'chart'],
];

export default function StudyTabs() {
  return (
    <nav className="study-tabs" aria-label="Góc học tập">
      {TABS.map(([to, label, icon]) => (
        <NavLink key={to} to={to} end className="study-tab">
          <Icon name={icon} size={20} />
          <span>{label}</span>
        </NavLink>
      ))}
    </nav>
  );
}
