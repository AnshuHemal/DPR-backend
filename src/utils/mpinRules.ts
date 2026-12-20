export const MPIN_LENGTH = 6;
export const MPIN_PATTERN = /^\d{6}$/;

/** Wrong guesses allowed before the MPIN is locked, and for how long. */
export const MPIN_MAX_ATTEMPTS = 5;
export const MPIN_LOCK_MS = 15 * 60 * 1000;

/** True for MPINs that are trivial to guess: 111111, 123456, 654321, 121212, 123123... */
export function isWeakMpin(pin: string): boolean {
  if (/^(\d)\1+$/.test(pin)) return true; // all the same digit
  const digits = [...pin].map(Number);
  const step = digits[1] - digits[0];
  if (Math.abs(step) === 1 && digits.every((d, i) => i === 0 || d - digits[i - 1] === step)) return true; // straight run
  return /^(\d\d)\1+$/.test(pin) || /^(\d\d\d)\1$/.test(pin); // repeated pair / triple
}
