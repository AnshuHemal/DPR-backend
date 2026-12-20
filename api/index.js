// Vercel serverless entry. `vercel.json` rewrites every path to this function, and `npm run build` compiles
// src/ to dist/ first. The handler connects to MongoDB (reusing the connection between requests) and runs Express.
const { default: handler } = require('../dist/vercel.js');

module.exports = handler;
