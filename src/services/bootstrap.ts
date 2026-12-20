import { env } from '../config/env.js';
import { User } from '../models/User.js';
import { hashSecret } from '../utils/secrets.js';

let done = false;

/**
 * One-time migration from the old setup: if the database has no users yet and ADMIN_USERNAME / ADMIN_PASSWORD are
 * set, create that account in MongoDB. Once any user exists this does nothing, and the two variables are ignored.
 */
export async function ensureBootstrapUser(): Promise<void> {
  if (done) return;
  if (await User.exists({})) {
    done = true;
    return;
  }
  if (!env.ADMIN_USERNAME || !env.ADMIN_PASSWORD) return; // nothing to seed; create users with `npm run user -- create`

  try {
    await User.create({
      username: env.ADMIN_USERNAME.trim(),
      usernameKey: env.ADMIN_USERNAME.trim().toLowerCase(),
      passwordHash: await hashSecret(env.ADMIN_PASSWORD),
    });
    console.info(`[auth] Created the first account "${env.ADMIN_USERNAME}" in MongoDB from ADMIN_USERNAME/ADMIN_PASSWORD`);
    done = true;
  } catch (err) {
    // Two sign-ins racing to seed: the second one hits the unique index. That's fine, the account exists.
    if ((err as { code?: number }).code === 11000) done = true;
    else throw err;
  }
}
