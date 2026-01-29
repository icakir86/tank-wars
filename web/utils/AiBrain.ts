
// AiBrain.ts - Logic for Singleplayer Opponents
import { GRAVITY } from './physics';

interface Point { x: number; y: number }

interface AiTankState {
    id: string;
    x: number;
    y: number;
    health: number;
    isAi?: boolean;
}

/**
 * Calculates a firing solution for an AI tank.
 */
export function calculateAiShot(
    me: AiTankState,
    enemies: AiTankState[],
    wind: number,
    difficulty: number = 1 // 0.5 = dumb, 1 = normal, 1.5 = hard
): { angle: number; power: number; targetId: string } {

    // 1. Select Target: Closest living enemy
    const possibleTargets = enemies.filter(e => e.id !== me.id && e.health > 0);
    if (possibleTargets.length === 0) return { angle: 90, power: 0, targetId: '' };

    // Find closest
    let target = possibleTargets[0];
    let minDist = distance(me, target);

    for (const t of possibleTargets) {
        const d = distance(me, t);
        if (d < minDist) {
            minDist = d;
            target = t;
        }
    }

    // 2. Ballistics Calculation
    const direction = target.x > me.x ? 1 : -1;
    const dx = Math.abs(target.x - me.x);
    const dy = (me.y - target.y); // Positive if target is ABOVE (y is usually 0 at top)
    // Wait, canvas Y: 0 is Top.
    // If target y=500, me y=500 -> dy=0.
    // If target y=400 (hill), me y=500 -> dy = 100 (target is higher).
    // Physics: y(t) = vy*t + 0.5*g*t^2.
    // We want y(t) = -dy (relative to me). 

    // Simplified Model: Assume flat ground (dy=0) for base calc, then tweak.
    // Range R = (v^2 * sin(2*theta)) / g
    // Solving for v: v = sqrt( (R * g) / sin(2*theta) )

    // Choose a high angle for safety (clear hills)
    // Randomize slightly: 55 - 75 degrees.
    const baseAngle = 55 + Math.random() * 20;
    const thetaRad = (baseAngle * Math.PI) / 180;

    // Calculate required velocity for zero-wind, flat-ground hit
    // R = dx
    const g = GRAVITY; // 0.08
    const sin2Theta = Math.sin(2 * thetaRad);

    let vRequired = Math.sqrt((dx * g) / sin2Theta);

    // Convert to Power
    // In game: v = Power / 9
    // So Power = v * 9
    let calculatedPower = vRequired * 9;

    // 3. Compensations

    // A. Wind
    // Wind adds horizontal acceleration: x'' = wind
    // This shifts impact point by ~ 0.5 * wind * t^2
    // We approximate flight time t = dx / vx = dx / (v*cos(theta))
    const vxEstimate = vRequired * Math.cos(thetaRad);
    const tEstimate = vxEstimate > 0 ? dx / vxEstimate : 0;

    // Wind drift = 0.5 * wind * t^2
    const windDrift = 0.5 * wind * (tEstimate ** 2);

    // If wind pushes Right (+), and target is Right (+), we overshoot.
    // To compensate, if winddrift is +100px, we need to aim as if target was at x-100.
    // So we adjust efficient distance?
    // Let's adjust Power roughly.
    // Power factor ~ 1 power unit = X pixels? 
    // Roughly 1 power ~ 10-15 pixels range change?
    // Let's just adjust the target distance used in formula.

    // Start with calculatedPower.
    // We need to counteract windDrift. 
    // If windDrift is positive (Right), and we shoot Right, we overshoot.
    // We should reduce power. 
    // If direction is 1 (Right): Effective Dist = dx - windDrift.
    // If direction is -1 (Left): WindDrift + means wind opposes us? 
    // Wait. Wind + is Right. Shooting Left means vx is negative.
    // Wind opposes motion. Undershoot.
    // We should Increase power. 

    let windPowerAdj = 0;
    // Simple linear heuristic from testing:
    // Strong wind (0.02) moves shell ~200px?
    // Power 100 -> ~1500px range.
    // 1 Power ~ 15px.
    // Adj = windDrift / 15?
    // windDrift can be large. 
    // Let's limit it.

    // Simpler Heuristic:
    // If wind is WITH us, reduce power.
    // If wind is AGAINST us, increase power.
    // Direction 1 (Right) & Wind + (Right) -> With -> Reduce
    // Direction -1 (Left) & Wind + (Right) -> Against -> Increase
    const windComponent = wind * direction; // + means wind is helping, - means opposing

    // 1000 * wind factor is roughly good
    // e.g. wind 0.02 * 1000 = 20 power adjustment
    windPowerAdj = -(windComponent * 800);

    calculatedPower += windPowerAdj;

    // B. Elevation (dy)
    // If target is higer (dy > 0), need more power.
    // Approx: Add dy/10 to power?
    const elevationFactor = (me.y - target.y) * 0.05;
    calculatedPower += elevationFactor;


    // 4. Humanize (Error)
    // Difficulty 1 = +/- 10% error
    const errorMargin = (1 / difficulty) * 8;
    const jitter = (Math.random() * errorMargin * 2) - errorMargin; // -8 to +8

    calculatedPower = calculatedPower + (calculatedPower * (jitter / 100));

    // Clamp
    calculatedPower = Math.min(100, Math.max(10, calculatedPower));

    // Final Angle Direction
    let finalAngle = baseAngle;
    if (direction === -1) {
        finalAngle = 180 - baseAngle;
    }

    // Angle Jitter
    finalAngle += (Math.random() * 4 - 2);

    return {
        angle: Math.floor(finalAngle),
        power: Math.floor(calculatedPower),
        targetId: target.id
    };
}

function distance(a: Point, b: Point): number {
    return Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2);
}
