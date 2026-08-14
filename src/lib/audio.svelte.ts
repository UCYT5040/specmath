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

export type AudioModality = 'gain'; // TODO: Add more modalities

export const MAX_MODALITY_GRAPH_SAMPLES = 1000;

export interface ModalityGraph {
	points: Array<[number, number]>;
	duration: number;
}

export class AudioPlayer {
	private path: string;
	private audioContext: AudioContext;
	private ready: Promise<void> | undefined = undefined;
	private skipSilence: boolean;
	public playing: boolean = $state(false);
	private calculatedBuffer: AudioBuffer | undefined = undefined;
	private currentSource: AudioBufferSourceNode | null = null;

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

	async play(useOriginal: boolean = false) {
		if (!this.ready) {
			await this.load();
		} else {
			await this.ready;
		}

		if (this.currentSource) {
			this.currentSource.stop();
			this.currentSource.disconnect();
			this.currentSource = null;
		}

		let buffer: AudioBuffer;
		if (useOriginal || !this.calculatedBuffer) {
			buffer = trackCache!.get(this.path);
		} else {
			buffer = this.calculatedBuffer;
		}

		const source = this.audioContext.createBufferSource();
		source.buffer = buffer;

		let startOffset = 0;
		if (this.skipSilence) {
			const data = buffer.getChannelData(0);
			const sampleIndex = data.findIndex((sample) => Math.abs(sample) > 0.001);
			if (sampleIndex !== -1) {
				startOffset = sampleIndex / buffer.sampleRate;
			}
		}

		source.connect(this.audioContext.destination);
		source.onended = () => {
			if (this.currentSource === source) {
				this.playing = false;
				this.currentSource = null;
			}
		};
		source.start(0, startOffset);
		this.currentSource = source;
		this.playing = true;
	}

	async stop() {
		if (this.currentSource) {
			this.currentSource.stop();
			this.currentSource.disconnect();
			this.currentSource = null;
		}
		this.playing = false;
	}

	toggle(useOriginal: boolean = false) {
		if (this.playing) {
			this.stop();
		} else {
			this.play(useOriginal);
		}
	}

	resetCalculatedBuffer() {
		this.calculatedBuffer = undefined;
	}

	async applyModality(modality: AudioModality, func: (x: number, t: number) => number) {
		if (!this.ready) {
			await this.load();
		} else {
			await this.ready;
		}

		const buffer = trackCache!.get(this.path);

		switch (modality) {
			case 'gain': {
				const newBuffer = this.audioContext.createBuffer(
					buffer.numberOfChannels,
					buffer.length,
					buffer.sampleRate
				);

				for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
					const data = buffer.getChannelData(channel);
					const newData = newBuffer.getChannelData(channel);
					for (let i = 0; i < data.length; i++) {
						newData[i] = func(data[i], i / buffer.sampleRate);
					}
				}
				this.calculatedBuffer = newBuffer;
				break;
			}
			default:
				throw new Error(`Unknown modality: ${modality}`);
		}
	}

	async generateModalityGraph(modality: AudioModality, useOriginal: boolean = false): Promise<ModalityGraph> {
		if (!this.ready) {
			await this.load();
		} else {
			await this.ready;
		}

		let buffer: AudioBuffer;
		if (useOriginal || !this.calculatedBuffer) {
			buffer = trackCache!.get(this.path);
		} else {
			buffer = this.calculatedBuffer;
		}

		const data = buffer.getChannelData(0);
		const duration = buffer.duration;

		switch (modality) {
			case 'gain': {
				const graph: ModalityGraph = { points: [], duration: duration };
				const step = Math.max(1, Math.floor(buffer.length / MAX_MODALITY_GRAPH_SAMPLES));
				for (let i = 0; i < buffer.length; i += step) {
					let max = 0;
					for (let j = 0; j < step && i + j < buffer.length; j++) {
						const sample = Math.abs(data[i + j]);
						if (sample > max) {
							max = sample;
						}
					}
					graph.points.push([i / buffer.sampleRate, max]);
				}
				return graph;
			}
			default:
				throw new Error(`Unknown modality: ${modality}`);
		}
	}
}
