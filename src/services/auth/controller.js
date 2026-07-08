const pool = require('../../config/db');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const register = async (req, res) => {
    const { name, email, password, age, budget, district, lifestyle, pets, smoking } = req.body;
    try {
        const hashed = await bcrypt.hash(password, 10);
        const result = await pool.query(
            `INSERT INTO users (name, email, password, age, budget, district, lifestyle, pets, smoking)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING id, name, email, age, budget, district, avatar, is_premium`,
            [name, email, hashed, age || null, budget || 0, district || '', lifestyle || [], pets || false, smoking || false]
        );
        const user = result.rows[0];

        const token = jwt.sign({ id: user.id }, process.env.JWT_SECRET, { expiresIn: '7d' });
        res.status(201).json({ token, user });
    } catch (err) {
        if (err.code === '23505') return res.status(400).json({ error: 'E-Mail bereits registriert' });
        res.status(400).json({ error: err.message });
    }
};

const login = async (req, res) => {
    const { email, password } = req.body;
    try {
        const result = await pool.query('SELECT * FROM users WHERE email = $1', [email]);
        const user = result.rows[0];
        if (!user) return res.status(404).json({ error: 'Benutzer nicht gefunden' });
        const valid = await bcrypt.compare(password, user.password);
        if (!valid) return res.status(401).json({ error: 'Falsches Passwort' });
        const token = jwt.sign({ id: user.id }, process.env.JWT_SECRET, { expiresIn: '7d' });
        res.json({ token, user: { id: user.id, name: user.name, email: user.email, avatar: user.avatar, is_premium: user.is_premium } });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};

const getProfile = async (req, res) => {
    try {
        const result = await pool.query(
            'SELECT id, name, email, age, avatar, bio, budget, district, lifestyle, pets, smoking, is_premium, is_verified, created_at FROM users WHERE id = $1',
            [req.userId]
        );
        if (!result.rows[0]) return res.status(404).json({ error: 'Nicht gefunden' });
        res.json(result.rows[0]);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};

const updateProfile = async (req, res) => {
    const { avatar, bio, budget, district, lifestyle, pets, smoking, age } = req.body;
    try {
        const result = await pool.query(
            `UPDATE users SET avatar=$1, bio=$2, budget=$3, district=$4, lifestyle=$5, pets=$6, smoking=$7, age=$8
       WHERE id=$9 RETURNING id, name, email, avatar, bio, budget, district, lifestyle, pets, smoking, is_premium`,
            [avatar, bio, budget, district, lifestyle, pets, smoking, age, req.userId]
        );
        res.json(result.rows[0]);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};

const upgradePremium = async (req, res) => {
    try {
        await pool.query('UPDATE users SET is_premium = TRUE WHERE id = $1', [req.userId]);
        res.json({ message: 'Premium aktiviert! ⭐' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};

module.exports = { register, login, getProfile, updateProfile, upgradePremium };