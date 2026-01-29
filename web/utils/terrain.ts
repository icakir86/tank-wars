export const generateTerrain = (width: number, height: number, seed: string = 'game') => {
  const points: number[] = [];
  const resolution = 2; // Lower is more jagged

  // Simple pseudo-random using seed
  const random = (x: number) => {
    const s = Math.sin(x * 12.9898 + hashCode(seed)) * 43758.5453;
    return s - Math.floor(s);
  };

  // 1D Perlin-like noise (super simple superposition of sine waves for now, or just random walk smoothed)
  // Let's go with stacked sine waves for guaranteed smoothness + randomness

  for (let x = 0; x < width; x++) {
    // Base hill shape
    let y = height * 0.55; // Lower base slightly to allow taller peaks

    // Add multiple frequencies (Octaves)
    // 1. Large Rolling Hills
    y += Math.sin(x * 0.0015 + random(0) * 100) * (height * 0.18);

    // 2. Medium Features (Valleys/Ridges)
    y += Math.cos(x * 0.005 + random(1) * 100) * (height * 0.1);

    // 3. Small Details (Roughness)
    y += Math.sin(x * 0.02 + random(2) * 100) * (height * 0.03);

    // 4. Micro noise
    y += (random(x * 0.1) - 0.5) * 5;

    // Clamp to keep within play area but allow extreme highs/lows
    y = Math.max(height * 0.2, Math.min(height * 0.95, y));

    points.push(y);
  }

  return points;
};

// String hash for seeding
function hashCode(str: string) {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = (hash << 5) - hash + char;
    hash |= 0; // Convert to 32bit integer
  }
  return hash;
}
