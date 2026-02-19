const express = require('express');
const router = express.Router();
const pool = require('../db');

// GET /api/users
router.get('/', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT u.*, w.name as workgroup_name
       FROM users u
       LEFT JOIN workgroups w ON u.workgroup_id = w.id
       ORDER BY u.username`
    );
    res.json({ data: result.rows });
  } catch (err) {
    console.error('GET /users error:', err);
    res.status(500).json({ error: 'Failed to fetch users' });
  }
});

// POST /api/users
router.post('/', async (req, res) => {
  try {
    const { username, display_name, role, workgroup_id } = req.body;

    if (!username) {
      return res.status(400).json({ error: 'Username is required' });
    }

    const result = await pool.query(
      `INSERT INTO users (username, display_name, role, workgroup_id)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [username, display_name || username, role || 'viewer', workgroup_id || null]
    );

    res.status(201).json({ data: result.rows[0] });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'Username already exists' });
    }
    console.error('POST /users error:', err);
    res.status(500).json({ error: 'Failed to create user' });
  }
});

module.exports = router;
