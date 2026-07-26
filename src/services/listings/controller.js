const pool = require('../../config/db');

// ── Geocoding via Nominatim ──
async function geocodeAddress(address, district, city) {
    try {
        const query = [address, district, city, 'Germany'].filter(Boolean).join(', ');
        const url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(query)}&format=json&limit=1`;
        const response = await fetch(url, { headers: { 'User-Agent': 'RoomieMatch/1.0' } });
        const data = await response.json();
        if (data && data[0]) {
            return { latitude: parseFloat(data[0].lat), longitude: parseFloat(data[0].lon) };
        }
    } catch (e) { console.log('Geocoding failed:', e.message); }
    return { latitude: null, longitude: null };
}

// ── GET ALL LISTINGS ──
const getAllListings = async (req, res) => {
    try {
        const { district, city, maxPrice, minPrice } = req.query;
        let query = `
            SELECT l.*, u.name as owner_name, u.avatar as owner_avatar, u.is_premium as owner_premium
            FROM listings l JOIN users u ON l.user_id = u.id WHERE l.status = 'active'
        `;
        const params = [];
        let idx = 1;

        if (city && district) {
            query += ` AND LOWER(l.city) = LOWER($${idx++}) AND LOWER(l.district) = LOWER($${idx++})`;
            params.push(city, district);
        } else if (city) {
            query += ` AND LOWER(l.city) = LOWER($${idx++})`;
            params.push(city);
        } else if (district) {
            query += ` AND LOWER(l.district) = LOWER($${idx++})`;
            params.push(district);
        }
        if (maxPrice) { query += ` AND l.price <= $${idx++}`; params.push(parseInt(maxPrice)); }
        if (minPrice) { query += ` AND l.price >= $${idx++}`; params.push(parseInt(minPrice)); }
        query += ` ORDER BY l.created_at DESC`;

        const { rows } = await pool.query(query, params);
        res.json(rows);
    } catch (err) {
        console.error('getAllListings error:', err);
        res.status(500).json({ error: 'Server error' });
    }
};

// ── GET SINGLE LISTING ──
const getListing = async (req, res) => {
    try {
        const { id } = req.params;
        const { rows } = await pool.query(`
            SELECT l.*, u.name as owner_name, u.avatar as owner_avatar,
                u.bio as owner_bio, u.lifestyle as owner_lifestyle,
                u.is_premium as owner_premium, u.is_verified as owner_verified
            FROM listings l JOIN users u ON l.user_id = u.id WHERE l.id = $1
        `, [id]);
        if (!rows[0]) return res.status(404).json({ error: 'Listing not found' });
        res.json(rows[0]);
    } catch (err) {
        console.error('getListing error:', err);
        res.status(500).json({ error: 'Server error' });
    }
};

// ── CREATE LISTING ──
const createListing = async (req, res) => {
    try {
        const {
            title, description, address, district, city = 'Berlin',
            price, rooms, size_m2, available_from, flatmates,
            pets_allowed, smoking_allowed, furnished, images = []
        } = req.body;

        if (!title || !price) return res.status(400).json({ error: 'Titel und Preis sind pflicht' });

        const { latitude, longitude } = await geocodeAddress(address, district, city);

        const { rows } = await pool.query(`
            INSERT INTO listings
                (user_id, title, description, address, district, city,
                 price, rooms, size_m2, available_from, flatmates,
                 pets_allowed, smoking_allowed, furnished, images,
                 latitude, longitude, status)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,'active')
            RETURNING *
        `, [
            req.userId, title, description, address, district, city,
            price, rooms, size_m2, available_from, flatmates,
            pets_allowed, smoking_allowed, furnished, images,
            latitude, longitude
        ]);

        res.status(201).json(rows[0]);
    } catch (err) {
        console.error('createListing error:', err);
        res.status(500).json({ error: 'Server error' });
    }
};

// ── GET MATCH SCORE ──
const getMatchScore = async (req, res) => {
    try {
        const { id } = req.params;
        const userId = req.userId;

        const [listingRes, userRes] = await Promise.all([
            pool.query('SELECT * FROM listings WHERE id = $1', [id]),
            pool.query('SELECT * FROM users WHERE id = $1', [userId]),
        ]);

        const listing = listingRes.rows[0];
        const user = userRes.rows[0];
        if (!listing || !user) return res.status(404).json({ error: 'Not found' });

        const analysis = user.lifestyle_analysis || {};
        let score = 30;
        const details = {};
        let dealbreaker = false;

        // ── BUDGET (35 pts) ──
        if (analysis.budget_max && listing.price) {
            const diff = listing.price - analysis.budget_max;
            if (diff <= 0) {
                const savings = Math.abs(diff);
                const pts = savings >= 200 ? 35 : savings >= 100 ? 28 : 22;
                score += pts;
                details.budget = `Budget passt (+${pts})`;
            } else if (diff <= 50) { score += 10; details.budget = `Knapp ueber Budget (+${diff}EUR)`; }
            else if (diff <= 150) { score -= 10; details.budget = `Ueber Budget (+${diff}EUR)`; }
            else { score -= 25; details.budget = `Weit ueber Budget (+${diff}EUR)`; }
        }

        // ── BEZIRK (25 pts) ──
        if (analysis.preferred_districts?.length > 0 && listing.district) {
            const ld = listing.district.toLowerCase();
            const match = analysis.preferred_districts.some(d => ld === d.toLowerCase());
            if (match) { score += 25; details.district = 'Wunsch-Bezirk (+25)'; }
            else { score -= 5; details.district = `Anderer Bezirk: ${listing.district} (-5)`; }
        }

        // ── RAUCHEN ──
        // smoking_mentioned: wurde Rauchen im Text explizit erwaehnt?
        // smoking=true  → Raucher
        // smoking=false AND smoking_mentioned=true → Nichtraucher
        // smoking_mentioned=false → nicht erwaehnt → neutral

        const smokingMentioned = analysis.smoking_mentioned === true;

        if (analysis.smoking === true) {
            // Nutzer ist Raucher
            if (listing.smoking_allowed) { score += 12; details.smoking = 'Rauchen erlaubt (+12)'; }
            else { score -= 15; details.smoking = 'Kein Rauchen in dieser WG (-15)'; }
        } else if (analysis.smoking === false && smokingMentioned) {
            // Nutzer ist explizit Nichtraucher
            if (listing.smoking_allowed) {
                dealbreaker = true;
                details.smoking = 'DEALBREAKER: Raucher-WG fuer Nichtraucher';
            } else {
                score += 10;
                details.smoking = 'Nichtraucher-WG (+10)';
            }
        } else {
            // Rauchen nicht erwaehnt — neutral
            if (!listing.smoking_allowed) score += 3;
            details.smoking = 'Rauchen nicht erwaehnt (neutral)';
        }

        // ── HAUSTIERE ──
        if (analysis.pets === true) {
            if (listing.pets_allowed) { score += 15; details.pets = 'Haustiere erlaubt (+15)'; }
            else {
                dealbreaker = true;
                details.pets = 'DEALBREAKER: Haustiere nicht erlaubt';
            }
        } else if (analysis.pets === false) {
            if (!listing.pets_allowed) { score += 5; details.pets = 'Tierfreie WG (+5)'; }
        }

        // ── MÖBLIERT ──
        if (analysis.furnished === true) {
            if (listing.furnished) { score += 10; details.furnished = 'Moebliert (+10)'; }
            else { score -= 7; details.furnished = 'Nicht moebliert (-7)'; }
        } else if (!analysis.furnished && !listing.furnished) {
            score += 3;
        }

        // ── HOMEOFFICE ──
        if (analysis.homeoffice && listing.size_m2 >= 18) {
            score += 5;
            details.homeoffice = 'Genuegend Platz fuer Homeoffice (+5)';
        }

        // ── DEALBREAKER CAP ──
        if (dealbreaker) score = Math.min(score, 25);
        score = Math.max(5, Math.min(100, Math.round(score)));

        const label =
            score >= 90 ? 'Perfekter Match!' :
                score >= 75 ? 'Sehr guter Match' :
                    score >= 60 ? 'Guter Match' :
                        score >= 45 ? 'Passabler Match' :
                            score >= 30 ? 'Wenig passend' :
                                'Nicht empfohlen';

        res.json({ score, label, details });
    } catch (err) {
        console.error('getMatchScore error:', err);
        res.status(500).json({ error: 'Server error' });
    }
};

// ── TOGGLE FAVORITE ──
const toggleFavorite = async (req, res) => {
    try {
        const { id } = req.params;
        const userId = req.userId;
        const { rows } = await pool.query('SELECT * FROM favorites WHERE user_id=$1 AND listing_id=$2', [userId, id]);
        if (rows[0]) {
            await pool.query('DELETE FROM favorites WHERE user_id=$1 AND listing_id=$2', [userId, id]);
            res.json({ favorited: false });
        } else {
            await pool.query('INSERT INTO favorites (user_id, listing_id) VALUES ($1,$2)', [userId, id]);
            res.json({ favorited: true });
        }
    } catch (err) { res.status(500).json({ error: 'Server error' }); }
};

// ── GET FAVORITES ──
const getFavorites = async (req, res) => {
    try {
        const { rows } = await pool.query(`
            SELECT l.*, u.name as owner_name FROM favorites f
            JOIN listings l ON f.listing_id = l.id
            JOIN users u ON l.user_id = u.id WHERE f.user_id = $1
        `, [req.userId]);
        res.json(rows);
    } catch (err) { res.status(500).json({ error: 'Server error' }); }
};

module.exports = { getAllListings, getListing, createListing, getMatchScore, toggleFavorite, getFavorites };