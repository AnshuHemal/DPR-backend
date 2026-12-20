# DPR API

Express + MongoDB Atlas (Mongoose) API for the DPR app. Runs locally with `npm run dev` and deploys to
[Vercel](https://vercel.com) as a serverless function.

```
server/
â”œâ”€â”€ api/index.js        Vercel function entry (loads the compiled dist/vercel.js)
â”œâ”€â”€ src/
â”‚   â”œâ”€â”€ index.ts        Local entry: connects to MongoDB, then listens on PORT
â”‚   â”œâ”€â”€ vercel.ts       Vercel entry: connects (reusing the connection) and runs Express
â”‚   â”œâ”€â”€ app.ts          Express app and routes
â”‚   â”œâ”€â”€ config/         env validation (zod) and the MongoDB connection
â”‚   â”œâ”€â”€ middleware/     auth (JWT) and error handling
â”‚   â”œâ”€â”€ models/         Mongoose models
â”‚   â””â”€â”€ routes/         auth, machines, dies, die-options, production-logs, dashboard, reports, health
â”œâ”€â”€ public/robots.txt   Keeps search engines away from the API
â”œâ”€â”€ vercel.json         Build command, rewrites and function settings
â””â”€â”€ .env.example        Every setting the server reads
```

## Settings (environment variables)

| Variable | Required | Notes |
| --- | --- | --- |
| `MONGODB_URI` | yes | Atlas connection string (`mongodb+srv://user:password@cluster.../`) |
| `MONGODB_DB_NAME` | no | Defaults to `dpr` |
| `ADMIN_USERNAME` | yes | The one account that can sign in |
| `ADMIN_PASSWORD` | yes | At least 8 characters; use a strong one |
| `JWT_SECRET` | yes | At least 32 characters. Changing it signs everyone out |
| `JWT_EXPIRES_IN` | no | Session length, default `7d` |
| `CORS_ORIGIN` | no | `*` (default) or a comma-separated list of origins |
| `PORT` | local only | Default `4100` |
| `DNS_SERVERS` | local only | Only if the server fails with `querySrv ECONNREFUSED`, e.g. `1.1.1.1,8.8.8.8` |

Generate a `JWT_SECRET`:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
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
3. **Environment Variables** (Settings): add `MONGODB_URI`, `MONGODB_DB_NAME`, `ADMIN_USERNAME`, `ADMIN_PASSWORD`,
   `JWT_SECRET` and `JWT_EXPIRES_IN`. Do not add `PORT` or `DNS_SERVERS`.
4. **Deploy**, then open `https://<your-project>.vercel.app/api/health`. You should see
   `{"status":"ok","database":"connected"}`.
5. **Region** (Settings, Functions, Function Region): pick the one closest to your Atlas cluster (for Mumbai,
   `bom1`) so database calls are fast.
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
