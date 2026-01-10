const express = require('express');
const cors = require('cors');
require('dotenv').config();

// Инициализация Firebase Admin SDK
const admin = require('firebase-admin');

// Получаем credentials из .env файла
const serviceAccount = {
    type: "service_account",
    project_id: process.env.FIREBASE_PROJECT_ID,
    private_key_id: process.env.FIREBASE_PRIVATE_KEY_ID,
    private_key: process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n'), // Важно: преобразуем \n в реальные переносы строк
    client_email: process.env.FIREBASE_CLIENT_EMAIL,
    client_id: process.env.FIREBASE_CLIENT_ID,
    auth_uri: "https://accounts.google.com/o/oauth2/auth",
    token_uri: "https://oauth2.googleapis.com/token",
    auth_provider_x509_cert_url: "https://www.googleapis.com/oauth2/v1/certs",
    client_x509_cert_url: process.env.FIREBASE_CLIENT_CERT_URL,
    universe_domain: "googleapis.com"
};

// Валидация обязательных переменных окружения
const requiredEnvVars = [
    'FIREBASE_PROJECT_ID',
    'FIREBASE_PRIVATE_KEY_ID',
    'FIREBASE_PRIVATE_KEY',
    'FIREBASE_CLIENT_EMAIL',
    'FIREBASE_API_KEY',
    'DEVICE_UPDATE_KEY' // Добавляем обязательную проверку секретного ключа
];

requiredEnvVars.forEach(envVar => {
    if (!process.env[envVar]) {
        console.error(`❌ Отсутствует обязательная переменная окружения: ${envVar}`);
        process.exit(1);
    }
});

// Инициализируем Firebase Admin
try {
    admin.initializeApp({
        credential: admin.credential.cert(serviceAccount),
        projectId: process.env.FIREBASE_PROJECT_ID
    });
    console.log("✅ Firebase Admin SDK успешно инициализирован");
} catch (error) {
    console.error("❌ Ошибка инициализации Firebase Admin:", error.message);
    process.exit(1);
}

const db = admin.firestore();

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(cors({
    origin: process.env.CORS_ORIGIN || '*',
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'X-Device-Key'],
    credentials: true
}));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Конфигурация Firebase для клиента (из .env)
const firebaseConfig = {
    apiKey: process.env.FIREBASE_API_KEY,
    authDomain: process.env.FIREBASE_AUTH_DOMAIN,
    projectId: process.env.FIREBASE_PROJECT_ID,
    storageBucket: process.env.FIREBASE_STORAGE_BUCKET,
    messagingSenderId: process.env.FIREBASE_MESSAGING_SENDER_ID,
    appId: process.env.FIREBASE_APP_ID
};

// Логирование в зависимости от уровня
function log(level, message, data = null) {
    const timestamp = new Date().toISOString();
    const logLevel = process.env.LOG_LEVEL || 'info';
    const levels = { error: 0, warn: 1, info: 2, debug: 3 };
    
    if (levels[level] <= levels[logLevel]) {
        console[level](`[${timestamp}] [${level.toUpperCase()}] ${message}`, data || '');
    }
}

// ===== API РОУТЫ =====

// Получение конфигурации Firebase для клиента
app.get('/api/config', (req, res) => {
    log('debug', 'Запрос конфигурации Firebase');
    res.json({
        success: true,
        config: firebaseConfig,
        yandexMapsApiKey: process.env.YANDEX_MAPS_API_KEY
    });
});

// Проверка существования трекера (ОТКРЫТЫЙ ДЛЯ ВСЕХ)
app.get('/api/tracker/check/:id', async (req, res) => {
    try {
        const trackerId = req.params.id.toUpperCase();
        
        log('info', `Проверка трекера: ${trackerId}`);
        
        // Проверка формата ID
        if (!trackerId || trackerId.length !== 8) {
            return res.status(400).json({ 
                success: false,
                error: 'Неверный формат ID трекера. Должно быть 8 символов.' 
            });
        }
        
        const trackerRef = db.collection('trackers').doc(trackerId);
        const trackerDoc = await trackerRef.get();
        
        log('debug', `Трекер ${trackerId} существует: ${trackerDoc.exists}`);
        
        res.json({ 
            success: true,
            exists: trackerDoc.exists,
            trackerId: trackerId,
            message: trackerDoc.exists ? 'Трекер найден' : 'Трекер не найден'
        });
    } catch (error) {
        log('error', `Ошибка проверки трекера: ${error.message}`, error.stack);
        res.status(500).json({ 
            success: false,
            error: 'Внутренняя ошибка сервера',
            details: process.env.NODE_ENV === 'development' ? error.message : undefined
        });
    }
});

// SSE поток для отслеживания в реальном времени (ОТКРЫТЫЙ ДЛЯ ВСЕХ)
app.get('/api/tracker/stream/:id', async (req, res) => {
    const trackerId = req.params.id.toUpperCase();
    
    log('info', `Начало SSE потока для трекера: ${trackerId}`);
    
    // Настройка SSE
    res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        'Connection': 'keep-alive',
        'Access-Control-Allow-Origin': process.env.CORS_ORIGIN || '*',
        'X-Accel-Buffering': 'no'
    });
    
    // Отправляем начальное сообщение
    res.write(`data: ${JSON.stringify({ 
        type: 'connection',
        message: 'Подключено к отслеживанию трекера',
        trackerId: trackerId,
        timestamp: new Date().toISOString()
    })}\n\n`);
    
    // Слушаем изменения в Firebase
    const trackerRef = db.collection('trackers').doc(trackerId);
    
    log('debug', `Слушаем изменения для трекера: ${trackerId}`);
    
    const unsubscribe = trackerRef.onSnapshot((doc) => {
        try {
            if (doc.exists) {
                const data = doc.data();
                
                // Форматируем данные для отправки
                const trackerData = {
                    type: 'update',
                    trackerId: trackerId,
                    lat: data.lat || null,
                    lng: data.lng || null,
                    battery: data.battery || null,
                    speed: data.speed || null,
                    timestamp: data.timestamp || new Date().toISOString(),
                    lastUpdate: new Date().toLocaleTimeString('ru-RU'),
                    accuracy: data.accuracy || null,
                    altitude: data.altitude || null
                };
                
                // Отправляем данные клиенту
                res.write(`data: ${JSON.stringify(trackerData)}\n\n`);
                log('debug', `Данные трекера ${trackerId} отправлены`);
            } else {
                log('warn', `Трекер ${trackerId} не найден в базе`);
                res.write(`data: ${JSON.stringify({ 
                    type: 'error',
                    error: 'Трекер не найден в базе данных',
                    trackerId: trackerId
                })}\n\n`);
            }
        } catch (error) {
            log('error', `Ошибка обработки данных трекера: ${error.message}`);
            res.write(`data: ${JSON.stringify({ 
                type: 'error',
                error: 'Ошибка обработки данных',
                details: error.message
            })}\n\n`);
        }
    }, (error) => {
        log('error', `Ошибка подписки на трекер: ${error.message}`);
        res.write(`data: ${JSON.stringify({ 
            type: 'error',
            error: 'Ошибка получения данных трекера',
            details: error.message
        })}\n\n`);
    });
    
    // Обработка отключения клиента
    req.on('close', () => {
        log('info', `Клиент отключился от трекера ${trackerId}`);
        if (unsubscribe) {
            unsubscribe();
            log('debug', `Отписались от изменений трекера ${trackerId}`);
        }
        res.end();
    });
    
    req.on('error', (error) => {
        log('error', `Ошибка SSE соединения: ${error.message}`);
        if (unsubscribe) unsubscribe();
        res.end();
    });
    
    // Отправляем heartbeat каждые 30 секунд
    const heartbeatInterval = setInterval(() => {
        if (!res.finished) {
            res.write(`data: ${JSON.stringify({ 
                type: 'heartbeat',
                timestamp: new Date().toISOString()
            })}\n\n`);
            log('debug', `Heartbeat отправлен для трекера ${trackerId}`);
        }
    }, 30000);
    
    req.on('close', () => {
        clearInterval(heartbeatInterval);
    });
});

// Получение текущих данных трекера (ОТКРЫТЫЙ ДЛЯ ВСЕХ)
app.get('/api/tracker/data/:id', async (req, res) => {
    try {
        const trackerId = req.params.id.toUpperCase();
        
        const trackerRef = db.collection('trackers').doc(trackerId);
        const trackerDoc = await trackerRef.get();
        
        if (!trackerDoc.exists) {
            return res.status(404).json({ 
                success: false,
                error: 'Трекер не найден' 
            });
        }
        
        const data = trackerDoc.data();
        res.json({
            success: true,
            trackerId: trackerId,
            lat: data.lat || null,
            lng: data.lng || null,
            battery: data.battery || null,
            speed: data.speed || null,
            timestamp: data.timestamp || null,
            lastUpdate: new Date().toLocaleTimeString('ru-RU')
        });
    } catch (error) {
        log('error', `Ошибка получения данных трекера: ${error.message}`);
        res.status(500).json({ 
            success: false,
            error: 'Внутренняя ошибка сервера'
        });
    }
});

// API для обновления данных трекера (ЗАЩИЩЕННЫЙ КЛЮЧОМ)
app.post('/api/tracker/update/:id', async (req, res) => {
    try {
        const trackerId = req.params.id.toUpperCase();
        
        log('info', `Запрос обновления трекера: ${trackerId}`, {
            ip: req.ip,
            userAgent: req.get('User-Agent')
        });
        
        // 🔐 ПРОВЕРКА СЕКРЕТНОГО КЛЮЧА УСТРОЙСТВА
        const deviceKey = req.headers['x-device-key'] || req.query.key;
        const validKey = process.env.DEVICE_UPDATE_KEY;
        
        if (!deviceKey) {
            log('warn', `Попытка обновить трекер ${trackerId} без ключа`);
            return res.status(401).json({
                success: false,
                error: 'Unauthorized',
                message: 'Требуется ключ устройства'
            });
        }
        
        if (deviceKey !== validKey) {
            log('warn', `Попытка обновить трекер ${trackerId} с неверным ключом`, {
                ip: req.ip,
                providedKey: deviceKey.substring(0, 4) + '...'
            });
            return res.status(403).json({
                success: false,
                error: 'Forbidden',
                message: 'Неверный ключ устройства'
            });
        }
        
        // Ключ верный, продолжаем обработку
        const { lat, lng, battery, speed, accuracy, altitude } = req.body;
        
        log('debug', `Данные для обновления трекера ${trackerId}:`, {
            lat, lng, battery, speed, accuracy, altitude
        });
        
        // Валидация данных
        if (lat === undefined || lng === undefined) {
            return res.status(400).json({ 
                success: false,
                error: 'Необходимы координаты lat и lng' 
            });
        }
        
        const updateData = {
            lat: parseFloat(lat),
            lng: parseFloat(lng),
            battery: battery ? parseInt(battery) : null,
            speed: speed ? parseFloat(speed) : null,
            accuracy: accuracy ? parseFloat(accuracy) : null,
            altitude: altitude ? parseFloat(altitude) : null,
            timestamp: new Date().toISOString(),
            lastUpdate: admin.firestore.FieldValue.serverTimestamp()
        };
        
        // Обновляем данные в Firebase
        const trackerRef = db.collection('trackers').doc(trackerId);
        await trackerRef.set(updateData, { merge: true });
        
        log('info', `Данные трекера ${trackerId} успешно обновлены`);
        
        res.json({ 
            success: true,
            message: 'Данные трекера успешно обновлены',
            trackerId: trackerId,
            data: updateData
        });
    } catch (error) {
        log('error', `Ошибка обновления трекера: ${error.message}`, error.stack);
        res.status(500).json({ 
            success: false,
            error: 'Внутренняя ошибка сервера'
        });
    }
});

// Статус сервера (ОТКРЫТЫЙ ДЛЯ ВСЕХ)
app.get('/api/status', (req, res) => {
    res.json({
        success: true,
        status: 'online',
        timestamp: new Date().toISOString(),
        environment: process.env.NODE_ENV,
        firebaseProject: process.env.FIREBASE_PROJECT_ID,
        serverTime: new Date().toLocaleTimeString('ru-RU'),
        uptime: process.uptime()
    });
});

// Здоровье сервера (ОТКРЫТЫЙ ДЛЯ ВСЕХ)
app.get('/api/health', async (req, res) => {
    try {
        // Проверяем подключение к Firebase
        await db.collection('trackers').limit(1).get();
        
        res.json({
            success: true,
            status: 'healthy',
            timestamp: new Date().toISOString(),
            services: {
                firebase: 'connected',
                server: 'running'
            }
        });
    } catch (error) {
        log('error', `Health check failed: ${error.message}`);
        res.status(503).json({
            success: false,
            status: 'unhealthy',
            error: 'Firebase connection failed',
            timestamp: new Date().toISOString()
        });
    }
});

// Защита от несуществующих маршрутов
app.use('/api/*', (req, res) => {
    res.status(404).json({
        success: false,
        error: 'API endpoint not found',
        path: req.originalUrl
    });
});

// Корневой маршрут (ОТКРЫТЫЙ ДЛЯ ВСЕХ)
app.get('/', (req, res) => {
    res.json({
        message: 'TourVoice GPS Tracker Backend API',
        version: '1.0.0',
        environment: process.env.NODE_ENV,
        endpoints: {
            status: '/api/status',
            health: '/api/health',
            config: '/api/config',
            checkTracker: 'GET /api/tracker/check/:id',
            streamTracker: 'GET /api/tracker/stream/:id',
            getTrackerData: 'GET /api/tracker/data/:id',
            updateTracker: 'POST /api/tracker/update/:id (requires X-Device-Key header)'
        }
    });
});

// Глобальный обработчик ошибок
app.use((err, req, res, next) => {
    log('error', `Unhandled error: ${err.message}`, err.stack);
    res.status(500).json({
        success: false,
        error: 'Internal server error',
        message: process.env.NODE_ENV === 'development' ? err.message : undefined
    });
});

// Запуск сервера
app.listen(PORT, () => {
    console.log('=========================================');
    console.log('🚀 TourVoice GPS Tracker Backend');
    console.log('=========================================');
    console.log(`📍 Port: ${PORT}`);
    console.log(`🌐 Environment: ${process.env.NODE_ENV || 'development'}`);
    console.log(`🔗 Local: http://localhost:${PORT}`);
    console.log(`📊 Firebase Project: ${process.env.FIREBASE_PROJECT_ID}`);
    console.log(`🔐 Device Update Key: ${process.env.DEVICE_UPDATE_KEY ? '✅ Configured' : '❌ Missing'}`);
    console.log(`📡 Health Check: http://localhost:${PORT}/api/health`);
    console.log('=========================================');
    console.log('🔓 OPEN endpoints (for everyone):');
    console.log('   GET /api/tracker/check/:id');
    console.log('   GET /api/tracker/stream/:id');
    console.log('   GET /api/tracker/data/:id');
    console.log('   GET /api/status');
    console.log('🔒 PROTECTED endpoint (requires key):');
    console.log('   POST /api/tracker/update/:id (X-Device-Key header)');
    console.log('=========================================');
    
    // Проверка подключения к Firebase
    db.collection('trackers').limit(1).get()
        .then(() => log('info', '✅ Firebase connection successful'))
        .catch(error => log('error', `❌ Firebase connection failed: ${error.message}`));
});