const express = require('express');
const router = express.Router({ mergeParams: true });
const pool = require('../db');

// GET /api/tickets/:id/comments
router.get('/', async (req, res) => {
  try {
    const { id } = req.params;
    const result = await pool.query(
      'SELECT * FROM comments WHERE ticket_id = $1 ORDER BY created_at ASC',
      [id]
    );
    res.json({ data: result.rows });
  } catch (err) {
    console.error('GET /comments error:', err);
    res.status(500).json({ error: 'Failed to fetch comments' });
  }
});

// POST /api/tickets/:id/comments
router.post('/', async (req, res) => {
  try {
    const { id } = req.params;
    const { author, body } = req.body;

    if (!author || !body) {
      return res.status(400).json({ error: 'Author and body are required' });
    }

    // Verify ticket exists
    const ticket = await pool.query('SELECT id FROM tickets WHERE id = $1', [id]);
    if (ticket.rows.length === 0) {
      return res.status(404).json({ error: 'Ticket not found' });
    }

    const result = await pool.query(
      'INSERT INTO comments (ticket_id, author, body) VALUES ($1, $2, $3) RETURNING *',
      [id, author, body]
    );

    // Log event
    await pool.query(
      `INSERT INTO ticket_events (ticket_id, event_type, to_value, actor)
       VALUES ($1, 'commented', $2, $3)`,
      [id, body.substring(0, 100), author]
    );

    // Update ticket updated_at
    await pool.query('UPDATE tickets SET updated_at = now() WHERE id = $1', [id]);

    res.status(201).json({ data: result.rows[0] });
  } catch (err) {
    console.error('POST /comments error:', err);
    res.status(500).json({ error: 'Failed to create comment' });
  }
});

module.exports = router;
