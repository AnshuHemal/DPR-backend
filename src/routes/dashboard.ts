import { Router } from 'express';

import { requireAuth } from '../middleware/auth.js';
import { Die } from '../models/Die.js';
import { Machine } from '../models/Machine.js';
import { ProductionLog } from '../models/ProductionLog.js';

const router = Router();
router.use(requireAuth);

const isRealDate = (s: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
};

/** Calendar-date arithmetic on YYYY-MM-DD strings (UTC maths, so no time-zone or DST drift). */
const addDays = (iso: string, days: number) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
};

interface LogRow {
  _id: { toString(): string };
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
  createdAt: Date;
}

/** Sums `pieces` per key and returns the top N, largest first. Rows must be newest first. */
function topBy(rows: LogRow[], keyOf: (r: LogRow) => string, describe: (r: LogRow) => { label: string; detail: string }, limit: number) {
  const totals = new Map<string, { label: string; detail: string; pieces: number }>();
  for (const row of rows) {
    const key = keyOf(row);
    const entry = totals.get(key);
    if (entry) entry.pieces += row.pieces;
    // First row seen is the newest, so labels follow the latest name.
    else totals.set(key, { ...describe(row), pieces: row.pieces });
  }
  return [...totals.values()].sort((a, b) => b.pieces - a.pieces).slice(0, limit);
}

/**
 * GET /api/dashboard?today=YYYY-MM-DD
 * The client sends its own calendar "today" so the day boundary matches the user's time zone.
 */
router.get('/', async (req, res, next) => {
  const today = req.query.today;
  if (typeof today !== 'string' || !isRealDate(today)) {
    res.status(400).json({ message: 'today must be a date in YYYY-MM-DD format' });
    return;
  }

  const monthStart = `${today.slice(0, 8)}01`;
  const weekStart = addDays(today, -6);
  const from = monthStart < weekStart ? monthStart : weekStart;

  try {
    const [rawRows, machineCount, dieCount] = await Promise.all([
      ProductionLog.find({ date: { $gte: from, $lte: today } })
        .sort({ date: -1, createdAt: -1 })
        .limit(5000)
        .lean(),
      Machine.countDocuments(),
      Die.countDocuments(),
    ]);
    const rows = rawRows as unknown as LogRow[];

    const sum = (list: LogRow[], f: (r: LogRow) => number) => list.reduce((s, r) => s + f(r), 0);
    const onDate = (date: string) => rows.filter((r) => r.date === date);

    const todayRows = onDate(today);
    const yesterdayRows = onDate(addDays(today, -1));
    const monthRows = rows.filter((r) => r.date >= monthStart);

    const week = Array.from({ length: 7 }, (_, i) => {
      const date = addDays(today, i - 6);
      return { date, pieces: sum(onDate(date), (r) => r.pieces) };
    });

    res.json({
      today: {
        date: today,
        pieces: sum(todayRows, (r) => r.pieces),
        shots: sum(todayRows, (r) => r.shots),
        entries: todayRows.length,
        machinesRunning: new Set(todayRows.map((r) => r.machineId.toString())).size,
      },
      yesterdayPieces: sum(yesterdayRows, (r) => r.pieces),
      week,
      month: {
        start: monthStart,
        pieces: sum(monthRows, (r) => r.pieces),
        entries: monthRows.length,
        daysWithProduction: new Set(monthRows.map((r) => r.date)).size,
      },
      topMachines: topBy(monthRows, (r) => r.machineId.toString(), (r) => ({ label: r.machineName, detail: '' }), 5),
      topDies: topBy(
        monthRows,
        (r) => r.dieId.toString(),
        (r) => ({ label: r.productName, detail: `${r.size} · ${r.type} · ${r.color}` }),
        5,
      ),
      recent: rows.slice(0, 5).map((r) => ({
        id: r._id.toString(),
        date: r.date,
        machineName: r.machineName,
        productName: r.productName,
        size: r.size,
        pieces: r.pieces,
      })),
      totals: { machines: machineCount, dies: dieCount },
    });
  } catch (err) {
    next(err);
  }
});

export default router;
