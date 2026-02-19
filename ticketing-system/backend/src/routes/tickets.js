const express = require('express');
const router = express.Router();
const pool = require('../db');
const upload = require('../upload');

// GET /api/tickets
router.get('/', async (req, res) => {
  try {
    const { workgroup, status, assignee, search, page = 1, limit = 100 } = req.query;
    const conditions = [];
    const params = [];
    let idx = 1;

    if (workgroup) {
      conditions.push(`t.workgroup_id = $${idx++}`);
      params.push(workgroup);
    }
    if (status) {
      conditions.push(`t.status = $${idx++}`);
      params.push(status);
    }
    if (assignee) {
      conditions.push(`t.assignee ILIKE $${idx++}`);
      params.push(`%${assignee}%`);
    }
    if (search) {
      conditions.push(`(
        t.title ILIKE $${idx} OR
        t.ticket_number ILIKE $${idx} OR
        t.submitter ILIKE $${idx} OR
        t.assignee ILIKE $${idx} OR
        t.description ILIKE $${idx} OR
        t.category ILIKE $${idx} OR
        t.status ILIKE $${idx} OR
        t.location ILIKE $${idx}
      )`);
      params.push(`%${search}%`);
      idx++;
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const offset = (parseInt(page) - 1) * parseInt(limit);

    const countResult = await pool.query(
      `SELECT COUNT(*) FROM tickets t ${where}`,
      params
    );

    const result = await pool.query(
      `SELECT t.*, w.name as workgroup_name, w.stages as workgroup_stages
       FROM tickets t
       LEFT JOIN workgroups w ON t.workgroup_id = w.id
       ${where}
       ORDER BY t.created_at DESC
       LIMIT $${idx++} OFFSET $${idx++}`,
      [...params, parseInt(limit), offset]
    );

    res.json({
      data: result.rows,
      meta: {
        total: parseInt(countResult.rows[0].count),
        page: parseInt(page),
        limit: parseInt(limit),
      },
    });
  } catch (err) {
    console.error('GET /tickets error:', err);
    res.status(500).json({ error: 'Failed to fetch tickets' });
  }
});

// GET /api/tickets/:id
router.get('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const currentUser = req.headers['x-user'] || '';

    const ticketResult = await pool.query(
      `SELECT t.*, w.name as workgroup_name, w.stages as workgroup_stages, w.agents as workgroup_agents
       FROM tickets t
       LEFT JOIN workgroups w ON t.workgroup_id = w.id
       WHERE t.id = $1`,
      [id]
    );

    if (ticketResult.rows.length === 0) {
      return res.status(404).json({ error: 'Ticket not found' });
    }

    const ticket = ticketResult.rows[0];

    // Check permissions
    let userResult = await pool.query('SELECT * FROM users WHERE username = $1', [currentUser]);
    const user = userResult.rows[0];
    const role = user ? user.role : 'viewer';

    const canViewDetails = role === 'admin' || role === 'agent' || ticket.submitter === currentUser;

    if (!canViewDetails) {
      return res.json({
        data: {
          id: ticket.id,
          ticket_number: ticket.ticket_number,
          status: ticket.status,
          workgroup_id: ticket.workgroup_id,
          created_at: ticket.created_at,
          restricted: true,
        },
      });
    }

    const comments = await pool.query(
      'SELECT * FROM comments WHERE ticket_id = $1 ORDER BY created_at ASC',
      [id]
    );

    let notesData = [];
    if (role === 'admin' || role === 'agent') {
      const notesResult = await pool.query(
        'SELECT * FROM notes WHERE ticket_id = $1 ORDER BY created_at ASC',
        [id]
      );
      notesData = notesResult.rows;
    }

    const attachments = await pool.query(
      'SELECT * FROM attachments WHERE ticket_id = $1 ORDER BY created_at ASC',
      [id]
    );

    const events = await pool.query(
      'SELECT * FROM ticket_events WHERE ticket_id = $1 ORDER BY created_at ASC',
      [id]
    );

    res.json({
      data: {
        ...ticket,
        comments: comments.rows,
        notes: notesData,
        attachments: attachments.rows.map(a => ({
          ...a,
          url: `/api/attachments/file/${a.stored_name}`,
        })),
        events: events.rows,
      },
    });
  } catch (err) {
    console.error('GET /tickets/:id error:', err);
    res.status(500).json({ error: 'Failed to fetch ticket' });
  }
});

// POST /api/tickets
router.post('/', upload.array('attachments', 10), async (req, res) => {
  try {
    const { title, description, submitter, assignee, workgroup_id, category, location } = req.body;

    if (!title || !submitter) {
      return res.status(400).json({ error: 'Title and submitter are required' });
    }

    // Get workgroup to determine initial status
    let initialStatus = 'Open';
    if (workgroup_id) {
      const wg = await pool.query('SELECT stages FROM workgroups WHERE id = $1', [workgroup_id]);
      if (wg.rows.length > 0 && wg.rows[0].stages && wg.rows[0].stages.length > 0) {
        initialStatus = wg.rows[0].stages[0];
      }
    }

    const result = await pool.query(
      `INSERT INTO tickets (title, description, submitter, assignee, workgroup_id, category, status, location)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING *`,
      [title, description || '', submitter, assignee || null, workgroup_id || null, category || null, initialStatus, location || null]
    );

    const ticket = result.rows[0];

    // Log creation event
    await pool.query(
      `INSERT INTO ticket_events (ticket_id, event_type, to_value, actor)
       VALUES ($1, 'created', $2, $3)`,
      [ticket.id, initialStatus, submitter]
    );

    // Handle file uploads
    if (req.files && req.files.length > 0) {
      for (const file of req.files) {
        await pool.query(
          `INSERT INTO attachments (ticket_id, filename, stored_name, mimetype, size_bytes, uploaded_by)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [ticket.id, file.originalname, file.filename, file.mimetype, file.size, submitter]
        );
      }
    }

    res.status(201).json({ data: ticket });
  } catch (err) {
    console.error('POST /tickets error:', err);
    res.status(500).json({ error: 'Failed to create ticket' });
  }
});

// PATCH /api/tickets/:id
router.patch('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { status, assignee, category, location } = req.body;
    const actor = req.headers['x-user'] || 'system';

    const current = await pool.query('SELECT * FROM tickets WHERE id = $1', [id]);
    if (current.rows.length === 0) {
      return res.status(404).json({ error: 'Ticket not found' });
    }
    const ticket = current.rows[0];

    const updates = [];
    const params = [];
    let idx = 1;

    if (status !== undefined && status !== ticket.status) {
      updates.push(`status = $${idx++}`);
      params.push(status);

      await pool.query(
        `INSERT INTO ticket_events (ticket_id, event_type, from_value, to_value, actor)
         VALUES ($1, 'status_changed', $2, $3, $4)`,
        [id, ticket.status, status, actor]
      );
    }

    if (assignee !== undefined) {
      updates.push(`assignee = $${idx++}`);
      params.push(assignee || null);

      if (assignee !== ticket.assignee) {
        await pool.query(
          `INSERT INTO ticket_events (ticket_id, event_type, from_value, to_value, actor)
           VALUES ($1, 'assigned', $2, $3, $4)`,
          [id, ticket.assignee || '', assignee || '', actor]
        );
      }
    }

    if (category !== undefined) {
      updates.push(`category = $${idx++}`);
      params.push(category);
    }

    if (location !== undefined) {
      updates.push(`location = $${idx++}`);
      params.push(location);
    }

    if (updates.length === 0) {
      return res.json({ data: ticket });
    }

    updates.push(`updated_at = now()`);
    params.push(id);

    const result = await pool.query(
      `UPDATE tickets SET ${updates.join(', ')} WHERE id = $${idx} RETURNING *`,
      params
    );

    res.json({ data: result.rows[0] });
  } catch (err) {
    console.error('PATCH /tickets/:id error:', err);
    res.status(500).json({ error: 'Failed to update ticket' });
  }
});

// DELETE /api/tickets/:id (soft-close)
router.delete('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const actor = req.headers['x-user'] || 'system';

    const current = await pool.query(
      `SELECT t.*, w.stages FROM tickets t LEFT JOIN workgroups w ON t.workgroup_id = w.id WHERE t.id = $1`,
      [id]
    );
    if (current.rows.length === 0) {
      return res.status(404).json({ error: 'Ticket not found' });
    }

    const ticket = current.rows[0];
    const stages = ticket.stages || ['Open', 'In Progress', 'Completed'];
    const lastStage = stages[stages.length - 1];

    await pool.query(
      `INSERT INTO ticket_events (ticket_id, event_type, from_value, to_value, actor)
       VALUES ($1, 'status_changed', $2, $3, $4)`,
      [id, ticket.status, lastStage, actor]
    );

    const result = await pool.query(
      'UPDATE tickets SET status = $1, updated_at = now() WHERE id = $2 RETURNING *',
      [lastStage, id]
    );

    res.json({ data: result.rows[0] });
  } catch (err) {
    console.error('DELETE /tickets/:id error:', err);
    res.status(500).json({ error: 'Failed to close ticket' });
  }
});

// POST /api/tickets/:id/transfer
router.post('/:id/transfer', async (req, res) => {
  try {
    const { id } = req.params;
    const { targetWorkgroup } = req.body;
    const actor = req.headers['x-user'] || 'system';

    if (!targetWorkgroup) {
      return res.status(400).json({ error: 'targetWorkgroup is required' });
    }

    const wg = await pool.query('SELECT * FROM workgroups WHERE id = $1', [targetWorkgroup]);
    if (wg.rows.length === 0) {
      return res.status(404).json({ error: 'Target workgroup not found' });
    }

    const current = await pool.query('SELECT * FROM tickets WHERE id = $1', [id]);
    if (current.rows.length === 0) {
      return res.status(404).json({ error: 'Ticket not found' });
    }

    const newStages = wg.rows[0].stages || ['Open', 'In Progress', 'Completed'];
    const newStatus = newStages[0];

    await pool.query(
      `INSERT INTO ticket_events (ticket_id, event_type, from_value, to_value, actor)
       VALUES ($1, 'transferred', $2, $3, $4)`,
      [id, current.rows[0].workgroup_id, targetWorkgroup, actor]
    );

    const result = await pool.query(
      'UPDATE tickets SET workgroup_id = $1, status = $2, updated_at = now() WHERE id = $3 RETURNING *',
      [targetWorkgroup, newStatus, id]
    );

    res.json({ data: result.rows[0] });
  } catch (err) {
    console.error('POST /tickets/:id/transfer error:', err);
    res.status(500).json({ error: 'Failed to transfer ticket' });
  }
});

module.exports = router;
