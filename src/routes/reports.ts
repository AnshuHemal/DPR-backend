import { Router } from 'express';

import { requireAuth } from '../middleware/auth.js';
import { ProductionLog } from '../models/ProductionLog.js';

const router = Router();
router.use(requireAuth);

const MAX_RANGE_DAYS = 366;

const isRealDate = (s: unknown): s is string => {
  if (typeof s !== 'string') return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
};

const dayNumber = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / 86_400_000;
};

interface LogRow {
  date: string;
  machineId: { toString(): string };
  machineName: string;
  dieId: { toString(): string };
  productName: string;
  size: string;
  type: string;
  color: string;
  shots: number;
  pieces: number;
}

interface Group {
  label: string;
  detail: string;
  shots: number;
  pieces: number;
  entries: number;
}

/** Totals per key, largest first. Rows arrive newest first, so labels follow the latest name. */
function groupBy(rows: LogRow[], keyOf: (r: LogRow) => string, describe: (r: LogRow) => { label: string; detail: string }): Group[] {
  const groups = new Map<string, Group>();
  for (const row of rows) {
    const key = keyOf(row);
    const g = groups.get(key) ?? { ...describe(row), shots: 0, pieces: 0, entries: 0 };
    g.shots += row.shots;
    g.pieces += row.pieces;
    g.entries += 1;
    groups.set(key, g);
  }
  return [...groups.values()].sort((a, b) => b.pieces - a.pieces || a.label.localeCompare(b.label));
}

/**
 * GET /api/reports?from=YYYY-MM-DD&to=YYYY-MM-DD
 * One call returns the summary plus every grouping, so the app can switch views without refetching.
 */
router.get('/', async (req, res, next) => {
  const { from, to } = req.query;
  if (!isRealDate(from) || !isRealDate(to)) {
    res.status(400).json({ message: 'from and to must be dates in YYYY-MM-DD format' });
    return;
  }
  if (from > to) {
    res.status(400).json({ message: 'The start date must not be after the end date' });
    return;
  }
  if (dayNumber(to) - dayNumber(from) + 1 > MAX_RANGE_DAYS) {
    res.status(400).json({ message: `Choose a period of ${MAX_RANGE_DAYS} days or fewer` });
    return;
  }

  try {
    const rows = (await ProductionLog.find({ date: { $gte: from, $lte: to } })
      .sort({ date: -1, createdAt: -1 })
      .limit(50_000)
      .lean()) as unknown as LogRow[];

    const days = new Map<string, { shots: number; pieces: number; entries: number }>();
    for (const r of rows) {
      const d = days.get(r.date) ?? { shots: 0, pieces: 0, entries: 0 };
      d.shots += r.shots;
      d.pieces += r.pieces;
      d.entries += 1;
      days.set(r.date, d);
    }

    res.json({
      range: { from, to },
      summary: {
        pieces: rows.reduce((s, r) => s + r.pieces, 0),
        shots: rows.reduce((s, r) => s + r.shots, 0),
        entries: rows.length,
        days: days.size,
        machines: new Set(rows.map((r) => r.machineId.toString())).size,
        dies: new Set(rows.map((r) => r.dieId.toString())).size,
      },
      byMachine: groupBy(rows, (r) => r.machineId.toString(), (r) => ({ label: r.machineName, detail: '' })),
      byDie: groupBy(
        rows,
        (r) => r.dieId.toString(),
        (r) => ({ label: r.productName, detail: `${r.size} · ${r.type} · ${r.color}` }),
      ),
      byDay: [...days.entries()]
        .sort(([a], [b]) => b.localeCompare(a))
        .map(([date, d]) => ({ date, ...d })),
    });
  } catch (err) {
    next(err);
  }
});

export default router;
