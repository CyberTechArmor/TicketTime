const express = require('express');
const router = express.Router({ mergeParams: true });
const pool = require('../db');

// Middleware to check agent/admin role
async function requireAgentOrAdmin(req, res, next) {
  const username = req.headers['x-user'] || '';
  if (!username) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  const result = await pool.query('SELECT role FROM users WHERE username = $1', [username]);
  if (result.rows.length === 0 || result.rows[0].role === 'viewer') {
    return res.status(403).json({ error: 'Access denied' });
  }
  next();
}

// GET /api/tickets/:id/notes
router.get('/', requireAgentOrAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const result = await pool.query(
      'SELECT * FROM notes WHERE ticket_id = $1 ORDER BY created_at ASC',
      [id]
    );
    res.json({ data: result.rows });
  } catch (err) {
    console.error('GET /notes error:', err);
    res.status(500).json({ error: 'Failed to fetch notes' });
  }
});

// POST /api/tickets/:id/notes
router.post('/', requireAgentOrAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { author, note } = req.body;

    if (!author || !note) {
      return res.status(400).json({ error: 'Author and note are required' });
    }

    const result = await pool.query(
      'INSERT INTO notes (ticket_id, author, note) VALUES ($1, $2, $3) RETURNING *',
      [id, author, note]
    );

    res.status(201).json({ data: result.rows[0] });
  } catch (err) {
    console.error('POST /notes error:', err);
    res.status(500).json({ error: 'Failed to create note' });
  }
});

module.exports = router;
