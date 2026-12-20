import dns from 'node:dns';

import mongoose from 'mongoose';

import { env } from './env.js';

let listenersAttached = false;
let connecting: Promise<unknown> | null = null;
let lastActivity = Date.now();

/**
 * A serverless instance that sat idle is frozen by the platform. Its MongoDB sockets look open afterwards but are
 * dead, and a query on one can hang until the platform's time limit. If the instance has been quiet this long,
 * prove the connection works (a quick ping) before trusting it.
 */
const STALE_AFTER_MS = 15_000;
const PING_TIMEOUT_MS = 3_000;

const withTimeout = <T>(promise: Promise<T>, ms: number): Promise<T> =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timed out after ${ms} ms`)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });

function openConnection(): Promise<unknown> {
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
      // Fail fast so a request answers with an error instead of hanging until the platform timeout.
      serverSelectionTimeoutMS: 8_000,
      connectTimeoutMS: 8_000,
      socketTimeoutMS: 10_000,
      // Drop pooled connections that have been idle (this includes time spent frozen) instead of reusing a dead one.
      maxIdleTimeMS: 10_000,
      maxPoolSize: 5,
    })
    .then(() => console.info(`[db] Connected to MongoDB Atlas (db: ${env.MONGODB_DB_NAME})`))
    .catch((err) => {
      connecting = null;
      throw err;
    });
  return connecting;
}

/**
 * Connects to MongoDB Atlas. Safe to call on every request: it reuses the open connection, which is what lets a
 * serverless function (Vercel) keep one connection across warm invocations instead of reconnecting each time.
 */
export async function connectDatabase(): Promise<void> {
  const idleFor = Date.now() - lastActivity;
  lastActivity = Date.now();

  if (mongoose.connection.readyState === 1) {
    if (idleFor < STALE_AFTER_MS) return;
    try {
      await withTimeout(mongoose.connection.db!.admin().ping(), PING_TIMEOUT_MS);
      return;
    } catch (err) {
      console.warn(`[db] connection looked stale after ${Math.round(idleFor / 1000)}s idle (${(err as Error).message}); reconnecting`);
      connecting = null;
      await mongoose.disconnect().catch(() => undefined);
      await openConnection();
      return;
    }
  }

  if (connecting) {
    await connecting;
    return;
  }
  await openConnection();
}

export async function disconnectDatabase(): Promise<void> {
  connecting = null;
  await mongoose.disconnect();
}

export function isDatabaseConnected(): boolean {
  return mongoose.connection.readyState === 1;
}
