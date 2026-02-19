const express = require('express');
const router = express.Router();
const pool = require('../db');

// GET /api/forms
router.get('/', async (req, res) => {
  try {
    const { workgroup_id } = req.query;
    let query = 'SELECT * FROM submission_forms WHERE is_active = true';
    const params = [];

    if (workgroup_id) {
      query += ' AND workgroup_id = $1';
      params.push(workgroup_id);
    }

    query += ' ORDER BY title';
    const result = await pool.query(query, params);
    res.json({ data: result.rows });
  } catch (err) {
    console.error('GET /forms error:', err);
    res.status(500).json({ error: 'Failed to fetch forms' });
  }
});

// GET /api/forms/:id
router.get('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const result = await pool.query('SELECT * FROM submission_forms WHERE id = $1', [id]);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Form not found' });
    }
    res.json({ data: result.rows[0] });
  } catch (err) {
    console.error('GET /forms/:id error:', err);
    res.status(500).json({ error: 'Failed to fetch form' });
  }
});

// POST /api/forms
router.post('/', async (req, res) => {
  try {
    const username = req.headers['x-user'] || '';
    const userResult = await pool.query('SELECT role FROM users WHERE username = $1', [username]);
    if (userResult.rows.length === 0 || userResult.rows[0].role !== 'admin') {
      return res.status(403).json({ error: 'Admin access required' });
    }

    const { workgroup_id, title, content, is_active } = req.body;
    if (!workgroup_id || !title || !content) {
      return res.status(400).json({ error: 'workgroup_id, title, and content are required' });
    }

    const result = await pool.query(
      `INSERT INTO submission_forms (workgroup_id, title, content, is_active)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [workgroup_id, title, content, is_active !== false]
    );

    res.status(201).json({ data: result.rows[0] });
  } catch (err) {
    console.error('POST /forms error:', err);
    res.status(500).json({ error: 'Failed to create form' });
  }
});

// PATCH /api/forms/:id
router.patch('/:id', async (req, res) => {
  try {
    const username = req.headers['x-user'] || '';
    const userResult = await pool.query('SELECT role FROM users WHERE username = $1', [username]);
    if (userResult.rows.length === 0 || userResult.rows[0].role !== 'admin') {
      return res.status(403).json({ error: 'Admin access required' });
    }

    const { id } = req.params;
    const { title, content, is_active } = req.body;
    const updates = [];
    const params = [];
    let idx = 1;

    if (title !== undefined) { updates.push(`title = $${idx++}`); params.push(title); }
    if (content !== undefined) { updates.push(`content = $${idx++}`); params.push(content); }
    if (is_active !== undefined) { updates.push(`is_active = $${idx++}`); params.push(is_active); }

    if (updates.length === 0) {
      const current = await pool.query('SELECT * FROM submission_forms WHERE id = $1', [id]);
      return res.json({ data: current.rows[0] });
    }

    params.push(id);
    const result = await pool.query(
      `UPDATE submission_forms SET ${updates.join(', ')} WHERE id = $${idx} RETURNING *`,
      params
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Form not found' });
    }

    res.json({ data: result.rows[0] });
  } catch (err) {
    console.error('PATCH /forms/:id error:', err);
    res.status(500).json({ error: 'Failed to update form' });
  }
});

// DELETE /api/forms/:id
router.delete('/:id', async (req, res) => {
  try {
    const username = req.headers['x-user'] || '';
    const userResult = await pool.query('SELECT role FROM users WHERE username = $1', [username]);
    if (userResult.rows.length === 0 || userResult.rows[0].role !== 'admin') {
      return res.status(403).json({ error: 'Admin access required' });
    }

    const { id } = req.params;
    await pool.query('DELETE FROM submission_forms WHERE id = $1', [id]);
    res.json({ data: { deleted: true } });
  } catch (err) {
    console.error('DELETE /forms/:id error:', err);
    res.status(500).json({ error: 'Failed to delete form' });
  }
});

module.exports = router;
