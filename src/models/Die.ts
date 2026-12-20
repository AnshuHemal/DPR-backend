import { Schema, model } from 'mongoose';

export interface IExtraField {
  label: string;
  value: string;
}

export interface IDie {
  productName: string;
  size: string;
  type: string;
  color: string;
  /**
   * Pieces produced per shot. Total pieces = machine shot count x cavities.
   * Dies saved before this field existed have no value until they are edited.
   */
  cavities: number;
  /** Free-form "other" fields (label/value pairs) added per die. */
  extraFields: IExtraField[];
  /** Lower-cased name|size|type|color, prevents saving the same die twice. */
  dieKey: string;
  createdAt: Date;
  updatedAt: Date;
}

const extraFieldSchema = new Schema<IExtraField>(
  {
    label: { type: String, required: true, trim: true, maxlength: 40 },
    value: { type: String, required: true, trim: true, maxlength: 100 },
  },
  { _id: false },
);

const dieSchema = new Schema<IDie>(
  {
    productName: { type: String, required: true, trim: true, maxlength: 80 },
    size: { type: String, required: true, trim: true, maxlength: 40 },
    type: { type: String, required: true, trim: true, maxlength: 40 },
    color: { type: String, required: true, trim: true, maxlength: 40 },
    cavities: {
      type: Number,
      required: true,
      min: 1,
      max: 999,
      validate: { validator: Number.isInteger, message: 'Cavities must be a whole number' },
    },
    extraFields: { type: [extraFieldSchema], default: [] },
    dieKey: { type: String, required: true, unique: true },
  },
  { timestamps: true },
);

export const Die = model<IDie>('Die', dieSchema);

export const makeDieKey = (d: Pick<IDie, 'productName' | 'size' | 'type' | 'color'>) =>
  [d.productName, d.size, d.type, d.color].map((s) => s.toLowerCase()).join('|');
