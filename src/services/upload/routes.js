const express = require('express');
const router = express.Router();
const multer = require('multer');
const { v2: cloudinary } = require('cloudinary');
const { CloudinaryStorage } = require('multer-storage-cloudinary');
const auth = require('../../middleware/auth');

cloudinary.config({ secure: true });

const storage = new CloudinaryStorage({
    cloudinary,
    params: {
        folder: 'roomiematch',
        allowed_formats: ['jpeg', 'jpg', 'png', 'webp'],
    },
});

const upload = multer({
    storage,
    limits: { fileSize: 5 * 1024 * 1024 },
});

router.post('/', auth, upload.array('images', 5), (req, res) => {
    if (!req.files || req.files.length === 0)
        return res.status(400).json({ error: 'Keine Bilder hochgeladen' });
    const urls = req.files.map(f => f.path);
    res.json({ urls });
});

module.exports = router;
