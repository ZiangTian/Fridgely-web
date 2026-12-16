import { useState } from "react";
import type { WeekCount } from "./SettingsSheet";

const weekLabel = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });

const WIDTH = 320;
const HEIGHT = 170;
const PLOT_TOP = 10;
const PLOT_BOTTOM = 140;
const AXIS_LEFT = 24;
const GAP = 2;

/** Rounded top corners only: the data end, anchored to the baseline. */
function topRoundedBar(x: number, y: number, width: number, height: number, radius: number): string {
  const r = Math.min(radius, width / 2, height);
  return `M${x},${y + height}V${y + r}Q${x},${y} ${x + r},${y}H${x + width - r}Q${x + width},${y} ${x + width},${y + r}V${y + height}Z`;
}

/** Whole-number ticks that cover the largest week. */
function ticks(max: number): number[] {
  if (max <= 4) return Array.from({ length: max + 1 }, (_, i) => i);
  const step = Math.ceil(max / 4);
  const result: number[] = [];
  for (let value = 0; value <= max + step - 1; value += step) result.push(value);
  return result;
}

/**
 * Items used and tossed each week, stacked. Used sits on the baseline in the accent
 * green; tossed rests on top in a quiet grey, since this is information, never a score.
 */
export function WeeklyChart({ weeks, summary }: { weeks: WeekCount[]; summary: string }) {
  const [active, setActive] = useState<number | null>(null);
  const [showingTable, setShowingTable] = useState(false);

  const max = Math.max(1, ...weeks.map((week) => week.used + week.tossed));
  const scaleTicks = ticks(max);
  const top = scaleTicks[scaleTicks.length - 1] || 1;
  const y = (value: number) => PLOT_BOTTOM - (value / top) * (PLOT_BOTTOM - PLOT_TOP);
  const slot = (WIDTH - AXIS_LEFT) / weeks.length;
  const barWidth = Math.min(22, slot * 0.56);

  const activeWeek = active !== null ? weeks[active] : null;

  return (
    <div className="weekly-chart">
      <div className="chart-legend" aria-hidden="true">
        <span className="legend-item">
          <span className="legend-swatch chart-used" />
          Used
        </span>
        <span className="legend-item">
          <span className="legend-swatch chart-tossed" />
          Tossed
        </span>
      </div>

      <div className="chart-frame">
        <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label={summary} className="chart-svg">
          {scaleTicks.map((tick) => (
            <g key={tick}>
              <line x1={AXIS_LEFT} x2={WIDTH} y1={y(tick)} y2={y(tick)} className={tick === 0 ? "chart-baseline" : "chart-grid"} />
              <text x={AXIS_LEFT - 6} y={y(tick)} className="chart-tick" textAnchor="end" dominantBaseline="middle">
                {tick}
              </text>
            </g>
          ))}
          {weeks.map((week, index) => {
            const cx = AXIS_LEFT + slot * index + slot / 2;
            const x = cx - barWidth / 2;
            const usedTop = y(week.used);
            const usedHeight = PLOT_BOTTOM - usedTop;
            const tossedTop = y(week.used + week.tossed);
            const tossedHeight = usedTop - tossedTop - (week.used > 0 ? GAP : 0);
            // Every other week, counting back from the latest, so labels never collide.
            const showLabel = (weeks.length - 1 - index) % 2 === 0;
            return (
              <g key={week.week.getTime()}>
                {week.used > 0 ? (
                  <path
                    d={week.tossed > 0 ? `M${x},${PLOT_BOTTOM}V${usedTop}H${x + barWidth}V${PLOT_BOTTOM}Z` : topRoundedBar(x, usedTop, barWidth, usedHeight, 4)}
                    className={active === null || active === index ? "chart-used" : "chart-used is-dimmed"}
                  />
                ) : null}
                {week.tossed > 0 && tossedHeight > 0 ? (
                  <path d={topRoundedBar(x, tossedTop, barWidth, tossedHeight, 4)} className={active === null || active === index ? "chart-tossed" : "chart-tossed is-dimmed"} />
                ) : null}
                {showLabel ? (
                  <text x={cx} y={PLOT_BOTTOM + 18} className="chart-tick" textAnchor="middle">
                    {weekLabel.format(week.week)}
                  </text>
                ) : null}
                {/* Hit target: the whole column, wider than the bar. */}
                <rect
                  x={AXIS_LEFT + slot * index}
                  y={PLOT_TOP}
                  width={slot}
                  height={PLOT_BOTTOM - PLOT_TOP + 24}
                  fill="transparent"
                  tabIndex={0}
                  role="button"
                  aria-label={`Week of ${weekLabel.format(week.week)}: ${week.used} used, ${week.tossed} tossed`}
                  onPointerEnter={() => setActive(index)}
                  onPointerLeave={() => setActive(null)}
                  onFocus={() => setActive(index)}
                  onBlur={() => setActive(null)}
                  onClick={() => setActive(active === index ? null : index)}
                />
              </g>
            );
          })}
        </svg>

        {activeWeek ? (
          <div
            className="chart-tooltip"
            style={{ left: `${((AXIS_LEFT + slot * (active ?? 0) + slot / 2) / WIDTH) * 100}%` }}
            aria-hidden="true"
          >
            <div className="chart-tooltip-title">Week of {weekLabel.format(activeWeek.week)}</div>
            <div className="chart-tooltip-row">
              <span className="legend-swatch chart-used" />
              Used <strong>{activeWeek.used}</strong>
            </div>
            <div className="chart-tooltip-row">
              <span className="legend-swatch chart-tossed" />
              Tossed <strong>{activeWeek.tossed}</strong>
            </div>
          </div>
        ) : null}
      </div>

      <button type="button" className="button-plain chart-table-toggle" onClick={() => setShowingTable(!showingTable)} aria-expanded={showingTable}>
        {showingTable ? "Hide the table" : "Show as a table"}
      </button>
      {showingTable ? (
        <table className="chart-table">
          <thead>
            <tr>
              <th scope="col">Week of</th>
              <th scope="col">Used</th>
              <th scope="col">Tossed</th>
            </tr>
          </thead>
          <tbody>
            {weeks.map((week) => (
              <tr key={week.week.getTime()}>
                <th scope="row">{weekLabel.format(week.week)}</th>
                <td>{week.used}</td>
                <td>{week.tossed}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </div>
  );
}
