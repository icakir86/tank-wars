'use client';

import React, { useRef, useEffect, useState, useCallback } from 'react';
import { generateTerrain } from '../utils/terrain';
import { TankState, Projectile, GRAVITY, degreesToRadians, Point } from '../utils/physics';

// Simple Particle Interface
interface Particle {
    x: number;
    y: number;
    vx: number;
    vy: number;
    life: number; // 0.0 to 1.0
    color: string;
    size: number;
}

interface GameCanvasProps {
    seed: string;
    players: TankState[];
    currentPlayerId: string;
    onShotComplete: (x: number | undefined, y: number | undefined, projectileId: string) => void;
    onTankFall?: (id: string, newY: number) => void;
    wind: number; // -0.05 to 0.05
    activeProjectile: Projectile | null; // Passed from container when fired
}

const WIDTH = 1600;
const HEIGHT = 600;

export default function GameCanvas({ seed, players, activeProjectile, onShotComplete, onTankFall, wind }: GameCanvasProps) {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const terrainCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const requestRef = useRef<number>(0);
    const projectilesRef = useRef<Projectile[]>([]);
    const explosionsRef = useRef<Point[]>([]);
    const particlesRef = useRef<Particle[]>([]);

    // Refs for Loop Access (Prevents loop restart)
    // Update immediately during render to eliminate frame lag/desync
    const playersRef = useRef(players);
    playersRef.current = players;

    const windRef = useRef(wind);
    windRef.current = wind;

    // Initialize (or Re-initialize) Terrain
    useEffect(() => {
        // Always recreate/redraw when seed changes
        const tc = document.createElement('canvas'); // Or reuse ref but clear it
        tc.width = WIDTH;
        tc.height = HEIGHT;
        const ctx = tc.getContext('2d');
        if (ctx) {
            const points = generateTerrain(WIDTH, HEIGHT, seed);

            ctx.fillStyle = '#22c55e'; // Base green
            ctx.beginPath();
            ctx.moveTo(0, HEIGHT);
            for (let x = 0; x < WIDTH; x++) {
                ctx.lineTo(x, points[x]);
            }
            ctx.lineTo(WIDTH, HEIGHT);
            ctx.fill();

            // Add some texture/gradient
            ctx.globalCompositeOperation = 'source-atop';
            const grad = ctx.createLinearGradient(0, 0, 0, HEIGHT);
            grad.addColorStop(0, '#4ade80');
            grad.addColorStop(1, '#14532d');
            ctx.fillStyle = grad;
            ctx.fill();
        }
        terrainCanvasRef.current = tc;
    }, [seed]);

    // Handle incoming new projectile
    useEffect(() => {
        if (activeProjectile) {
            // Prevent adding the same projectile twice (React Strict Mode fix)
            const exists = projectilesRef.current.some(p => p.id === activeProjectile.id);
            if (!exists) {
                projectilesRef.current.push(activeProjectile);
            }
        }
    }, [activeProjectile]);

    // Physics Loop
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const update = useCallback(() => {
        if (!canvasRef.current || !terrainCanvasRef.current) return;
        const ctx = canvasRef.current.getContext('2d');
        const tCtx = terrainCanvasRef.current.getContext('2d');
        if (!ctx || !tCtx) return;

        // Clear Screen
        ctx.clearRect(0, 0, WIDTH, HEIGHT);

        // Draw Terrain
        ctx.drawImage(terrainCanvasRef.current, 0, 0);

        // Draw Tanks (Use Ref)
        const currentPlayers = playersRef.current;
        currentPlayers.forEach(p => {
            // Simple Tank Drawing
            ctx.save();
            ctx.translate(p.x, p.y);

            // Body
            ctx.fillStyle = p.color;
            ctx.fillRect(-10, -10, 20, 10);

            // Turret
            ctx.rotate(degreesToRadians(p.angle * -1)); // Negative for canvas coords (up is negative)
            ctx.fillStyle = '#fff';
            ctx.fillRect(0, -2, 20, 4);

            ctx.restore();

            // Health Bar
            ctx.fillStyle = 'red';
            ctx.fillRect(p.x - 15, p.y - 25, 30, 4);
            ctx.fillStyle = '#0f0';
            ctx.fillRect(p.x - 15, p.y - 25, 30 * (p.health / 100), 4);
        });

        // Update Projectiles (Directly on Ref)
        const currentProjs = projectilesRef.current;
        const currentWind = windRef.current; // Use Ref

        if (currentProjs.length > 0) {
            const nextProjs: Projectile[] = [];
            let shotFinished = false;
            let hitPoint: Point | null = null;
            let finishedProjectileId = '';

            currentProjs.forEach(p => {
                if (!p.active) return;

                // Apply forces
                p.vx += currentWind;
                p.vy += GRAVITY;
                p.x += p.vx;
                p.y += p.vy;

                // Check collisions
                let hit = false;

                // 1. Terrain Hit
                if (p.x >= 0 && p.x < WIDTH && p.y >= 0 && p.y < HEIGHT) {
                    const pixel = tCtx.getImageData(Math.floor(p.x), Math.floor(p.y), 1, 1).data;
                    if (pixel[3] > 0) hit = true;
                }
                // 2. Void Hit (Bottom)
                else if (p.y > HEIGHT) {
                    hit = true;
                }
                // 3. Out of Bounds (Sides) - Kill projectile to prevent hang
                else if (p.x < -100 || p.x > WIDTH + 100) {
                    hit = true;
                }
                // 4. Space Hit (Too High)
                else if (p.y < -3000) {
                    hit = true;
                }

                if (hit) {
                    console.log('Projectile Hit:', { x: p.x, y: p.y });
                    // Only destroy terrain if within bounds
                    if (p.x >= 0 && p.x < WIDTH && p.y >= 0 && p.y < HEIGHT) {
                        tCtx.globalCompositeOperation = 'destination-out';
                        tCtx.beginPath();
                        tCtx.arc(p.x, p.y, 30, 0, Math.PI * 2);
                        tCtx.fill();
                        tCtx.globalCompositeOperation = 'source-over';

                        explosionsRef.current.push({ x: p.x, y: p.y });

                        // Spawn Particles
                        for (let i = 0; i < 20; i++) {
                            const angle = Math.random() * Math.PI * 2;
                            const speed = Math.random() * 5 + 2;
                            particlesRef.current.push({
                                x: p.x,
                                y: p.y,
                                vx: Math.cos(angle) * speed,
                                vy: Math.sin(angle) * speed,
                                life: 1.0,
                                color: ['#ff4400', '#ff8800', '#aaaaaa', '#ffffff'][Math.floor(Math.random() * 4)],
                                size: Math.random() * 4 + 2
                            });
                        }

                        // Check if tanks need to fall
                        currentPlayers.forEach(tank => {
                            const dist = Math.sqrt((tank.x - p.x) ** 2 + (tank.y - p.y) ** 2);
                            if (dist < 50) { // If tank is near explosion
                                // Find new ground
                                let newY = tank.y;
                                let falling = true;
                                // Simple iterative fall check
                                while (falling && newY < HEIGHT) {
                                    newY++;
                                    const pixel = tCtx.getImageData(Math.floor(tank.x), Math.floor(newY), 1, 1).data;
                                    if (pixel[3] > 0) { // Found ground
                                        falling = false;
                                        newY--; // Back up one pixel to sit ON top
                                    }
                                }
                                if (newY > tank.y) {
                                    if (onTankFall) onTankFall(tank.id, newY);
                                }
                            }
                        });
                    }

                    shotFinished = true;
                    // Only pass hit coords if it was a valid terrain/tank hit area
                    if (p.y < HEIGHT + 50) {
                        hitPoint = { x: p.x, y: p.y };
                    }
                    finishedProjectileId = p.id;
                } else {
                    nextProjs.push(p);

                    // Draw Projectile (Immediately)
                    ctx.save();
                    ctx.shadowBlur = 10;
                    ctx.shadowColor = '#fff';
                    ctx.fillStyle = '#ffaa00'; // Bright Orange
                    ctx.beginPath();
                    ctx.arc(p.x, p.y, 5, 0, Math.PI * 2);
                    ctx.fill();
                    ctx.restore();

                    // Add Trail
                    ctx.strokeStyle = 'rgba(255, 200, 50, 0.5)';
                    ctx.lineWidth = 2;
                    ctx.beginPath();
                    ctx.moveTo(p.x - p.vx * 2, p.y - p.vy * 2);
                    ctx.lineTo(p.x, p.y);
                    ctx.stroke();
                }
            });

            // Update ref
            projectilesRef.current = nextProjs;

            if (shotFinished) {
                setTimeout(() => onShotComplete(hitPoint?.x, hitPoint?.y, finishedProjectileId), 0);
            }
        }

        // Draw and Fade Explosions
        const currentExplosions = explosionsRef.current;
        if (currentExplosions.length > 0) {
            currentExplosions.forEach((e) => {
                ctx.beginPath();
                ctx.arc(e.x, e.y, 30, 0, Math.PI * 2);
                ctx.fillStyle = `rgba(255, 100, 0, 0.7)`;
                ctx.fill();
            });
            if (Math.random() > 0.9) {
                explosionsRef.current = currentExplosions.slice(1);
            }
        }

        // Update and Draw Particles
        const currentParticles = particlesRef.current;
        if (currentParticles.length > 0) {
            const nextParticles: Particle[] = [];
            currentParticles.forEach(p => {
                p.x += p.vx;
                p.y += p.vy;
                p.vy += 0.1; // Gravity (lighter than tanks)
                p.vx *= 0.95; // Air drag
                p.vy *= 0.95;
                p.life -= 0.02; // Fade out

                if (p.life > 0) {
                    ctx.globalAlpha = p.life;
                    ctx.fillStyle = p.color;
                    ctx.fillRect(p.x, p.y, p.size, p.size); // Tiny squares (Confetti!)
                    ctx.globalAlpha = 1.0;
                    nextParticles.push(p);
                }
            });
            particlesRef.current = nextParticles;
        }

        requestRef.current = requestAnimationFrame(update);
    }, [onShotComplete]); // Stable dependency

    useEffect(() => {
        requestRef.current = requestAnimationFrame(update);
        return () => cancelAnimationFrame(requestRef.current);
    }, [update]);

    return (
        <div className="relative border-4 border-slate-700/50 rounded-lg overflow-hidden shadow-2xl shadow-cyan-500/20">
            <canvas
                ref={canvasRef}
                width={WIDTH}
                height={HEIGHT}
                className="bg-slate-900 w-full h-auto"
            />
            {/* UI Overlay could go here or parent */}
        </div>
    );
}
