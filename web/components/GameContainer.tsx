'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import GameCanvas from './GameCanvas';
import Draggable from './Draggable';
import { TankState, Projectile, degreesToRadians, MAX_WIND } from '../utils/physics';
import { generateTerrain } from '../utils/terrain';
import usePeer, { PeerData } from '../hooks/usePeer';
import { calculateAiShot } from '../utils/AiBrain'; // Import AI Logic
import { soundManager } from '../utils/SoundManager'; // Import Sound Manager

const WIDTH = 1600;
const HEIGHT = 600;

interface ChatMessage {
    senderId: string;
    senderName: string;
    text: string;
    timestamp: number;
}

export default function GameContainer() {
    const { peerId, connections, connectTo, sendData, broadcast } = usePeer();

    // Game Flow State
    const [view, setView] = useState<'NICKNAME' | 'LOBBY' | 'GAME' | 'GAMEOVER'>('NICKNAME');
    const [gameState, setGameState] = useState<'MENU' | 'PLAYING' | 'GAMEOVER'>('MENU');

    // Lobby Data
    const [nickname, setNickname] = useState('');
    const [remoteIdInput, setRemoteIdInput] = useState('');
    const [myPlayerId, setMyPlayerId] = useState<string>('p1');
    const [isHost, setIsHost] = useState(false);
    const [lobbyPlayers, setLobbyPlayers] = useState<{ peerId: string, name: string }[]>([]);

    // Game State
    const [players, setPlayers] = useState<TankState[]>([]);
    const [turnIndex, setTurnIndex] = useState(0); // 0 to N-1
    const [turnCount, setTurnCount] = useState(0);
    const [seed, setSeed] = useState('game');
    const [wind, setWind] = useState(0);
    const [windRound, setWindRound] = useState(0);
    const [windChanged, setWindChanged] = useState(false);

    // Singleplayer State
    const [aiCount, setAiCount] = useState(1); // Default 1 enemy

    // Chat
    const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
    const [chatInput, setChatInput] = useState('');
    const [showChat, setShowChat] = useState(false);

    // Controls
    const [angle, setAngle] = useState<number | ''>(45);
    const [power, setPower] = useState<number | ''>(50);
    const [isFiring, setIsFiring] = useState(false);
    const [lastProjectile, setLastProjectile] = useState<Projectile | null>(null);
    const [turnLocked, setTurnLocked] = useState(false);
    const [windowHeight, setWindowHeight] = useState(0);
    const [windowWidth, setWindowWidth] = useState(0);
    const [notifications, setNotifications] = useState<string[]>([]);
    const [notification, setNotification] = useState<{ text: string, color: string } | null>(null);
    const [windChangeAlert, setWindChangeAlert] = useState(false);
    const [isMuted, setIsMuted] = useState(false);


    // Layout
    const chatEndRef = useRef<HTMLDivElement>(null);

    // Refs for logic consistency
    const stateRef = useRef({
        players: [] as TankState[],
        turnIndex: 0,
        turnCount: 0,
        myPlayerId: 'p1',
        nickname: '',
        wind: 0,
        windRound: 0
    });

    const firedTurns = useRef<Set<number>>(new Set());
    const turnLockRef = useRef(false);
    const processingTurnRef = useRef(false);
    const completedProjectiles = useRef<Set<string>>(new Set());

    // Sync Ref
    useEffect(() => {
        stateRef.current = { players, turnIndex, turnCount, myPlayerId, nickname, wind, windRound };
    }, [players, turnIndex, turnCount, myPlayerId, nickname, wind, windRound]);

    // Window Resize
    useEffect(() => {
        // Initialize Audio Context on user interaction/load
        soundManager.init();

        const handleResize = () => {
            setWindowHeight(window.innerHeight);
            setWindowWidth(window.innerWidth);
        };
        handleResize(); // Set initial
        window.addEventListener('resize', handleResize);
        return () => window.removeEventListener('resize', handleResize);
    }, []);

    // Notification Logic
    const triggerNotification = useCallback((text: string, color: string = 'text-white') => {
        setNotification({ text, color });
        setTimeout(() => setNotification(null), 3000);
    }, []);

    // Wind Change Alert
    useEffect(() => {
        setWindChanged(true);
        const t = setTimeout(() => setWindChanged(false), 2000);
        return () => clearTimeout(t);
    }, [wind]);

    // Chat Auto-scroll
    useEffect(() => {
        chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, [chatMessages, showChat]);

    // --- Networking ---

    // define helpers first
    const removePlayer = (targetPeerId: string, reason: 'KICKED' | 'DISCONNECTED') => {
        const current = stateRef.current;
        const name = peerNamesRef.current[targetPeerId];
        const targetPlayer = current.players.find(p => p.name === name);

        // Use Game ID if available (for game state removal), otherwise Peer ID (for lobby)
        const idToBroadcast = targetPlayer ? targetPlayer.id : targetPeerId;

        // Broadcast Event
        broadcast({ type: 'PLAYER_LEFT', playerId: idToBroadcast, reason });

        // Remove from Lobby
        setLobbyPlayers(prev => prev.filter(p => p.peerId !== targetPeerId));
        delete peerNamesRef.current[targetPeerId];

        // Remove from Game State & Adjust Turn
        if (gameState === 'PLAYING') {
            const targetIndex = current.players.findIndex(p => p.id === targetPeerId || (targetPlayer && p.id === targetPlayer.id));
            if (targetIndex !== -1) {
                // Adjust Turn Index
                let newTurnIndex = current.turnIndex;
                if (targetIndex < current.turnIndex) {
                    newTurnIndex = current.turnIndex - 1;
                    if (newTurnIndex < 0) newTurnIndex = 0;
                } else if (targetIndex === current.turnIndex) {
                    // If current turn player left, turn stays same index (next player)
                    // If it was last player, wrap to 0.
                    if (newTurnIndex >= current.players.length - 1) { // -1 because length will decrease by 1
                        newTurnIndex = 0;
                    }
                }

                // Safety Bounds Check
                // Length will become N-1. Index must be < N-1.
                if (newTurnIndex > current.players.length - 2) newTurnIndex = 0;

                setPlayers(prev => prev.filter((_, i) => i !== targetIndex));
                setTurnIndex(newTurnIndex);

                triggerNotification(`${targetPlayer?.name || name || 'Player'} ${reason === 'KICKED' ? 'was kicked' : 'disconnected'}!`, 'text-red-500');
            }
        }
    };

    const handleKick = (p: { peerId: string, name: string }) => {
        if (!confirm(`Kick ${p.name}?`)) return;
        // Find connection
        const conn = connections.find(c => c.peer === p.peerId);
        if (conn) {
            conn.send({ type: 'PLAYER_LEFT', playerId: p.peerId, reason: 'KICKED' }); // Tell them
            conn.close(); // Bye
        }
        removePlayer(p.peerId, 'KICKED');
    };

    // --- HOST LOGIC: Sync Lobby on Connect/Disconnect ---
    useEffect(() => {
        if (isHost) {
            // 1. Detect Disconnects: Players in Lobby but NOT in connections
            const activePeerIds = new Set(connections.map(c => c.peer));
            const distinctIds = new Set(activePeerIds); // safety

            lobbyPlayers.forEach(p => {
                if (p.peerId !== 'host' && !distinctIds.has(p.peerId)) {
                    console.warn(`[Host] Detected disconnected player: ${p.peerId}`);
                    removePlayer(p.peerId, 'DISCONNECTED');
                }
            });

            // Re-calc Lobby
            const newLobby = [
                { peerId: 'host', name: nickname },
                ...connections.map(c => ({
                    peerId: c.peer,
                    name: peerNamesRef.current[c.peer] || 'Joining...'
                }))
            ];

            // Fix: Check for changes before setting state to avoid loop
            setLobbyPlayers(prev => {
                // Check if any disconnected players need removing from GAME state?
                // The above loop detected them in 'lobbyPlayers'.
                // If we here just update lobbyPlayers, we lose the event "DISCONNECTED" for the game state.

                // We need to sync Game State removal too.
                // It is better to react to `connections` changing.
                // We can iterate `prev` (current lobby) vs `connections`.

                prev.forEach(oldP => {
                    if (oldP.peerId !== 'host' && !connections.find(c => c.peer === oldP.peerId)) {
                        // This player is gone.
                        // Call removePlayer (but it receives peerId).
                        // We need to call it. But we can't call it inside setState.
                    }
                });

                const isSame = prev.length === newLobby.length &&
                    prev.every((p, i) => p.peerId === newLobby[i].peerId && p.name === newLobby[i].name);
                if (isSame) return prev;
                return newLobby;
            });

            broadcast({ type: 'LOBBY_UPDATE', players: newLobby.map(p => ({ id: p.peerId, name: p.name })) });
        }
    }, [connections, isHost, nickname, broadcast]);

    // --- CLIENT LOGIC: Robust Handshake Retry ---
    useEffect(() => {
        let interval: NodeJS.Timeout;
        if (!isHost && connections.length > 0 && nickname) {
            const attemptJoin = () => {
                // Check if we are successfully listed with our actual nickname
                const amIRegistered = lobbyPlayers.some(p => p.peerId !== 'host' && p.name === nickname);
                if (!amIRegistered) {
                    // console.log("Sending LOBBY_JOIN handshake...");
                    sendData({ type: 'LOBBY_JOIN', nickname });
                }
            };

            // Initial attempt
            attemptJoin();
            // Retry every 1s
            interval = setInterval(attemptJoin, 1000);
        }
        return () => clearInterval(interval);
    }, [connections, isHost, nickname, sendData, lobbyPlayers]);

    // We need a persistent map of PeerID -> Name for the host
    const peerNamesRef = useRef<Record<string, string>>({});

    useEffect(() => {
        // Register data handlers for ALL connections
        // Since usePeer manages connections, we just need to attach listeners?
        // usePeer doesn't expose a global "onData". It exposes connections.
        // We need to attach 'data' listener to each connection in `connections`.
        // Actually, `usePeer`'s `handleConnection` set up listeners? No, not in the new version.
        // Wait, the new `usePeer` I wrote DOES NOT export `on('data')` handling.
        // I need to iterate `connections` and attach listeners here?
        // OR `usePeer` should have accepted a callback.

        // Let's patch `usePeer` or handle it here.
        // The previous `usePeer` had `connection` state and we attached `handleData`.
        // Now we have `connections`.

        connections.forEach(conn => {
            // Remove old listeners to avoid dupes? PeerJS `on` adds.
            conn.off('data');
            conn.on('data', (data) => handleData(data, conn.peer));
        });

        return () => {
            connections.forEach(c => c.off('data'));
        };
    }, [connections, players, turnIndex, lobbyPlayers]); // Dependencies are tricky here. Ideally handleData is a ref.

    // ...

    const handleData = useCallback((data: any, senderPeerId: string) => {
        const msg = data as PeerData;
        const current = stateRef.current;
        console.log("Received:", msg.type, "from", senderPeerId);

        if (msg.type === 'LOBBY_JOIN') {
            if (isHost) {
                peerNamesRef.current[senderPeerId] = msg.nickname;
                // Update Lobby
                const newLobby = [
                    { peerId: 'host', name: current.nickname }, // Host
                    ...connections.map(c => ({ peerId: c.peer, name: peerNamesRef.current[c.peer] || 'Joining...' }))
                ];
                setLobbyPlayers(newLobby);
                // Broadcast Update
                broadcast({ type: 'LOBBY_UPDATE', players: newLobby.map(p => ({ id: p.peerId, name: p.name })) });
            }
        }
        else if (msg.type === 'LOBBY_UPDATE') {
            setLobbyPlayers(msg.players.map(p => ({ peerId: p.id, name: p.name })));
        }
        else if (msg.type === 'CHAT') {
            setChatMessages(prev => [...prev, {
                senderId: msg.senderId,
                senderName: msg.senderName,
                text: msg.text,
                timestamp: Date.now()
            }]);
            if (isHost) broadcast(msg, senderPeerId); // Relay
        }
        else if (msg.type === 'HANDSHAKE') {
            // Client receiving Game Start
            setSeed(msg.seed);
            setPlayers(msg.players);
            setWind(msg.wind);
            // My ID is passed in a separate prop or I find it?
            // Hack: Pass `myId` in handshake for THIS specific client?
            // See handleStartGame below.
            if ((msg as any).yourId) {
                setMyPlayerId((msg as any).yourId);
            }
            setView('GAME');
            setGameState('PLAYING');
        }
        else if (msg.type === 'UPDATE_PLAYER') {
            setPlayers(prev => prev.map(p => p.id === msg.id ? { ...p, angle: msg.angle, power: msg.power } : p));
            if (isHost) broadcast(msg, senderPeerId); // Relay
        }
        else if (msg.type === 'FIRE') {
            if (isHost) broadcast(msg, senderPeerId); // Relay

            // Execute locally
            // Find turning player (should track senderId? strictly rely on turnIndex)
            const turnPlayer = current.players[current.turnIndex];
            if (turnPlayer) {
                const rad = degreesToRadians(msg.angle);
                const vx = Math.cos(rad) * (msg.power / 9);
                const vy = -Math.sin(rad) * (msg.power / 9);
                const deterministicId = `${turnPlayer.id}-turn-${current.turnCount}`;

                setIsFiring(true);
                soundManager.playShoot(); // Fix: Trigger sound for remote fire
                setLastProjectile({
                    id: deterministicId,
                    x: turnPlayer.x,
                    y: turnPlayer.y - 40,
                    vx: vx,
                    vy: vy,
                    ownerId: turnPlayer.id,
                    active: true
                });
            }
        }
        else if (msg.type === 'TURN_END') {
            setWind(msg.wind);
            if (msg.windRound !== undefined) setWindRound(msg.windRound);
            setTurnIndex(prev => (prev + 1) % current.players.length); // Modulo Player Count
            setTurnCount(prev => prev + 1);
            if (isHost) broadcast(msg, senderPeerId); // Relay to others
        }
        else if (msg.type === 'PLAYER_LEFT') {
            triggerNotification(`Player Left: ${msg.playerId} (${msg.reason})`, 'text-yellow-400');
            // Remove locally if not host (Host handles removal logic separately)
            if (!isHost) {
                setPlayers(prev => prev.filter(p => p.id !== msg.playerId));
                setLobbyPlayers(prev => prev.filter(p => !p.name.includes(msg.playerId))); // Name mapping is tricky here, but lobby update usually overwrites.
                // Actually host sends LOBBY_UPDATE which fixes lobby. `players` is game state.
            }
        }
    }, [connections, isHost, broadcast]); // Dependencies

    // ...

    const handleStartGame = () => {
        if (connections.length === 0) return;

        const newSeed = 'vibe-' + Math.floor(Math.random() * 10000);
        setSeed(newSeed);
        const terrain = generateTerrain(WIDTH, HEIGHT, newSeed);

        // Prepare Players
        // Host is p1
        const allLobby = [{ peerId: 'host', name: nickname }, ...connections.map(c => ({ peerId: c.peer, name: peerNamesRef.current[c.peer] || 'Unknown' }))];
        const count = allLobby.length;

        const newPlayers: TankState[] = allLobby.map((p, i) => {
            const x = (WIDTH / (count + 1)) * (i + 1);
            return {
                id: `p${i + 1}`,
                name: p.name,
                x: x,
                y: terrain[Math.floor(x)] - 10,
                angle: i % 2 === 0 ? 45 : 135, // Alternate facing
                power: 50,
                color: `hsl(${(i * 360) / count}, 100%, 50%)`, // Rainbow distribution
                health: 100
            };
        });

        setPlayers(newPlayers);
        setMyPlayerId('p1');
        setView('GAME');
        setGameState('PLAYING');

        const initialWind = (Math.random() * MAX_WIND * 2) - MAX_WIND;
        setWind(initialWind);

        // Send Handshake with unique ID for each client
        connections.forEach((conn, i) => {
            // i=0 is p2, i=1 is p3...
            const playerId = `p${i + 2}`;
            conn.send({
                type: 'HANDSHAKE',
                seed: newSeed,
                players: newPlayers,
                wind: initialWind,
                yourId: playerId // Special field
            });
        });
    };


    const handleSendChat = (e?: React.FormEvent) => {
        e?.preventDefault();
        if (!chatInput.trim()) return;

        const msg = {
            senderId: myPlayerId,
            senderName: nickname,
            text: chatInput,
        };

        // Add locally
        setChatMessages(prev => [...prev, { ...msg, timestamp: Date.now() }]);
        // Send
        sendData({ type: 'CHAT', ...msg });
        setChatInput('');
    };

    const handleFire = () => {
        if (!isMyTurn || gameState !== 'PLAYING') return;
        if (firedTurns.current.has(turnCount) || isFiring || turnLockRef.current) return;

        firedTurns.current.add(turnCount);
        turnLockRef.current = true;
        setTurnLocked(true);

        const finalAngle = angle || 0;
        const finalPower = power || 0;

        sendData({ type: 'FIRE', angle: finalAngle, power: finalPower });
        fireProjectile(finalAngle, finalPower, true);
    };

    const fireProjectile = useCallback((ang: number, pwr: number, isLocal: boolean) => {
        setIsFiring(true);
        soundManager.playShoot();
        const currentPlayer = players[turnIndex];
        if (!currentPlayer) return;

        const rad = degreesToRadians(ang);
        const vx = Math.cos(rad) * (pwr / 9);
        const vy = -Math.sin(rad) * (pwr / 9);
        const deterministicId = `${currentPlayer.id}-turn-${turnCount}`;

        setLastProjectile({
            id: deterministicId,
            x: currentPlayer.x,
            y: currentPlayer.y - 40,
            vx: vx,
            vy: vy,
            ownerId: currentPlayer.id,
            active: true
        });
    }, [players, turnIndex, turnCount]);

    useEffect(() => {
        setTurnLocked(false);
        turnLockRef.current = false;
        processingTurnRef.current = false;

        // -- AI TURN LOGIC --
        // Check if current turn is AI
        const currentPl = players[turnIndex];
        if (gameState === 'PLAYING' && currentPl?.isAi && !completedProjectiles.current.has(`${currentPl.id}-turn-${turnCount}`)) {
            // It's AI's turn
            // Wait a bit for "thinking"
            const thinkTime = 1000 + Math.random() * 2000; // 1-3s

            // Calculate shot
            const shot = calculateAiShot(currentPl, players, wind); // difficulty = 1 default

            setTimeout(() => {
                // Check if it's still AI turn (game didn't restart/end)
                if (gameState !== 'PLAYING' || players[turnIndex]?.id !== currentPl.id) return;

                // Execute Shot
                // 1. Set Angle/Power visual (optional, but nice)
                // NOTE: We don't have per-player UI for angle/power, it shows "MY" controls. 
                // We can maybe update local state just to show what AI did? 
                // Or just fire directly.

                // 2. Fire
                // Use `fireProjectile` logic but directly via state update? 
                // No, `handleFire` is complex. 
                // We should simulate `fireProjectile` call.

                // We need to calculate `vx, vy` from `shot.angle` and `shot.power`.
                const rad = degreesToRadians(shot.angle);
                const v = shot.power / 9; // Fix: Use same scale as human (pwr / 9)
                const vx = v * Math.cos(rad);
                const vy = -v * Math.sin(rad); // Up is negative Y

                const projectileId = `${currentPl.id}-turn-${turnCount}`;

                // We can use `setLastProjectile` to trigger animation in GameCanvas
                // GameCanvas watching `lastProjectile` will animate it.
                // We also need to set `isFiring` to true? 
                // GameCanvas handles loop.

                soundManager.playShoot(); // AI Firing Sound
                setIsFiring(true);
                setLastProjectile({
                    id: projectileId,
                    x: currentPl.x,
                    y: currentPl.y - 40,
                    vx: vx,
                    vy: vy,
                    ownerId: currentPl.id,
                    active: true
                });

                triggerNotification(`Enemy ${currentPl.name} Fired!`, 'text-red-400');

            }, thinkTime);
        }

    }, [turnIndex, gameState]);

    // Safety timeout for stuck shots
    useEffect(() => {
        let timeout: NodeJS.Timeout;
        if (isFiring) {
            timeout = setTimeout(() => {
                console.warn("Safety reset of isFiring state");
                setIsFiring(false);
                setLastProjectile(null);

                const current = stateRef.current; // access ref first
                const count = current.players.length || 2; // fallback to 2 to be safe

                setTurnIndex(prev => (prev + 1) % count);
                setTurnCount(prev => prev + 1);

                // Force turn end send
                const nextRound = (current.windRound + 1) % 3;
                let nextWind = current.wind;
                if (nextRound === 0) nextWind = (Math.random() * MAX_WIND * 2) - MAX_WIND;

                setWind(nextWind);
                setWindRound(nextRound);
                sendData({ type: 'TURN_END', wind: nextWind, windRound: nextRound });

            }, 8000);
        }
        return () => clearTimeout(timeout);
    }, [isFiring, sendData]);


    // --- Game Logic ---

    const applyDamage = useCallback((hx: number, hy: number, attackerId?: string) => {
        const BLAST_RADIUS = 40;
        const MAX_DAMAGE = 25;
        setPlayers(prev => {
            let notificationTriggered = false;
            const next = prev.map(p => {
                const dist = Math.sqrt((p.x - hx) ** 2 + (p.y - hy) ** 2);
                if (dist < BLAST_RADIUS) {
                    const dmg = Math.floor(MAX_DAMAGE * (1 - dist / BLAST_RADIUS));

                    if (dmg > 0 && attackerId && !notificationTriggered) {
                        const attacker = prev.find(a => a.id === attackerId);
                        if (attacker) {
                            notificationTriggered = true;
                            const msgs = [
                                `${attacker.name} blasted ${p.name} for ${dmg} DMG!`,
                                `Ouch! ${p.name} eats ${dmg} damage!`,
                                `Direct Hit! ${attacker.name} deals -${dmg} to ${p.name}!`,
                                `${p.name} is leaking oil! (-${dmg} HP)`
                            ];
                            const msg = msgs[Math.floor(Math.random() * msgs.length)];
                            setTimeout(() => triggerNotification(msg, 'text-red-400'), 0);
                        }
                    }

                    return { ...p, health: Math.max(0, p.health - dmg) };
                }
                return p;
            });
            const alivePlayers = next.filter(p => p.health > 0);
            if (alivePlayers.length <= 1) {
                setGameState('GAMEOVER');
                setView('GAMEOVER');
            }
            return next;
        });
    }, []);

    const handleShotComplete = useCallback((hitX: number | undefined, hitY: number | undefined, projectileId: string) => {
        setIsFiring(false);
        setLastProjectile(null);

        if (completedProjectiles.current.has(projectileId)) return;
        completedProjectiles.current.add(projectileId);

        const current = stateRef.current;
        const currentTurnPlayer = current.players[current.turnIndex];

        const attackerId = projectileId.split('-')[0];

        // Strict Turn Check
        if (!projectileId.includes(`-turn-${current.turnCount}`)) {
            console.warn("Stale ID ignored for turn switch");
            if (hitX !== undefined && hitY !== undefined) {
                applyDamage(hitX, hitY, attackerId);
            }
            return;
        }

        try {
            const attackerId = projectileId.split('-')[0];
            if (hitX !== undefined && hitY !== undefined) applyDamage(hitX, hitY, attackerId);

            // Turn Advancement Logic
            // Advance if it's MY turn OR if it's an AI turn (since I control the game state for AI)
            if (currentTurnPlayer && (currentTurnPlayer.id === current.myPlayerId || currentTurnPlayer.isAi)) {
                if (processingTurnRef.current) return;
                processingTurnRef.current = true;

                const cycleLength = Math.max(2, current.players.length * 2);
                const nextRound = (current.windRound + 1) % cycleLength;
                let nextWind = current.wind;

                if (nextRound === 0) {
                    nextWind = (Math.random() * MAX_WIND * 2) - MAX_WIND;
                    setWindChangeAlert(true);
                    soundManager.playAlert(); // Audio Alert
                    setTimeout(() => setWindChangeAlert(false), 3000);
                }

                setWind(nextWind);
                setWindRound(nextRound);
                setTurnIndex(prev => {
                    const next = (prev + 1) % current.players.length;
                    // soundManager.playTurn(); <-- Removed "Piano" sound
                    return next;
                });
                setTurnCount(prev => prev + 1);
                sendData({ type: 'TURN_END', wind: nextWind, windRound: nextRound });
            }
        } catch (e) {
            console.error(e);
            setTurnIndex(prev => (prev + 1) % current.players.length);
            setTurnCount(prev => prev + 1);
        }
    }, [sendData, applyDamage]);

    const isMyTurn = players[turnIndex]?.id === myPlayerId;


    const handleEnterLobby = () => {
        if (!nickname.trim()) return;
        setView('LOBBY');
    };

    const handleCreateRoom = () => {
        setIsHost(true);
        setLobbyPlayers([{ peerId: 'host', name: nickname }]);
    };

    const startSinglePlayer = () => {
        if (!nickname.trim()) return;

        // 1. Generate Seed First
        const spSeed = `sp-${Date.now()}`;
        setSeed(spSeed);

        // 2. Generate Map Heights for Placement
        const mapWidth = 1600;
        const mapHeight = 600;

        // Generate heights using the SAME function GameCanvas uses
        const terrainHeights = generateTerrain(mapWidth, mapHeight, spSeed);

        // 3. Setup Players
        const humanId = 'p1';
        const newPlayers: TankState[] = [];
        const totalPlayers = aiCount + 1;
        const colors = ['#4ade80', '#ef4444', '#3b82f6', '#eab308', '#a855f7', '#ec4899'];

        const getSafeHeight = (x: number) => {
            const ix = Math.floor(x);
            // Ensure we are in bounds
            if (ix < 0 || ix >= mapWidth) return 300;
            // Return Y. Subtract a bit so tank sits ON TOP, not buried.
            // Tank is ~10px high? 
            return terrainHeights[ix] - 10;
        };

        // Add Human
        const humanX = mapWidth * (1 / (totalPlayers + 1));
        newPlayers.push({
            id: humanId,
            name: nickname,
            color: colors[0],
            x: humanX,
            y: getSafeHeight(humanX),
            angle: 45,
            power: 50,
            health: 100,
            isAi: false
        });

        // Add AI Bots
        for (let i = 0; i < aiCount; i++) {
            const botX = mapWidth * ((i + 2) / (totalPlayers + 1));
            newPlayers.push({
                id: `bot_${i + 1}`,
                name: `CPU-${i + 1}`,
                color: colors[i + 1],
                x: botX,
                y: getSafeHeight(botX),
                angle: 135, // Face left
                power: 60,
                health: 100,
                isAi: true
            });
        }

        // 4. Init Game State
        setPlayers(newPlayers);
        setMyPlayerId(humanId); // I am p1
        setIsHost(true); // Treat as host for logic ownership
        setTurnIndex(0);
        setTurnCount(1);
        setGameState('PLAYING');
        setView('GAME');
    };

    const handleJoinRoom = () => {
        if (!remoteIdInput.trim()) return;
        connectTo(remoteIdInput);
    };

    // --- UI Renders ---

    if (view === 'NICKNAME') {
        return (
            <div className="flex flex-col items-center justify-center min-h-screen bg-slate-950 text-white font-mono gap-8 p-4 relative overflow-hidden">
                {/* Background Ambient Effect */}
                <div className="absolute top-[-20%] left-[-10%] w-[50%] h-[50%] bg-cyan-500/10 blur-[100px] rounded-full pointer-events-none" />
                <div className="absolute bottom-[-20%] right-[-10%] w-[50%] h-[50%] bg-pink-500/10 blur-[100px] rounded-full pointer-events-none" />

                <div className="z-10 w-full max-w-5xl grid md:grid-cols-2 gap-8 items-center bg-slate-900/50 backdrop-blur-sm border border-slate-800 p-6 md:p-12 rounded-3xl shadow-2xl">

                    {/* Left Panel: Info & Briefing */}
                    <div className="flex flex-col gap-6">
                        <div>
                            <h1 className="text-5xl md:text-7xl font-black text-transparent bg-clip-text bg-gradient-to-r from-cyan-400 to-pink-600 drop-shadow-[0_0_15px_rgba(34,211,238,0.5)]">
                                TRAJECTORY
                            </h1>
                            <p className="text-xl md:text-2xl text-slate-400 font-bold tracking-wide mt-2">
                                ARTILLERY DUEL SIMULATOR
                            </p>
                        </div>

                        <div className="space-y-4 text-sm md:text-base text-slate-300">
                            <div className="flex gap-3 items-start">
                                <span className="bg-cyan-500/20 text-cyan-400 px-2 py-0.5 rounded text-xs font-bold mt-1">OBJECTIVE</span>
                                <p>Calculate trajectory. Account for wind resistance. Eliminate the hostile tank before they eliminate you.</p>
                            </div>
                            <div className="flex gap-3 items-start">
                                <span className="bg-pink-500/20 text-pink-400 px-2 py-0.5 rounded text-xs font-bold mt-1">CONTROLS</span>
                                <p>Adjust <span className="text-cyan-200">Angle</span> (0-180°) and <span className="text-pink-200">Power</span> (0-100%) using touch sliders or precise manual entry.</p>
                            </div>
                            <div className="flex gap-3 items-start">
                                <span className="bg-yellow-500/20 text-yellow-400 px-2 py-0.5 rounded text-xs font-bold mt-1">WARNING</span>
                                <p>Wind conditions shift unpredictably. Adapt your firing solution every turn.</p>
                            </div>
                        </div>
                    </div>

                    {/* Right Panel: Login */}
                    <div className="flex flex-col gap-6 bg-slate-950/80 p-8 rounded-2xl border border-slate-700 shadow-inner">
                        <div className="text-center">
                            <div className="inline-block px-3 py-1 rounded-full bg-slate-800 border border-slate-600 text-[10px] text-slate-400 font-bold tracking-widest mb-3">
                                SYSTEM ACCESS
                            </div>
                            <h2 className="text-2xl font-bold text-white mb-1">Identify Yourself, Commander</h2>
                        </div>

                        <div className="flex flex-col gap-4">
                            <div className="relative">
                                <div className="absolute inset-y-0 left-3 flex items-center pointer-events-none text-slate-500">
                                    ➤
                                </div>
                                <input
                                    className="w-full bg-slate-900 border border-slate-600 pl-8 pr-4 py-4 rounded-xl text-xl text-center focus:border-cyan-500 focus:bg-slate-800 outline-none transition-all placeholder:text-slate-700"
                                    placeholder="CALLSIGN (Nickname)"
                                    value={nickname}
                                    onChange={e => setNickname(e.target.value.substring(0, 12))}
                                    onKeyDown={e => e.key === 'Enter' && handleEnterLobby()}
                                    autoFocus
                                />
                            </div>

                            <button
                                onClick={handleEnterLobby}
                                disabled={!nickname.trim()}
                                className="w-full bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 text-white py-4 rounded-xl font-black text-xl shadow-[0_0_20px_rgba(8,145,178,0.4)] hover:shadow-[0_0_30px_rgba(8,145,178,0.6)] transform active:scale-[0.98] transition-all disabled:opacity-50 disabled:grayscale disabled:cursor-not-allowed group"
                            >
                                INITIALIZE LINK <span className="inline-block group-hover:translate-x-1 transition-transform">➜</span>
                            </button>
                        </div>

                        <div className="text-center text-[10px] text-slate-600 font-mono">
                            SECURE CONNECTION // PROTOCOL v1.0
                        </div>
                    </div>

                </div>

                {/* Feature Cards - Outside the flex row to act as footer section */}
                <div className="flex flex-wrap justify-center gap-4 w-full max-w-5xl mt-8 px-4 animate-[fadeIn_0.5s_ease-out_forwards]">
                    {/* Multiplayer Card */}
                    <div className="flex-1 min-w-[300px] bg-slate-900/80 p-6 rounded-2xl border border-slate-700 hover:border-cyan-500/50 transition-colors group cursor-default backdrop-blur-sm shadow-lg">
                        <div className="flex items-center gap-3 mb-3">
                            <span className="bg-cyan-500/20 text-cyan-400 p-2 rounded-lg text-xl">🌐</span>
                            <h3 className="text-white font-bold text-lg group-hover:text-cyan-400 transition-colors">Multiplayer</h3>
                        </div>
                        <p className="text-slate-400 text-sm leading-relaxed">
                            Deploy squads of up to 6 players. Create a private frequency or join an existing operation using a secure Room ID.
                        </p>
                    </div>

                    {/* Singleplayer Card */}
                    <div className="flex-1 min-w-[300px] bg-slate-900/80 p-6 rounded-2xl border border-slate-700 hover:border-pink-500/50 transition-colors group cursor-default backdrop-blur-sm shadow-lg">
                        <div className="flex items-center gap-3 mb-3">
                            <span className="bg-pink-500/20 text-pink-400 p-2 rounded-lg text-xl">🤖</span>
                            <h3 className="text-white font-bold text-lg group-hover:text-pink-400 transition-colors">Singleplayer</h3>
                        </div>
                        <p className="text-slate-400 text-sm leading-relaxed">
                            Train against advanced AI opponents. Configurable difficulty and up to 5 enemy bots. Perfect your trajectory calculations.
                        </p>
                    </div>
                </div>

                {/* Developer Footer */}
                <div className="mt-12 mb-4 text-center w-full opacity-60 text-[10px] text-slate-500 font-mono tracking-widest hover:opacity-100 transition-opacity">
                    DEVELOPED BY <span className="text-cyan-400 font-bold">INAN</span> WITH VIBE CODING
                </div>

            </div>
        );
    }

    if (view === 'LOBBY') {
        const playerCount = lobbyPlayers.length;
        const canStart = isHost && playerCount > 1;
        // Check if we are in a lobby (Host or Connected Client)
        const isInLobby = isHost || connections.length > 0;

        return (
            <div className="flex flex-col items-center justify-center min-h-screen bg-slate-950 text-white font-mono gap-6 p-4">
                <h2 className="text-3xl md:text-5xl font-bold text-transparent bg-clip-text bg-gradient-to-r from-cyan-400 to-pink-600">
                    LOBBY
                </h2>

                <div className="bg-slate-900/80 p-6 md:p-8 rounded-2xl border border-slate-700 w-full max-w-lg flex flex-col gap-4 shadow-xl backdrop-blur-sm">

                    {!isInLobby ? (
                        // SELECTION MENU: HOST or JOIN
                        <div className="flex flex-col gap-6">
                            <div className="text-center text-slate-400">
                                <p>Logged in as <span className="text-white font-bold">{nickname}</span></p>
                            </div>

                            <button
                                onClick={handleCreateRoom}
                                className="w-full bg-purple-600 hover:bg-purple-500 py-4 rounded-xl font-bold text-xl shadow-lg transition-all flex items-center justify-center gap-2"
                            >
                                <span>📡</span> CREATE ROOM
                            </button>

                            <div className="relative flex py-2 items-center">
                                <div className="flex-grow border-t border-slate-700"></div>
                                <span className="flex-shrink mx-4 text-slate-500 text-xs">OR JOIN SQUAD</span>
                                <div className="flex-grow border-t border-slate-700"></div>
                            </div>

                            <div className="flex gap-2">
                                <input
                                    className="flex-1 bg-slate-950 border border-slate-600 px-4 py-3 rounded-xl text-center font-mono uppercase focus:border-cyan-500 outline-none"
                                    placeholder="PASTE ROOM ID"
                                    value={remoteIdInput}
                                    onChange={e => setRemoteIdInput(e.target.value)}
                                />
                                <button
                                    onClick={handleJoinRoom}
                                    disabled={!remoteIdInput.trim()}
                                    className="bg-cyan-600 hover:bg-cyan-500 px-6 rounded-xl font-bold shadow-lg disabled:opacity-50 disabled:grayscale transition-all"
                                >
                                    JOIN
                                </button>
                            </div>

                            {/* SINGLEPLAYER OPTION */}
                            <div className="relative flex py-2 items-center">
                                <div className="flex-grow border-t border-slate-700"></div>
                                <span className="flex-shrink mx-4 text-slate-500 text-xs">OR PRACTICE SOLO</span>
                                <div className="flex-grow border-t border-slate-700"></div>
                            </div>

                            <div className="bg-slate-950/50 p-4 rounded-xl border border-slate-800 flex flex-col gap-3">
                                <div className="flex justify-between items-center text-slate-300 text-sm font-bold">
                                    <span>ENEMIES: {aiCount}</span>
                                    <input
                                        type="range" min="1" max="5"
                                        value={aiCount}
                                        onChange={(e) => setAiCount(parseInt(e.target.value))}
                                        className="accent-purple-500"
                                    />
                                </div>
                                <button
                                    onClick={startSinglePlayer}
                                    className="w-full bg-slate-800 hover:bg-slate-700 py-3 rounded-xl font-bold text-slate-200 border border-slate-600 hover:border-slate-400 transition-all flex items-center justify-center gap-2"
                                >
                                    <span>🤖</span> START SINGLEPLAYER
                                </button>
                            </div>

                        </div>
                    ) : (
                        // ACTIVE LOBBY (Host or Client)
                        <>
                            {/* Room Info */}
                            <div className="flex flex-col gap-2 items-center mb-4">
                                <span className="text-slate-400 text-sm tracking-widest font-bold">ROOM ID</span>
                                {isHost ? (
                                    <div className="bg-slate-950 border border-cyan-500/30 px-6 py-3 rounded-xl text-3xl font-black text-cyan-400 tracking-wider shadow-[0_0_15px_rgba(34,211,238,0.2)] select-all cursor-pointer hover:bg-slate-900 transition-colors">
                                        {peerId || 'INITIALIZING...'}
                                    </div>
                                ) : (
                                    <div className="text-xl text-slate-300 font-mono">
                                        CONNECTED TO HOST
                                    </div>
                                )}
                                <span className="text-slate-500 text-xs">{isHost ? "Share this code with your squad" : "Waiting for deployment..."}</span>
                            </div>

                            {/* Player List */}
                            <div className="flex flex-col gap-2 w-full">
                                <div className="flex justify-between items-center px-2">
                                    <span className="text-slate-400 text-xs font-bold">CONNECTED UNITS</span>
                                    <span className="text-cyan-500 text-xs font-bold">{playerCount} / 6</span>
                                </div>
                                <div className="bg-slate-950/50 rounded-xl p-2 min-h-[150px] flex flex-col gap-1 border border-slate-800">
                                    {lobbyPlayers.map((p, i) => (
                                        <div key={i} className="flex items-center gap-3 bg-slate-800/40 p-2 rounded-lg border border-white/5 animate-fade-in">
                                            <div className={`w-2 h-2 rounded-full shadow-[0_0_5px] ${p.peerId === 'host' ? 'bg-yellow-500 shadow-yellow-500' : 'bg-green-500 shadow-green-500'}`} />
                                            <span className="font-bold text-slate-200">{p.name}</span>
                                            {p.peerId === 'host' && <span className="text-[10px] bg-yellow-500/20 text-yellow-500 px-1.5 rounded ml-auto">HOST</span>}
                                            {p.name === nickname && <span className="text-[10px] bg-cyan-500/20 text-cyan-400 px-1.5 rounded ml-auto">YOU</span>}
                                        </div>
                                    ))}
                                    {lobbyPlayers.length === 0 && (
                                        <div className="flex-1 flex items-center justify-center text-slate-600 text-sm italic">
                                            Establishing Uplink...
                                        </div>
                                    )}
                                </div>
                            </div>

                            {/* Controls */}
                            {isHost ? (
                                <button
                                    onClick={handleStartGame}
                                    disabled={!canStart}
                                    className="bg-gradient-to-r from-green-600 to-emerald-600 hover:from-green-500 hover:to-emerald-500 text-white py-4 rounded-xl font-black text-xl shadow-[0_0_20px_rgba(34,197,94,0.3)] transform active:scale-[0.98] transition-all disabled:opacity-50 disabled:grayscale disabled:cursor-not-allowed mt-2"
                                >
                                    {canStart ? 'DEPLOY SQUAD' : 'WAITING FOR UNITS...'}
                                </button>
                            ) : (
                                <div className="text-center p-4 bg-slate-800/30 rounded-xl border border-white/5 animate-pulse">
                                    <span className="text-slate-300 font-bold">WAITING FOR HOST TO DEPLOY...</span>
                                </div>
                            )}
                        </>
                    )}
                </div>

                <button
                    onClick={() => {
                        if (isInLobby) {
                            // Disconnect logic if needed, currently just UI back
                            setIsHost(false);
                            setLobbyPlayers([]);
                        }
                        setView('NICKNAME');
                    }}
                    className="text-slate-500 hover:text-slate-300 text-sm underline decoration-slate-700 underline-offset-4"
                >
                    ABORT MISSION
                </button>
            </div>
        );
    }

    // VIEW: GAME or GAMEOVER (overlay)

    return (
        <div className="relative w-full h-screen bg-slate-950 overflow-hidden font-mono select-none">

            {/* Game Over Overlay */}
            {view === 'GAMEOVER' && (
                <div className="absolute inset-0 z-50 bg-slate-950/90 backdrop-blur flex flex-col items-center justify-center">
                    <h1 className="text-7xl font-bold mb-4 text-pink-500 drop-shadow-[0_0_30px_rgba(255,0,100,0.6)]">MISSION OVER</h1>
                    <p className="text-3xl mb-8 text-white">Winner: <span style={{ color: players.find(p => p.health > 0)?.color }}>{players.find(p => p.health > 0)?.name}</span></p>
                    <button onClick={() => window.location.reload()} className="px-12 py-4 bg-white text-slate-950 hover:bg-cyan-400 hover:text-white rounded-full text-2xl font-bold transition-all">
                        PLAY AGAIN
                    </button>
                </div>
            )}

            {/* MUTE TOGGLE (Fixed Top Right) */}
            <button
                onClick={() => {
                    const newMuted = !soundManager.isMuted();
                    soundManager.setMuted(newMuted);
                    setIsMuted(newMuted);
                }}
                className={`absolute top-4 right-4 z-50 p-2 rounded-full border backdrop-blur-md transition-all ${isMuted ? 'bg-red-500/20 border-red-500/50 text-red-400' : 'bg-slate-800/50 border-white/10 text-slate-400 hover:text-white'}`}
                title="Toggle Audio"
            >
                {isMuted ? "🔇" : "🔊"}
            </button>

            {/* NOTIFICATION OVERLAY */}
            {notification && (
                <div className="absolute top-20 right-4 z-40 animate-bounce pointer-events-none flex flex-col items-end">
                    <div className={`px-6 py-3 rounded-full bg-slate-900/90 border border-slate-700 shadow-2xl backdrop-blur-sm text-xl font-black ${notification.color}`}>
                        {notification.text}
                    </div>
                </div>
            )}

            {/* LAYER 0: GAME CANVAS (Immersive Background) */}
            <div className="absolute inset-0 z-0 flex items-center justify-center bg-black">
                {/* Use max constraints to preserve some aspect ratio sanity, or just full fill */}
                <div className="w-full h-full relative">
                    <GameCanvas
                        seed={seed}
                        players={players}
                        currentPlayerId={players[turnIndex]?.id}
                        activeProjectile={lastProjectile}
                        onShotComplete={handleShotComplete}
                        onTankFall={(id, newY) => setPlayers(prev => prev.map(p => p.id === id ? { ...p, y: newY } : p))}
                        wind={wind}
                    />
                </div>
            </div>

            {/* LAYER 1: HUD (Draggable) */}
            <Draggable defaultPosition={{ x: 10, y: 10 }} className="flex items-start gap-1">
                <div className="drag-handle cursor-grab active:cursor-grabbing bg-slate-800/80 p-1.5 rounded-l-lg border-y border-l border-slate-700 text-slate-500 hover:text-cyan-400 flex flex-col justify-center items-center shadow-lg h-full">
                    <span className="text-xl leading-[0.5] mb-1">.</span>
                    <span className="text-xl leading-[0.5] mb-1">.</span>
                    <span className="text-xl leading-[0.5]">.</span>
                </div>
                <div className="flex bg-slate-900/60 backdrop-blur-md rounded-r-xl p-2 border border-white/10 shadow-lg min-w-[200px] gap-4">
                    {/* Player Stats */}
                    <div className="flex flex-col gap-2 flex-1">
                        {players.map((p, i) => (
                            <div key={p.id} className={`flex flex-col gap-1 p-1 rounded transition-colors duration-300 ${i === turnIndex ? 'bg-white/10 border-l-2 border-cyan-400' : ''}`}>
                                <div className="flex justify-between text-xs font-bold text-shadow-sm items-center">
                                    <span style={{ color: p.color }} className="flex items-center gap-1">
                                        {i === turnIndex && <span className="text-cyan-400 animate-pulse text-[10px]">▶</span>}
                                        {p.name} {p.id === myPlayerId ? '(YOU)' : ''}
                                    </span>
                                    <div className="flex items-center gap-2">
                                        <span className={p.health <= 30 ? 'text-red-500 animate-pulse' : 'text-slate-300'}>{p.health}%</span>
                                        {isHost && p.id !== myPlayerId && (
                                            <button
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    // Map game player ID to peerID? 
                                                    // Game IDs are p1, p2... 
                                                    // We need to store PeerID in TankState or look it up.
                                                    // For now, let's look up via lobbyPlayers using name match
                                                    const lobbyP = lobbyPlayers.find(lp => lp.name === p.name);
                                                    if (lobbyP) handleKick(lobbyP);
                                                }}
                                                className="text-[10px] bg-red-500/20 text-red-400 px-1 rounded hover:bg-red-500 hover:text-white"
                                                title="Kick Player"
                                            >
                                                ✕
                                            </button>
                                        )}
                                    </div>
                                </div>
                                <div className="h-1.5 bg-slate-800/80 rounded-full overflow-hidden">
                                    <div className="h-full transition-all duration-500 shadow-[0_0_10px_currentColor]" style={{ width: `${p.health}%`, backgroundColor: p.color }} />
                                </div>
                            </div>
                        ))}
                    </div>
                    {/* Wind */}
                    {/* Wind */}
                    <div className={`p-2 rounded-lg border flex flex-col items-center gap-1 transition-colors duration-300 backdrop-blur-md ${windChangeAlert ? 'border-yellow-400/50 bg-yellow-900/40 text-yellow-200 animate-pulse' : 'border-white/10 bg-slate-800/50'}`}>
                        <span className="text-[9px] font-bold opacity-70">WIND</span>
                        {windChangeAlert ? (
                            <span className="text-[10px] font-bold text-yellow-400">⚠️ SHIFTING</span>
                        ) : (
                            <div className="flex items-center gap-1">
                                {wind !== 0 && (
                                    <span className={`text-sm transform filter drop-shadow ${wind > 0 ? 'text-green-400 rotate-0' : 'text-red-400 rotate-180'}`}>➜</span>
                                )}
                                <span className="font-bold text-white text-sm">{Math.abs(wind * 1000).toFixed(0)}</span>
                            </div>
                        )}
                    </div>
                </div>
            </Draggable>

            {/* LAYER 2: CHAT (Draggable) */}
            <Draggable defaultPosition={{ x: 10, y: 150 }} className="flex items-start gap-1">
                <div className="drag-handle cursor-grab active:cursor-grabbing bg-slate-800/80 p-1.5 rounded-l-lg border-y border-l border-slate-700 text-slate-500 hover:text-cyan-400 flex flex-col justify-center items-center shadow-lg h-full">
                    <span className="text-xl leading-[0.5] mb-1">.</span>
                    <span className="text-xl leading-[0.5] mb-1">.</span>
                    <span className="text-xl leading-[0.5]">.</span>
                </div>
                <div className={`bg-slate-900/80 backdrop-blur border border-slate-700 rounded-r-xl flex flex-col overflow-hidden transition-all duration-300 shadow-2xl ${showChat ? 'w-[300px] h-[200px]' : 'w-[140px] h-[40px]'}`}>
                    <div
                        className="bg-slate-800/80 px-3 py-2 text-xs font-bold text-slate-300 cursor-pointer flex justify-between hover:bg-slate-700/80"
                        onClick={() => setShowChat(!showChat)}
                    >
                        <span>COMMS {showChat ? '▼' : '▲'}</span>
                        {!showChat && chatMessages.length > 0 && <span className="text-cyan-400 animate-pulse">●</span>}
                    </div>

                    {showChat && (
                        <>
                            <div className="flex-1 overflow-y-auto p-2 scrollbar-thin scrollbar-thumb-slate-600 scrollbar-track-transparent flex flex-col gap-1 bg-black/20"
                                onMouseDown={e => e.stopPropagation()} // Allow selecting text without dragging
                                onTouchStart={e => e.stopPropagation()} // Allow scrolling
                            >
                                {chatMessages.length === 0 && <div className="text-slate-500 text-[10px] text-center italic mt-2">Silence...</div>}
                                {chatMessages.map((m, i) => (
                                    <div key={i} className="text-xs break-words">
                                        <span style={{ color: players.find(p => p.id === m.senderId)?.color || '#fff' }} className="font-bold mr-1">
                                            {m.senderName}:
                                        </span>
                                        <span className="text-slate-200">{m.text}</span>
                                    </div>
                                ))}
                                <div ref={chatEndRef} />
                            </div>
                            <form onSubmit={handleSendChat} className="p-1 bg-slate-950/50 border-t border-slate-800 flex gap-1">
                                <input
                                    className="flex-1 bg-transparent text-white text-xs outline-none placeholder:text-slate-600 px-1"
                                    placeholder="Msg..."
                                    value={chatInput}
                                    onChange={e => setChatInput(e.target.value)}
                                    onMouseDown={e => e.stopPropagation()} // Allow focus
                                    onTouchStart={e => e.stopPropagation()}
                                />
                                <button type="submit" className="text-[10px] bg-cyan-900/50 hover:bg-cyan-600 text-cyan-200 hover:text-white px-2 rounded border border-cyan-800/50 transition-colors">SEND</button>
                            </form>
                        </>
                    )}
                </div>
            </Draggable>

            {/* LAYER 3: CONTROLS (Draggable) */}
            <Draggable
                defaultPosition={{
                    x: windowWidth > 0 ? (windowWidth > 768 ? (windowWidth / 2) - 230 : (windowWidth / 2) - 140) : 10,
                    y: windowHeight - 140
                }}
                className="flex items-end gap-1 z-50"
            >
                <div className="drag-handle cursor-grab active:cursor-grabbing bg-slate-800/80 p-1.5 rounded-l-lg border-y border-l border-slate-700 text-slate-500 hover:text-cyan-400 flex flex-col justify-center items-center shadow-lg h-[80px] self-end">
                    <span className="text-xl leading-[0.5] mb-1">.</span>
                    <span className="text-xl leading-[0.5] mb-1">.</span>
                    <span className="text-xl leading-[0.5]">.</span>
                </div>

                <div className="flex gap-2 w-full md:w-auto items-end">

                    {/* Controls Panel */}
                    <div className={`pointer-events-auto flex-none w-[180px] md:w-[315px] bg-slate-900/40 hover:bg-slate-900/80 backdrop-blur-md border rounded-xl p-1.5 md:p-2 flex flex-col gap-0.5 md:gap-1 shadow-2xl transition-all duration-300 ${isMyTurn ? 'border-cyan-500/50 shadow-cyan-500/20' : 'border-slate-800/50 opacity-80 grayscale'}`}
                        onMouseDown={e => e.stopPropagation()} // Allow slider interaction
                        onTouchStart={e => e.stopPropagation()}
                    >
                        {/* Angle */}
                        <div className="flex items-center gap-2">
                            <span className="w-6 text-[9px] font-bold text-cyan-200 tracking-wider">ANG</span>
                            <input
                                type="range" min="0" max="180" value={angle || 0}
                                disabled={!isMyTurn || isFiring || turnLocked}
                                onChange={(e) => {
                                    const val = Number(e.target.value);
                                    setAngle(val);
                                    if (isMyTurn) {
                                        setPlayers(prev => prev.map(p => p.id === myPlayerId ? { ...p, angle: val } : p));
                                        sendData({ type: 'UPDATE_PLAYER', id: myPlayerId, angle: val, power: (power || 0) });
                                    }
                                }}
                                className="flex-1 h-1.5 md:h-2 bg-slate-800/50 rounded-full appearance-none cursor-pointer accent-cyan-400 touch-none"
                            />
                            <input
                                type="number" min="0" max="180" value={angle}
                                onChange={(e) => {
                                    const raw = e.target.value;
                                    if (raw === '') { setAngle(''); return; }
                                    let val = Number(raw);
                                    if (val < 0) val = 0; if (val > 180) val = 180;
                                    setAngle(val);
                                    if (isMyTurn) {
                                        setPlayers(prev => prev.map(p => p.id === myPlayerId ? { ...p, angle: val } : p));
                                        sendData({ type: 'UPDATE_PLAYER', id: myPlayerId, angle: val, power: (power || 0) });
                                    }
                                }}
                                className="w-8 bg-black/40 text-cyan-300 text-center text-xs font-bold rounded border border-slate-700 outline-none p-0 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                            />
                        </div>

                        {/* Power */}
                        <div className="flex items-center gap-2">
                            <span className="w-6 text-[9px] font-bold text-pink-200 tracking-wider">PWR</span>
                            <input
                                type="range" min="0" max="100" value={power || 0}
                                disabled={!isMyTurn || isFiring || turnLocked}
                                onChange={(e) => {
                                    const val = Number(e.target.value);
                                    setPower(val);
                                    if (isMyTurn) {
                                        setPlayers(prev => prev.map(p => p.id === myPlayerId ? { ...p, power: val } : p));
                                        sendData({ type: 'UPDATE_PLAYER', id: myPlayerId, angle: (angle || 0), power: val });
                                    }
                                }}
                                className="flex-1 h-1.5 md:h-2 bg-slate-800/50 rounded-full appearance-none cursor-pointer accent-pink-500 touch-none"
                            />
                            <input
                                type="number" min="0" max="100" value={power}
                                onChange={(e) => {
                                    const raw = e.target.value;
                                    if (raw === '') { setPower(''); return; }
                                    let val = Number(raw);
                                    if (val < 0) val = 0; if (val > 100) val = 100;
                                    setPower(val);
                                    if (isMyTurn) {
                                        setPlayers(prev => prev.map(p => p.id === myPlayerId ? { ...p, power: val } : p));
                                        sendData({ type: 'UPDATE_PLAYER', id: myPlayerId, angle: (angle || 0), power: val });
                                    }
                                }}
                                className="w-8 bg-black/40 text-pink-300 text-center text-xs font-bold rounded border border-slate-700 outline-none p-0 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                            />
                        </div>
                    </div>

                    {/* Fire Button */}
                    <button
                        onClick={handleFire}
                        disabled={!isMyTurn || isFiring || turnLocked}
                        className="pointer-events-auto h-12 w-16 md:h-[88px] md:w-24 bg-gradient-to-b from-cyan-500 to-blue-700 hover:from-cyan-400 hover:to-blue-600 text-white font-black text-sm md:text-xl rounded-xl md:rounded-2xl shadow-[0_0_20px_rgba(0,255,255,0.3)] transform active:scale-95 transition-all disabled:opacity-50 disabled:cursor-not-allowed border-b-2 md:border-b-4 border-blue-900/50 flex flex-col items-center justify-center leading-none"
                    >
                        <span>FIRE</span>
                    </button>
                </div>
            </Draggable>

            {/* MOBILE PORTRAIT WARNING */}
            <div className="fixed inset-0 z-[100] bg-slate-950 flex flex-col items-center justify-center p-8 text-center md:hidden landscape:hidden">
                <div className="text-6xl mb-4 animate-spin-slow">🔄</div>
                <h2 className="text-2xl font-bold text-cyan-400 mb-2">ROTATE DEVICE</h2>
                <p className="text-slate-400">Tank Wars requires a wide battlefield. Please switch to landscape mode for the best experience.</p>
            </div>

        </div>
    );
}
