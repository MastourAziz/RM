const express = require('express');
const router = express.Router();
const pool = require('../../config/db');
const auth = require('../../middleware/auth');

// GET all conversations for current user
router.get('/conversations', auth, async (req, res) => {
    try {
        const result = await pool.query(`
      SELECT 
        m.id, m.content, m.created_at, m.read,
        m.listing_id, m.from_user, m.to_user,
        u1.name as from_name, u1.avatar as from_avatar,
        u2.name as to_name, u2.avatar as to_avatar,
        l.title as listing_title
      FROM messages m
      JOIN users u1 ON m.from_user = u1.id
      JOIN users u2 ON m.to_user = u2.id
      JOIN listings l ON m.listing_id = l.id
      WHERE (m.from_user = $1 OR m.to_user = $1)
      AND m.id IN (
        SELECT MAX(id) FROM messages
        WHERE from_user = $1 OR to_user = $1
        GROUP BY listing_id,
          LEAST(from_user, to_user),
          GREATEST(from_user, to_user)
      )
      ORDER BY m.created_at DESC
    `, [req.userId]);
        res.json(result.rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// GET messages between two users for a listing
router.get('/:listing_id/:other_user_id', auth, async (req, res) => {
    const { listing_id, other_user_id } = req.params;
    try {
        // Mark as read
        await pool.query(
            `UPDATE messages SET read = TRUE 
       WHERE to_user = $1 AND from_user = $2 AND listing_id = $3`,
            [req.userId, other_user_id, listing_id]
        );
        const result = await pool.query(`
      SELECT m.*, 
        u.name as sender_name, u.avatar as sender_avatar
      FROM messages m
      JOIN users u ON m.from_user = u.id
      WHERE m.listing_id = $1
        AND ((m.from_user = $2 AND m.to_user = $3)
          OR (m.from_user = $3 AND m.to_user = $2))
      ORDER BY m.created_at ASC
    `, [listing_id, req.userId, other_user_id]);
        res.json(result.rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// POST send message
router.post('/', auth, async (req, res) => {
    const { to_user, listing_id, content } = req.body;
    if (!content?.trim()) return res.status(400).json({ error: 'Nachricht leer' });
    try {
        const result = await pool.query(
            `INSERT INTO messages (from_user, to_user, listing_id, content)
       VALUES ($1, $2, $3, $4) RETURNING *`,
            [req.userId, to_user, listing_id, content.trim()]
        );
        res.status(201).json(result.rows[0]);
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
});

// GET unread count
router.get('/unread/count', auth, async (req, res) => {
    try {
        const result = await pool.query(
            `SELECT COUNT(*) as count FROM messages 
       WHERE to_user = $1 AND read = FALSE`,
            [req.userId]
        );
        res.json({ count: parseInt(result.rows[0].count) });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

module.exports = router;