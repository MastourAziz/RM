const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const auth = require('../../middleware/auth');

const storage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, 'uploads/'),
    filename: (req, file, cb) => {
        const unique = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
        cb(null, `${unique}${path.extname(file.originalname)}`);
    },
});

const upload = multer({
    storage,
    limits: { fileSize: 5 * 1024 * 1024 },
});

router.post('/', auth, upload.array('images', 5), (req, res) => {
    if (!req.files || req.files.length === 0)
        return res.status(400).json({ error: 'Keine Bilder hochgeladen' });
    const urls = req.files.map(f => `/uploads/${f.filename}`);
    res.json({ urls });
});

module.exports = router;
