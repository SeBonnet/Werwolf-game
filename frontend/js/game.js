// ========================================
// SPIELER GAME INTERFACE - JAVASCRIPT
// ========================================

let gameId = null;
let playerId = null;
let playerToken = null;
let socket = null;
let gameState = null;
let isWerewolf = false;
let isAlive = true;
let myVote = null;
let werewolfSelection = null;

// ========================================
// INITIALISIERUNG
// ========================================

document.addEventListener('DOMContentLoaded', async () => {
    gameId = getUrlParam('game');
    const loginToken = getUrlParam('token');
    
    if (!gameId || !loginToken) {
        showError('Ungültiger Login-Link');
        return;
    }
    
    gameId = gameId.toUpperCase();
    
    // Login versuchen
    try {
        const data = await apiRequest(`/api/games/${gameId}/login`, {
            method: 'POST',
            body: { token: loginToken }
        });
        
        playerId = data.playerId;
        playerToken = data.playerToken;
        
        document.getElementById('welcome-text').textContent = `Willkommen, ${data.name}!`;
        
        // Socket verbinden
        connectSocket();
        
    } catch (error) {
        showError(error.message);
    }
});

// ========================================
// SOCKET VERBINDUNG
// ========================================

function connectSocket() {
    socket = io(CONFIG.API_URL);
    
    socket.on('connect', () => {
        console.log('Socket verbunden');
        socket.emit('join:game', { 
            gameId, 
            playerId, 
            playerToken 
        });
    });
    
    socket.on('joined', (data) => {
        console.log('Spiel beigetreten', data);
        isWerewolf = data.isWerewolf;
        
        showSection('game');
        updateRoleCard();
        
        if (data.gameState) {
            updateGameState(data.gameState);
        }
    });
    
    socket.on('role:assigned', (data) => {
        isWerewolf = data.isWerewolf;
        updateRoleCard();
        showToast(isWerewolf ? '🐺 Du bist ein Werwolf!' : '🧑‍🌾 Du bist ein Dorfbewohner!', 'info');
    });
    
    socket.on('game:started', (data) => {
        showToast('Das Spiel beginnt!', 'success');
        loadGameState();
    });
    
    socket.on('player:joined', (player) => {
        showToast(`${player.name} ist beigetreten`, 'info');
        loadGameState();
    });
    
    socket.on('player:online', (data) => {
        // Spieler ist online
    });
    
    socket.on('player:offline', (data) => {
        showToast(`${data.name} ist offline`, 'warning');
    });
    
    socket.on('vote:cast', (data) => {
        showToast(`${data.voterName} hat abgestimmt`, 'info');
        loadGameState();
    });
    
    socket.on('phase:changed', (data) => {
        showToast(`Neue Phase: ${getPhaseName(data.phase)}`, 'info');
        
        // Reset states
        myVote = null;
        werewolfSelection = null;
        
        // Eliminierung anzeigen
        if (data.eliminated) {
            if (data.eliminated.id === playerId) {
                isAlive = false;
            }
        }
        
        loadGameState();
    });
    
    socket.on('player:eliminated', (data) => {
        const role = data.wasWerewolf ? '🐺 Werwolf' : '🧑‍🌾 Dorfbewohner';
        showToast(`${data.name} wurde eliminiert (${role})`, 'warning');
        
        if (data.id === playerId) {
            isAlive = false;
        }
        
        loadGameState();
    });
    
    socket.on('game:over', (data) => {
        showGameOver(data);
    });
    
    socket.on('game:deleted', () => {
        showToast('Das Spiel wurde vom Spielleiter beendet', 'warning');
        setTimeout(() => {
            window.location.href = '/';
        }, 2000);
    });
    
    socket.on('error', (data) => {
        showToast(data.message, 'error');
    });
}

// ========================================
// SPIELSTATUS
// ========================================

async function loadGameState() {
    try {
        const data = await apiRequest(`/api/games/${gameId}`);
        updateGameState(data);
    } catch (error) {
        console.error('Fehler beim Laden:', error);
    }
}

function updateGameState(state) {
    gameState = state;
    
    // Eigenen Status prüfen
    const myPlayer = state.players.find(p => p.id === playerId);
    if (myPlayer) {
        isAlive = myPlayer.isAlive;
    }
    
    // Phase Badge
    const phaseBadge = document.getElementById('current-phase');
    phaseBadge.textContent = getPhaseName(state.phase);
    phaseBadge.className = `phase-badge ${state.phase}`;
    
    // Runde
    const roundBadge = document.getElementById('round-number');
    if (state.round > 0) {
        roundBadge.textContent = `Runde ${state.round}`;
        roundBadge.classList.remove('hidden');
    }
    
    // Phase-Instruktionen
    updatePhaseInstruction(state.phase);
    
    // Eliminiert-Sektion
    if (!isAlive) {
        document.getElementById('eliminated-section').classList.remove('hidden');
    }
    
    // Alle Sektionen verstecken
    hideAllPhaseSections();
    
    // Aktuelle Phase anzeigen
    switch (state.phase) {
        case 'lobby':
            showLobby(state);
            break;
        case 'night':
            showNightPhase(state);
            break;
        case 'day_discussion':
            showDiscussionPhase(state);
            break;
        case 'day_voting':
            showVotingPhase(state);
            break;
        case 'game_over':
            // Wird durch event behandelt
            break;
    }
}

function hideAllPhaseSections() {
    document.getElementById('lobby-section').classList.add('hidden');
    document.getElementById('werewolf-action').classList.add('hidden');
    document.getElementById('villager-night').classList.add('hidden');
    document.getElementById('discussion-section').classList.add('hidden');
    document.getElementById('voting-section').classList.add('hidden');
    document.getElementById('vote-result-section').classList.add('hidden');
}

function updatePhaseInstruction(phase) {
    const instruction = document.getElementById('phase-instruction');
    
    const instructions = {
        'lobby': 'Warte auf weitere Spieler...',
        'night': isWerewolf 
            ? '🐺 Wähle dein Opfer für diese Nacht!' 
            : '🌙 Schließe deine Augen. Der Werwolf ist unterwegs...',
        'day_discussion': '☀️ Diskutiert, wer der Werwolf sein könnte!',
        'day_voting': '🗳️ Stimme ab, wer eliminiert werden soll!',
        'game_over': 'Das Spiel ist beendet.'
    };
    
    instruction.textContent = instructions[phase] || '';
}

// ========================================
// ROLLEN-KARTE
// ========================================

function updateRoleCard() {
    const card = document.getElementById('role-card');
    const icon = document.getElementById('role-icon');
    const title = document.getElementById('role-title');
    const desc = document.getElementById('role-description');
    
    if (isWerewolf) {
        card.classList.add('werewolf');
        card.classList.remove('villager');
        icon.textContent = '🐺';
        title.textContent = 'Du bist ein Werwolf!';
        desc.textContent = 'In der Nacht erwachst du und wählst ein Opfer. Lass dich nicht erwischen!';
    } else {
        card.classList.add('villager');
        card.classList.remove('werewolf');
        icon.textContent = '🧑‍🌾';
        title.textContent = 'Du bist ein Dorfbewohner';
        desc.textContent = 'Finde heraus, wer der Werwolf ist, bevor es zu spät ist!';
    }
}

// ========================================
// LOBBY
// ========================================

function showLobby(state) {
    document.getElementById('lobby-section').classList.remove('hidden');
    
    const container = document.getElementById('lobby-players');
    container.innerHTML = state.players.map(player => `
        <div class="player-card ${player.id === playerId ? 'selected' : ''}">
            <div class="avatar">${getHDTypeIcon(player.humanDesignType)}</div>
            <div class="name">${player.name}</div>
            <div class="type">${player.humanDesignType}</div>
        </div>
    `).join('');
}

// ========================================
// NACHT-PHASE
// ========================================

function showNightPhase(state) {
    if (isWerewolf && isAlive) {
        // Werwolf wählt Opfer
        document.getElementById('werewolf-action').classList.remove('hidden');
        
        const targets = state.players.filter(p => p.isAlive && p.id !== playerId);
        const container = document.getElementById('werewolf-targets');
        
        container.innerHTML = targets.map(player => `
            <div class="player-card ${werewolfSelection === player.id ? 'selected' : ''}" 
                 onclick="selectWerewolfTarget('${player.id}', '${player.name}')">
                <div class="avatar">🧑‍🌾</div>
                <div class="name">${player.name}</div>
                <div class="type">${player.humanDesignType}</div>
            </div>
        `).join('');
        
    } else {
        // Dorfbewohner schlafen
        document.getElementById('villager-night').classList.remove('hidden');
    }
}

function selectWerewolfTarget(targetId, targetName) {
    if (!isWerewolf || !isAlive) return;
    
    werewolfSelection = targetId;
    socket.emit('werewolf:select', { targetPlayerId: targetId });
    
    // UI aktualisieren
    document.querySelectorAll('#werewolf-targets .player-card').forEach(card => {
        card.classList.remove('selected');
    });
    event.currentTarget.classList.add('selected');
    
    const selectedInfo = document.getElementById('werewolf-selected');
    selectedInfo.classList.remove('hidden');
    selectedInfo.querySelector('span').textContent = targetName;
    
    showToast(`Du hast ${targetName} als Opfer gewählt`, 'info');
}

// ========================================
// DISKUSSIONS-PHASE
// ========================================

function showDiscussionPhase(state) {
    document.getElementById('discussion-section').classList.remove('hidden');
    
    // Nacht-Ergebnis anzeigen
    if (state.eliminatedTonight) {
        const nightResult = document.getElementById('night-result');
        nightResult.classList.remove('hidden');
        document.getElementById('victim-name').textContent = state.eliminatedTonight.name;
    }
    
    // Lebende Spieler anzeigen
    const alivePlayers = state.players.filter(p => p.isAlive);
    const container = document.getElementById('alive-players');
    
    container.innerHTML = alivePlayers.map(player => `
        <div class="player-card ${player.id === playerId ? 'selected' : ''}">
            <div class="avatar">${getHDTypeIcon(player.humanDesignType)}</div>
            <div class="name">${player.name}</div>
            <div class="type">${player.humanDesignType}</div>
        </div>
    `).join('');
}

// ========================================
// ABSTIMMUNGS-PHASE
// ========================================

function showVotingPhase(state) {
    document.getElementById('voting-section').classList.remove('hidden');
    
    // Nur lebende Spieler können abstimmen
    if (!isAlive) {
        document.getElementById('vote-status').textContent = 'Du bist eliminiert und kannst nicht abstimmen.';
        return;
    }
    
    // Abstimmungsziele (alle lebenden außer sich selbst)
    const targets = state.players.filter(p => p.isAlive && p.id !== playerId);
    const container = document.getElementById('vote-targets');
    
    // Vote counts berechnen
    const voteCounts = {};
    if (state.voteResults) {
        Object.keys(state.voteResults).forEach(id => {
            voteCounts[id] = state.voteResults[id].count;
        });
    }
    
    container.innerHTML = targets.map(player => `
        <div class="player-card ${myVote === player.id ? 'selected' : ''}" 
             onclick="castVote('${player.id}', '${player.name}')">
            ${voteCounts[player.id] ? `<div class="vote-count">${voteCounts[player.id]}</div>` : ''}
            <div class="avatar">${getHDTypeIcon(player.humanDesignType)}</div>
            <div class="name">${player.name}</div>
            <div class="type">${player.humanDesignType}</div>
        </div>
    `).join('');
    
    // Vote Status
    const voteStatus = document.getElementById('vote-status');
    if (myVote) {
        const target = state.players.find(p => p.id === myVote);
        voteStatus.textContent = `Du hast für ${target?.name || 'jemanden'} gestimmt.`;
    } else {
        voteStatus.textContent = 'Du hast noch nicht abgestimmt.';
    }
    
    // Ergebnisse anzeigen
    if (state.voteResults && Object.keys(state.voteResults).length > 0) {
        showVoteResults(state);
    }
}

function castVote(targetId, targetName) {
    if (!isAlive || myVote) return;
    
    myVote = targetId;
    socket.emit('vote', { targetPlayerId: targetId });
    
    // UI aktualisieren
    document.querySelectorAll('#vote-targets .player-card').forEach(card => {
        card.classList.remove('selected');
    });
    event.currentTarget.classList.add('selected');
    
    document.getElementById('vote-status').textContent = `Du hast für ${targetName} gestimmt.`;
    
    showToast(`Stimme für ${targetName} abgegeben`, 'success');
}

function showVoteResults(state) {
    document.getElementById('vote-result-section').classList.remove('hidden');
    
    const container = document.getElementById('vote-results');
    const voteResults = state.voteResults;
    
    // Nach Stimmanzahl sortieren
    const sorted = Object.entries(voteResults).sort((a, b) => b[1].count - a[1].count);
    const maxVotes = sorted.length > 0 ? sorted[0][1].count : 1;
    
    container.innerHTML = sorted.map(([targetId, data]) => {
        const player = state.players.find(p => p.id === targetId);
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
            </div>
        `;
    }).join('');
}

// ========================================
// GAME OVER
// ========================================

function showGameOver(data) {
    hideAllPhaseSections();
    
    const section = document.getElementById('gameover-section');
    section.classList.remove('hidden');
    
    const card = section;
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
// HILFSFUNKTIONEN
// ========================================

function showSection(name) {
    document.getElementById('loading-section').classList.add('hidden');
    document.getElementById('error-section').classList.add('hidden');
    document.getElementById('game-section').classList.add('hidden');
    
    document.getElementById(`${name}-section`).classList.remove('hidden');
}

function showError(message) {
    document.getElementById('loading-section').classList.add('hidden');
    document.getElementById('error-section').classList.remove('hidden');
    document.getElementById('error-message').textContent = message;
}
