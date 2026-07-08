const express = require('express');
const router = express.Router();
const axios = require('axios');
require('dotenv').config();

router.get('/:city', async (req, res) => {
    const { city } = req.params;
    try {
        const { data } = await axios.get('https://api.openweathermap.org/data/2.5/weather', {
            params: { q: `${city},DE`, appid: process.env.WEATHER_KEY, units: 'metric', lang: 'de' }
        });
        res.json({
            city: data.name,
            temp: Math.round(data.main.temp),
            feels_like: Math.round(data.main.feels_like),
            description: data.weather[0].description,
            icon: data.weather[0].icon,
            humidity: data.main.humidity,
            wind: Math.round(data.wind.speed * 3.6),
            is_good: !['Rain', 'Thunderstorm', 'Snow'].includes(data.weather[0].main),
        });
    } catch (err) {
        res.status(500).json({ error: 'Wetterdaten nicht verfügbar' });
    }
});

module.exports = router;