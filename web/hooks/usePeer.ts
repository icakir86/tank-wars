import { useEffect, useState, useRef, useCallback } from 'react';
import Peer, { DataConnection } from 'peerjs';

export type PeerData =
    | { type: 'HANDSHAKE'; seed: string; players: any[]; wind: number }
    | { type: 'FIRE'; angle: number; power: number }
    | { type: 'TURN_END'; wind: number; windRound?: number }
    | { type: 'UPDATE_PLAYER'; id: string; angle: number; power: number }
    | { type: 'RESTART'; seed: string }
    | { type: 'CHAT'; senderId: string; text: string; senderName: string }
    | { type: 'LOBBY_JOIN'; nickname: string }
    | { type: 'LOBBY_UPDATE'; players: { id: string; name: string }[] }
    | { type: 'PLAYER_LEFT'; playerId: string; reason: 'KICKED' | 'DISCONNECTED' };

export default function usePeer() {
    const [peerId, setPeerId] = useState<string>('');
    const [connections, setConnections] = useState<DataConnection[]>([]);
    const connectionsRef = useRef<DataConnection[]>([]);
    const peerRef = useRef<Peer | null>(null);

    // Sync ref with state for immediate access in callbacks
    const addConnection = (conn: DataConnection) => {
        const exists = connectionsRef.current.find(c => c.peer === conn.peer);
        if (!exists) {
            connectionsRef.current = [...connectionsRef.current, conn];
            setConnections([...connectionsRef.current]);
        }
    };

    const removeConnection = (conn: DataConnection) => {
        connectionsRef.current = connectionsRef.current.filter(c => c.peer !== conn.peer);
        setConnections([...connectionsRef.current]);
    };

    useEffect(() => {
        if (typeof window === 'undefined') return;

        let peer: Peer;

        const initPeer = () => {
            // Generate Random 4-Char ID
            const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // No I/1/O/0 to avoid confusion
            let customId = '';
            for (let i = 0; i < 4; i++) {
                customId += chars.charAt(Math.floor(Math.random() * chars.length));
            }

            console.log('Attempting ID:', customId);
            peer = new Peer(customId);
            peerRef.current = peer;

            peer.on('open', (id) => {
                console.log('My ID:', id);
                setPeerId(id);
            });

            peer.on('connection', (conn) => {
                console.log('Incoming connection from:', conn.peer);
                handleConnection(conn);
            });

            peer.on('error', (err: any) => {
                console.error('Peer error:', err);
                // If ID is taken, retry with new ID
                if (err.type === 'unavailable-id') {
                    console.log('ID taken, retrying...');
                    peer.destroy();
                    setTimeout(initPeer, 500);
                }
            });
        };

        initPeer();

        return () => {
            if (peer) peer.destroy();
        };
    }, []);

    const handleConnection = (conn: DataConnection) => {
        conn.on('open', () => {
            console.log('Connection opened:', conn.peer);
            addConnection(conn);
        });

        conn.on('close', () => {
            console.log('Connection closed:', conn.peer);
            removeConnection(conn);
        });

        conn.on('error', (err) => {
            console.error('Connection error:', err);
            removeConnection(conn);
        });
    };

    const connectTo = (remotePeerId: string) => {
        if (!peerRef.current) return;
        // Don't connect if already connected
        if (connectionsRef.current.find(c => c.peer === remotePeerId)) return;

        const conn = peerRef.current.connect(remotePeerId);
        handleConnection(conn);
    };

    const sendData = useCallback((data: PeerData) => {
        connectionsRef.current.forEach(conn => {
            if (conn.open) {
                conn.send(data);
            }
        });
    }, []);

    const broadcast = useCallback((data: PeerData, excludePeerId?: string) => {
        connectionsRef.current.forEach(conn => {
            if (conn.open && conn.peer !== excludePeerId) {
                conn.send(data);
            }
        });
    }, []);

    return {
        peerId,
        connections, // Return the array of active connections
        connectTo,
        sendData,    // Sends to ALL connected peers
        broadcast    // Same as sendData but allows exclusion (for relaying)
    };
}
