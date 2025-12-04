// Use window object to persist state across HMR updates
if (!window.__musicState) {
	window.__musicState = {
		loops: new Map(),
		synths: new Map(),
		mic: null,
		meter: null,
		echo: null,
		analyser: null,
		visualizer: null,
		visualizerInitialized: false,
		master: null,
		samplersInitialized: false,
		samplersLoading: false
	};
}

if (!window.__musicState.loops) window.__musicState.loops = new Map();
if (!window.__musicState.synths) window.__musicState.synths = new Map();

const state = window.__musicState;

	
	// Ensure microphone and meter are set up when needed
	async function ensureMic() {
		if (state.mic) return state;
		const meter = new Tone.Meter();
		const echo = new Tone.FeedbackDelay("8n", 0.4);
		const mic = new Tone.UserMedia();
		mic.connect(echo);
		echo.connect(meter);
		echo.toDestination();
		// Create an analyser so visuals can read FFT data when available
		try {
			const analyser = new Tone.Analyser('fft', 64);
			echo.connect(analyser);
			state.analyser = analyser;
			// If we have a master bus for instruments, connect it to the analyser
			if (!state.master) {
				// create a master bus that routes to the destination
				const master = new Tone.Gain().toDestination();
				state.master = master;
			} else if (state.master && typeof state.master.connect === 'function') {
				try { state.master.connect(state.analyser); } catch(e) { /* best-effort */ }
			}
			// ensure master (if present) is also connected to the analyser
			if (state.master && state.analyser && typeof state.master.connect === 'function') {
				try { state.master.connect(state.analyser); } catch (e) { /* ignore */ }
			}
		} catch (e) {
			// Tone.Analyser may not be present in some builds — fall back gracefully
			console.warn('Analyser unavailable:', e);
			state.analyser = null;
		}
	
		try {
			await mic.open();
			state.mic = mic;
			state.meter = meter;
			state.echo = echo;
			console.log("Mic opened");
			return state;
		} catch (error) {
			console.error("Mic open failed:", error);
			throw error;
		}
	}
const getLevel = () => {
	const meter = state.meter;
	if (!meter) return 0;
	const db = meter.getValue();
	const minDb = -50;
	const maxDb = 0;
	const normalized = (db - minDb) / (maxDb - minDb);
	return Math.min(1, Math.max(0, normalized));
};

function getState() {
	if (!window.__musicState) {
		window.__musicState = {
			loops: new Map(),
			synths: new Map(),
			mic: null,
			meter: null,
			echo: null
		};
	}
	if (!window.__musicState.loops) window.__musicState.loops = new Map();
	if (!window.__musicState.synths) window.__musicState.synths = new Map();
	return window.__musicState;
}

function getSynth(name, factory) {
	const state = getState();
	if (!state.synths.has(name)) {
		if (typeof factory === 'function') {
			state.synths.set(name, factory());
		} else {
			return undefined;
		}
	}
	return state.synths.get(name);
}

// Preload samplers and simple synths (run on module init)
async function loadSamplers() {
	const oo = getSynth("ooSampler", () => new Tone.Sampler({ C4: "https://tonejs.github.io/audio/berklee/femalevoice_oo_femalevoice_oo_A3.mp3" }).toDestination());
	const aa = getSynth("aaSampler", () => new Tone.Sampler({ C4: "https://tonejs.github.io/audio/berklee/femalevoice_aa_A3.mp3" }).toDestination());
	const bass = getSynth("bassSampler", () => new Tone.Sampler({ G2: "https://tonejs.github.io/audio/berklee/bass_string1.mp3" }).toDestination());
	const sampleKick = getSynth("sampleKick", () => new Tone.Sampler({ C2: "https://tonejs.github.io/audio/drum-samples/Techno/kick.mp3" }).toDestination());
	// create synth fallbacks
	getSynth("kick", () => new Tone.MembraneSynth().toDestination());
	getSynth("closedHat", () => new Tone.NoiseSynth({ noise: { type: "white" }, filter: { type: "highpass", frequency: 7000 }, envelope: { attack: 0.001, decay: 0.02, sustain: 0 } }).toDestination());
	getSynth("openHat", () => new Tone.NoiseSynth({ noise: { type: "white" }, filter: { type: "highpass", frequency: 6000 }, envelope: { attack: 0.001, decay: 0.18, sustain: 0 } }).toDestination());
	// Sawtooth synth (plays melodic line with same pattern style)
	getSynth("saw", () => new Tone.Synth({
		oscillator: { type: "sawtooth" },
		envelope: { attack: 0.01, decay: 0.2, sustain: 0.5, release: 0.5 }
	}).toDestination());

	try {
		await Promise.all([oo.loaded, aa.loaded, bass.loaded, sampleKick.loaded]);
		console.log("Samplers loaded");
	} catch (e) {
		console.warn("Sampler load warning:", e);
	}
}

// Note: samplers will be loaded when the UI is present; see below

function createOrUpdateLoop(definition) {
	const state = getState();
	const { name, callback, interval } = definition;
	if (!state.loops.has(name)) {
		const loop = new Tone.Loop(callback, interval).start(0);
		state.loops.set(name, { loop, definition });
		console.log(`Created loop "${name}" (${interval})`);
    }
}

function removeStaleLoops(currentLoopNames) {
	const state = getState();
	const existingNames = Array.from(state.loops.keys());
	const toRemove = existingNames.filter(name => !currentLoopNames.includes(name));
	toRemove.forEach(name => {
		console.log(`➖ Removing loop "${name}"`);
		const loopData = state.loops.get(name);
		if (loopData && loopData.loop) loopData.loop.dispose();
		state.loops.delete(name);
	});
}

async function startMusic() {
	const state = getState();
	await Tone.start();

	try {
		await ensureMic();
	} catch (error) {
		alert("Could not access microphone. Please check permissions.");
		return;
	}

	// Retrieve or create samplers/synths
    const ooSampler = getSynth("ooSampler");
    const aaSampler = getSynth("aaSampler");
    const bassSampler = getSynth("bassSampler");
    const sampleKick = getSynth("sampleKick");
    const laser = getSynth("kick");
    const closedHat = getSynth("closedHat");
    const openHat = getSynth("openHat");
	const saw = getSynth("saw");

    // Fail early if any sampler is missing
	if (!ooSampler || !aaSampler || !bassSampler || !sampleKick || !laser || !closedHat || !openHat || !saw) {
        throw new Error("One or more samplers not loaded yet!");
    }

	const melodyNotes = ["C4", "D4", "E4", "G4"];
	const bassNotes = ["C2", "G2", "G2", "C2"];

	// High-resolution global clock setup
    if (state.globalStep === undefined) state.globalStep = 0;
    const globalResolution = "4n";

    // Patterns
    const ooPattern = [true, true, false, true ];
    const aaPattern = [false, false, true, false];
	// Saw uses the same melodic pattern as the "oo" voice by default
	const sawPattern = ooPattern;
    const hatPattern = [true, false, true, false, false, true, true, true];

    // Loop definitions
    const loopDefinitions = [
        {
            name: "ooo",
            interval: "4n",
            callback: (time) => {
                const step = state.globalStep;
                if (ooPattern[step % ooPattern.length]) {
                    const note = melodyNotes[step % melodyNotes.length];
                    ooSampler.triggerAttackRelease(note, "4n", time);
                }
            },
        },
        {
            name: "aaa",
            interval: "4n",
            callback: (time) => {
                const step = state.globalStep;
                if (aaPattern[step % aaPattern.length]) {
                    const note = melodyNotes[step % melodyNotes.length];
                    aaSampler.triggerAttackRelease(note, "4n", time);
                }
            },
        },
		{
            name: "saw",
            interval: "2n",
            callback: (time) => {
                const step = state.globalStep;
                const note = bassNotes[step % bassNotes.length];
                saw.triggerAttackRelease(note, "2n", time);
            },
		},
        {
            name: "basss",
            interval: "2n",
            callback: (time) => {
                const step = state.globalStep;
                const note = bassNotes[step % bassNotes.length];
                bassSampler.triggerAttackRelease(note, "2n", time);
            },
        },
        {
            name: "hatLoop",
            interval: "8n",
            callback: (time) => {
                const step = state.globalStep;
                if (hatPattern[step % hatPattern.length]) closedHat.triggerAttackRelease("16n", time);
                if (step % 4 === 0) openHat.triggerAttackRelease("8n", time);
            },
        },
        {
            name: "laser",
            interval: "1n",
            callback: (time) => {
                const step = state.globalStep;
                if (step % 2 === 0) laser.triggerAttackRelease("C2", "8n", time);
            },
        },
        {
            name: "sampleKick13",
            interval: "8n",
            callback: (time) => {
                sampleKick.triggerAttackRelease("C2", "8n", time);
            },
        },
    ];

    // Increment global step at a reasonable resolution for pattern syncing
    if (!state.globalStepLoop) {
        state.globalStep = 0;
        const stepResolution = "4n"; // or the smallest note you want as your “step”
        state.globalStepLoop = new Tone.Loop((time) => {
            state.globalStep++;
        }, stepResolution).start(0);
    }
    // Update / create loops for HMR
    const currentLoopNames = loopDefinitions.map(def => def.name);
    removeStaleLoops(currentLoopNames);
    loopDefinitions.forEach(definition => createOrUpdateLoop(definition));
	// Transport setup
	Tone.Transport.bpm.value = 130;
	if (Tone.Transport.state !== "started") Tone.Transport.start();
}
const startBtn = document.getElementById("start");
if (startBtn) {
	// disable until samplers are loaded
	startBtn.disabled = true;
	const originalText = startBtn.textContent || "Start";
	startBtn.textContent = "Loading samples...";

	// Guard against HMR/module re-eval calling loadSamplers multiple times.
	// Use flags on shared state to ensure loader runs only once.
	if (state.samplersInitialized) {
		startBtn.disabled = false;
		startBtn.textContent = originalText;
	} else if (state.samplersLoading) {
		// another evaluation is already loading; wait for that to finish
		const checkLoaded = setInterval(() => {
			if (state.samplersInitialized) {
				clearInterval(checkLoaded);
				startBtn.disabled = false;
				startBtn.textContent = originalText;
			}
		}, 100);
	} else {
		state.samplersLoading = true;
		loadSamplers().then(() => {
			state.samplersInitialized = true;
			state.samplersLoading = false;
			startBtn.disabled = false;
			startBtn.textContent = originalText;
		}).catch((err) => {
			console.warn("Samplers failed to load:", err);
			state.samplersLoading = false;
			// still allow user to start (fallback synths exist)
			startBtn.disabled = false;
			startBtn.textContent = originalText;
		});
	}

	startBtn.addEventListener("click", async () => {
		await startMusic();
		startBtn.disabled = true;
		startBtn.textContent = "Running...";
	});
} else {
	console.warn("Start button not found");
}

export { startMusic };

// --- Visualizer setup (canvas + animation) ---
// Guarded so HMR / re-eval doesn't create duplicate canvases or RAF loops
function initVisualizer() {
	if (state.visualizerInitialized) return;
	const canvas = document.getElementById('visualizer') || (() => {
		const c = document.createElement('canvas');
		c.id = 'visualizer';
		document.body.appendChild(c);
		return c;
	})();
	const ctx = canvas.getContext('2d');
	const resize = () => {
		const dpr = window.devicePixelRatio || 1;
		canvas.width = Math.floor(canvas.clientWidth * dpr);
		canvas.height = Math.floor(canvas.clientHeight * dpr);
		ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
	};
	resize();
	window.addEventListener('resize', resize);

	state.visualizer = { canvas, ctx, rafId: null, resize };
	state.visualizerInitialized = true;

	const drawFrame = () => {
		const v = state.visualizer;
		if (!v) return;
		const c = v.canvas;
		const ctx = v.ctx;
		const dpr = window.devicePixelRatio || 1;
		// prefer clientWidth/clientHeight but fall back to canvas pixel size / dpr
		const cw = (c.clientWidth && Number.isFinite(c.clientWidth) && c.clientWidth > 0) ? c.clientWidth : (c.width ? c.width / dpr : 300);
		const ch = (c.clientHeight && Number.isFinite(c.clientHeight) && c.clientHeight > 0) ? c.clientHeight : (c.height ? c.height / dpr : 150);

		// background
		const level = getLevel();
		const hue = 220 - Math.floor(level * 140);
		ctx.fillStyle = `hsl(${hue}, 70%, ${12 + level * 20}%)`;
		ctx.fillRect(0, 0, cw, ch);

		// FFT bars (if analyser available)
		const analyser = state.analyser;
		let bins = null;
		if (analyser && typeof analyser.getValue === 'function') {
			try { bins = analyser.getValue(); } catch (e) { bins = null; }
		}

		const barCount = (bins && Number.isFinite(bins.length) && bins.length > 0) ? bins.length : 36;
		const barWidth = Number.isFinite(cw / barCount) ? cw / barCount : Math.max(4, cw / 36);

		for (let i = 0; i < barCount; i++) {
			const x = i * barWidth;
			let magnitude = 0;
			if (bins) {
				// Tone.Analyser FFT values are roughly in range [-1..1] or decibel-like; use abs
				const val = bins[i];
				const vNum = (typeof val === 'number' && Number.isFinite(val)) ? val : 0;
				magnitude = Math.max(0, Math.abs(vNum));
			} else {
				magnitude = Math.max(0.02, level * (0.2 + 0.8 * Math.abs(Math.sin((i + performance.now() / 1000) * 0.5))));
			}
			const height = Number.isFinite(magnitude) && Number.isFinite(ch) ? magnitude * ch * 0.8 : 0;
			const x1 = Number.isFinite(x) ? x : 0;
			const y1 = Number.isFinite(ch - height) ? (ch - height) : ch;
			const x2 = Number.isFinite(x + barWidth) ? (x + barWidth) : (x1 + Math.max(1, barWidth));
			const y2 = Number.isFinite(ch) ? ch : (y1 + Math.max(1, height));
			const grad = ctx.createLinearGradient(x1, y1, x2, y2);
			grad.addColorStop(0, `hsl(${hue + i * 0.8}, 90%, ${40 + level * 30}%)`);
			grad.addColorStop(1, `hsl(${hue + i * 0.8}, 90%, ${10 + level * 10}%)`);
			ctx.fillStyle = grad;
			ctx.fillRect(x + 1, ch - height, Math.max(1, barWidth - 2), height);
		}

		// center pulse
		const cx = cw / 2;
		const cy = ch / 2;
		const radius = 28 + level * Math.min(cw, ch) * 0.25;
		ctx.save();
		ctx.beginPath();
		ctx.fillStyle = `rgba(255,255,255,${0.08 + level * 0.18})`;
		ctx.shadowBlur = 60 * level + 8;
		ctx.shadowColor = `hsl(${hue}, 90%, ${60 + level * 10}%)`;
		ctx.arc(cx, cy, radius, 0, Math.PI * 2);
		ctx.fill();
		ctx.restore();
	};

	const loop = () => {
		drawFrame();
		state.visualizer.rafId = requestAnimationFrame(loop);
	};
	state.visualizer.rafId = requestAnimationFrame(loop);
}

// initialize visualizer immediately (canvas is present in index.html)
try { initVisualizer(); } catch (e) { console.warn('Visualizer init failed:', e); }

if (import.meta.hot) {
	import.meta.hot.accept((newModule) => {
		const wasRunning = Tone.getTransport().state === "started";
		if (wasRunning) {
			if (newModule && newModule.startMusic) newModule.startMusic().catch(console.error);
			else startMusic().catch(console.error);
		}
	});
	import.meta.hot.dispose(() => {});
} else {
	console.log("⚠️ HMR not available");
}
