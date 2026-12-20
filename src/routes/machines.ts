import { Router } from 'express';
import { isValidObjectId } from 'mongoose';
import { z } from 'zod';

import { requireAuth } from '../middleware/auth.js';
import { Machine } from '../models/Machine.js';

const router = Router();
router.use(requireAuth);

const nameSchema = z.object({
  name: z
    .string()
    .transform((v) => v.trim().replace(/\s+/g, ' '))
    .pipe(z.string().min(1, 'Machine name is required').max(60, 'Machine name must be 60 characters or fewer')),
});

interface MachineDoc {
  _id: { toString(): string };
  name: string;
  createdAt: Date;
}

const toDto = (m: MachineDoc) => ({ id: m._id.toString(), name: m.name, createdAt: m.createdAt });
const isDuplicateKey = (err: unknown) => (err as { code?: number }).code === 11000;
const duplicateMessage = (name: string) => `A machine named "${name}" already exists`;
const notFoundMessage = { message: 'Machine not found' };

router.get('/', async (_req, res, next) => {
  try {
    const machines = await Machine.find().sort({ createdAt: -1 }).lean();
    res.json({ machines: machines.map(toDto) });
  } catch (err) {
    next(err);
  }
});

router.post('/', async (req, res, next) => {
  const parsed = nameSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: parsed.error.issues[0]?.message ?? 'Invalid request' });
    return;
  }

  const { name } = parsed.data;
  try {
    const machine = await Machine.create({ name, nameKey: name.toLowerCase() });
    res.status(201).json({ machine: toDto(machine) });
  } catch (err) {
    if (isDuplicateKey(err)) {
      res.status(409).json({ message: duplicateMessage(name) });
      return;
    }
    next(err);
  }
});

router.put('/:id', async (req, res, next) => {
  const { id } = req.params;
  if (!isValidObjectId(id)) {
    res.status(404).json(notFoundMessage);
    return;
  }

  const parsed = nameSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: parsed.error.issues[0]?.message ?? 'Invalid request' });
    return;
  }

  const { name } = parsed.data;
  try {
    const machine = await Machine.findByIdAndUpdate(
      id,
      { name, nameKey: name.toLowerCase() },
      { returnDocument: 'after', runValidators: true },
    ).lean();
    if (!machine) {
      res.status(404).json(notFoundMessage);
      return;
    }
    res.json({ machine: toDto(machine) });
  } catch (err) {
    if (isDuplicateKey(err)) {
      res.status(409).json({ message: duplicateMessage(name) });
      return;
    }
    next(err);
  }
});

router.delete('/:id', async (req, res, next) => {
  const { id } = req.params;
  if (!isValidObjectId(id)) {
    res.status(404).json(notFoundMessage);
    return;
  }

  try {
    const machine = await Machine.findByIdAndDelete(id).lean();
    if (!machine) {
      res.status(404).json(notFoundMessage);
      return;
    }
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

export default router;
