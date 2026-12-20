import { Schema, model } from 'mongoose';

export const DIE_OPTION_KINDS = ['size', 'type', 'color'] as const;
export type DieOptionKind = (typeof DIE_OPTION_KINDS)[number];

export interface IDieOption {
  kind: DieOptionKind;
  value: string;
  /** Lower-cased value, used for case-insensitive uniqueness within a kind. */
  valueKey: string;
  createdAt: Date;
  updatedAt: Date;
}

const dieOptionSchema = new Schema<IDieOption>(
  {
    kind: { type: String, enum: DIE_OPTION_KINDS, required: true },
    value: { type: String, required: true, trim: true, maxlength: 40 },
    valueKey: { type: String, required: true },
  },
  { timestamps: true },
);

dieOptionSchema.index({ kind: 1, valueKey: 1 }, { unique: true });

export const DieOption = model<IDieOption>('DieOption', dieOptionSchema);
