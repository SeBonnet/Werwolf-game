// ========================================
// SPIELER ANMELDUNG - JAVASCRIPT
// ========================================

let gameId = null;

// ========================================
// INITIALISIERUNG
// ========================================

document.addEventListener('DOMContentLoaded', async () => {
    gameId = getUrlParam('game');
    
    if (!gameId) {
        showSection('not-found');
        return;
    }
    
    gameId = gameId.toUpperCase();
    document.getElementById('game-code').textContent = gameId;
    
    // Prüfen ob Spiel existiert
    try {
        const game = await apiRequest(`/api/games/${gameId}`);
        
        if (game.phase !== 'lobby') {
            showSection('started');
            return;
        }
        
        showSection('register');
        
    } catch (error) {
        showSection('not-found');
    }
    
    // Formular Event
    document.getElementById('register-form').addEventListener('submit', registerPlayer);
});

// ========================================
// HILFSFUNKTIONEN
// ========================================

function showSection(name) {
    document.querySelectorAll('section').forEach(s => s.classList.add('hidden'));
    document.getElementById(`${name}-section`).classList.remove('hidden');
}

// ========================================
// REGISTRIERUNG
// ========================================

async function registerPlayer(e) {
    e.preventDefault();
    
    const name = document.getElementById('player-name').value.trim();
    const email = document.getElementById('player-email').value.trim();
    const humanDesignType = document.getElementById('hd-type').value;
    
    try {
        await apiRequest(`/api/games/${gameId}/register`, {
            method: 'POST',
            body: { name, email, humanDesignType }
        });
        
        showToast('Anmeldung erfolgreich!', 'success');
        showSection('success');
        
    } catch (error) {
        showToast(error.message, 'error');
    }
}
