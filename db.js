const mysql = require('mysql2');
const fs = require('fs');
const path = require('path');
require('dotenv').config();

function getSslConfig() {
  if (process.env.DB_SSL === 'false') {
    return undefined;
  }

  if (process.env.DB_SSL_CA) {
    return {
      ca: process.env.DB_SSL_CA.replace(/\\n/g, '\n'),
      minVersion: 'TLSv1.2',
      rejectUnauthorized: true,
    };
  }

  if (process.env.DB_USE_CA_PEM === 'true') {
    const caPath = path.join(__dirname, 'certificate', 'ca.pem');
    if (fs.existsSync(caPath)) {
      return {
        ca: fs.readFileSync(caPath),
        minVersion: 'TLSv1.2',
        rejectUnauthorized: true,
      };
    }
  }

  return {
    minVersion: 'TLSv1.2',
    rejectUnauthorized: true,
  };
}

const pool = mysql.createPool({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT) || 4000,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  ssl: getSslConfig(),
  waitForConnections: true,
  connectionLimit: 10,
  maxIdle: 5,
  idleTimeout: 60000,
  queueLimit: 0,
  enableKeepAlive: true,
  keepAliveInitialDelay: 10000,
  supportBigNumbers: true,
});

const promisePool = pool.promise();

const TRANSIENT_CODES = new Set([
  'ECONNRESET',
  'PROTOCOL_CONNECTION_LOST',
  'PROTOCOL_ENQUEUE_AFTER_FATAL_ERROR',
  'ETIMEDOUT',
  'EPIPE',
]);

function withRetry(methodName) {
  const original = promisePool[methodName].bind(promisePool);
  return async (...args) => {
    try {
      return await original(...args);
    } catch (err) {
      if (TRANSIENT_CODES.has(err?.code)) {
        return original(...args);
      }
      throw err;
    }
  };
}

promisePool.query = withRetry('query');
promisePool.execute = withRetry('execute');

module.exports = promisePool;
