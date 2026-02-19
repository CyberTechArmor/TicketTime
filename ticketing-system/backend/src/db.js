const { Pool } = require('pg');

const pool = new Pool({
  host: process.env.DB_HOST || 'db',
  port: parseInt(process.env.DB_PORT || '5432'),
  database: process.env.POSTGRES_DB || 'ticketing',
  user: process.env.POSTGRES_USER || 'tickets',
  password: process.env.POSTGRES_PASSWORD || 'changeme',
});

pool.on('error', (err) => {
  console.error('Unexpected database error:', err);
});

module.exports = pool;
