import { Router } from 'express';
import { isValidObjectId } from 'mongoose';
import { z } from 'zod';

import { requireAuth } from '../middleware/auth.js';
import { DIE_OPTION_KINDS, DieOption, type DieOptionKind } from '../models/DieOption.js';

const router = Router();
router.use(requireAuth);

const createSchema = z.object({
  kind: z.enum(DIE_OPTION_KINDS, { message: 'Option kind must be size, type or color' }),
  value: z
    .string()
    .transform((v) => v.trim().replace(/\s+/g, ' '))
    .pipe(z.string().min(1, 'Value is required').max(40, 'Value must be 40 characters or fewer')),
});

interface OptionDoc {
  _id: { toString(): string };
  kind: DieOptionKind;
  value: string;
}

const toDto = (o: OptionDoc) => ({ id: o._id.toString(), kind: o.kind, value: o.value });

/** GET /api/die-options -> { options: { size: [], type: [], color: [] } } in the order they were added. */
router.get('/', async (_req, res, next) => {
  try {
    const docs = await DieOption.find().sort({ createdAt: 1 }).lean();
    const options: Record<DieOptionKind, ReturnType<typeof toDto>[]> = { size: [], type: [], color: [] };
    for (const doc of docs) options[doc.kind].push(toDto(doc));
    res.json({ options });
  } catch (err) {
    next(err);
  }
});

router.post('/', async (req, res, next) => {
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: parsed.error.issues[0]?.message ?? 'Invalid request' });
    return;
  }

  const { kind, value } = parsed.data;
  try {
    const option = await DieOption.create({ kind, value, valueKey: value.toLowerCase() });
    res.status(201).json({ option: toDto(option) });
  } catch (err) {
    if ((err as { code?: number }).code === 11000) {
      res.status(409).json({ message: `"${value}" already exists` });
      return;
    }
    next(err);
  }
});

/** Dies store a copy of the chosen text, so deleting an option never breaks existing dies. */
router.delete('/:id', async (req, res, next) => {
  const { id } = req.params;
  if (!isValidObjectId(id)) {
    res.status(404).json({ message: 'Option not found' });
    return;
  }

  try {
    const option = await DieOption.findByIdAndDelete(id).lean();
    if (!option) {
      res.status(404).json({ message: 'Option not found' });
      return;
    }
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

export default router;
