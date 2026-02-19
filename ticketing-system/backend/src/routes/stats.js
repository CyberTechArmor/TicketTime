const express = require('express');
const router = express.Router();
const pool = require('../db');

// GET /api/stats
router.get('/', async (req, res) => {
  try {
    const { workgroup_id } = req.query;
    const conditions = [];
    const params = [];
    let idx = 1;

    if (workgroup_id) {
      conditions.push(`workgroup_id = $${idx++}`);
      params.push(workgroup_id);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    // By status
    const statusResult = await pool.query(
      `SELECT status, COUNT(*)::int as count FROM tickets ${where} GROUP BY status`,
      params
    );
    const byStatus = {};
    statusResult.rows.forEach(r => { byStatus[r.status] = r.count; });

    // By category
    const catResult = await pool.query(
      `SELECT category, COUNT(*)::int as count FROM tickets ${where} AND category IS NOT NULL GROUP BY category`.replace(' AND ', conditions.length > 0 ? ' AND ' : ' WHERE '),
      params
    );
    const byPriority = {};
    catResult.rows.forEach(r => { byPriority[r.category] = r.count; });

    // Open total
    const openWhere = conditions.length > 0
      ? `WHERE ${conditions.join(' AND ')} AND status NOT IN (SELECT COALESCE(stages[array_length(stages,1)], 'Completed') FROM workgroups WHERE id = tickets.workgroup_id)`
      : `WHERE status NOT IN ('Completed', 'Resolved', 'Complete')`;

    let openTotal = 0;
    try {
      const openResult = await pool.query(
        `SELECT COUNT(*)::int as count FROM tickets ${where}
         AND status NOT IN ('Completed', 'Resolved', 'Complete')`,
        params
      );
      openTotal = openResult.rows[0].count;
    } catch {
      openTotal = 0;
    }

    // Resolved today
    let resolvedToday = 0;
    try {
      const resolvedResult = await pool.query(
        `SELECT COUNT(*)::int as count FROM tickets ${where}
         ${conditions.length > 0 ? 'AND' : 'WHERE'} status IN ('Completed', 'Resolved', 'Complete')
         AND updated_at >= CURRENT_DATE`,
        params
      );
      resolvedToday = resolvedResult.rows[0].count;
    } catch {
      resolvedToday = 0;
    }

    // Created last 30 days
    const last30 = await pool.query(
      `SELECT DATE(created_at) as date, COUNT(*)::int as count
       FROM tickets ${where}
       ${conditions.length > 0 ? 'AND' : 'WHERE'} created_at >= now() - interval '30 days'
       GROUP BY DATE(created_at)
       ORDER BY date`,
      params
    );

    res.json({
      data: {
        byStatus,
        byPriority,
        openTotal,
        resolvedToday,
        createdLast30Days: last30.rows,
      },
    });
  } catch (err) {
    console.error('GET /stats error:', err);
    res.status(500).json({ error: 'Failed to fetch stats' });
  }
});

module.exports = router;
