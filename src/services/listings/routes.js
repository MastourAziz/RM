const express = require('express');
const router = express.Router();
const auth = require('../../middleware/auth');
const {
    getAllListings,
    getListing,
    createListing,
    getMatchScore,
    toggleFavorite,
    getFavorites
} = require('./controller');

// ── Spezifische Routen ZUERST (vor /:id) ──
router.get('/', getAllListings);
router.get('/favorites', auth, getFavorites);      // MUSS vor /:id stehen!

// ── Dynamische Routen DANACH ──
router.get('/:id', getListing);
router.post('/', auth, createListing);
router.get('/:id/match', auth, getMatchScore);
router.post('/:id/favorite', auth, toggleFavorite);

module.exports = router;