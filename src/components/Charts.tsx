// Accessible SVG charts: the balance over time (one or more series) and income and payments per period.
//
// Each chart is one keyboard stop. The arrow keys (and Home and End) move between periods; the pointer does the same.
// The focused period is shown with a crosshair and a tooltip, and announced to screen readers. Every chart has a text
// summary and a "Show as table" view with all values, so nothing depends on seeing the colours.

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode, type RefObject } from 'react';
import { toDay } from '../domain/dates';
import { formatAxisAmount, formatMoney } from '../domain/money';
import type { CurrencyCode, Granularity, Language } from '../domain/types';
import { formatShortDate, periodLabel, shortPeriodLabel } from '../i18n/format';
import { useI18n } from '../i18n';

export interface ChartPeriod {
  key: string;
  start: string;
  end: string;
  year: number;
  number: number;
}

export interface BalanceSeries {
  id: string;
  name: string;
  /** Index into the chart colours, 0–7. */
  color: number;
  opening: number;
  /** End-of-day balances in date order; the balance holds between the dates. */
  daily: readonly { date: string; balance: number }[];
}

const HEIGHT = 260;
const MARGIN = { top: 16, right: 16, bottom: 30, left: 68 };

/** The width of an element, followed as it changes. */
function useWidth(fallback = 720): [RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => {
      const w = Math.round(entry?.contentRect.width ?? 0);
      if (w > 0) setWidth(w);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

/** Round axis steps: 1, 2 or 5 times a power of ten, about four steps over the range. */
export function niceTicks(min: number, max: number, count = 4): number[] {
  if (min === max) {
    min -= 100;
    max += 100;
  }
  const raw = (max - min) / count;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * power).find((s) => s >= raw) ?? 10 * power;
  const ticks: number[] = [];
  for (let v = Math.floor(min / step) * step; v <= max + step / 2; v += step) ticks.push(Math.round(v));
  if (ticks[ticks.length - 1]! < max) ticks.push(ticks[ticks.length - 1]! + step);
  return ticks;
}

function balanceAt(series: BalanceSeries, date: string): number {
  let balance = series.opening;
  for (const d of series.daily) {
    if (d.date > date) break;
    balance = d.balance;
  }
  return balance;
}

function lowestIn(series: BalanceSeries, start: string, end: string): { balance: number; date: string } {
  // The balance at the start of the period is the closing balance of the day before.
  let before = series.opening;
  for (const d of series.daily) {
    if (d.date >= start) break;
    before = d.balance;
  }
  let low = { balance: before, date: start };
  for (const d of series.daily) {
    if (d.date < start) continue;
    if (d.date > end) break;
    if (d.balance < low.balance) low = { balance: d.balance, date: d.date };
  }
  return low;
}

interface ShellProps {
  title: string;
  subtitle?: string;
  summary: string;
  periods: readonly ChartPeriod[];
  granularity: Granularity;
  /** The text of the tooltip and the announcement for a period. */
  describe: (index: number) => { label: string; lines: { name: string; value: string; color?: number }[] };
  /** The table view: column headers and one row per period. */
  table: { headers: string[]; rows: string[][] };
  legend?: { name: string; color: number; kind?: 'line' | 'bar' }[];
  /** Draws the chart for a width; `xOf` gives the centre of a period. */
  children: (args: { width: number; focus: number | null; plotWidth: number }) => ReactNode;
  /** The x position of the centre of a period, for the crosshair and pointer. */
  centerOf: (index: number, plotWidth: number) => number;
  indexAt: (x: number, plotWidth: number) => number;
}

function ChartShell({ title, subtitle, summary, periods, describe, table, legend, children, centerOf, indexAt }: ShellProps) {
  const { t } = useI18n();
  const [ref, width] = useWidth();
  const [focus, setFocus] = useState<number | null>(null);
  const [showTable, setShowTable] = useState(false);
  const titleId = useId();
  const hintId = useId();
  const plotWidth = Math.max(120, width - MARGIN.left - MARGIN.right);
  const last = periods.length - 1;

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (periods.length === 0) return;
    const current = focus ?? -1;
    let next: number | null = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = Math.min(last, current + 1);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = Math.max(0, current < 0 ? 0 : current - 1);
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = last;
    else if (e.key === 'Escape') {
      setFocus(null);
      return;
    }
    if (next !== null) {
      e.preventDefault();
      setFocus(next);
    }
  };

  const onPointer = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - box.left - MARGIN.left;
    if (periods.length > 0) setFocus(Math.max(0, Math.min(last, indexAt(x, plotWidth))));
  };

  const info = focus !== null && focus <= last ? describe(focus) : null;
  const tipLeft = focus !== null ? MARGIN.left + centerOf(focus, plotWidth) : 0;

  return (
    <figure className="chart">
      <div className="chart-head">
        <div>
          <h3 id={titleId} className="chart-title">
            {title}
          </h3>
          {subtitle && <p className="chart-subtitle">{subtitle}</p>}
        </div>
        {legend && legend.length > 0 && (
          <ul className="chart-legend">
            {legend.map((l) => (
              <li key={l.name}>
                <span className={`legend-key legend-${l.kind ?? 'line'} series-${l.color}`} aria-hidden />
                {l.name}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div
        ref={ref}
        className="chart-plot"
        tabIndex={0}
        role="group"
        aria-roledescription="chart"
        aria-labelledby={titleId}
        aria-describedby={hintId}
        onKeyDown={onKey}
        onFocus={() => focus === null && periods.length > 0 && setFocus(0)}
        onBlur={() => setFocus(null)}
        onPointerMove={onPointer}
        onPointerLeave={() => setFocus(null)}
      >
        <svg width={width} height={HEIGHT} viewBox={`0 0 ${width} ${HEIGHT}`} aria-hidden focusable="false">
          <g transform={`translate(${MARGIN.left},${MARGIN.top})`}>
            {children({ width, focus, plotWidth })}
            {focus !== null && <line className="crosshair" x1={centerOf(focus, plotWidth)} x2={centerOf(focus, plotWidth)} y1={0} y2={HEIGHT - MARGIN.top - MARGIN.bottom} />}
          </g>
        </svg>
        {info && (
          <div className={`chart-tip${tipLeft > width / 2 ? ' tip-left' : ''}`} style={{ left: tipLeft }} aria-hidden>
            <strong>{info.label}</strong>
            {info.lines.map((l) => (
              <span key={l.name} className="tip-line">
                {l.color !== undefined && <span className={`legend-key legend-line series-${l.color}`} />}
                <span>{l.name}</span>
                <span className="tip-value">{l.value}</span>
              </span>
            ))}
          </div>
        )}
      </div>
      <p id={hintId} className="visually-hidden">
        {summary} {t('chart.keyboard')}
      </p>
      <p className="visually-hidden" aria-live="polite">
        {info ? t('chart.point', { period: info.label, values: info.lines.map((l) => `${l.name} ${l.value}`).join(', ') }) : ''}
      </p>
      <button type="button" className="link-button chart-table-toggle" aria-expanded={showTable} onClick={() => setShowTable((s) => !s)}>
        {showTable ? t('common.hideTable') : t('common.showTable')}
      </button>
      {showTable && (
        <div className="table-wrap">
          <table className="data-table chart-table">
            <caption className="visually-hidden">{title}</caption>
            <thead>
              <tr>
                {table.headers.map((h, i) => (
                  <th key={h} scope="col" className={i > 0 ? 'num' : undefined}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.rows.map((row, r) => (
                <tr key={periods[r]?.key ?? r}>
                  {row.map((cell, i) =>
                    i === 0 ? (
                      <th key={i} scope="row">
                        {cell}
                      </th>
                    ) : (
                      <td key={i} className="num">
                        {cell}
                      </td>
                    ),
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </figure>
  );
}

function yScale(values: number[]) {
  const ticks = niceTicks(Math.min(0, ...values), Math.max(0, ...values));
  const lo = ticks[0]!;
  const hi = ticks[ticks.length - 1]!;
  const h = HEIGHT - MARGIN.top - MARGIN.bottom;
  return { ticks, y: (v: number) => h - ((v - lo) / (hi - lo || 1)) * h, h };
}

/** Period labels on the x axis, thinned out so that they do not overlap. */
function xLabels(periods: readonly ChartPeriod[], granularity: Granularity, language: Language, plotWidth: number, centerOf: (i: number) => number) {
  const every = Math.max(1, Math.ceil((periods.length * 58) / plotWidth));
  return periods.map((p, i) =>
    i % every === 0 ? (
      <text key={p.key} className="axis-label" x={centerOf(i)} y={HEIGHT - MARGIN.top - MARGIN.bottom + 18} textAnchor="middle">
        {shortPeriodLabel(p, granularity, language)}
      </text>
    ) : null,
  );
}

function YAxis({ ticks, y, width, language, zero }: { ticks: number[]; y: (v: number) => number; width: number; language: Language; zero?: boolean }) {
  return (
    <g>
      {ticks.map((v) => (
        <g key={v}>
          <line className={v === 0 && zero ? 'axis-zero' : 'gridline'} x1={0} x2={width} y1={y(v)} y2={y(v)} />
          <text className="axis-label" x={-8} y={y(v) + 4} textAnchor="end">
            {formatAxisAmount(v, language)}
          </text>
        </g>
      ))}
    </g>
  );
}

interface BalanceChartProps {
  title: string;
  subtitle?: string;
  series: readonly BalanceSeries[];
  periods: readonly ChartPeriod[];
  granularity: Granularity;
  currency: CurrencyCode;
  start: string;
  end: string;
  minimum?: number;
  today?: string;
  /** Extra lines of the tooltip for a period, for a single series (income and payments). */
  extra?: (index: number) => { name: string; value: string }[];
}

/** The balance over time: a step line per series, with the zero line, the minimum balance and the lowest point. */
export function BalanceChart({ title, subtitle, series, periods, granularity, currency, start, end, minimum = 0, today, extra }: BalanceChartProps) {
  const { t, language } = useI18n();
  const money = (v: number) => formatMoney(v, currency, language);
  const first = toDay(start);
  const days = toDay(end) - first + 1;

  const stats = useMemo(
    () =>
      series.map((s) => {
        const closings = periods.map((p) => balanceAt(s, p.end));
        const lows = periods.map((p) => lowestIn(s, p.start, p.end));
        let lowest = { balance: s.opening, date: start };
        for (const d of s.daily) if (d.balance < lowest.balance) lowest = { balance: d.balance, date: d.date };
        return { closings, lows, lowest };
      }),
    [series, periods, start],
  );

  const values = series.flatMap((s) => [s.opening, ...s.daily.map((d) => d.balance)]);
  if (minimum > 0) values.push(minimum);
  const { ticks, y, h } = yScale(values);

  const xDay = (day: number, plotWidth: number) => ((day - first) / days) * plotWidth;
  const centerOf = (i: number, plotWidth: number) => {
    const p = periods[i]!;
    return (xDay(toDay(p.start), plotWidth) + xDay(toDay(p.end) + 1, plotWidth)) / 2;
  };
  const indexAt = (x: number, plotWidth: number) => {
    const day = first + Math.floor((x / plotWidth) * days);
    const i = periods.findIndex((p) => toDay(p.end) >= day);
    return i < 0 ? periods.length - 1 : i;
  };

  const single = series.length === 1;
  const describe = (i: number) => {
    const p = periods[i]!;
    const lines: { name: string; value: string; color?: number }[] = [];
    series.forEach((s, n) => {
      if (single) {
        lines.push({ name: t('chart.closing'), value: money(stats[n]!.closings[i]!) });
        const low = stats[n]!.lows[i]!;
        lines.push({ name: t('chart.lowest'), value: `${money(low.balance)} (${formatShortDate(low.date, language)})` });
      } else {
        lines.push({ name: s.name, value: money(stats[n]!.closings[i]!), color: s.color });
      }
    });
    if (single && extra) lines.push(...extra(i));
    return { label: periodLabel(p, granularity, language), lines };
  };

  const summary = (() => {
    const s = stats[0];
    if (!s || periods.length === 0) return title;
    let hi = 0;
    let lo = 0;
    s.closings.forEach((v, i) => {
      if (v > s.closings[hi]!) hi = i;
      if (s.lows[i]!.balance < s.lows[lo]!.balance) lo = i;
    });
    return t('chart.summary', {
      title: series.length === 1 ? title : `${title} (${series[0]!.name})`,
      first: periodLabel(periods[0]!, granularity, language),
      last: periodLabel(periods[periods.length - 1]!, granularity, language),
      lowest: money(s.lows[lo]!.balance),
      lowestPeriod: periodLabel(periods[lo]!, granularity, language),
      highest: money(s.closings[hi]!),
      highestPeriod: periodLabel(periods[hi]!, granularity, language),
    });
  })();

  const table = {
    headers: [t('common.period'), ...series.flatMap((s) => (single ? [t('chart.closing'), t('chart.lowest')] : [s.name]))],
    rows: periods.map((p, i) => [
      periodLabel(p, granularity, language),
      ...series.flatMap((_s, n) => (single ? [money(stats[n]!.closings[i]!), money(stats[n]!.lows[i]!.balance)] : [money(stats[n]!.closings[i]!)])),
    ]),
  };

  return (
    <ChartShell
      title={title}
      subtitle={subtitle}
      summary={summary}
      periods={periods}
      granularity={granularity}
      describe={describe}
      table={table}
      legend={single ? undefined : series.map((s) => ({ name: s.name, color: s.color }))}
      centerOf={centerOf}
      indexAt={indexAt}
    >
      {({ plotWidth, focus }) => {
        const zeroY = y(0);
        const paths = series.map((s) => {
          let d = `M${xDay(first, plotWidth)},${y(s.opening)}`;
          for (const point of s.daily) {
            d += `H${xDay(toDay(point.date), plotWidth)}V${y(point.balance)}`;
          }
          d += `H${xDay(first + days, plotWidth)}`;
          return d;
        });
        const lowest = single ? stats[0]!.lowest : null;
        const todayX = today && today >= start && today <= end ? xDay(toDay(today), plotWidth) : null;
        return (
          <>
            {ticks[0]! < 0 && <rect className="below-zero" x={0} y={zeroY} width={plotWidth} height={h - zeroY} />}
            <YAxis ticks={ticks} y={y} width={plotWidth} language={language} zero />
            {minimum > 0 && (
              <g>
                <line className="minimum-line" x1={0} x2={plotWidth} y1={y(minimum)} y2={y(minimum)} />
                <text className="chart-note" x={plotWidth - 4} y={y(minimum) - 5} textAnchor="end">
                  {t('chart.minimum', { amount: formatMoney(minimum, currency, language, false) })}
                </text>
              </g>
            )}
            {todayX !== null && (
              <g>
                <line className="today-line" x1={todayX} x2={todayX} y1={0} y2={h} />
                <text className="chart-note" x={todayX + 4} y={10}>
                  {t('chart.today')}
                </text>
              </g>
            )}
            {single && <path className="series-area series-0-fill" d={`${paths[0]}V${zeroY}H${xDay(first, plotWidth)}Z`} />}
            {paths.map((d, n) => (
              <path key={series[n]!.id} className={`series-line series-${series[n]!.color}`} d={d} />
            ))}
            {xLabels(periods, granularity, language, plotWidth, (i) => centerOf(i, plotWidth))}
            {focus !== null &&
              series.map((s, n) => (
                <circle key={s.id} className={`focus-dot series-${s.color}-fill`} cx={centerOf(focus, plotWidth)} cy={y(stats[n]!.closings[focus]!)} r={4.5} />
              ))}
            {lowest && (
              <g>
                <circle
                  className={lowest.balance < 0 ? 'low-dot critical' : 'low-dot'}
                  cx={xDay(toDay(lowest.date), plotWidth) + 2}
                  cy={y(lowest.balance)}
                  r={5}
                />
                <text
                  className="chart-note strong"
                  x={Math.min(plotWidth - 4, Math.max(4, xDay(toDay(lowest.date), plotWidth) + 10))}
                  y={Math.min(h - 6, y(lowest.balance) + 18)}
                  textAnchor={xDay(toDay(lowest.date), plotWidth) > plotWidth * 0.7 ? 'end' : 'start'}
                >
                  {`${t('chart.lowest')} ${formatMoney(lowest.balance, currency, language, false)} (${formatShortDate(lowest.date, language)})`}
                </text>
              </g>
            )}
          </>
        );
      }}
    </ChartShell>
  );
}

interface FlowChartProps {
  title: string;
  subtitle?: string;
  periods: readonly (ChartPeriod & { inflow: number; outflow: number })[];
  granularity: Granularity;
  currency: CurrencyCode;
}

/** Income and payments per period, side by side. */
export function FlowChart({ title, subtitle, periods, granularity, currency }: FlowChartProps) {
  const { t, language } = useI18n();
  const money = (v: number) => formatMoney(v, currency, language);
  const { ticks, y, h } = yScale(periods.flatMap((p) => [p.inflow, p.outflow]));
  const slot = (plotWidth: number) => plotWidth / Math.max(1, periods.length);
  const centerOf = (i: number, plotWidth: number) => (i + 0.5) * slot(plotWidth);
  const indexAt = (x: number, plotWidth: number) => Math.floor(x / slot(plotWidth));
  const totalIn = periods.reduce((s, p) => s + p.inflow, 0);
  const totalOut = periods.reduce((s, p) => s + p.outflow, 0);

  return (
    <ChartShell
      title={title}
      subtitle={subtitle}
      summary={t('chart.flowSummary', { title, income: money(totalIn), payments: money(totalOut), count: periods.length })}
      periods={periods}
      granularity={granularity}
      describe={(i) => ({
        label: periodLabel(periods[i]!, granularity, language),
        lines: [
          { name: t('common.incomes'), value: money(periods[i]!.inflow), color: 0 },
          { name: t('common.payments'), value: money(periods[i]!.outflow), color: 1 },
          { name: t('forecast.net'), value: money(periods[i]!.inflow - periods[i]!.outflow) },
        ],
      })}
      table={{
        headers: [t('common.period'), t('common.incomes'), t('common.payments'), t('forecast.net')],
        rows: periods.map((p) => [periodLabel(p, granularity, language), money(p.inflow), money(p.outflow), money(p.inflow - p.outflow)]),
      }}
      legend={[
        { name: t('common.incomes'), color: 0, kind: 'bar' },
        { name: t('common.payments'), color: 1, kind: 'bar' },
      ]}
      centerOf={centerOf}
      indexAt={indexAt}
    >
      {({ plotWidth, focus }) => {
        const s = slot(plotWidth);
        const bar = Math.max(2, Math.min(24, (s - 6) / 2 - 1));
        const rounded = (x: number, top: number, width: number) => {
          const height = h - top;
          if (height <= 0) return '';
          const r = Math.min(4, width / 2, height);
          return `M${x},${h}V${top + r}Q${x},${top} ${x + r},${top}H${x + width - r}Q${x + width},${top} ${x + width},${top + r}V${h}Z`;
        };
        return (
          <>
            <YAxis ticks={ticks} y={y} width={plotWidth} language={language} />
            {focus !== null && <rect className="focus-band" x={focus * s} y={0} width={s} height={h} />}
            {periods.map((p, i) => {
              const c = centerOf(i, plotWidth);
              return (
                <g key={p.key}>
                  <path className="series-bar series-0-fill" d={rounded(c - bar - 1, y(p.inflow), bar)} />
                  <path className="series-bar series-1-fill" d={rounded(c + 1, y(p.outflow), bar)} />
                </g>
              );
            })}
            <line className="axis-zero" x1={0} x2={plotWidth} y1={y(0)} y2={y(0)} />
            {xLabels(periods, granularity, language, plotWidth, (i) => centerOf(i, plotWidth))}
          </>
        );
      }}
    </ChartShell>
  );
}
