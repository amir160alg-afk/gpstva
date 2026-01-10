# TourVoice GPS Tracker Backend

## Описание
Backend сервис для отслеживания GPS трекеров в реальном времени

## Установка

1. Клонируйте репозиторий
2. Установите зависимости:
   ```bash
   npm install
   ```
3. Создайте файл .env на основе .env.example
4. Запустите сервер:
   ```bash
   npm run dev  # для разработки
   npm start    # для продакшена
   ```

## Переменные окружения
Скопируйте .env.example в .env и заполните своими значениями

## API Endpoints
- GET /api/status - статус сервера
- GET /api/tracker/check/:id - проверка трекера
- GET /api/tracker/stream/:id - SSE поток
- POST /api/tracker/update/:id - обновление данных (требуется X-Device-Key)
