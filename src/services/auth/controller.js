const pool = require('../../config/db');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

// ── REGISTER ──
const register = async (req, res) => {
    try {
        const { name, email, password, budget, district, pets, smoking } = req.body;
        if (!name || !email || !password)
            return res.status(400).json({ error: 'Name, E-Mail und Passwort sind pflicht' });

        const existing = await pool.query('SELECT id FROM users WHERE email=$1', [email.toLowerCase()]);
        if (existing.rows[0])
            return res.status(400).json({ error: 'E-Mail bereits registriert' });

        const hash = await bcrypt.hash(password, 10);
        const { rows } = await pool.query(`
            INSERT INTO users (name, email, password, budget, district, pets, smoking)
            VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *
        `, [name, email.toLowerCase(), hash, budget || null, district || null, pets || false, smoking || false]);

        const token = jwt.sign({ id: rows[0].id }, process.env.JWT_SECRET, { expiresIn: '30d' });
        res.status(201).json({ token, user: { id: rows[0].id, name: rows[0].name, email: rows[0].email } });
    } catch (err) {
        console.error('register error:', err);
        res.status(500).json({ error: 'Server error' });
    }
};

// ── LOGIN ──
const login = async (req, res) => {
    try {
        const { email, password } = req.body;
        if (!email || !password)
            return res.status(400).json({ error: 'E-Mail und Passwort eingeben' });

        const { rows } = await pool.query('SELECT * FROM users WHERE email=$1', [email.toLowerCase()]);
        if (!rows[0]) return res.status(401).json({ error: 'E-Mail nicht gefunden' });

        const valid = await bcrypt.compare(password, rows[0].password);
        if (!valid) return res.status(401).json({ error: 'Falsches Passwort' });

        const token = jwt.sign({ id: rows[0].id }, process.env.JWT_SECRET, { expiresIn: '30d' });
        res.json({ token, user: { id: rows[0].id, name: rows[0].name, email: rows[0].email, avatar: rows[0].avatar, is_premium: rows[0].is_premium } });
    } catch (err) {
        console.error('login error:', err);
        res.status(500).json({ error: 'Server error' });
    }
};

// ── GET PROFILE ──
const getProfile = async (req, res) => {
    try {
        const { rows } = await pool.query('SELECT * FROM users WHERE id=$1', [req.userId]);
        if (!rows[0]) return res.status(404).json({ error: 'User not found' });
        const { password, ...user } = rows[0];
        res.json(user);
    } catch (err) {
        res.status(500).json({ error: 'Server error' });
    }
};

// ── UPDATE PROFILE ──
const updateProfile = async (req, res) => {
    try {
        const { avatar, bio, budget, district, lifestyle, pets, smoking, age } = req.body;
        const { rows } = await pool.query(`
            UPDATE users SET
                avatar=$1, bio=$2, budget=$3, district=$4,
                lifestyle=$5, pets=$6, smoking=$7, age=$8
            WHERE id=$9 RETURNING *
        `, [avatar, bio, budget, district, lifestyle, pets, smoking, age, req.userId]);
        const { password, ...user } = rows[0];
        res.json(user);
    } catch (err) {
        console.error('updateProfile error:', err);
        res.status(500).json({ error: 'Server error' });
    }
};

// ── UPGRADE PREMIUM ──
const upgradePremium = async (req, res) => {
    try {
        await pool.query('UPDATE users SET is_premium=true WHERE id=$1', [req.userId]);
        res.json({ success: true, message: 'Premium aktiviert!' });
    } catch (err) {
        res.status(500).json({ error: 'Server error' });
    }
};

module.exports = { register, login, getProfile, updateProfile, upgradePremium };