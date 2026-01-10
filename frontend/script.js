// ===== КОНФИГУРАЦИЯ =====
let API_BASE_URL = 'http://localhost:3000/api';
let YANDEX_MAPS_API_KEY = null;

// ===== ГЛОБАЛЬНЫЕ ПЕРЕМЕННЫЕ =====
let map = null;
let placemark = null;
let currentTrackerId = null;
let currentCoordinates = null;
let lastUpdateTime = null;
let eventSource = null;
let isInitialized = false;

// ===== ВСПОМОГАТЕЛЬНЫЕ ФУНКЦИИ =====

// Получение параметра из URL
function getURLParameter(name) {
    const urlParams = new URLSearchParams(window.location.search);
    return urlParams.get(name);
}

// Проверка заполненности формы
function checkFormCompletion() {
    let code = '';
    const pincodeInputs = document.querySelectorAll('.pincode-input');
    pincodeInputs.forEach(input => {
        code += input.value || '';
    });
    
    const submitBtn = document.getElementById('submitBtn');
    submitBtn.disabled = code.length < 8;
}

// Заполнение формы из URL параметра
function fillFormFromURL() {
    const id = getURLParameter('id');
    if (id && id.length === 8) {
        const inputs = document.querySelectorAll('.pincode-input');

        // Заполняем поля
        for (let i = 0; i < Math.min(id.length, inputs.length); i++) {
            inputs[i].value = id[i];
        }

        // Заполняем скрытое поле
        const fullval = id.substring(0, 8);
        document.getElementById('fullPincode').value = fullval;

        // Проверяем заполненность
        checkFormCompletion();

        // Автоматически отправляем запрос если кнопка активна
        const submitBtn = document.getElementById('submitBtn');
        if (!submitBtn.disabled) {
            setTimeout(function () {
                submitBtn.click();
            }, 500);
        }
    }
}

// ===== ИНИЦИАЛИЗАЦИЯ КАРТЫ =====
function initMap() {
    if (!YANDEX_MAPS_API_KEY) {
        console.warn('API ключ Яндекс Карт не загружен');
        return;
    }

    try {
        map = new ymaps.Map("map", {
            center: [41.267, 48.040],
            zoom: 13,
            controls: [],
            behaviors: ['default', 'scrollZoom']
        });

        map.options.set({
            suppressMapOpenBlock: true
        });

        // Добавляем элементы управления
        map.controls.add('zoomControl', {
            position: { right: 10, top: 100 }
        });
        
        map.controls.add('geolocationControl', {
            position: { right: 10, top: 170 }
        });
        
        map.controls.add('fullscreenControl', {
            position: { right: 10, top: 240 }
        });

        console.log('✅ Яндекс Карта инициализирована');
    } catch (error) {
        console.error('❌ Ошибка инициализации карты:', error);
    }
}

// ===== УПРАВЛЕНИЕ ВВОДОМ ПИН-КОДА =====
function setupPincodeInputs() {
    const pincodeInputs = document.querySelectorAll('.pincode-input');
    const fullPincodeInput = document.getElementById('fullPincode');
    const submitBtn = document.getElementById('submitBtn');

    // Фокус на первый инпут
    if (pincodeInputs[0]) {
        pincodeInputs[0].focus();
    }

    // Обработчики для каждого поля ввода
    pincodeInputs.forEach((input, index) => {
        // Обработчик ввода
        input.addEventListener('input', (e) => {
            const value = e.target.value.toUpperCase();
            e.target.value = value;
            
            // Переход к следующему полю
            if (value.length === 1 && index < 7) {
                pincodeInputs[index + 1].focus();
            }
            
            updatePincode();
        });

        // Обработчик клавиш
        input.addEventListener('keydown', (e) => {
            // Backspace - переход к предыдущему полю
            if (e.key === 'Backspace' && !e.target.value && index > 0) {
                pincodeInputs[index - 1].focus();
            }
            
            // Стрелка влево
            if (e.key === 'ArrowLeft' && index > 0) {
                pincodeInputs[index - 1].focus();
                e.preventDefault();
            }
            
            // Стрелка вправо
            if (e.key === 'ArrowRight' && index < 7) {
                pincodeInputs[index + 1].focus();
                e.preventDefault();
            }
        });

        // Обработчик вставки
        input.addEventListener('paste', (e) => {
            e.preventDefault();
            const pasteData = e.clipboardData.getData('text').toUpperCase();
            
            if (pasteData.length >= 8) {
                for (let i = 0; i < 8; i++) {
                    if (pincodeInputs[i]) {
                        pincodeInputs[i].value = pasteData[i] || '';
                    }
                }
                pincodeInputs[7].focus();
                updatePincode();
            }
        });

        // Валидация ввода
        input.addEventListener('blur', () => {
            if (input.value && !/^[A-Z0-9]$/.test(input.value)) {
                input.value = '';
                updatePincode();
                showToast('Только буквы A-Z и цифры 0-9', 'error');
            }
        });
    });

    // Обновление полного кода
    function updatePincode() {
        let code = '';
        pincodeInputs.forEach(input => {
            code += input.value || '';
        });
        
        fullPincodeInput.value = code;
        submitBtn.disabled = code.length < 8;
        
        // Сбрасываем состояние поиска при изменении кода
        if (currentTrackerId !== code) {
            resetSearchState();
        }
    }

    // Обработчик кнопки отправки
    submitBtn.addEventListener('click', searchTracker);
}

// ===== ПОИСК ТРЕКЕРА =====
async function searchTracker() {
    const trackerId = document.getElementById('fullPincode').value;
    
    // Валидация
    if (trackerId.length !== 8) {
        showToast('Код должен содержать 8 символов', 'error');
        return;
    }

    // Показываем анимацию поиска
    showSearchAnimation();
    
    // Обратный отсчет
    let countdown = 3;
    const countdownElement = document.getElementById('countdown');
    countdownElement.textContent = countdown;
    
    const countdownInterval = setInterval(() => {
        countdown--;
        countdownElement.textContent = countdown;
        
        if (countdown <= 0) {
            clearInterval(countdownInterval);
            performTrackerSearch(trackerId);
        }
    }, 1000);
}

async function performTrackerSearch(trackerId) {
    try {
        console.log(`🔍 Поиск трекера: ${trackerId}`);
        
        const response = await fetch(`${API_BASE_URL}/tracker/check/${trackerId}`);
        
        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }
        
        const data = await response.json();
        
        if (data.success && data.exists) {
            currentTrackerId = trackerId;
            startTracking(trackerId);
            showSuccessModal();
            showToast('Трекер найден! Начинаем отслеживание...', 'success');
        } else {
            showErrorModal();
            showToast(data.error || 'Трекер с таким ID не найден', 'error');
        }
    } catch (error) {
        console.error('❌ Ошибка при поиске трекера:', error);
        showToast('Ошибка соединения с сервером', 'error');
        resetSearchState();
    }
}

// ===== ОТСЛЕЖИВАНИЕ В РЕАЛЬНОМ ВРЕМЕНИ =====
function startTracking(trackerId) {
    hideSearchAnimation();
    showMap();
    
    // Закрываем предыдущее соединение
    if (eventSource) {
        eventSource.close();
        eventSource = null;
    }
    
    // Подключаемся к SSE потоку
    eventSource = new EventSource(`${API_BASE_URL}/tracker/stream/${trackerId}`);
    
    eventSource.onopen = () => {
        console.log('✅ SSE соединение установлено');
        updateTrackerStatus(true);
    };
    
    eventSource.onmessage = (event) => {
        try {
            const data = JSON.parse(event.data);
            
            // Игнорируем heartbeat
            if (data.type === 'heartbeat') {
                return;
            }
            
            // Обработка ошибок
            if (data.type === 'error') {
                console.error('Ошибка от сервера:', data.error);
                showToast(data.error, 'error');
                
                // Если трекер не найден, останавливаем отслеживание
                if (data.error.includes('не найден')) {
                    stopTracking();
                }
                return;
            }
            
            // Обработка обновлений
            if (data.type === 'update' && data.lat && data.lng) {
                currentCoordinates = [data.lat, data.lng];
                updateMap(currentCoordinates);
                updateInfoPanel(data);
                
                lastUpdateTime = new Date(data.timestamp || Date.now());
                updateLastUpdateTime();
                
                // Обновляем время в заголовке балуна
                if (placemark) {
                    placemark.properties.set('balloonContent', `
                        <div style="padding: 10px;">
                            <strong>Трекер ${trackerId}</strong><br>
                            <div class="last-update">${lastUpdateTime.toLocaleTimeString('ru-RU')}</div>
                            ${data.battery ? `<div>Батарея: ${data.battery}%</div>` : ''}
                            ${data.speed ? `<div>Скорость: ${data.speed} км/ч</div>` : ''}
                        </div>
                    `);
                }
            }
            
            // Обработка подключения
            if (data.type === 'connection') {
                console.log('📡 Подключено к отслеживанию');
            }
        } catch (error) {
            console.error('❌ Ошибка парсинга данных SSE:', error);
        }
    };
    
    eventSource.onerror = (error) => {
        console.error('❌ Ошибка SSE соединения:', error);
        updateTrackerStatus(false);
        showToast('Потеряна связь с трекером', 'error');
        
        // Закрываем соединение
        if (eventSource) {
            eventSource.close();
            eventSource = null;
        }
        
        // Пробуем переподключиться через 5 секунд
        setTimeout(() => {
            if (currentTrackerId && !eventSource) {
                console.log('🔄 Переподключение к трекеру...');
                startTracking(currentTrackerId);
            }
        }, 5000);
    };
}

function stopTracking() {
    if (eventSource) {
        eventSource.close();
        eventSource = null;
    }
    
    currentTrackerId = null;
    currentCoordinates = null;
    lastUpdateTime = null;
    
    document.getElementById('mapInfoPanel').style.display = 'none';
    updateTrackerStatus(false);
    showToast('Отслеживание остановлено', 'info');
}

// ===== ОБНОВЛЕНИЕ СТАТУСА =====
function updateTrackerStatus(isActive) {
    const statusDot = document.getElementById('statusDot');
    const statusText = document.getElementById('statusText');
    
    if (isActive) {
        statusDot.classList.remove('inactive');
        statusDot.classList.add('active');
        statusText.textContent = 'Соединение активно';
        statusText.style.color = '#28a745';
    } else {
        statusDot.classList.remove('active');
        statusDot.classList.add('inactive');
        statusText.textContent = 'Нет связи';
        statusText.style.color = '#ff4d4d';
    }
}

// ===== РАБОТА С КАРТОЙ =====
function showMap() {
    document.getElementById('mapPlaceholder').classList.add('hidden');
    document.getElementById('signalAnimation').classList.remove('visible');
    document.getElementById('map').style.display = 'block';
    document.getElementById('mapInfoPanel').style.display = 'flex';
    
    document.getElementById('trackerIdDisplay').textContent = `Трекер: ${currentTrackerId}`;
}

function updateMap(coordinates) {
    if (!map) {
        console.warn('Карта не инициализирована');
        return;
    }
    
    // Плавное перемещение центра карты
    map.setCenter(coordinates, 16, {
        duration: 1000,
        timingFunction: 'ease-in-out'
    });
    
    // Обновляем или создаем метку
    if (placemark) {
        placemark.geometry.setCoordinates(coordinates);
    } else {
        placemark = new ymaps.Placemark(coordinates, {
            balloonContent: `
                <div style="padding: 10px;">
                    <strong>Трекер ${currentTrackerId}</strong><br>
                    <div class="last-update">${lastUpdateTime ? lastUpdateTime.toLocaleTimeString('ru-RU') : '---'}</div>
                </div>
            `
        }, {
            preset: 'islands#darkGreenDotIcon',
            iconColor: '#20b2aa',
            balloonCloseButton: false,
            hideIconOnBalloonOpen: false,
            balloonOffset: [0, -20]
        });
        
        map.geoObjects.add(placemark);
        
        // Открываем балун при клике
        placemark.events.add('click', function(e) {
            if (!placemark.balloon.isOpen()) {
                placemark.balloon.open();
            }
        });
    }
}

function updateInfoPanel(data) {
    updateTrackerStatus(true);
    
    let statusText = 'Соединение активно';
    if (data.battery !== null && data.battery !== undefined) {
        statusText += ` | Батарея: ${data.battery}%`;
        
        // Визуальное отображение уровня батареи
        const batteryLevel = parseInt(data.battery);
        if (batteryLevel < 20) {
            statusText += ' 🔴';
        } else if (batteryLevel < 50) {
            statusText += ' 🟡';
        } else {
            statusText += ' 🟢';
        }
    }
    if (data.speed !== null && data.speed !== undefined) {
        statusText += ` | Скорость: ${data.speed} км/ч`;
    }
    
    document.getElementById('statusText').textContent = statusText;
}

function updateLastUpdateTime() {
    if (!lastUpdateTime) return;
    
    const now = new Date();
    const diff = Math.floor((now - lastUpdateTime) / 1000);
    
    let text = 'Последнее обновление: ';
    
    if (diff < 60) {
        text += `${diff} сек назад`;
    } else if (diff < 3600) {
        const minutes = Math.floor(diff / 60);
        text += `${minutes} ${getRussianMinutes(minutes)} назад`;
    } else if (diff < 86400) {
        const hours = Math.floor(diff / 3600);
        text += `${hours} ${getRussianHours(hours)} назад`;
    } else {
        text += lastUpdateTime.toLocaleTimeString('ru-RU');
    }
    
    document.getElementById('lastUpdate').textContent = text;
}

// Вспомогательные функции для русских склонений
function getRussianMinutes(minutes) {
    if (minutes % 10 === 1 && minutes % 100 !== 11) return 'минуту';
    if ([2, 3, 4].includes(minutes % 10) && ![12, 13, 14].includes(minutes % 100)) return 'минуты';
    return 'минут';
}

function getRussianHours(hours) {
    if (hours % 10 === 1 && hours % 100 !== 11) return 'час';
    if ([2, 3, 4].includes(hours % 10) && ![12, 13, 14].includes(hours % 100)) return 'часа';
    return 'часов';
}

// ===== УПРАВЛЕНИЕ СОСТОЯНИЯМИ =====
function showSearchAnimation() {
    document.getElementById('mapPlaceholder').classList.add('hidden');
    document.getElementById('signalAnimation').classList.add('visible');
}

function hideSearchAnimation() {
    document.getElementById('signalAnimation').classList.remove('visible');
}

function resetSearchState() {
    hideSearchAnimation();
    stopTracking();
    
    document.getElementById('map').style.display = 'none';
    document.getElementById('mapPlaceholder').classList.remove('hidden');
    document.getElementById('mapInfoPanel').style.display = 'none';
    
    // Удаляем метку с карты
    if (placemark && map) {
        map.geoObjects.remove(placemark);
        placemark = null;
    }
}

// ===== ТОСТ УВЕДОМЛЕНИЙ =====
function showToast(message, type = 'info') {
    const toast = document.getElementById('toast');
    
    // Очищаем предыдущие таймеры
    if (toast._hideTimeout) {
        clearTimeout(toast._hideTimeout);
    }
    
    // Устанавливаем классы и содержимое
    toast.className = `toast toast-${type}`;
    toast.innerHTML = `
        <span class="toast-icon">
            ${type === 'success' ? '✅' : type === 'error' ? '❌' : 'ℹ️'}
        </span>
        <span class="toast-message">${message}</span>
    `;
    
    // Показываем тост
    toast.classList.add('show');
    
    // Скрываем через 3 секунды
    toast._hideTimeout = setTimeout(() => {
        toast.classList.remove('show');
    }, 3000);
}

// ===== УПРАВЛЕНИЕ КАРТОЙ =====
function setupMapControls() {
    // Приближение
    document.getElementById('zoomInBtn').addEventListener('click', () => {
        if (map) {
            const zoom = map.getZoom();
            if (zoom < 19) {
                map.setZoom(zoom + 1, { duration: 300 });
            }
        }
    });

    // Отдаление
    document.getElementById('zoomOutBtn').addEventListener('click', () => {
        if (map) {
            const zoom = map.getZoom();
            if (zoom > 1) {
                map.setZoom(zoom - 1, { duration: 300 });
            }
        }
    });

    // Центрирование
    document.getElementById('centerMapBtn').addEventListener('click', () => {
        if (map && currentCoordinates) {
            map.setCenter(currentCoordinates, 16, { duration: 1000 });
            showToast('Карта центрирована на трекере', 'info');
        } else if (map) {
            map.setCenter([41.267, 48.040], 13, { duration: 1000 });
            showToast('Карта центрирована', 'info');
        }
    });

    // Остановка отслеживания
    document.getElementById('stopTrackingBtn').addEventListener('click', () => {
        stopTracking();
        resetSearchState();
    });
}

// ===== МОДАЛЬНЫЕ ОКНА =====
function setupModals() {
    // Успех
    document.getElementById('closeSuccessModal').addEventListener('click', () => {
        document.getElementById('successModal').classList.remove('visible');
    });

    // Ошибка
    document.getElementById('closeErrorModal').addEventListener('click', () => {
        document.getElementById('errorModal').classList.remove('visible');
        const pincodeInputs = document.querySelectorAll('.pincode-input');
        if (pincodeInputs[0]) {
            pincodeInputs[0].focus();
        }
    });

    // Закрытие по клику вне модального окна
    document.querySelectorAll('.modal').forEach(modal => {
        modal.addEventListener('click', (e) => {
            if (e.target === modal) {
                modal.classList.remove('visible');
            }
        });
    });
}

function showSuccessModal() {
    document.getElementById('successModal').classList.add('visible');
}

function showErrorModal() {
    document.getElementById('errorModal').classList.add('visible');
    resetSearchState();
}

// ===== АВТОМАТИЧЕСКОЕ ОБНОВЛЕНИЕ =====
function setupAutoUpdates() {
    // Обновление времени каждые 10 секунд
    setInterval(() => {
        if (lastUpdateTime) {
            updateLastUpdateTime();
        }
    }, 10000);

    // Проверка связи с сервером каждые 30 секунд
    setInterval(async () => {
        if (currentTrackerId && eventSource) {
            try {
                const response = await fetch(`${API_BASE_URL}/health`);
                const data = await response.json();
                
                if (!data.success) {
                    console.warn('⚠️ Проблемы с сервером');
                    updateTrackerStatus(false);
                }
            } catch (error) {
                console.error('❌ Ошибка проверки здоровья сервера:', error);
            }
        }
    }, 30000);
}

// ===== ИНИЦИАЛИЗАЦИЯ ПРИЛОЖЕНИЯ =====
async function initializeApp() {
    if (isInitialized) return;
    
    try {
        console.log('🚀 Инициализация приложения TourVoice Tracker...');
        
        // Получаем конфигурацию с сервера
        const configResponse = await fetch(`${API_BASE_URL}/config`);
        const configData = await configResponse.json();
        
        if (configData.success) {
            YANDEX_MAPS_API_KEY = configData.yandexMapsApiKey;
            console.log('✅ Конфигурация получена с сервера');
        } else {
            console.warn('⚠️ Не удалось получить конфигурацию, используются значения по умолчанию');
            YANDEX_MAPS_API_KEY = 'f89b40e0-8b7e-456e-b0c4-ff23d88b2442';
        }
        
        // Настраиваем компоненты
        setupPincodeInputs();
        setupMapControls();
        setupModals();
        setupAutoUpdates();
        
        // Инициализируем Яндекс Карты
        ymaps.ready(() => {
            initMap();
            console.log('✅ Яндекс Карты инициализированы');
        });
        
        // Заполняем форму из URL
        fillFormFromURL();
        
        // Проверяем доступность сервера
        try {
            const statusResponse = await fetch(`${API_BASE_URL}/health`);
            const statusData = await statusResponse.json();
            
            if (statusData.success) {
                console.log('✅ Сервер доступен и здоров');
            } else {
                console.warn('⚠️ Проблемы с сервером:', statusData.error);
                showToast('Сервер имеет проблемы с подключением', 'error');
            }
        } catch (error) {
            console.warn('⚠️ Не удалось проверить здоровье сервера:', error.message);
        }
        
        isInitialized = true;
        console.log('✅ Приложение успешно инициализировано');
        
    } catch (error) {
        console.error('❌ Критическая ошибка инициализации:', error);
        showToast('Не удалось инициализировать приложение', 'error');
        
        // Fallback инициализация
        YANDEX_MAPS_API_KEY = 'f89b40e0-8b7e-456e-b0c4-ff23d88b2442';
        setupPincodeInputs();
        setupMapControls();
        setupModals();
        
        ymaps.ready(() => {
            initMap();
            console.log('✅ Яндекс Карты инициализированы (fallback)');
        });
        
        fillFormFromURL();
        isInitialized = true;
    }
}

// ===== ОБРАБОТЧИКИ СОБЫТИЙ =====

// Очистка при выходе
window.addEventListener('beforeunload', () => {
    stopTracking();
    
    // Сохраняем текущий код трекера в sessionStorage
    const currentCode = document.getElementById('fullPincode').value;
    if (currentCode) {
        sessionStorage.setItem('lastTrackerCode', currentCode);
    }
});

// Восстановление кода при загрузке
window.addEventListener('load', () => {
    const savedCode = sessionStorage.getItem('lastTrackerCode');
    if (savedCode && savedCode.length === 8) {
        const inputs = document.querySelectorAll('.pincode-input');
        for (let i = 0; i < Math.min(savedCode.length, inputs.length); i++) {
            inputs[i].value = savedCode[i];
        }
        document.getElementById('fullPincode').value = savedCode;
        checkFormCompletion();
    }
});

// Обработка клавиши Escape
document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
        // Закрываем модальные окна
        document.querySelectorAll('.modal.visible').forEach(modal => {
            modal.classList.remove('visible');
        });
        
        // Закрываем балун на карте
        if (placemark && placemark.balloon.isOpen()) {
            placemark.balloon.close();
        }
    }
});

// ===== ЗАПУСК ПРИЛОЖЕНИЯ =====
document.addEventListener('DOMContentLoaded', () => {
    console.log('📄 DOM загружен, запуск инициализации...');
    
    // Небольшая задержка для полной загрузки страницы
    setTimeout(() => {
        initializeApp().catch(error => {
            console.error('❌ Ошибка при запуске приложения:', error);
        });
    }, 100);
});

// Экспортируем функции для отладки
if (typeof window !== 'undefined') {
    window.trackerApp = {
        stopTracking,
        showToast,
        resetSearchState,
        startTracking: (id) => {
            if (id && id.length === 8) {
                currentTrackerId = id;
                startTracking(id);
            }
        }
    };
}