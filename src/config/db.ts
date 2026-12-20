import dns from 'node:dns';

import mongoose from 'mongoose';

import { env } from './env.js';

let listenersAttached = false;
let connecting: Promise<unknown> | null = null;

/**
 * Connects to MongoDB Atlas. Safe to call on every request: it reuses the open connection, which is what lets a
 * serverless function (Vercel) keep one connection across warm invocations instead of reconnecting each time.
 */
export async function connectDatabase(): Promise<void> {
  if (mongoose.connection.readyState === 1) return;
  if (connecting) {
    await connecting;
    return;
  }

  // Some PCs have a Node DNS resolver that can't do the SRV lookup Atlas needs ("querySrv ECONNREFUSED").
  // DNS_SERVERS lets you point Node at public DNS (e.g. 1.1.1.1,8.8.8.8) without changing anything else.
  const dnsServers = env.DNS_SERVERS?.split(',').map((s) => s.trim()).filter(Boolean);
  if (dnsServers?.length) dns.setServers(dnsServers);

  if (!listenersAttached) {
    listenersAttached = true;
    mongoose.connection.on('disconnected', () => {
      connecting = null; // let the next request open a fresh connection
      console.warn('[db] MongoDB disconnected');
    });
    mongoose.connection.on('reconnected', () => console.info('[db] MongoDB reconnected'));
  }

  connecting = mongoose
    .connect(env.MONGODB_URI, {
      dbName: env.MONGODB_DB_NAME,
      // Fail fast so a serverless request answers with an error instead of hanging until the platform timeout.
      serverSelectionTimeoutMS: 8_000,
    })
    .then(() => console.info(`[db] Connected to MongoDB Atlas (db: ${env.MONGODB_DB_NAME})`))
    .catch((err) => {
      connecting = null;
      throw err;
    });

  await connecting;
}

export async function disconnectDatabase(): Promise<void> {
  connecting = null;
  await mongoose.disconnect();
}

export function isDatabaseConnected(): boolean {
  return mongoose.connection.readyState === 1;
}
