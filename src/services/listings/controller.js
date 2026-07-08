const pool = require('../../config/db');

const getAllListings = async (req, res) => {
    try {
        const { district, maxPrice, pets, smoking } = req.query;
        let query = `
      SELECT l.*, u.name as owner_name, u.avatar as owner_avatar, u.is_premium as owner_premium
      FROM listings l
      JOIN users u ON l.user_id = u.id
      WHERE l.status = 'active'
    `;
        const params = [];
        let i = 1;
        if (district) { query += ` AND l.district = $${i++}`; params.push(district); }
        if (maxPrice) { query += ` AND l.price <= $${i++}`; params.push(maxPrice); }
        if (pets === 'true') { query += ` AND l.pets_allowed = TRUE`; }
        if (smoking === 'true') { query += ` AND l.smoking_allowed = TRUE`; }
        query += ' ORDER BY l.created_at DESC';
        const result = await pool.query(query, params);
        res.json(result.rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};

const getListing = async (req, res) => {
    try {
        const result = await pool.query(
            `SELECT l.*, u.name as owner_name, u.avatar as owner_avatar,
              u.bio as owner_bio, u.lifestyle as owner_lifestyle,
              u.is_premium as owner_premium, u.is_verified as owner_verified
       FROM listings l JOIN users u ON l.user_id = u.id
       WHERE l.id = $1`, [req.params.id]
        );
        if (!result.rows[0]) return res.status(404).json({ error: 'Nicht gefunden' });
        res.json(result.rows[0]);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};

const createListing = async (req, res) => {
    const {
        title, description, address, district, price, rooms,
        size_m2, available_from, flatmates, pets_allowed,
        smoking_allowed, furnished, images  // ← أضف images هنا
    } = req.body;
    try {
        const result = await pool.query(
            `INSERT INTO listings 
       (user_id, title, description, address, district, price, rooms, 
        size_m2, available_from, flatmates, pets_allowed, smoking_allowed, 
        furnished, images)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) 
       RETURNING *`,
            [req.userId, title, description, address, district, price, rooms,
                size_m2, available_from, flatmates, pets_allowed, smoking_allowed,
                furnished, images || []]  // ← أضف images هنا
        );
        res.status(201).json(result.rows[0]);
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
};

const getMatchScore = async (req, res) => {
    const { id } = req.params;
    try {
        const userResult = await pool.query('SELECT * FROM users WHERE id = $1', [req.userId]);
        const listingResult = await pool.query(
            'SELECT l.*, u.* FROM listings l JOIN users u ON l.user_id = u.id WHERE l.id = $1', [id]
        );
        if (!userResult.rows[0] || !listingResult.rows[0])
            return res.status(404).json({ error: 'Nicht gefunden' });

        const user = userResult.rows[0];
        const listing = listingResult.rows[0];
        let score = 50;

        // Budget Match
        if (user.budget > 0 && listing.price <= user.budget) score += 20;
        else if (user.budget > 0 && listing.price <= user.budget * 1.1) score += 10;
        else if (user.budget > 0) score -= 10;

        // District Match
        if (user.district && user.district === listing.district) score += 15;

        // Pets Match
        if (user.pets === listing.pets_allowed) score += 8;

        // Smoking Match
        if (user.smoking === listing.smoking_allowed) score += 7;

        score = Math.max(0, Math.min(100, score));

        await pool.query(
            `INSERT INTO matches (user_id, listing_id, score)
       VALUES ($1, $2, $3)
       ON CONFLICT (user_id, listing_id) DO UPDATE SET score = $3`,
            [req.userId, id, score]
        );

        res.json({
            score,
            label: score >= 80 ? '🔥 Top Match!' : score >= 60 ? '✅ Guter Match' : score >= 40 ? '👍 OK' : '😐 Weniger geeignet',
            details: {
                budget: user.budget > 0 && listing.price <= user.budget ? '✅ Budget passt' : '⚠️ Über Budget',
                district: user.district === listing.district ? '✅ Bezirk passt' : '📍 Anderer Bezirk',
                pets: user.pets === listing.pets_allowed ? '✅ Haustiere passt' : '⚠️ Haustiere unterschiedlich',
                smoking: user.smoking === listing.smoking_allowed ? '✅ Rauchen passt' : '⚠️ Rauchen unterschiedlich',
            }
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};

const toggleFavorite = async (req, res) => {
    const { id } = req.params;
    try {
        const existing = await pool.query(
            'SELECT id FROM favorites WHERE user_id = $1 AND listing_id = $2',
            [req.userId, id]
        );
        if (existing.rows[0]) {
            await pool.query('DELETE FROM favorites WHERE user_id = $1 AND listing_id = $2', [req.userId, id]);
            res.json({ favorited: false });
        } else {
            await pool.query('INSERT INTO favorites (user_id, listing_id) VALUES ($1, $2)', [req.userId, id]);
            res.json({ favorited: true });
        }
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};

const getFavorites = async (req, res) => {
    try {
        const result = await pool.query(
            `SELECT l.*, u.name as owner_name, u.avatar as owner_avatar
       FROM favorites f
       JOIN listings l ON f.listing_id = l.id
       JOIN users u ON l.user_id = u.id
       WHERE f.user_id = $1`,
            [req.userId]
        );
        res.json(result.rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};

module.exports = { getAllListings, getListing, createListing, getMatchScore, toggleFavorite, getFavorites };