const express = require('express');
const router = express.Router();
const pool = require('../db');

// GET /api/workgroups
router.get('/', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM workgroups ORDER BY name');
    res.json({ data: result.rows });
  } catch (err) {
    console.error('GET /workgroups error:', err);
    res.status(500).json({ error: 'Failed to fetch workgroups' });
  }
});

// GET /api/workgroups/:id
router.get('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const result = await pool.query('SELECT * FROM workgroups WHERE id = $1', [id]);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Workgroup not found' });
    }
    res.json({ data: result.rows[0] });
  } catch (err) {
    console.error('GET /workgroups/:id error:', err);
    res.status(500).json({ error: 'Failed to fetch workgroup' });
  }
});

// PATCH /api/workgroups/:id (admin only)
router.patch('/:id', async (req, res) => {
  try {
    const username = req.headers['x-user'] || '';
    const userResult = await pool.query('SELECT role FROM users WHERE username = $1', [username]);
    if (userResult.rows.length === 0 || userResult.rows[0].role !== 'admin') {
      return res.status(403).json({ error: 'Admin access required' });
    }

    const { id } = req.params;
    const { name, stages, agents, submission_types, url_forms, url_ticket_only } = req.body;

    const updates = [];
    const params = [];
    let idx = 1;

    if (name !== undefined) {
      updates.push(`name = $${idx++}`);
      params.push(name);
    }
    if (stages !== undefined) {
      updates.push(`stages = $${idx++}`);
      params.push(stages);
    }
    if (agents !== undefined) {
      updates.push(`agents = $${idx++}`);
      params.push(agents);
    }
    if (submission_types !== undefined) {
      updates.push(`submission_types = $${idx++}`);
      params.push(submission_types);
    }
    if (url_forms !== undefined) {
      updates.push(`url_forms = $${idx++}`);
      params.push(url_forms);
    }
    if (url_ticket_only !== undefined) {
      updates.push(`url_ticket_only = $${idx++}`);
      params.push(url_ticket_only);
    }

    if (updates.length === 0) {
      const current = await pool.query('SELECT * FROM workgroups WHERE id = $1', [id]);
      return res.json({ data: current.rows[0] });
    }

    params.push(id);
    const result = await pool.query(
      `UPDATE workgroups SET ${updates.join(', ')} WHERE id = $${idx} RETURNING *`,
      params
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Workgroup not found' });
    }

    res.json({ data: result.rows[0] });
  } catch (err) {
    console.error('PATCH /workgroups/:id error:', err);
    res.status(500).json({ error: 'Failed to update workgroup' });
  }
});

module.exports = router;
