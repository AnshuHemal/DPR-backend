import { Schema, model } from 'mongoose';

export interface IUser {
  username: string;
  /** Lower-cased username: sign-in ignores letter case, and this is unique. */
  usernameKey: string;
  /** scrypt hash of the password. */
  passwordHash: string;
  /** scrypt hash of the 6-digit MPIN; absent until the user creates one. */
  mpinHash?: string | null;
  /** Wrong MPIN guesses since the last success (attempts are reserved before checking, so parallel guesses can't bypass this). */
  mpinFailedAttempts: number;
  /** While in the future, MPIN checks are refused. */
  mpinLockedUntil?: Date | null;
  /** Bumped when the password changes; older sessions stop working. */
  tokenVersion: number;
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<IUser>(
  {
    username: { type: String, required: true, trim: true, maxlength: 60 },
    usernameKey: { type: String, required: true, unique: true },
    passwordHash: { type: String, required: true },
    mpinHash: { type: String, default: null },
    mpinFailedAttempts: { type: Number, default: 0 },
    mpinLockedUntil: { type: Date, default: null },
    tokenVersion: { type: Number, default: 0 },
  },
  { timestamps: true },
);

export const User = model<IUser>('User', userSchema);
