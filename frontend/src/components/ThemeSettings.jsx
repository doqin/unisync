// Mục "Giao diện" trong trang cài đặt: chọn sáng / tối / theo hệ thống.
import { Card, Form } from 'react-bootstrap';
import { useTheme } from '../context/ThemeContext.jsx';

const OPTIONS = [
  ['system', 'Theo hệ thống', 'Tự đổi sáng/tối theo thiết bị của bạn.'],
  ['light', 'Sáng', 'Luôn dùng giao diện sáng.'],
  ['dark', 'Tối', 'Luôn dùng giao diện tối.'],
];

export default function ThemeSettings() {
  const { mode, resolved, setMode } = useTheme();
  return (
    <Card body className="mb-4">
      <h2 className="h5 mb-1">Giao diện</h2>
      <p className="text-body-secondary small mb-3">
        Lựa chọn này chỉ lưu trên trình duyệt này.
        {mode === 'system' && <> Hiện đang dùng giao diện {resolved === 'dark' ? 'tối' : 'sáng'}.</>}
      </p>
      <fieldset>
        <legend className="visually-hidden">Chủ đề giao diện</legend>
        {OPTIONS.map(([value, label, hint]) => (
          <Form.Check
            key={value}
            type="radio"
            id={`theme-${value}`}
            name="theme"
            className="mb-2"
            checked={mode === value}
            onChange={() => setMode(value)}
            label={<><span className="fw-semibold">{label}</span><span className="d-block small text-body-secondary">{hint}</span></>}
          />
        ))}
      </fieldset>
    </Card>
  );
}
