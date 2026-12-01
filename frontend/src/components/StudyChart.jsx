// Biểu đồ thời gian học theo ngày trong 7/30 ngày gần nhất (FR-STU-06) – phụ trách: Minh Trọng.
import { useEffect, useMemo, useState } from 'react';
import { Button, ButtonGroup, Card, Table } from 'react-bootstrap';
import { BarController, BarElement, CategoryScale, Chart as ChartJS, LinearScale, Tooltip } from 'chart.js';
import { Chart } from 'react-chartjs-2';
import { formatDay, formatFullDay, minutesAxis } from '../lib/studyChart.js';
import { useTheme } from '../context/ThemeContext.jsx';
import { formatMinutes } from '../lib/time.js';

// Chỉ đăng ký phần cần dùng để gói tải về nhỏ hơn.
ChartJS.register(BarController, BarElement, CategoryScale, LinearScale, Tooltip);

const RANGES = [7, 30];

// Canvas không hiểu biến CSS nên phải đọc giá trị thật từ theme.css.
const cssVar = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

const readPalette = () => ({
  text: cssVar('--us-text-muted'), border: cssVar('--us-border'), bar: cssVar('--us-primary'), barHover: cssVar('--us-primary-active'),
});

/** @param {{ days: { date: string, minutes: number, sessions: number }[], summary: string }} props */
function DailyBars({ days, summary }) {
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
          backgroundColor: palette.bar,
          hoverBackgroundColor: palette.barHover,
          maxBarThickness: 24,
          borderRadius: { topLeft: 4, topRight: 4 },
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        // Đổi 7/30 ngày thì Chart.js dùng lại cột cũ và cho trượt ngang: giữa chừng cột nằm sai ngày.
        animation: false,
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
              title: ([item]) => formatFullDay(days[item.dataIndex].date),
              label: ({ dataIndex }) => `${formatMinutes(days[dataIndex].minutes)} · ${days[dataIndex].sessions} phiên`,
            },
          },
        },
      },
    };
  }, [days, palette]);

  return (
    <div className="study-chart">
      <Chart type="bar" data={data} options={options} role="img" aria-label={summary} />
    </div>
  );
}

/** @param {{ daily: { date: string, minutes: number, sessions: number }[] }} props 30 ngày gần nhất, cũ → mới */
export default function StudyChart({ daily }) {
  const [range, setRange] = useState(RANGES[0]);
  const days = useMemo(() => daily.slice(-range), [daily, range]);
  const total = days.reduce((sum, d) => sum + d.minutes, 0);
  const summary = `Tổng ${formatMinutes(total)} trong ${range} ngày gần nhất`;

  return (
    <section aria-labelledby="study-chart-title">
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
      <Card body>
        {total === 0 ? (
          <p className="text-body-secondary text-center py-5 mb-0">Chưa có phiên nào trong {range} ngày gần nhất.</p>
        ) : (
          <>
            <p className="text-body-secondary">{summary}</p>
            <DailyBars days={days} summary={`Biểu đồ cột. ${summary}. Số liệu từng ngày có trong bảng bên dưới.`} />
            <details className="mt-3">
              <summary>Xem bảng số liệu</summary>
              <Table size="sm" responsive className="study-table mt-2 mb-0">
                <thead><tr><th scope="col">Ngày</th><th scope="col">Thời gian</th><th scope="col">Số phiên</th></tr></thead>
                <tbody>
                  {[...days].reverse().map((d) => (
                    <tr key={d.date}>
                      <th scope="row" className="fw-normal">{formatFullDay(d.date)}</th>
                      <td>{formatMinutes(d.minutes)}</td>
                      <td>{d.sessions}</td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </details>
          </>
        )}
      </Card>
    </section>
  );
}
