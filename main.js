// Use window object to persist state across HMR updates
if (!window.__musicState) {
	window.__musicState = {
		loops: new Map(), // Map<name, {loop, definition}>
		synths: new Map(), // Map<name, synth> - for reusable synths
		mic: null,
		meter: null,
		echo: null
	};
}

// Ensure loops and synths Maps exist (in case they got cleared somehow)
if (!window.__musicState.loops) {
	window.__musicState.loops = new Map();
}
if (!window.__musicState.synths) {
	window.__musicState.synths = new Map();
}

const state = window.__musicState;
let mic = state.mic;
let meter = state.meter;
let echo = state.echo;

// Initialize mic if it doesn't exist
if (!mic) {
	meter = new Tone.Meter();
	echo = new Tone.FeedbackDelay("8n", 0.4); // delay time, feedback amount
	mic = new Tone.UserMedia();
	
	// Connect mic -> echo -> meter and destination
	mic.connect(echo);
	echo.connect(meter);
	echo.toDestination();
	
	try {
		await mic.open();
		state.mic = mic;
		state.meter = meter;
		state.echo = echo;
		console.log("Mic opened successfully");
	} catch (error) {
		console.error("Failed to open microphone:", error);
	}
}
let isRunning = false;

// Utility: map mic dB to 0..1
const getLevel = () => {
	if (!meter) return 0;
	const db = meter.getValue(); // decibels
	// Convert dB to linear scale: 10^(db/20)
	// Then normalize: typical range is -60dB (quiet) to 0dB (loud)
	// Map -60dB to 0, 0dB to 1
	const linear = Math.pow(10, db / 20);
	// Normalize: -60dB ≈ 0.001, 0dB = 1.0
	// Use a more practical range: -50dB to 0dB
	const minDb = -50;
	const maxDb = 0;
	const normalized = (db - minDb) / (maxDb - minDb);
	return Math.min(1, Math.max(0, normalized));
};

// Helper to safely get state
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
	if (!window.__musicState.loops) {
		window.__musicState.loops = new Map();
	}
	if (!window.__musicState.synths) {
		window.__musicState.synths = new Map();
	}
	return window.__musicState;
}

// Helper to get or create a synth by name
function getSynth(name, factory) {
	const state = getState();
	if (!state.synths.has(name)) {
		state.synths.set(name, factory());
	}
	return state.synths.get(name);
}

// Create or update a loop by name
// For live coding, we always recreate loops on HMR to ensure code changes are reflected
// This means only loops that are removed from definitions will stop playing
function createOrUpdateLoop(definition) {
	const state = getState();
	
	const { name, callback, interval } = definition;
	
	const existing = state.loops.has(name);
	console.log("existing", existing)
	if (!existing) {
		const loop = new Tone.Loop(callback, interval).start(0);
	    state.loops.set(name, { loop, definition });
    }
}

// Remove loops that are no longer in the definitions
function removeStaleLoops(currentLoopNames) {
	const state = getState();
	
	const existingNames = Array.from(state.loops.keys());
	const toRemove = existingNames.filter(name => !currentLoopNames.includes(name));
	
	toRemove.forEach(name => {
		console.log(`➖ Removing loop "${name}"`);
		const loopData = state.loops.get(name);
		if (loopData && loopData.loop) {
			loopData.loop.dispose();
		}
		state.loops.delete(name);
	});
}

async function startMusic() {
	// Ensure state is initialized (getState handles this)
	const state = getState();
	
	// Update module-level mic/meter/echo references
	mic = state.mic;
	meter = state.meter;
	echo = state.echo;
	
	// Initialize audio context if needed
	await Tone.start();

	// --- Mic + Meter for control ---
	// Reuse existing mic if available, otherwise create new one
	if (!mic) {
		meter = new Tone.Meter(); // RMS meter
		echo = new Tone.FeedbackDelay("8n", 0.4); // delay time, feedback amount
		mic = new Tone.UserMedia(); // mic input

		// Connect mic -> echo -> meter and destination
		mic.connect(echo);
		echo.connect(meter);
		echo.toDestination();

		try {
			await mic.open(); // prompts for permission
			console.log("Mic opened successfully");
			state.mic = mic;
			state.meter = meter;
			state.echo = echo;
		} catch (error) {
			console.error("Failed to open microphone:", error);
			alert("Could not access microphone. Please check permissions.");
			return;
		}
	}

	// --- Define your loops here ---
	// Each loop needs: name, callback function, interval, and optionally a synth
	// You can add, remove, or modify loops freely - the system will update only what changed
	
	// Create synths (reused across loops if needed)
	const melodySynth = getSynth("melodySynth", () => new Tone.Synth().toDestination());
	const bassSynth = getSynth("bassSynth", () => new Tone.Synth({ oscillator: { type: "square" } }).toDestination());
	const kick = getSynth("kick", () => new Tone.MembraneSynth().toDestination());
	const hat = getSynth("hat", () => new Tone.NoiseSynth({
		noise: { type: "white" },
		envelope: { attack: 0.001, decay: 0.05, sustain: 0 }
	}).toDestination());

	// Musical data
	const melodyNotes = ["C4", "D4", "E4", "G4"];
	const bassNotes = ["C5", "C5", "G2", "C5"];
	
	// Step c3unters (scoped to each loop definition)
	let melodyStep = 0;
	let bassStep = 0;
	let drumStep = 0;

	// Define all your loops with unique names
	const loopDefinitions = [
		{
			name: "melodyhigh",
			interval: "8n",
			synthName: "melodySynth",
			callback: (time) => {
				const level = getLevel();
				if (true) {
					const note = melodyNotes[melodyStep % melodyNotes.length];
					melodySynth.triggerAttackRelease(note, "8n", time);
				}
				melodyStep++;
			}
		},
		{
			name: "bass1",
			interval: "2n",
			synthName: "bassSynth2",
			callback: (time) => {
				const level = getLevel();
				if (true) {
					const note = bassNotes[bassStep % bassNotes.length];
					bassSynth.triggerAttackRelease(note, "4n", time);
				}
				bassStep++;
			}
		},
		{
			name: "drums",
			interval: "8n",
			synthName: "drums23", // This loop uses multiple synths, so we'll handle it differently
			callback: (time) => {
				const level = getLevel();
				if (drumStep % 2 === 0) {
					kick.triggerAttackRelease("C2", "8n", time);
				}
				if (true) {
					hat.triggerAttackRelease("16n", time);
				}
				drumStep++;
			}
		}
	];

	// Get current loop names
	const currentLoopNames = loopDefinitions.map(def => def.name);
    console.log("loop names", currentLoopNames)
	// Remove loops that no longer exist
	removeStaleLoops(currentLoopNames);

	// Create or update each loop
	loopDefinitions.forEach(definition => {
		createOrUpdateLoop(definition);
	});

	// --- Transport ---
	Tone.getTransport().bpm.value = 100; // tempo
	if (Tone.getTransport().state !== "started") {
		Tone.getTransport().start();
	}

	isRunning = true;
}

// Setup button
const startBtn = document.getElementById("start");
startBtn.addEventListener("click", async () => {
	await startMusic();
	startBtn.disabled = true;
	startBtn.textContent = "Running...";
});

// Export for HMR tracking
export { startMusic };

// Hot Module Replacement (HMR) support
if (import.meta.hot) {
	console.log("🔥 HMR enabled for main.js");
	
	// Listen for HMR updates
	import.meta.hot.on('vite:beforeUpdate', () => {
		console.log("📦 HMR: File change detected, preparing update...");
	});
	
	// Self-accept pattern - accepts updates to this module
	import.meta.hot.accept((newModule) => {
		console.log("📦 HMR: Module update received!", newModule);
		// Check if transport is running (persists across HMR)
		const wasRunning = Tone.getTransport().state === "started";
		console.log("📦 Transport state:", Tone.getTransport().state, "wasRunning:", wasRunning);
		
		if (wasRunning) {
			console.log("🔄 Hot reloading music code...");
			// Use the new module's startMusic function if available
			if (newModule && newModule.startMusic) {
				newModule.startMusic().catch(err => {
					console.error("Error during hot reload:", err);
					console.error("Error details:", err.message, err.stack);
				});
			} else {
				startMusic().catch(err => {
					console.error("Error during hot reload:", err);
					console.error("Error details:", err.message, err.stack);
				});
			}
		} else {
			console.log("⏸️ Music not running, skipping hot reload");
		}
	});

	// Cleanup on dispose - don't dispose anything, let the new module handle selective updates
	import.meta.hot.dispose(() => {
		console.log("🧹 Old module being replaced...");
		// We don't dispose anything here - the new module will selectively
		// update only what changed. Synths and loops persist in window.__musicState
	});
} else {
	console.log("⚠️ HMR not available - make sure you're running the dev server");
}
