'use strict';

const fs = require('node:fs');
const path = require('node:path');

const APP_ROOT = path.resolve(__dirname, '..');
const ENV_FILE = path.join(APP_ROOT, '.env');
const LOG_DIR = path.join(APP_ROOT, 'logs');

/**
 * Parses key=value pairs from .env using Node built-ins so PM2 injects
 * runtime variables without requiring external dotenv packages.
 */
function loadDotEnv(filePath) {
  const parsed = {};
  if (!fs.existsSync(filePath)) {
    return parsed;
  }

  const raw = fs.readFileSync(filePath, 'utf8');
  for (const lineRaw of raw.split(/\r?\n/)) {
    const line = lineRaw.trim();
    if (!line || line.startsWith('#')) continue;

    const clean = line.startsWith('export ') ? line.slice(7).trim() : line;
    const eqIndex = clean.indexOf('=');
    if (eqIndex <= 0) continue;

    const key = clean.slice(0, eqIndex).trim();
    let value = clean.slice(eqIndex + 1).trim();

    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      value = value.slice(1, -1);
    }

    if (key) {
      parsed[key] = value;
    }
  }

  return parsed;
}

const dotEnv = loadDotEnv(ENV_FILE);

const baseEnv = {
  ...dotEnv,
  NODE_ENV: 'production',
  PORT: dotEnv.PORT || '3001',
};

module.exports = {
  apps: [
    {
      name: 'tapri-backend',
      script: './backend/dist/backend/src/server.js',
      cwd: APP_ROOT,
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      watch: false,
      max_memory_restart: '550M',
      kill_timeout: 5000,
      wait_ready: false,
      node_args: '--max-old-space-size=480',
      merge_logs: true,
      time: true,
      log_date_format: 'YYYY-MM-DD HH:mm:ss Z',
      out_file: path.join(LOG_DIR, 'tapri-backend-out.log'),
      error_file: path.join(LOG_DIR, 'tapri-backend-error.log'),
      env: baseEnv,
      env_production: baseEnv,
    },
  ],
};
