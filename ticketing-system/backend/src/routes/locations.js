const express = require('express');
const router = express.Router();
const pool = require('../db');

// GET /api/locations
router.get('/', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM locations ORDER BY department_name');
    res.json({ data: result.rows });
  } catch (err) {
    console.error('GET /locations error:', err);
    res.status(500).json({ error: 'Failed to fetch locations' });
  }
});

module.exports = router;
