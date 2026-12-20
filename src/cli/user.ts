/**
 * Account administration straight against the database (run from the server folder):
 *
 *   npm run user -- list
 *   npm run user -- create <username>          create an account (asks for the password)
 *   npm run user -- set-password <username>    set a new password (also signs that user out everywhere)
 *   npm run user -- reset-mpin <username>      remove the MPIN and any lock (they create a new one at next sign-in)
 *
 * The password is read without echo. For scripts, set DPR_PASSWORD instead of being prompted.
 */
import { createInterface } from 'node:readline';

import { connectDatabase, disconnectDatabase } from '../config/db.js';
import { User } from '../models/User.js';
import { hashSecret } from '../utils/secrets.js';

const [command, rawName] = process.argv.slice(2);

function askHidden(question: string): Promise<string> {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    // Swallow the characters being typed so the password isn't shown.
    const mutable = rl as unknown as { _writeToOutput: (s: string) => void };
    let muted = false;
    mutable._writeToOutput = (s) => {
      if (!muted) process.stdout.write(s);
    };
    rl.question(question, (answer) => {
      rl.close();
      process.stdout.write('\n');
      resolve(answer);
    });
    muted = true;
  });
}

async function readPassword(): Promise<string> {
  const fromEnv = process.env.DPR_PASSWORD;
  const password = fromEnv ?? (await askHidden('New password: '));
  if (password.length < 8) throw new Error('The password must be at least 8 characters.');
  if (!fromEnv && (await askHidden('Repeat password: ')) !== password) throw new Error('The passwords do not match.');
  return password;
}

async function findUser(name: string) {
  const user = await User.findOne({ usernameKey: name.trim().toLowerCase() });
  if (!user) throw new Error(`No account named "${name}".`);
  return user;
}

async function main() {
  if (!command || !['list', 'create', 'set-password', 'reset-mpin'].includes(command) || (command !== 'list' && !rawName)) {
    console.log('Usage: npm run user -- <list | create <username> | set-password <username> | reset-mpin <username>>');
    process.exitCode = 1;
    return;
  }

  await connectDatabase();
  switch (command) {
    case 'list': {
      const users = await User.find().sort({ createdAt: 1 }).lean();
      if (users.length === 0) console.log('No accounts yet.');
      for (const u of users) {
        const lock = u.mpinLockedUntil && u.mpinLockedUntil > new Date() ? ` (MPIN locked until ${u.mpinLockedUntil.toLocaleString()})` : '';
        console.log(`${u.username}  -  MPIN ${u.mpinHash ? 'set' : 'not set'}${lock}`);
      }
      break;
    }
    case 'create': {
      const username = rawName.trim();
      if (!username) throw new Error('Enter a username.');
      if (await User.exists({ usernameKey: username.toLowerCase() })) throw new Error(`"${username}" already exists.`);
      await User.create({ username, usernameKey: username.toLowerCase(), passwordHash: await hashSecret(await readPassword()) });
      console.log(`Created "${username}". They will be asked to create an MPIN at first sign-in.`);
      break;
    }
    case 'set-password': {
      const user = await findUser(rawName);
      user.passwordHash = await hashSecret(await readPassword());
      user.tokenVersion += 1;
      await user.save();
      console.log(`Password updated for "${user.username}". Their signed-in devices were signed out.`);
      break;
    }
    case 'reset-mpin': {
      const user = await findUser(rawName);
      user.mpinHash = null;
      user.mpinFailedAttempts = 0;
      user.mpinLockedUntil = null;
      await user.save();
      console.log(`MPIN cleared for "${user.username}". A new one is created at their next sign-in.`);
      break;
    }
  }
}

main()
  .catch((err: Error) => {
    console.error(`Error: ${err.message}`);
    process.exitCode = 1;
  })
  .finally(() => disconnectDatabase());
