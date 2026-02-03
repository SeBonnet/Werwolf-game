const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const { Resend } = require('resend');
const crypto = require('crypto');

const app = express();
const server = http.createServer(app);

// CORS für Frontend
const allowedOrigins = process.env.FRONTEND_URL ? 
    [process.env.FRONTEND_URL, 'http://localhost:3000', 'http://localhost:5500'] : 
    ['http://localhost:3000', 'http://localhost:5500', 'http://127.0.0.1:5500'];

const io = new Server(server, {
    cors: {
        origin: allowedOrigins,
        methods: ['GET', 'POST']
    }
});

app.use(cors({
    origin: allowedOrigins
}));
app.use(express.json());

// Email Service (Resend)
const resend = process.env.RESEND_API_KEY ? new Resend(process.env.RESEND_API_KEY) : null;

// ============================================
// IN-MEMORY DATENBANK (Temporär für Spielzeit)
// ============================================
const games = new Map(); // gameId -> GameState

// Human Design Typen
const HUMAN_DESIGN_TYPES = [
    'Manifestor',
    'Generator', 
    'Manifestierender Generator',
    'Projektor',
    'Reflektor'
];

// Spielphasen
const PHASES = {
    LOBBY: 'lobby',           // Warten auf Spieler
    NIGHT: 'night',           // Werwolf wählt Opfer
    DAY_DISCUSSION: 'day_discussion',  // Diskussion
    DAY_VOTING: 'day_voting', // Abstimmung
    GAME_OVER: 'game_over'    // Spiel beendet
};

// ============================================
// HILFSFUNKTIONEN
// ============================================

function generateId(length = 8) {
    return crypto.randomBytes(length).toString('hex').substring(0, length);
}

function generateToken() {
    return crypto.randomBytes(32).toString('hex');
}

function createGame(hostName) {
    const gameId = generateId(6).toUpperCase();
    const adminToken = generateToken();
    
    const game = {
        id: gameId,
        adminToken: adminToken,
        phase: PHASES.LOBBY,
        round: 0,
        players: new Map(), // odlayerId -> Player
        registrations: new Map(), // odlayerId -> Registration (vor Login)
        votes: new Map(), // odlayerId -> targetPlayerId
        werewolfVictim: null,
        eliminatedTonight: null,
        createdAt: Date.now(),
        settings: {
            werewolfCount: 1,
            discussionTime: 180, // Sekunden
            votingTime: 60
        }
    };
    
    games.set(gameId, game);
    
    // Auto-Löschung nach 6 Stunden
    setTimeout(() => {
        if (games.has(gameId)) {
            games.delete(gameId);
            console.log(`Spiel ${gameId} automatisch gelöscht`);
        }
    }, 6 * 60 * 60 * 1000);
    
    return game;
}

function getGameState(game, forAdmin = false) {
    const players = Array.from(game.players.values()).map(p => ({
        id: p.id,
        name: p.name,
        humanDesignType: p.humanDesignType,
        isAlive: p.isAlive,
        isOnline: p.socketId !== null,
        isWerewolf: forAdmin ? p.isWerewolf : undefined,
        hasVoted: game.votes.has(p.id)
    }));
    
    const registrations = Array.from(game.registrations.values()).map(r => ({
        id: r.id,
        name: r.name,
        email: r.email,
        humanDesignType: r.humanDesignType,
        emailSent: r.emailSent
    }));
    
    // Abstimmungsergebnisse (nur wenn Abstimmung läuft oder beendet)
    let voteResults = null;
    if (game.phase === PHASES.DAY_VOTING || game.phase === PHASES.NIGHT) {
        voteResults = {};
        game.votes.forEach((targetId, voterId) => {
            if (!voteResults[targetId]) {
                voteResults[targetId] = { count: 0, voters: [] };
            }
            voteResults[targetId].count++;
            const voter = game.players.get(voterId);
            if (voter) {
                voteResults[targetId].voters.push(voter.name);
            }
        });
    }
    
    return {
        id: game.id,
        phase: game.phase,
        round: game.round,
        players: players,
        registrations: forAdmin ? registrations : undefined,
        voteResults: voteResults,
        eliminatedTonight: game.eliminatedTonight ? {
            name: game.eliminatedTonight.name,
            wasWerewolf: game.eliminatedTonight.isWerewolf
        } : null,
        werewolfVictim: forAdmin && game.werewolfVictim ? game.werewolfVictim : null
    };
}

function checkWinCondition(game) {
    const alivePlayers = Array.from(game.players.values()).filter(p => p.isAlive);
    const aliveWerewolves = alivePlayers.filter(p => p.isWerewolf);
    const aliveVillagers = alivePlayers.filter(p => !p.isWerewolf);
    
    if (aliveWerewolves.length === 0) {
        return { winner: 'village', message: 'Die Dorfbewohner haben gewonnen! Alle Werwölfe wurden eliminiert.' };
    }
    
    if (aliveWerewolves.length >= aliveVillagers.length) {
        return { winner: 'werewolves', message: 'Die Werwölfe haben gewonnen! Sie haben die Kontrolle übernommen.' };
    }
    
    return null;
}

function assignRoles(game) {
    const playerIds = Array.from(game.players.keys());
    const shuffled = playerIds.sort(() => Math.random() - 0.5);
    
    // Werwölfe zuweisen
    for (let i = 0; i < game.settings.werewolfCount && i < shuffled.length; i++) {
        const player = game.players.get(shuffled[i]);
        player.isWerewolf = true;
    }
}

async function sendLoginEmail(registration, gameId, baseUrl) {
    if (!resend) {
        console.log(`[DEV] Email würde gesendet an ${registration.email}`);
        console.log(`[DEV] Login-Link: ${baseUrl}/login.html?game=${gameId}&token=${registration.loginToken}`);
        return true;
    }
    
    try {
        await resend.emails.send({
            from: process.env.EMAIL_FROM || 'Werwolf Spiel <onboarding@resend.dev>',
            to: registration.email,
            subject: `🐺 Dein Login für das Werwolf-Spiel`,
            html: `
                <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #1a1a2e; color: #eee; padding: 30px; border-radius: 10px;">
                    <h1 style="color: #ff6b6b; text-align: center;">🐺 Werwolf & Human Design</h1>
                    <p>Hallo <strong>${registration.name}</strong>!</p>
                    <p>Du wurdest zum Werwolf-Spiel eingeladen. Klicke auf den Button um dem Spiel beizutreten:</p>
                    <div style="text-align: center; margin: 30px 0;">
                        <a href="${baseUrl}/login.html?game=${gameId}&token=${registration.loginToken}" 
                           style="background: #ff6b6b; color: white; padding: 15px 30px; text-decoration: none; border-radius: 5px; font-size: 18px;">
                            🎮 Spiel beitreten
                        </a>
                    </div>
                    <p style="color: #888; font-size: 12px;">
                        Spiel-Code: <strong>${gameId}</strong><br>
                        Dein Human Design Typ: <strong>${registration.humanDesignType}</strong>
                    </p>
                    <hr style="border-color: #333;">
                    <p style="color: #666; font-size: 11px; text-align: center;">
                        Dieser Link ist nur für dich bestimmt. Teile ihn nicht mit anderen Spielern.
                    </p>
                </div>
            `
        });
        return true;
    } catch (error) {
        console.error('Email Fehler:', error);
        return false;
    }
}

// ============================================
// REST API ENDPOINTS
// ============================================

// Neues Spiel erstellen (Spielleiter)
app.post('/api/games', (req, res) => {
    const { hostName } = req.body;
    const game = createGame(hostName);
    
    res.json({
        success: true,
        gameId: game.id,
        adminToken: game.adminToken,
        joinUrl: `/join.html?game=${game.id}`
    });
});

// Spiel-Info abrufen
app.get('/api/games/:gameId', (req, res) => {
    const game = games.get(req.params.gameId.toUpperCase());
    if (!game) {
        return res.status(404).json({ error: 'Spiel nicht gefunden' });
    }
    
    const isAdmin = req.headers.authorization === `Bearer ${game.adminToken}`;
    res.json(getGameState(game, isAdmin));
});

// Spieler Registrierung (vor dem eigentlichen Login)
app.post('/api/games/:gameId/register', async (req, res) => {
    const gameId = req.params.gameId.toUpperCase();
    const game = games.get(gameId);
    
    if (!game) {
        return res.status(404).json({ error: 'Spiel nicht gefunden' });
    }
    
    if (game.phase !== PHASES.LOBBY) {
        return res.status(400).json({ error: 'Spiel hat bereits begonnen' });
    }
    
    const { name, email, humanDesignType } = req.body;
    
    if (!name || !email || !humanDesignType) {
        return res.status(400).json({ error: 'Name, Email und Human Design Typ sind erforderlich' });
    }
    
    // Prüfen ob Email bereits registriert
    const existingReg = Array.from(game.registrations.values()).find(r => r.email === email);
    if (existingReg) {
        return res.status(400).json({ error: 'Diese Email ist bereits registriert' });
    }
    
    const playerId = generateId();
    const loginToken = generateToken();
    
    const registration = {
        id: playerId,
        name: name.trim(),
        email: email.trim().toLowerCase(),
        humanDesignType,
        loginToken,
        emailSent: false,
        registeredAt: Date.now()
    };
    
    game.registrations.set(playerId, registration);
    
    // Admin über neue Registrierung informieren
    io.to(`game:${gameId}:admin`).emit('registration:new', {
        id: registration.id,
        name: registration.name,
        email: registration.email,
        humanDesignType: registration.humanDesignType
    });
    
    res.json({
        success: true,
        message: 'Registrierung erfolgreich! Der Spielleiter wird dir einen Login-Link senden.',
        playerId
    });
});

// Login-Emails versenden (nur Admin)
app.post('/api/games/:gameId/send-invites', async (req, res) => {
    const gameId = req.params.gameId.toUpperCase();
    const game = games.get(gameId);
    
    if (!game) {
        return res.status(404).json({ error: 'Spiel nicht gefunden' });
    }
    
    if (req.headers.authorization !== `Bearer ${game.adminToken}`) {
        return res.status(403).json({ error: 'Nicht autorisiert' });
    }
    
    const baseUrl = process.env.FRONTEND_URL || req.headers.origin || 'http://localhost:3000';
    
    const results = [];
    for (const [id, registration] of game.registrations) {
        if (!registration.emailSent) {
            const success = await sendLoginEmail(registration, gameId, baseUrl);
            registration.emailSent = success;
            results.push({ id, name: registration.name, success });
        }
    }
    
    res.json({ success: true, results });
});

// Login mit Token
app.post('/api/games/:gameId/login', (req, res) => {
    const gameId = req.params.gameId.toUpperCase();
    const game = games.get(gameId);
    
    if (!game) {
        return res.status(404).json({ error: 'Spiel nicht gefunden' });
    }
    
    const { token } = req.body;
    
    // Registrierung mit Token finden
    const registration = Array.from(game.registrations.values()).find(r => r.loginToken === token);
    
    if (!registration) {
        return res.status(403).json({ error: 'Ungültiger Login-Token' });
    }
    
    // Spieler bereits eingeloggt?
    if (game.players.has(registration.id)) {
        const player = game.players.get(registration.id);
        return res.json({
            success: true,
            playerId: player.id,
            playerToken: player.playerToken,
            name: player.name
        });
    }
    
    // Neuen Spieler erstellen
    const playerToken = generateToken();
    const player = {
        id: registration.id,
        name: registration.name,
        email: registration.email,
        humanDesignType: registration.humanDesignType,
        playerToken,
        isWerewolf: false,
        isAlive: true,
        socketId: null
    };
    
    game.players.set(player.id, player);
    
    // Alle über neuen Spieler informieren
    io.to(`game:${gameId}`).emit('player:joined', {
        id: player.id,
        name: player.name,
        humanDesignType: player.humanDesignType
    });
    
    res.json({
        success: true,
        playerId: player.id,
        playerToken,
        name: player.name
    });
});

// Spiel starten (nur Admin)
app.post('/api/games/:gameId/start', (req, res) => {
    const gameId = req.params.gameId.toUpperCase();
    const game = games.get(gameId);
    
    if (!game) {
        return res.status(404).json({ error: 'Spiel nicht gefunden' });
    }
    
    if (req.headers.authorization !== `Bearer ${game.adminToken}`) {
        return res.status(403).json({ error: 'Nicht autorisiert' });
    }
    
    if (game.players.size < 4) {
        return res.status(400).json({ error: 'Mindestens 4 Spieler benötigt' });
    }
    
    // Rollen zuweisen
    assignRoles(game);
    
    // Erste Nacht beginnen
    game.phase = PHASES.NIGHT;
    game.round = 1;
    
    // Alle informieren
    io.to(`game:${gameId}`).emit('game:started', {
        phase: game.phase,
        round: game.round
    });
    
    // Werwölfe über ihre Rolle informieren
    game.players.forEach(player => {
        if (player.socketId) {
            io.to(player.socketId).emit('role:assigned', {
                isWerewolf: player.isWerewolf
            });
        }
    });
    
    res.json({ success: true });
});

// Spiel löschen (nur Admin)
app.delete('/api/games/:gameId', (req, res) => {
    const gameId = req.params.gameId.toUpperCase();
    const game = games.get(gameId);
    
    if (!game) {
        return res.status(404).json({ error: 'Spiel nicht gefunden' });
    }
    
    if (req.headers.authorization !== `Bearer ${game.adminToken}`) {
        return res.status(403).json({ error: 'Nicht autorisiert' });
    }
    
    // Alle Spieler informieren
    io.to(`game:${gameId}`).emit('game:deleted');
    
    games.delete(gameId);
    
    res.json({ success: true, message: 'Spiel und alle Daten wurden gelöscht' });
});

// ============================================
// SOCKET.IO EVENTS
// ============================================

io.on('connection', (socket) => {
    console.log('Client verbunden:', socket.id);
    
    // Spieler tritt Spiel bei
    socket.on('join:game', ({ gameId, playerId, playerToken, isAdmin, adminToken }) => {
        const game = games.get(gameId?.toUpperCase());
        if (!game) {
            socket.emit('error', { message: 'Spiel nicht gefunden' });
            return;
        }
        
        // Admin-Verbindung
        if (isAdmin && adminToken === game.adminToken) {
            socket.join(`game:${gameId}`);
            socket.join(`game:${gameId}:admin`);
            socket.gameId = gameId;
            socket.isAdmin = true;
            socket.emit('joined', { isAdmin: true, gameState: getGameState(game, true) });
            return;
        }
        
        // Spieler-Verbindung
        const player = game.players.get(playerId);
        if (!player || player.playerToken !== playerToken) {
            socket.emit('error', { message: 'Ungültige Anmeldedaten' });
            return;
        }
        
        player.socketId = socket.id;
        socket.join(`game:${gameId}`);
        socket.gameId = gameId;
        socket.playerId = playerId;
        
        // Spieler-spezifischer State
        const gameState = getGameState(game, false);
        gameState.myRole = player.isWerewolf ? 'werewolf' : 'villager';
        gameState.myId = playerId;
        
        socket.emit('joined', { 
            isAdmin: false, 
            gameState,
            isWerewolf: player.isWerewolf
        });
        
        // Andere über Online-Status informieren
        socket.to(`game:${gameId}`).emit('player:online', { playerId, name: player.name });
    });
    
    // Abstimmung abgeben
    socket.on('vote', ({ targetPlayerId }) => {
        const game = games.get(socket.gameId);
        if (!game || game.phase !== PHASES.DAY_VOTING) return;
        
        const voter = game.players.get(socket.playerId);
        if (!voter || !voter.isAlive) return;
        
        // Werwölfe können nicht abstimmen (optional - kann angepasst werden)
        // if (voter.isWerewolf) return;
        
        game.votes.set(socket.playerId, targetPlayerId);
        
        // Alle über neue Stimme informieren (anonym)
        io.to(`game:${socket.gameId}`).emit('vote:cast', {
            voterId: socket.playerId,
            voterName: voter.name
        });
        
        // Admin bekommt Details
        io.to(`game:${socket.gameId}:admin`).emit('vote:detail', {
            voterId: socket.playerId,
            voterName: voter.name,
            targetId: targetPlayerId,
            targetName: game.players.get(targetPlayerId)?.name
        });
    });
    
    // Werwolf wählt Opfer (nur Nachtphase)
    socket.on('werewolf:select', ({ targetPlayerId }) => {
        const game = games.get(socket.gameId);
        if (!game || game.phase !== PHASES.NIGHT) return;
        
        const werewolf = game.players.get(socket.playerId);
        if (!werewolf || !werewolf.isWerewolf || !werewolf.isAlive) return;
        
        game.werewolfVictim = targetPlayerId;
        
        // Admin informieren
        io.to(`game:${socket.gameId}:admin`).emit('werewolf:selected', {
            victimId: targetPlayerId,
            victimName: game.players.get(targetPlayerId)?.name
        });
    });
    
    // Phase wechseln (nur Admin)
    socket.on('admin:nextPhase', () => {
        if (!socket.isAdmin) return;
        
        const game = games.get(socket.gameId);
        if (!game) return;
        
        game.eliminatedTonight = null;
        
        switch (game.phase) {
            case PHASES.NIGHT:
                // Werwolf-Opfer eliminieren
                if (game.werewolfVictim) {
                    const victim = game.players.get(game.werewolfVictim);
                    if (victim) {
                        victim.isAlive = false;
                        game.eliminatedTonight = victim;
                    }
                }
                game.werewolfVictim = null;
                game.phase = PHASES.DAY_DISCUSSION;
                break;
                
            case PHASES.DAY_DISCUSSION:
                game.phase = PHASES.DAY_VOTING;
                game.votes.clear();
                break;
                
            case PHASES.DAY_VOTING:
                // Stimmen auswerten
                const voteCounts = new Map();
                game.votes.forEach((targetId) => {
                    voteCounts.set(targetId, (voteCounts.get(targetId) || 0) + 1);
                });
                
                // Meiste Stimmen finden
                let maxVotes = 0;
                let eliminated = null;
                voteCounts.forEach((count, playerId) => {
                    if (count > maxVotes) {
                        maxVotes = count;
                        eliminated = playerId;
                    }
                });
                
                if (eliminated) {
                    const player = game.players.get(eliminated);
                    if (player) {
                        player.isAlive = false;
                        game.eliminatedTonight = player;
                    }
                }
                
                game.votes.clear();
                
                // Gewinnbedingung prüfen
                const winCondition = checkWinCondition(game);
                if (winCondition) {
                    game.phase = PHASES.GAME_OVER;
                    io.to(`game:${socket.gameId}`).emit('game:over', winCondition);
                } else {
                    game.phase = PHASES.NIGHT;
                    game.round++;
                }
                break;
        }
        
        // Alle über neue Phase informieren
        io.to(`game:${socket.gameId}`).emit('phase:changed', {
            phase: game.phase,
            round: game.round,
            eliminated: game.eliminatedTonight ? {
                id: game.eliminatedTonight.id,
                name: game.eliminatedTonight.name,
                wasWerewolf: game.eliminatedTonight.isWerewolf
            } : null
        });
    });
    
    // Spieler manuell eliminieren (Admin)
    socket.on('admin:eliminate', ({ playerId }) => {
        if (!socket.isAdmin) return;
        
        const game = games.get(socket.gameId);
        if (!game) return;
        
        const player = game.players.get(playerId);
        if (!player) return;
        
        player.isAlive = false;
        
        io.to(`game:${socket.gameId}`).emit('player:eliminated', {
            id: player.id,
            name: player.name,
            wasWerewolf: player.isWerewolf
        });
        
        // Gewinnbedingung prüfen
        const winCondition = checkWinCondition(game);
        if (winCondition) {
            game.phase = PHASES.GAME_OVER;
            io.to(`game:${socket.gameId}`).emit('game:over', winCondition);
        }
    });
    
    // Disconnect
    socket.on('disconnect', () => {
        if (socket.gameId && socket.playerId) {
            const game = games.get(socket.gameId);
            if (game) {
                const player = game.players.get(socket.playerId);
                if (player) {
                    player.socketId = null;
                    socket.to(`game:${socket.gameId}`).emit('player:offline', { 
                        playerId: socket.playerId,
                        name: player.name 
                    });
                }
            }
        }
    });
});

// ============================================
// SERVER START
// ============================================

const PORT = process.env.PORT || 3001;
server.listen(PORT, () => {
    console.log(`🐺 Werwolf Server läuft auf Port ${PORT}`);
    console.log(`📧 Email-Service: ${resend ? 'Aktiv' : 'Deaktiviert (DEV-Modus)'}`);
});
