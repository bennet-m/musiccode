// Use window object to persist state across HMR updates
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
	const melody = getSynth("melodySampler", () => new Tone.Sampler({ C4: "https://tonejs.github.io/audio/berklee/femalevoice_oo_femalevoice_oo_A3.mp3" }).toDestination());
	const bass = getSynth("bassSampler", () => new Tone.Sampler({ G2: "https://tonejs.github.io/audio/berklee/bass_string1.mp3" }).toDestination());
	const sampleKick = getSynth("sampleKick", () => new Tone.Sampler({ C2: "https://tonejs.github.io/audio/drum-samples/Techno/kick.mp3" }).toDestination());
	// create synth fallbacks
	getSynth("kick", () => new Tone.MembraneSynth().toDestination());
	getSynth("closedHat", () => new Tone.NoiseSynth({ noise: { type: "white" }, filter: { type: "highpass", frequency: 7000 }, envelope: { attack: 0.001, decay: 0.02, sustain: 0 } }).toDestination());
	getSynth("openHat", () => new Tone.NoiseSynth({ noise: { type: "white" }, filter: { type: "highpass", frequency: 6000 }, envelope: { attack: 0.001, decay: 0.18, sustain: 0 } }).toDestination());

	try {
		await Promise.all([melody.loaded, bass.loaded, sampleKick.loaded]);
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

	// Retrieve samplers/synths preloaded by `loadSamplers()`
	let melodySampler = getSynth("melodySampler");
	let bassSampler = getSynth("bassSampler");
	let sampleKick = getSynth("sampleKick");
	let laser = getSynth("kick");
	let closedHat = getSynth("closedHat");
	let openHat = getSynth("openHat");

	// fallback: create minimal synths if preload didn't run or failed
	if (!melodySampler) melodySampler = getSynth("melodySampler", () => new Tone.Sampler({ C4: "https://tonejs.github.io/audio/berklee/femalevoice_oo_femalevoice_oo_A3.mp3" }).toDestination());
	if (!bassSampler) bassSampler = getSynth("bassSampler", () => new Tone.Sampler({ G2: "https://tonejs.github.io/audio/berklee/bass_string1.mp3" }).toDestination());
	if (!sampleKick) sampleKick = getSynth("sampleKick", () => new Tone.Sampler({ C2: "https://tonejs.github.io/audio/drum-samples/Techno/kick.mp3" }).toDestination());
	if (!laser) laser = getSynth("kick", () => new Tone.MembraneSynth().toDestination());
	if (!closedHat) closedHat = getSynth("closedHat", () => new Tone.NoiseSynth({ noise: { type: "white" }, filter: { type: "highpass", frequency: 7000 }, envelope: { attack: 0.001, decay: 0.02, sustain: 0 } }).toDestination());
	if (!openHat) openHat = getSynth("openHat", () => new Tone.NoiseSynth({ noise: { type: "white" }, filter: { type: "highpass", frequency: 6000 }, envelope: { attack: 0.001, decay: 0.18, sustain: 0 } }).toDestination());

	const melodyNotes = ["C4", "D4", "E4", "G4"];
	const bassNotes = ["C4", "C4", "G4", "C4"];

	let melodyStep = 0;
	let bassStep = 0;
	// Separate counters per loop so they can run independently
	let hatStep = 0;
	let synthKickStep = 0;
	let sampleKickStep = 0;

	const loopDefinitions = [
		{
			name: "melodyhigh2333",
			interval: "8n",
			callback: (time) => {
				const note = melodyNotes[melodyStep % melodyNotes.length];
				melodySampler.triggerAttackRelease(note, "8n", time);
				melodyStep++;
			}
		},
		{
			name: "basss",
			interval: "4n",
			callback: (time) => {
				const note = bassNotes[bassStep % bassNotes.length];
				bassSampler.triggerAttackRelease(note, "4n", time);
				bassStep++;
			}
		},
		// Hat loop: faster subdivision for hats
		{
			name: "hatLoop",
			interval: "32n",
			callback: (time) => {
				closedHat.triggerAttackRelease("16n", time);
				if (hatStep % 4 === 0) openHat.triggerAttackRelease("8n", time);
				hatStep++;
			}
		},
		{
			name: "laser",
			interval: "1n",
			callback: (time) => {
				if (synthKickStep % 2 === 0) laser.triggerAttackRelease("C2", "8n", time);
				synthKickStep++;
			}
		},
        {
            name: "sampleKick13",
            interval: "16n",
            callback: (time) => {
                sampleKick.triggerAttackRelease("C2", "2n", time);
            }
        }
	];

	const currentLoopNames = loopDefinitions.map(def => def.name);
	removeStaleLoops(currentLoopNames);
	loopDefinitions.forEach(definition => createOrUpdateLoop(definition));

	Tone.getTransport().bpm.value = 100;
	if (Tone.getTransport().state !== "started") Tone.getTransport().start();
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
