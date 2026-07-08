const express = require('express');
const router = express.Router();
const pool = require('../../config/db');
const auth = require('../../middleware/auth');

// GET reviews for a listing
router.get('/:listing_id', async (req, res) => {
    try {
        const result = await pool.query(
            `SELECT r.*, u.name as user_name, u.avatar as user_avatar
       FROM reviews r JOIN users u ON r.user_id = u.id
       WHERE r.listing_id = $1
       ORDER BY r.created_at DESC`,
            [req.params.listing_id]
        );
        const avg = result.rows.length > 0
            ? result.rows.reduce((s, r) => s + r.rating, 0) / result.rows.length
            : 0;
        res.json({ reviews: result.rows, average: Math.round(avg * 10) / 10, count: result.rows.length });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// POST review
router.post('/:listing_id', auth, async (req, res) => {
    const { rating, comment } = req.body;
    try {
        const result = await pool.query(
            `INSERT INTO reviews (user_id, listing_id, rating, comment)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (user_id, listing_id)
       DO UPDATE SET rating = $3, comment = $4
       RETURNING *`,
            [req.userId, req.params.listing_id, rating, comment]
        );
        res.status(201).json(result.rows[0]);
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
});

module.exports = router;