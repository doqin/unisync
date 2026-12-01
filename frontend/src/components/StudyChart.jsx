// Biểu đồ thời gian học theo ngày trong 7/30 ngày gần nhất (FR-STU-06) – phụ trách: Minh Trọng.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, ButtonGroup, Card } from 'react-bootstrap';
import { BarController, BarElement, CategoryScale, Chart as ChartJS, LinearScale, Tooltip } from 'chart.js';
import { Chart } from 'react-chartjs-2';
import StudyTable from './StudyTable.jsx';
import { formatDay, formatFullDay, minutesAxis } from '../lib/studyChart.js';
import { busiestDay } from '../lib/studyStats.js';
import { useTheme } from '../context/ThemeContext.jsx';
import { formatMinutes } from '../lib/time.js';

// Chỉ đăng ký phần cần dùng để gói tải về nhỏ hơn.
ChartJS.register(BarController, BarElement, CategoryScale, LinearScale, Tooltip);

const RANGES = [7, 30];

// Canvas không hiểu biến CSS nên phải đọc giá trị thật từ theme.css và study.css.
const cssVar = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

const readPalette = () => ({
  text: cssVar('--us-text-muted'), border: cssVar('--us-border'), bar: cssVar('--study-bar'),
  barToday: cssVar('--study-bar-today'), barHover: cssVar('--us-primary-active'),
});

const GROW_MS = 800; // mỗi cột nhô lên trong ngần này
const STAGGER_MS = 400; // cột cuối bắt đầu sau cột đầu ngần này, dù là 7 hay 30 cột

const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** true từ lần đầu khung hiện ra trên màn hình: trên điện thoại biểu đồ nằm dưới, vẽ sớm thì không ai thấy hiệu ứng. */
function useSeen(ref) {
  const [seen, setSeen] = useState(() => prefersReducedMotion() || !('IntersectionObserver' in window));
  useEffect(() => {
    if (seen) return undefined;
    const observer = new IntersectionObserver(([entry]) => entry.isIntersecting && setSeen(true), { threshold: 0.3 });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [ref, seen]);
  return seen;
}

/** @param {{ days: { date: string, minutes: number, sessions: number }[], summary: string }} props */
function DailyBars({ days, summary }) {
  const frame = useRef(null);
  const seen = useSeen(frame);
  // Màu đọc một lần từ CSS; đổi sáng/tối thì đọc lại để biểu đồ đổi màu theo.
  const { resolved } = useTheme();
  const [palette, setPalette] = useState(() => readPalette());
  useEffect(() => { setPalette(readPalette()); }, [resolved]);

  const { data, options } = useMemo(() => {
    const axis = minutesAxis(Math.max(...days.map((d) => d.minutes)));
    const text = palette.text;
    const font = { family: cssVar('--bs-body-font-family') };
    return {
      data: {
        labels: days.map((d) => formatDay(d.date)),
        datasets: [{
          data: days.map((d) => d.minutes),
          // Ngày cuối luôn là hôm nay.
          backgroundColor: days.map((_, i) => (i === days.length - 1 ? palette.barToday : palette.bar)),
          hoverBackgroundColor: palette.barHover,
          maxBarThickness: 24,
          borderRadius: { topLeft: 4, topRight: 4 },
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        // Cột nhô từ dưới lên, lần lượt từ trái sang phải. Chỉ dữ liệu mới có độ trễ; rê chuột và tooltip thì không.
        animation: prefersReducedMotion() ? false : {
          duration: GROW_MS,
          easing: 'easeOutCubic',
          delay: ({ type, mode, dataIndex }) =>
            (type === 'data' && mode === 'default' ? (dataIndex / days.length) * STAGGER_MS : 0),
        },
        animations: { colors: false }, // rê chuột hoặc đổi sáng/tối thì đổi màu ngay
        // Rê vào bất kỳ đâu trong cột ngày là hiện số, không cần trúng thanh (thanh có thể rất thấp).
        interaction: { mode: 'index', intersect: false },
        scales: {
          x: {
            grid: { display: false },
            border: { color: palette.border },
            ticks: { color: text, font, maxRotation: 0, autoSkipPadding: 12 },
          },
          y: {
            min: 0,
            max: axis.max,
            grid: { color: palette.border },
            border: { display: false },
            ticks: { color: text, font, stepSize: axis.step, callback: axis.format },
          },
        },
        plugins: {
          tooltip: {
            displayColors: false,
            titleFont: font,
            bodyFont: font,
            callbacks: {
              title: ([{ dataIndex }]) =>
                `${formatFullDay(days[dataIndex].date)}${dataIndex === days.length - 1 ? ' (hôm nay)' : ''}`,
              label: ({ dataIndex }) => `${formatMinutes(days[dataIndex].minutes)} · ${days[dataIndex].sessions} phiên`,
            },
          },
        },
      },
    };
  }, [days, palette]);

  return (
    <div ref={frame} className="study-chart" role="img" aria-label={summary}>
      {/* `key`: đổi 7/30 ngày thì tạo biểu đồ mới. Dùng lại cột cũ sẽ bị trượt ngang, giữa chừng cột nằm sai ngày. */}
      {seen && <Chart key={days.length} type="bar" data={data} options={options} />}
    </div>
  );
}

/** @param {{ daily: { date: string, minutes: number, sessions: number }[] }} props 30 ngày gần nhất, cũ → mới */
export default function StudyChart({ daily }) {
  const [range, setRange] = useState(RANGES[0]);
  const days = useMemo(() => daily.slice(-range), [daily, range]);
  const total = days.reduce((sum, d) => sum + d.minutes, 0);
  const summary = `Tổng ${formatMinutes(total)} trong ${range} ngày gần nhất`;
  const busiest = busiestDay(days);
  const today = days.at(-1);

  return (
    <Card body as="section" aria-labelledby="study-chart-title">
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <h2 id="study-chart-title" className="h5 mb-0">Thời gian học theo ngày</h2>
        <ButtonGroup aria-label="Khoảng thời gian">
          {RANGES.map((n) => (
            <Button key={n} variant={n === range ? 'primary' : 'outline-primary'} aria-pressed={n === range}
              onClick={() => setRange(n)}>
              {n} ngày
            </Button>
          ))}
        </ButtonGroup>
      </div>
      {total === 0 ? (
        <p className="text-body-secondary text-center py-5 mb-0">Chưa có phiên nào trong {range} ngày gần nhất.</p>
      ) : (
        <>
          <p className="text-body-secondary mb-2">
            {summary}. Học nhiều nhất: {formatFullDay(busiest.date)} ({formatMinutes(busiest.minutes)}).
          </p>
          {today.minutes > 0 && (
            <ul className="study-legend">
              <li className="is-today">Hôm nay</li>
              <li>Các ngày khác</li>
            </ul>
          )}
          <DailyBars days={days} summary={`Biểu đồ cột. ${summary}. Số liệu từng ngày có trong bảng bên dưới.`} />
          <StudyTable days={days} />
        </>
      )}
    </Card>
  );
}
