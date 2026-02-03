// ========================================
// KONFIGURATION
// ========================================

// Backend-URL - wird beim Deployment angepasst
const CONFIG = {
    // Lokale Entwicklung
    // API_URL: 'http://localhost:3001',
    
    // Produktion (wird beim Deployment ersetzt)
    API_URL: window.location.hostname === 'localhost' 
        ? 'http://localhost:3001' 
        : 'https://YOUR-BACKEND-URL.railway.app', // <- Hier deine Backend-URL eintragen
    
    // Frontend-URL für Email-Links
    FRONTEND_URL: window.location.origin
};

// ========================================
// HILFSFUNKTIONEN
// ========================================

// Toast-Benachrichtigungen
function showToast(message, type = 'info') {
    const container = document.getElementById('toast-container');
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    
    const icons = {
        success: '✅',
        error: '❌',
        info: 'ℹ️',
        warning: '⚠️'
    };
    
    toast.innerHTML = `
        <span class="toast-icon">${icons[type]}</span>
        <span class="toast-message">${message}</span>
    `;
    
    container.appendChild(toast);
    
    // Automatisch entfernen nach 4 Sekunden
    setTimeout(() => {
        toast.style.animation = 'slideIn 0.3s ease reverse';
        setTimeout(() => toast.remove(), 300);
    }, 4000);
}

// URL-Parameter lesen
function getUrlParam(param) {
    const urlParams = new URLSearchParams(window.location.search);
    return urlParams.get(param);
}

// API-Anfragen
async function apiRequest(endpoint, options = {}) {
    const url = `${CONFIG.API_URL}${endpoint}`;
    
    const defaultOptions = {
        headers: {
            'Content-Type': 'application/json'
        }
    };
    
    const mergedOptions = {
        ...defaultOptions,
        ...options,
        headers: {
            ...defaultOptions.headers,
            ...options.headers
        }
    };
    
    if (options.body && typeof options.body === 'object') {
        mergedOptions.body = JSON.stringify(options.body);
    }
    
    try {
        const response = await fetch(url, mergedOptions);
        const data = await response.json();
        
        if (!response.ok) {
            throw new Error(data.error || 'Ein Fehler ist aufgetreten');
        }
        
        return data;
    } catch (error) {
        console.error('API Error:', error);
        throw error;
    }
}

// Human Design Typ Icons
function getHDTypeIcon(type) {
    const icons = {
        'Manifestor': '⚡',
        'Generator': '🔋',
        'Manifestierender Generator': '🌀',
        'Projektor': '🎯',
        'Reflektor': '🌙'
    };
    return icons[type] || '👤';
}

// Spieler-Avatar generieren
function getPlayerAvatar(name, isWerewolf = false, isAlive = true) {
    if (!isAlive) return '💀';
    if (isWerewolf) return '🐺';
    return '🧑‍🌾';
}

// Phase-Namen auf Deutsch
function getPhaseName(phase) {
    const names = {
        'lobby': 'Warteraum',
        'night': 'Nacht',
        'day_discussion': 'Diskussion',
        'day_voting': 'Abstimmung',
        'game_over': 'Spiel beendet'
    };
    return names[phase] || phase;
}

// Phase-Badge CSS-Klasse
function getPhaseClass(phase) {
    return phase.replace('_', '-');
}
