import { Schema, model, type Types } from 'mongoose';

export interface IProductionLog {
  /** Production day as a plain calendar date, YYYY-MM-DD (no time zone ambiguity). */
  date: string;
  machineId: Types.ObjectId;
  /** Copied at log time so history stays correct if the machine is renamed or deleted. */
  machineName: string;
  dieId: Types.ObjectId;
  /** Die details copied at log time, including cavities, so past totals never change. */
  productName: string;
  size: string;
  type: string;
  color: string;
  cavities: number;
  /** Shot count read from the machine. */
  shots: number;
  /** shots x cavities. */
  pieces: number;
  remarks: string;
  createdAt: Date;
  updatedAt: Date;
}

const productionLogSchema = new Schema<IProductionLog>(
  {
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    machineId: { type: Schema.Types.ObjectId, required: true },
    machineName: { type: String, required: true },
    dieId: { type: Schema.Types.ObjectId, required: true },
    productName: { type: String, required: true },
    size: { type: String, required: true },
    type: { type: String, required: true },
    color: { type: String, required: true },
    cavities: { type: Number, required: true, min: 1 },
    shots: { type: Number, required: true, min: 1 },
    pieces: { type: Number, required: true, min: 1 },
    remarks: { type: String, default: '', maxlength: 200 },
  },
  { timestamps: true },
);

productionLogSchema.index({ date: -1, createdAt: -1 });

export const ProductionLog = model<IProductionLog>('ProductionLog', productionLogSchema);
