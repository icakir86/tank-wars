export const GRAVITY = 0.08; // Reduced from 0.2 for slower arcs
export const MAX_POWER = 100;
export const MAX_WIND = 0.02; // Reduced wind effect relative to new gravity

export type Point = { x: number, y: number };
export type Vector = { x: number, y: number };

export interface TankState {
    id: string;
    x: number;
    y: number;
    angle: number; // Degrees
    power: number; // 0-100
    color: string;
    health: number;
    name: string; // Nickname
    isAi?: boolean;
}

export interface Projectile {
    id: string;
    x: number;
    y: number;
    vx: number;
    vy: number;
    ownerId: string;
    active: boolean;
}

export const degreesToRadians = (deg: number) => (deg * Math.PI) / 180;
