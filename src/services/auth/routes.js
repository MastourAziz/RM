const express = require('express');
const router = express.Router();
const auth = require('../../middleware/auth');
const { register, login, getProfile, updateProfile, upgradePremium } = require('./controller');

router.post('/register', register);
router.post('/login', login);
router.get('/profile', auth, getProfile);
router.put('/profile', auth, updateProfile);
router.post('/premium', auth, upgradePremium);

module.exports = router;