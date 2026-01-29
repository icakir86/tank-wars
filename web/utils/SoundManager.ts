
// SoundManager.ts - Procedural Audio Generation
// No assets needed, just pure math and waves.

class SoundManager {
    private ctx: AudioContext | null = null;
    private muted: boolean = false;
    private masterGain: GainNode | null = null;

    constructor() {
        // Lazy init in init() method to avoid SSR issues
    }

    public init() {
        if (this.ctx) return; // Already init

        if (typeof window !== 'undefined') {
            const AudioContextClass = (window.AudioContext || (window as any).webkitAudioContext);
            if (AudioContextClass) {
                this.ctx = new AudioContextClass();
                this.masterGain = this.ctx.createGain();
                this.masterGain.connect(this.ctx.destination);
                this.masterGain.gain.value = 0.5; // Boosted Volume
                console.log("Audio System Initialized. State:", this.ctx.state);
            }
        }
    }

    public setMuted(mute: boolean) {
        this.muted = mute;
        if (this.masterGain && this.ctx) {
            this.masterGain.gain.setTargetAtTime(mute ? 0 : 0.5, this.ctx.currentTime, 0.1);
        }
    }

    public isMuted() {
        return this.muted;
    }

    public async resume() {
        if (!this.ctx) this.init();

        if (this.ctx && this.ctx.state === 'suspended') {
            try {
                await this.ctx.resume();
                console.log("Audio Context Resumed!");
            } catch (e) {
                console.error("Audio Context Resume Failed", e);
            }
        }
    }

    // --- Sound Effects ---

    // Projectile Fire (Pew!)
    public playShoot() {
        if (this.muted) return;

        console.log("playing shoot sound...");
        // Fix: Always ensure context is running before playing
        this.resume().then(() => {
            if (!this.ctx || !this.masterGain) return;

            const osc = this.ctx.createOscillator();
            const gain = this.ctx.createGain();

            osc.connect(gain);
            gain.connect(this.masterGain);

            osc.type = 'square';
            osc.frequency.setValueAtTime(400, this.ctx.currentTime);
            osc.frequency.exponentialRampToValueAtTime(100, this.ctx.currentTime + 0.2);

            gain.gain.setValueAtTime(0.5, this.ctx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.01, this.ctx.currentTime + 0.2);

            osc.start();
            osc.stop(this.ctx.currentTime + 0.2);
        });
    }

    // Explosion (Boom!)
    public playExplosion() {
        if (this.muted) return;
        this.resume().then(() => {
            if (!this.ctx || !this.masterGain) return;

            // Create Noise Buffer
            const bufferSize = this.ctx.sampleRate * 0.5; // 0.5 sec
            const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
            const data = buffer.getChannelData(0);
            for (let i = 0; i < bufferSize; i++) {
                data[i] = Math.random() * 2 - 1;
            }

            const noise = this.ctx.createBufferSource();
            noise.buffer = buffer;

            const filter = this.ctx.createBiquadFilter();
            filter.type = 'lowpass';
            filter.frequency.setValueAtTime(1000, this.ctx.currentTime);
            filter.frequency.exponentialRampToValueAtTime(100, this.ctx.currentTime + 0.4);

            const gain = this.ctx.createGain();
            gain.gain.setValueAtTime(0.8, this.ctx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.01, this.ctx.currentTime + 0.5);

            noise.connect(filter);
            filter.connect(gain);
            gain.connect(this.masterGain);

            noise.start();
        });
    }

    // Turn Start (Ping!)
    public playTurn() {
        if (this.muted) return;
        this.resume();

        if (!this.ctx || !this.masterGain) return;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();

        osc.connect(gain);
        gain.connect(this.masterGain);

        osc.type = 'sine';
        osc.frequency.setValueAtTime(800, this.ctx.currentTime);
        gain.gain.setValueAtTime(0.2, this.ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, this.ctx.currentTime + 0.3);

        osc.start();
        osc.stop(this.ctx.currentTime + 0.3);
    }

    // Impact / Damage (Crunch)
    public playHit() {
        if (this.muted) return;
        this.resume();

        if (!this.ctx || !this.masterGain) return;
        const osc1 = this.ctx.createOscillator();
        const osc2 = this.ctx.createOscillator();
        const gain = this.ctx.createGain();

        osc1.frequency.setValueAtTime(100, this.ctx.currentTime);
        osc2.frequency.setValueAtTime(150, this.ctx.currentTime);

        osc1.type = 'sawtooth';
        osc2.type = 'triangle';

        osc1.connect(gain);
        osc2.connect(gain);
        gain.connect(this.masterGain);

        gain.gain.setValueAtTime(0.5, this.ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, this.ctx.currentTime + 0.2);

        osc1.start();
        osc2.start();
        osc1.stop(this.ctx.currentTime + 0.2);
        osc2.stop(this.ctx.currentTime + 0.2);
    }

    // Wind Alert (Warning Beep)
    public playAlert() {
        if (this.muted) return;
        this.resume();

        if (!this.ctx || !this.masterGain) return;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();

        osc.connect(gain);
        gain.connect(this.masterGain);

        osc.type = 'triangle';
        osc.frequency.setValueAtTime(600, this.ctx.currentTime);
        osc.frequency.setValueAtTime(800, this.ctx.currentTime + 0.1);
        osc.frequency.setValueAtTime(600, this.ctx.currentTime + 0.2);

        gain.gain.setValueAtTime(0.2, this.ctx.currentTime);
        gain.gain.linearRampToValueAtTime(0, this.ctx.currentTime + 0.3);

        osc.start();
        osc.stop(this.ctx.currentTime + 0.3);
    }
}

export const soundManager = new SoundManager();
