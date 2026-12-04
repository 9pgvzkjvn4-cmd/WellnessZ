import type { Chart } from '../api/types';
import { useI18n } from '../i18n';
import { layoutBars } from '../lib/charts';
import { Chip } from './ui';

/** Horizontal bar chart drawn in SVG (no chart library). The axis reads left to right in every language. */
export function BarChart({ chart, unit, id }: { chart: Chart; unit?: string; id: string }) {
  const { t } = useI18n();
  const labelWidth = 170;
  const plot = 300;
  const row = 28;
  const { bars, height, ticks } = layoutBars(chart.items, plot, row);
  const width = labelWidth + plot + 60;
  const x0 = labelWidth;
  const trim = (s: string) => (s.length > 24 ? s.slice(0, 23) + '…' : s);

  return (
    <figure className="chart" aria-labelledby={`${id}-title`}>
      <figcaption id={`${id}-title`}>
        <span>{chart.title}</span> {chart.isSample && <Chip tone="warn">{t('common.sample')}</Chip>}
      </figcaption>
      {chart.items.length === 0 ? (
        <p className="muted">No data yet.</p>
      ) : (
        <svg className="chart-svg" viewBox={`0 0 ${width} ${height + 24}`} role="img" aria-label={`${chart.title}. ${chart.items.map(i => `${i.label}: ${i.count}`).join('; ')}`}>
          {ticks.map(tk => (
            <g key={tk.value}>
              <line x1={x0 + tk.x} x2={x0 + tk.x} y1={0} y2={height} className="chart-grid" />
              <text x={x0 + tk.x} y={height + 16} className="chart-tick" textAnchor="middle">{tk.value}</text>
            </g>
          ))}
          {bars.map(b => (
            <g key={b.label}>
              <text x={labelWidth - 8} y={b.y + row / 2 + 4} className="chart-label" textAnchor="end">
                <title>{b.label}</title>{trim(b.label)}
              </text>
              <rect x={x0} y={b.y + 5} width={Math.max(b.width, 1)} height={row - 10} rx={3} className="chart-bar" />
              <text x={x0 + b.width + 6} y={b.y + row / 2 + 4} className="chart-value" textAnchor="start">{b.value}{unit ?? ''}</text>
            </g>
          ))}
        </svg>
      )}
    </figure>
  );
}
