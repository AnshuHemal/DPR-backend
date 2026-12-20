import { Schema, model } from 'mongoose';

export interface IMachine {
  name: string;
  /** Lower-cased name, used to enforce case-insensitive uniqueness. */
  nameKey: string;
  createdAt: Date;
  updatedAt: Date;
}

const machineSchema = new Schema<IMachine>(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
    nameKey: { type: String, required: true, unique: true },
  },
  { timestamps: true },
);

export const Machine = model<IMachine>('Machine', machineSchema);
