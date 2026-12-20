import 'dotenv/config';
import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().default(4100),
  MONGODB_URI: z
    .string()
    .min(1, 'MONGODB_URI is required')
    .refine((v) => v.startsWith('mongodb://') || v.startsWith('mongodb+srv://'), {
      message: 'MONGODB_URI must be a mongodb:// or mongodb+srv:// connection string',
    }),
  MONGODB_DB_NAME: z.string().default('dpr'),
  /** Optional comma-separated DNS servers for looking up the mongodb+srv:// address, e.g. "1.1.1.1,8.8.8.8". */
  DNS_SERVERS: z.string().optional(),
  /**
   * Only used once: if the database has no users yet, the first sign-in creates this account from these two values.
   * After that the account lives in MongoDB and these are ignored (change the password in the app instead).
   */
  ADMIN_USERNAME: z.string().min(1).optional(),
  ADMIN_PASSWORD: z.string().min(8, 'ADMIN_PASSWORD must be at least 8 characters').optional(),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  JWT_EXPIRES_IN: z.string().default('7d'),
  CORS_ORIGIN: z.string().default('*'),
});

const parsed = schema.safeParse(process.env);

if (!parsed.success) {
  console.error('Invalid environment configuration:');
  for (const issue of parsed.error.issues) {
    console.error(`  - ${issue.path.join('.')}: ${issue.message}`);
  }
  console.error('Copy server/.env.example to server/.env (or set these in the Vercel project settings).');
  // A serverless function must not kill the process; throwing shows the problem in the deployment logs.
  if (process.env.VERCEL) throw new Error('Invalid environment configuration');
  process.exit(1);
}

export const env = parsed.data;
