// ========================================
// SPIELLEITER (ADMIN) - JAVASCRIPT
// ========================================

let gameId = null;
let adminToken = null;
let socket = null;
let gameState = null;

// ========================================
// INITIALISIERUNG
// ========================================

document.addEventListener('DOMContentLoaded', () => {
    // Prüfen ob bereits ein Spiel existiert (Session Storage)
    const savedGame = sessionStorage.getItem('werwolf_admin');
    if (savedGame) {
        const data = JSON.parse(savedGame);
        gameId = data.gameId;
        adminToken = data.adminToken;
        showDashboard();
        connectSocket();
        loadGameState();
    }
    
    // Formular Event
    document.getElementById('create-form').addEventListener('submit', createGame);
});

// ========================================
// SPIEL ERSTELLEN
// ========================================

async function createGame(e) {
    e.preventDefault();
    
    const hostName = document.getElementById('host-name').value.trim();
    
    try {
        const data = await apiRequest('/api/games', {
            method: 'POST',
            body: { hostName }
        });
        
        gameId = data.gameId;
        adminToken = data.adminToken;
        
        // In Session speichern
        sessionStorage.setItem('werwolf_admin', JSON.stringify({ gameId, adminToken }));
        
        showToast('Spiel erfolgreich erstellt!', 'success');
        showDashboard();
        connectSocket();
        
    } catch (error) {
        showToast(error.message, 'error');
    }
}

// ========================================
// DASHBOARD ANZEIGEN
// ========================================

function showDashboard() {
    document.getElementById('create-section').classList.add('hidden');
    document.getElementById('dashboard-section').classList.remove('hidden');
    
    // Spiel-Code und Link setzen
    document.getElementById('game-code').textContent = gameId;
    const joinUrl = `${CONFIG.FRONTEND_URL}/join.html?game=${gameId}`;
    document.getElementById('join-link').value = joinUrl;
}

// ========================================
// SOCKET.IO VERBINDUNG
// ========================================

function connectSocket() {
    socket = io(CONFIG.API_URL);
    
    socket.on('connect', () => {
        console.log('Socket verbunden');
        socket.emit('join:game', { 
            gameId, 
            isAdmin: true, 
            adminToken 
        });
    });
    
    socket.on('joined', (data) => {
        console.log('Als Admin beigetreten', data);
        if (data.gameState) {
            updateGameState(data.gameState);
        }
    });
    
    socket.on('registration:new', (registration) => {
        showToast(`Neue Anmeldung: ${registration.name}`, 'info');
        loadGameState();
    });
    
    socket.on('player:joined', (player) => {
        showToast(`${player.name} ist dem Spiel beigetreten`, 'success');
        loadGameState();
    });
    
    socket.on('player:online', (data) => {
        updatePlayerOnlineStatus(data.playerId, true);
    });
    
    socket.on('player:offline', (data) => {
        updatePlayerOnlineStatus(data.playerId, false);
    });
    
    socket.on('vote:detail', (data) => {
        showToast(`${data.voterName} hat für ${data.targetName} gestimmt`, 'info');
        loadGameState();
    });
    
    socket.on('werewolf:selected', (data) => {
        document.getElementById('werewolf-victim').innerHTML = `
            🎯 Der Werwolf hat <strong>${data.victimName}</strong> als Opfer gewählt.
        `;
    });
    
    socket.on('phase:changed', (data) => {
        showToast(`Phase gewechselt: ${getPhaseName(data.phase)}`, 'info');
        loadGameState();
    });
    
    socket.on('player:eliminated', (data) => {
        const role = data.wasWerewolf ? '🐺 Werwolf' : '🧑‍🌾 Dorfbewohner';
        showToast(`${data.name} wurde eliminiert (${role})`, 'warning');
        loadGameState();
    });
    
    socket.on('game:over', (data) => {
        showGameOver(data);
    });
    
    socket.on('error', (data) => {
        showToast(data.message, 'error');
    });
}

// ========================================
// SPIELSTATUS LADEN
// ========================================

async function loadGameState() {
    try {
        const data = await apiRequest(`/api/games/${gameId}`, {
            headers: {
                'Authorization': `Bearer ${adminToken}`
            }
        });
        updateGameState(data);
    } catch (error) {
        console.error('Fehler beim Laden:', error);
    }
}

function updateGameState(state) {
    gameState = state;
    
    // Phase aktualisieren
    const phaseBadge = document.getElementById('current-phase');
    phaseBadge.textContent = getPhaseName(state.phase);
    phaseBadge.className = `phase-badge ${state.phase}`;
    
    // Runde anzeigen
    const roundBadge = document.getElementById('round-number');
    if (state.round > 0) {
        roundBadge.textContent = `Runde ${state.round}`;
        roundBadge.classList.remove('hidden');
    }
    
    // Buttons je nach Phase
    const btnStart = document.getElementById('btn-start-game');
    const btnNext = document.getElementById('btn-next-phase');
    const btnEmails = document.getElementById('btn-send-emails');
    
    if (state.phase === 'lobby') {
        btnStart.classList.remove('hidden');
        btnNext.classList.add('hidden');
        btnEmails.classList.remove('hidden');
    } else if (state.phase === 'game_over') {
        btnStart.classList.add('hidden');
        btnNext.classList.add('hidden');
        btnEmails.classList.add('hidden');
    } else {
        btnStart.classList.add('hidden');
        btnNext.classList.remove('hidden');
        btnEmails.classList.add('hidden');
    }
    
    // Registrierungen anzeigen
    renderRegistrations(state.registrations || []);
    
    // Spieler anzeigen
    renderPlayers(state.players || []);
    
    // Abstimmungsergebnisse
    if (state.phase === 'day_voting' && state.voteResults) {
        renderVoteResults(state.voteResults);
    }
    
    // Werwolf-Sektion
    const werewolfSection = document.getElementById('werewolf-section');
    const votingSection = document.getElementById('voting-section');
    
    if (state.phase === 'night') {
        werewolfSection.classList.remove('hidden');
        votingSection.classList.add('hidden');
    } else if (state.phase === 'day_voting') {
        werewolfSection.classList.add('hidden');
        votingSection.classList.remove('hidden');
    } else {
        werewolfSection.classList.add('hidden');
        votingSection.classList.add('hidden');
    }
}

// ========================================
// REGISTRIERUNGEN RENDERN
// ========================================

function renderRegistrations(registrations) {
    const container = document.getElementById('registrations-list');
    const countSpan = document.getElementById('reg-count');
    
    countSpan.textContent = `(${registrations.length})`;
    
    if (registrations.length === 0) {
        container.innerHTML = '<p class="empty-state">Noch keine Anmeldungen. Teile den Anmelde-Link!</p>';
        return;
    }
    
    container.innerHTML = registrations.map(reg => `
        <div class="player-item">
            <div class="player-info">
                <div class="player-avatar">${getHDTypeIcon(reg.humanDesignType)}</div>
                <div>
                    <div class="player-name">${reg.name}</div>
                    <div class="player-type">${reg.humanDesignType} • ${reg.email}</div>
                </div>
            </div>
            <div class="player-status">
                ${reg.emailSent 
                    ? '<span class="badge" style="background: var(--success);">✉️ Email gesendet</span>'
                    : '<span class="badge" style="background: var(--warning);">⏳ Wartet auf Email</span>'
                }
            </div>
        </div>
    `).join('');
}

// ========================================
// SPIELER RENDERN
// ========================================

function renderPlayers(players) {
    const container = document.getElementById('players-list');
    const countSpan = document.getElementById('player-count');
    
    countSpan.textContent = `(${players.length})`;
    
    if (players.length === 0) {
        container.innerHTML = '<p class="empty-state">Spieler erscheinen hier nach dem Login.</p>';
        return;
    }
    
    container.innerHTML = players.map(player => `
        <div class="player-item" data-player-id="${player.id}">
            <div class="player-info">
                <div class="player-avatar">${getPlayerAvatar(player.name, player.isWerewolf, player.isAlive)}</div>
                <div>
                    <div class="player-name">${player.name}</div>
                    <div class="player-type">${player.humanDesignType}</div>
                </div>
            </div>
            <div class="player-status">
                <div class="player-badges">
                    ${player.isWerewolf ? '<span class="badge werewolf">🐺 Werwolf</span>' : ''}
                    ${!player.isAlive ? '<span class="badge eliminated">💀 Eliminiert</span>' : ''}
                    ${player.hasVoted ? '<span class="badge voted">✓ Abgestimmt</span>' : ''}
                </div>
                <div class="status-dot ${player.isOnline ? 'online' : 'offline'}"></div>
                ${player.isAlive && gameState.phase !== 'lobby' ? `
                    <button class="btn btn-small btn-danger" onclick="eliminatePlayer('${player.id}', '${player.name}')">
                        ✖
                    </button>
                ` : ''}
            </div>
        </div>
    `).join('');
}

function updatePlayerOnlineStatus(playerId, isOnline) {
    const playerItem = document.querySelector(`[data-player-id="${playerId}"]`);
    if (playerItem) {
        const dot = playerItem.querySelector('.status-dot');
        if (dot) {
            dot.className = `status-dot ${isOnline ? 'online' : 'offline'}`;
        }
    }
}

// ========================================
// ABSTIMMUNGSERGEBNISSE
// ========================================

function renderVoteResults(voteResults) {
    const container = document.getElementById('vote-results');
    
    if (Object.keys(voteResults).length === 0) {
        container.innerHTML = '<p class="empty-state">Noch keine Stimmen abgegeben.</p>';
        return;
    }
    
    // Nach Stimmanzahl sortieren
    const sorted = Object.entries(voteResults).sort((a, b) => b[1].count - a[1].count);
    const maxVotes = sorted[0][1].count;
    
    container.innerHTML = sorted.map(([playerId, data]) => {
        const player = gameState.players.find(p => p.id === playerId);
        const percentage = (data.count / maxVotes) * 100;
        
        return `
            <div class="vote-bar">
                <div class="vote-bar-header">
                    <span class="vote-bar-name">${player?.name || 'Unbekannt'}</span>
                    <span class="vote-bar-count">${data.count} Stimme${data.count !== 1 ? 'n' : ''}</span>
                </div>
                <div class="vote-bar-fill">
                    <div class="vote-bar-progress" style="width: ${percentage}%"></div>
                </div>
                <div class="vote-bar-voters">
                    Gewählt von: ${data.voters.join(', ')}
                </div>
            </div>
        `;
    }).join('');
}

// ========================================
// AKTIONEN
// ========================================

async function startGame() {
    if (gameState.players.length < 4) {
        showToast('Mindestens 4 Spieler benötigt!', 'warning');
        return;
    }
    
    try {
        await apiRequest(`/api/games/${gameId}/start`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${adminToken}`
            }
        });
        showToast('Spiel gestartet!', 'success');
    } catch (error) {
        showToast(error.message, 'error');
    }
}

function nextPhase() {
    socket.emit('admin:nextPhase');
}

async function sendInvites() {
    try {
        const data = await apiRequest(`/api/games/${gameId}/send-invites`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${adminToken}`
            }
        });
        
        const successful = data.results.filter(r => r.success).length;
        showToast(`${successful} Email(s) gesendet!`, 'success');
        loadGameState();
    } catch (error) {
        showToast(error.message, 'error');
    }
}

function eliminatePlayer(playerId, playerName) {
    if (confirm(`${playerName} wirklich eliminieren?`)) {
        socket.emit('admin:eliminate', { playerId });
    }
}

async function deleteGame() {
    if (!confirm('Spiel wirklich löschen? Alle Daten werden unwiderruflich entfernt!')) {
        return;
    }
    
    try {
        await apiRequest(`/api/games/${gameId}`, {
            method: 'DELETE',
            headers: {
                'Authorization': `Bearer ${adminToken}`
            }
        });
        
        sessionStorage.removeItem('werwolf_admin');
        showToast('Spiel gelöscht', 'success');
        setTimeout(() => location.reload(), 1500);
    } catch (error) {
        showToast(error.message, 'error');
    }
}

// ========================================
// GAME OVER
// ========================================

function showGameOver(data) {
    document.getElementById('dashboard-section').classList.add('hidden');
    document.getElementById('gameover-section').classList.remove('hidden');
    
    const card = document.querySelector('.gameover-card');
    const title = document.getElementById('winner-title');
    const message = document.getElementById('winner-message');
    
    if (data.winner === 'werewolves') {
        card.classList.add('werewolf-win');
        title.innerHTML = '🐺 Die Werwölfe gewinnen!';
    } else {
        card.classList.add('village-win');
        title.innerHTML = '🧑‍🌾 Das Dorf gewinnt!';
    }
    
    message.textContent = data.message;
}

// ========================================
// KOPIER-FUNKTIONEN
// ========================================

function copyGameCode() {
    navigator.clipboard.writeText(gameId);
    showToast('Spiel-Code kopiert!', 'success');
}

function copyJoinLink() {
    const link = document.getElementById('join-link').value;
    navigator.clipboard.writeText(link);
    showToast('Anmelde-Link kopiert!', 'success');
}
