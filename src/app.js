const express = require('express');
const cors = require('cors');
require('dotenv').config();
require('./config/db');

const app = express();

app.use(cors());
app.use(express.json());
app.use('/uploads', express.static('uploads'));

// Routes

app.use('/api/ai', require('./services/ai/routes'));
app.use('/api/messages', require('./services/messages/routes'));
app.use('/api/upload', require('./services/upload/routes'));
app.use('/api/auth', require('./services/auth/routes'));
app.use('/api/listings', require('./services/listings/routes'));
app.use('/api/weather', require('./services/weather/routes'));
app.use('/api/reviews', require('./services/reviews/routes'));

// Health check
app.get('/', (req, res) => {
    res.json({
        message: 'RoomieMatch API is running! 🏠',
        version: '1.0.0',
        endpoints: ['/api/auth', '/api/listings', '/api/weather']
    });
});

const PORT = process.env.PORT || 5001;

app.listen(PORT, () => {
    console.log(`RoomieMatch Server running on port ${PORT}`);
});