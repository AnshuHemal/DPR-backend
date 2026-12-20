import { Router } from 'express';
import { isValidObjectId } from 'mongoose';
import { z } from 'zod';

import { requireAuth } from '../middleware/auth.js';
import { Die, makeDieKey, type IExtraField } from '../models/Die.js';

const router = Router();
router.use(requireAuth);

const text = (label: string, max: number) =>
  z
    .string({ message: `${label} is required` })
    .transform((v) => v.trim().replace(/\s+/g, ' '))
    .pipe(z.string().min(1, `${label} is required`).max(max, `${label} must be ${max} characters or fewer`));

const dieSchema = z
  .object({
    productName: text('Product name', 80),
    size: text('Product size', 40),
    type: text('Product type', 40),
    color: text('Product color', 40),
    cavities: z
      .number({ message: 'No. of cavities is required' })
      .int('No. of cavities must be a whole number')
      .min(1, 'No. of cavities must be at least 1')
      .max(999, 'No. of cavities must be 999 or fewer'),
    extraFields: z
      .array(z.object({ label: text('Field name', 40), value: text('Field value', 100) }))
      .max(10, 'You can add up to 10 other fields')
      .default([]),
  })
  .superRefine((die, ctx) => {
    const seen = new Set<string>();
    for (const f of die.extraFields) {
      const key = f.label.toLowerCase();
      if (seen.has(key)) {
        ctx.addIssue({ code: 'custom', message: `"${f.label}" is added more than once` });
        return;
      }
      seen.add(key);
    }
  });

interface DieDoc {
  _id: { toString(): string };
  productName: string;
  size: string;
  type: string;
  color: string;
  /** Missing on dies saved before the field existed. */
  cavities?: number;
  extraFields: IExtraField[];
  createdAt: Date;
}

const toDto = (d: DieDoc) => ({
  id: d._id.toString(),
  productName: d.productName,
  size: d.size,
  type: d.type,
  color: d.color,
  cavities: d.cavities ?? null,
  extraFields: d.extraFields.map((f) => ({ label: f.label, value: f.value })),
  createdAt: d.createdAt,
});

const isDuplicateKey = (err: unknown) => (err as { code?: number }).code === 11000;
const duplicateMessage = 'A die with the same name, size, type and color already exists';
const notFound = { message: 'Die not found' };

router.get('/', async (_req, res, next) => {
  try {
    const dies = await Die.find().sort({ createdAt: -1 }).lean();
    res.json({ dies: dies.map(toDto) });
  } catch (err) {
    next(err);
  }
});

router.post('/', async (req, res, next) => {
  const parsed = dieSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: parsed.error.issues[0]?.message ?? 'Invalid request' });
    return;
  }

  try {
    const die = await Die.create({ ...parsed.data, dieKey: makeDieKey(parsed.data) });
    res.status(201).json({ die: toDto(die) });
  } catch (err) {
    if (isDuplicateKey(err)) {
      res.status(409).json({ message: duplicateMessage });
      return;
    }
    next(err);
  }
});

router.put('/:id', async (req, res, next) => {
  const { id } = req.params;
  if (!isValidObjectId(id)) {
    res.status(404).json(notFound);
    return;
  }

  const parsed = dieSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: parsed.error.issues[0]?.message ?? 'Invalid request' });
    return;
  }

  try {
    const die = await Die.findByIdAndUpdate(
      id,
      { ...parsed.data, dieKey: makeDieKey(parsed.data) },
      { returnDocument: 'after', runValidators: true },
    ).lean();
    if (!die) {
      res.status(404).json(notFound);
      return;
    }
    res.json({ die: toDto(die) });
  } catch (err) {
    if (isDuplicateKey(err)) {
      res.status(409).json({ message: duplicateMessage });
      return;
    }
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
    const die = await Die.findByIdAndDelete(id).lean();
    if (!die) {
      res.status(404).json(notFound);
      return;
    }
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

export default router;
