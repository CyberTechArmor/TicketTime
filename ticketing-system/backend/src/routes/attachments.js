const express = require('express');
const router = express.Router({ mergeParams: true });
const path = require('path');
const pool = require('../db');
const upload = require('../upload');

const uploadDir = process.env.UPLOAD_DIR || '/uploads';

// GET /api/tickets/:id/attachments
router.get('/', async (req, res) => {
  try {
    const { id } = req.params;
    const result = await pool.query(
      'SELECT * FROM attachments WHERE ticket_id = $1 ORDER BY created_at ASC',
      [id]
    );
    const data = result.rows.map(a => ({
      ...a,
      url: `/api/attachments/file/${a.stored_name}`,
    }));
    res.json({ data });
  } catch (err) {
    console.error('GET /attachments error:', err);
    res.status(500).json({ error: 'Failed to fetch attachments' });
  }
});

// POST /api/tickets/:id/attachments
router.post('/', upload.array('attachments', 10), async (req, res) => {
  try {
    const { id } = req.params;
    const uploadedBy = req.headers['x-user'] || req.body.uploaded_by || 'unknown';
    const isCommentImage = req.body.is_comment_image === 'true';

    if (!req.files || req.files.length === 0) {
      return res.status(400).json({ error: 'No files uploaded' });
    }

    const results = [];
    for (const file of req.files) {
      const result = await pool.query(
        `INSERT INTO attachments (ticket_id, filename, stored_name, mimetype, size_bytes, uploaded_by, is_comment_image)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
        [id, file.originalname, file.filename, file.mimetype, file.size, uploadedBy, isCommentImage]
      );
      results.push({
        ...result.rows[0],
        url: `/api/attachments/file/${result.rows[0].stored_name}`,
      });
    }

    res.status(201).json({ data: results });
  } catch (err) {
    console.error('POST /attachments error:', err);
    res.status(500).json({ error: 'Failed to upload attachments' });
  }
});

// GET /api/attachments/file/:stored_name
router.get('/file/:stored_name', (req, res) => {
  const { stored_name } = req.params;
  const filePath = path.join(uploadDir, stored_name);
  res.sendFile(filePath, (err) => {
    if (err) {
      res.status(404).json({ error: 'File not found' });
    }
  });
});

module.exports = router;
