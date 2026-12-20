# DPR API

Express + MongoDB Atlas (Mongoose) API for the DPR app. Runs locally with `npm run dev` and deploys to
[Vercel](https://vercel.com) as a serverless function.

```
server/
├── api/index.js        Vercel function entry (loads the compiled dist/vercel.js)
├── src/
│   ├── index.ts        Local entry: connects to MongoDB, then listens on PORT
│   ├── vercel.ts       Vercel entry: connects (reusing the connection) and runs Express
│   ├── app.ts          Express app and routes
│   ├── config/         env validation (zod) and the MongoDB connection
│   ├── middleware/     auth (JWT scopes, account check) and error handling
│   ├── cli/            `npm run user`: account administration
│   ├── models/         Mongoose models
│   └── routes/         auth, machines, dies, die-options, production-logs, dashboard, reports, health
├── public/robots.txt   Keeps search engines away from the API
├── vercel.json         Build command, rewrites and function settings
└── .env.example        Every setting the server reads
```

## Settings (environment variables)

| Variable | Required | Notes |
| --- | --- | --- |
| `MONGODB_URI` | yes | Atlas connection string (`mongodb+srv://user:password@cluster.../`) |
| `MONGODB_DB_NAME` | no | Defaults to `dpr` |
| `ADMIN_USERNAME` | first run only | Creates the first account in MongoDB when there are no users yet (see Accounts below) |
| `ADMIN_PASSWORD` | first run only | At least 8 characters; ignored once any account exists |
| `JWT_SECRET` | yes | At least 32 characters. Changing it signs everyone out |
| `JWT_EXPIRES_IN` | no | Session length, default `7d` |
| `CORS_ORIGIN` | no | `*` (default) or a comma-separated list of origins |
| `PORT` | local only | Default `4100` |
| `DNS_SERVERS` | local only | Only if the server fails with `querySrv ECONNREFUSED`, e.g. `1.1.1.1,8.8.8.8` |

Generate a `JWT_SECRET`:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

## Accounts, passwords and the MPIN

Accounts live in MongoDB (the `users` collection), not in the environment.

- **Passwords and MPINs are stored as scrypt hashes**, never in plain text.
- **Signing in has two steps.** `POST /api/auth/login` checks the username and password and tells the app what is
  next: create an MPIN (`mpin-setup`) or enter the existing one (`mpin-verify`). It returns a 10-minute "pre" token
  that only the MPIN endpoints accept. The real session token is issued once the MPIN step succeeds.
- **The MPIN is stored per account**, so it survives sign-out and works on every device. Reopening the app asks for
  it again (`POST /api/auth/mpin/verify` with the saved session).
- **Attempt limit:** 5 wrong MPINs lock the account for 15 minutes. The counter is in MongoDB and attempts are
  reserved before they are checked, so parallel guesses can't get around it. "Forgot MPIN?" in the app asks for the
  password and then a new MPIN (`POST /api/auth/mpin/reset`), which also lifts a lock.
- **Changing the password** (`POST /api/auth/password/change`) signs the account out of every other device.
- **First account:** the very first sign-in after deploying creates the account from `ADMIN_USERNAME` and
  `ADMIN_PASSWORD` if the database has no users yet. After that those two variables are ignored (you may delete them
  from Vercel), and the password is changed in the app (Settings, Change password).

Manage accounts from the command line (run in this folder, with `.env` filled in):

```bash
npm run user -- list
npm run user -- create <username>          # asks for the password
npm run user -- set-password <username>    # e.g. if you forgot it; signs that user out everywhere
npm run user -- reset-mpin <username>      # clears the MPIN and any lock; a new one is created at next sign-in
```

## Run locally

```bash
npm install
cp .env.example .env     # Windows: copy .env.example .env  - then fill it in
npm run dev              # http://localhost:4100/api/health
```

`npm run build` compiles to `dist/`; `npm start` runs the compiled server.

## Put it in git

This folder is its own repository (`.env`, `node_modules/` and `dist/` are ignored, so no secrets are committed).

```bash
git add .
git commit -m "Initial commit"
git branch -M master
git remote add origin https://github.com/<you>/<repo>.git
git push -u origin master
```

## Deploy to Vercel

1. **Atlas, Network Access:** add `0.0.0.0/0` ("Allow access from anywhere"). Vercel's addresses change, so a fixed
   allow-list won't work. Keep the database user's password strong.
2. **Vercel, Add New, Project:** import the git repository.
   - Framework Preset: **Other**. Root Directory: the repository root (this folder).
   - Leave Build/Output settings alone: `vercel.json` already sets them.
3. **Environment Variables** (Settings): add `MONGODB_URI`, `MONGODB_DB_NAME`, `JWT_SECRET` and `JWT_EXPIRES_IN`, plus
   `ADMIN_USERNAME` and `ADMIN_PASSWORD` for the first sign-in (see Accounts). Do not add `PORT` or `DNS_SERVERS`.
4. **Deploy**, then open `https://<your-project>.vercel.app/api/health`. You should see
   `{"status":"ok","database":"connected"}`.
5. **Region:** `vercel.json` pins the function to `bom1` (Mumbai) so it sits next to an Atlas cluster in India.
   If your cluster is elsewhere, change `regions` there to the closest Vercel region.
6. **Use the production URL** (`<project>.vercel.app`) in the app, not the per-deployment links. Preview links can sit
   behind Vercel's login page.
7. Rebuild the app with that address (from the app's project folder):
   `powershell -File scripts\build-apk.ps1 -ApiUrl https://<your-project>.vercel.app`

Redeploys happen automatically on every push to `master`.

### Good to know

- Each serverless instance keeps one database connection open and reuses it; the first request after a quiet period
  is a little slower (cold start).
- The login rate limit (10 attempts / 15 minutes per IP) is kept in each instance's memory, so on Vercel it is a
  best-effort guard rather than a hard global limit. A long, random `ADMIN_PASSWORD` is the real protection.
- To change the login or any setting later, edit the variable in Vercel and redeploy.
