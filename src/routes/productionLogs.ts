import { Router } from 'express';
import { isValidObjectId } from 'mongoose';
import { z } from 'zod';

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

const dateString = z
  .string({ message: 'Date is required' })
  .refine(isRealDate, 'Enter a valid date (YYYY-MM-DD)');

const logSchema = z.object({
  date: dateString,
  machineId: z.string({ message: 'Select a machine' }).refine(isValidObjectId, 'Select a machine'),
  dieId: z.string({ message: 'Select a die' }).refine(isValidObjectId, 'Select a die'),
  shots: z
    .number({ message: 'Shots is required' })
    .int('Shots must be a whole number')
    .min(1, 'Shots must be at least 1')
    .max(9_999_999, 'Shots must be 9,999,999 or fewer'),
  remarks: z
    .string()
    .transform((v) => v.trim().replace(/\s+/g, ' '))
    .pipe(z.string().max(200, 'Remarks must be 200 characters or fewer'))
    .optional()
    .default(''),
});

interface LogDoc {
  _id: { toString(): string };
  date: string;
  machineId: { toString(): string };
  machineName: string;
  dieId: { toString(): string };
  productName: string;
  size: string;
  type: string;
  color: string;
  cavities: number;
  shots: number;
  pieces: number;
  remarks?: string;
  createdAt: Date;
}

const toDto = (l: LogDoc) => ({
  id: l._id.toString(),
  date: l.date,
  machineId: l.machineId.toString(),
  machineName: l.machineName,
  dieId: l.dieId.toString(),
  productName: l.productName,
  size: l.size,
  type: l.type,
  color: l.color,
  cavities: l.cavities,
  shots: l.shots,
  pieces: l.pieces,
  remarks: l.remarks ?? '',
  createdAt: l.createdAt,
});

const notFound = { message: 'Log entry not found' };

/** GET /api/production-logs?from=YYYY-MM-DD&to=YYYY-MM-DD (both optional), newest day first. */
router.get('/', async (req, res, next) => {
  const { from, to } = req.query;
  const range: Record<string, string> = {};
  for (const [key, value] of [['$gte', from], ['$lte', to]] as const) {
    if (value === undefined) continue;
    if (typeof value !== 'string' || !isRealDate(value)) {
      res.status(400).json({ message: 'from/to must be dates in YYYY-MM-DD format' });
      return;
    }
    range[key] = value;
  }

  try {
    const logs = await ProductionLog.find(Object.keys(range).length ? { date: range } : {})
      .sort({ date: -1, createdAt: -1 })
      .limit(2000)
      .lean();
    res.json({ logs: logs.map(toDto) });
  } catch (err) {
    next(err);
  }
});

/** Resolves the machine/die snapshot for a log, or returns an error message. */
async function resolveSnapshot(
  input: z.infer<typeof logSchema>,
  existing?: LogDoc,
): Promise<{ error: string } | { snapshot: Pick<LogDoc, 'machineName' | 'productName' | 'size' | 'type' | 'color' | 'cavities'> }> {
  // Unchanged machine/die on an edit keep their original snapshot, so old totals never shift.
  const sameMachine = existing && existing.machineId.toString() === input.machineId;
  const sameDie = existing && existing.dieId.toString() === input.dieId;

  let machineName = existing?.machineName ?? '';
  if (!sameMachine) {
    const machine = await Machine.findById(input.machineId).lean();
    if (!machine) return { error: 'The selected machine no longer exists' };
    machineName = machine.name;
  }

  let die = existing && sameDie
    ? { productName: existing.productName, size: existing.size, type: existing.type, color: existing.color, cavities: existing.cavities }
    : null;
  if (!die) {
    const found = await Die.findById(input.dieId).lean();
    if (!found) return { error: 'The selected die no longer exists' };
    if (found.cavities == null) {
      return { error: `Set the number of cavities for "${found.productName}" in Master > Dies first` };
    }
    die = { productName: found.productName, size: found.size, type: found.type, color: found.color, cavities: found.cavities };
  }

  return { snapshot: { machineName, ...die } };
}

router.post('/', async (req, res, next) => {
  const parsed = logSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: parsed.error.issues[0]?.message ?? 'Invalid request' });
    return;
  }
  const input = parsed.data;

  try {
    const resolved = await resolveSnapshot(input);
    if ('error' in resolved) {
      res.status(400).json({ message: resolved.error });
      return;
    }
    const log = await ProductionLog.create({
      date: input.date,
      machineId: input.machineId,
      dieId: input.dieId,
      shots: input.shots,
      pieces: input.shots * resolved.snapshot.cavities,
      remarks: input.remarks,
      ...resolved.snapshot,
    });
    res.status(201).json({ log: toDto(log) });
  } catch (err) {
    next(err);
  }
});

router.put('/:id', async (req, res, next) => {
  const { id } = req.params;
  if (!isValidObjectId(id)) {
    res.status(404).json(notFound);
    return;
  }

  const parsed = logSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: parsed.error.issues[0]?.message ?? 'Invalid request' });
    return;
  }
  const input = parsed.data;

  try {
    const existing = await ProductionLog.findById(id).lean();
    if (!existing) {
      res.status(404).json(notFound);
      return;
    }
    const resolved = await resolveSnapshot(input, existing);
    if ('error' in resolved) {
      res.status(400).json({ message: resolved.error });
      return;
    }
    const log = await ProductionLog.findByIdAndUpdate(
      id,
      {
        date: input.date,
        machineId: input.machineId,
        dieId: input.dieId,
        shots: input.shots,
        pieces: input.shots * resolved.snapshot.cavities,
        remarks: input.remarks,
        ...resolved.snapshot,
      },
      { returnDocument: 'after', runValidators: true },
    ).lean();
    if (!log) {
      res.status(404).json(notFound);
      return;
    }
    res.json({ log: toDto(log) });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', async (req, res, next) => {
  const { id } = req.params;
  if (!isValidObjectId(id)) {
    res.status(404).json(notFound);
    return;
  }

  try {
    const log = await ProductionLog.findByIdAndDelete(id).lean();
    if (!log) {
      res.status(404).json(notFound);
      return;
    }
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

export default router;
