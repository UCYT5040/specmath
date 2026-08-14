class TrackCache {
	/** Maps path to audio buffer */
	private cache: Record<string, AudioBuffer> = {};
	private audioContext: AudioContext;

	constructor() {
		this.audioContext = new AudioContext();
	}

	async load(path: string) {
		if (this.cache[path]) return;

		const buffer = await fetch(path).then((res) => res.arrayBuffer());
		this.cache[path] = await this.audioContext.decodeAudioData(buffer);
	}

	get(path: string) {
		if (!this.cache[path]) {
			throw new Error(`Track not loaded: ${path}`);
		}
		return this.cache[path];
	}
}

export let trackCache: TrackCache | undefined = undefined;

export function initCache() {
	if (trackCache) return;
	trackCache = new TrackCache();
}

export class AudioPlayer {
	private path: string;
	private audioContext: AudioContext;
	private ready: Promise<void> | undefined = undefined;
	private skipSilence: boolean;
	public playing: boolean = $state(false);

	constructor(path: string, skipSilence: boolean = true) {
		this.path = path;
		this.audioContext = new AudioContext();
		this.skipSilence = skipSilence;
	}

	async load() {
		if (this.ready) return this.ready;
		this.ready = trackCache!.load(this.path);
		return this.ready;
	}

	async play() {
		if (!this.ready) {
			await this.load();
		} else {
			await this.ready;
		}
		const buffer = trackCache!.get(this.path);
		const source = this.audioContext.createBufferSource();
		source.buffer = buffer;

		let startTime = 0;
		if (this.skipSilence) {
			const data = buffer.getChannelData(0);
			startTime = data.findIndex((sample) => Math.abs(sample) > 0.001);
			if (startTime === -1) {
				startTime = 0;
			}
		}

		source.connect(this.audioContext.destination);
		source.start(0, startTime);
		this.playing = true;
	}

	async stop() {
		const source = this.audioContext.createBufferSource();
		source.stop();
		this.playing = false;
	}

	toggle() {
		if (this.playing) {
			this.stop();
		} else {
			this.play();
		}
	}
}
