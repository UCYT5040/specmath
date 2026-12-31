import { Parser } from 'expr-eval';

export const audioModalities = ['gain', 'pan', 'distortion'] as const;

export type AudioModality = (typeof audioModalities)[number];

export interface ModalityFunction {
	modality: AudioModality;
	expression: string;
	enabled?: boolean;
}

export type SampleProcessor = (x: number, t: number, b: number) => number;

/** Beats elapsed at `seconds`, using the stem's BPM. Beat 0 is the start of the file. */
export function beatAt(seconds: number, bpm: number): number {
	if (!Number.isFinite(seconds) || !Number.isFinite(bpm)) return 0;
	return seconds * (bpm / 60);
}

export const SILENCE_THRESHOLD = 0.001;

/** Output of one pipeline step, kept so a later edit can rerun only the tail. */
export interface StepCache {
	signature: string;
	sampleRate: number;
	channels: Float32Array[];
}

type ChannelStep = (
	inputs: Float32Array[],
	outputs: Float32Array[],
	sampleRate: number,
	startSample: number
) => void;

interface CompiledStep {
	run: ChannelStep;
	outputChannels: (inputChannels: number) => number;
}

const MATH_HEADER = Object.getOwnPropertyNames(Math)
	.map((prop) => `const ${prop} = Math.${prop};`)
	.join(' ');

export function activeSteps(pipeline: ModalityFunction[]): ModalityFunction[] {
	return pipeline.filter((step) => step.enabled !== false && step.expression.trim().length > 0);
}

export function stepSignature(step: ModalityFunction): string {
	return `${step.modality}\0${step.expression}`;
}

/**
 * How many leading steps already match the cache. The next render starts
 * from the buffer those steps produced.
 */
export function matchingPrefix(
	steps: ModalityFunction[],
	caches: StepCache[],
	sampleRate: number
): number {
	let matched = 0;
	for (let i = 0; i < steps.length; i++) {
		const cache = caches[i];
		if (!cache || cache.sampleRate !== sampleRate || cache.signature !== stepSignature(steps[i])) {
			break;
		}
		matched++;
	}
	return matched;
}

export function compileSampleFunction(exprStr: string): SampleProcessor {
	const parser = new Parser();
	const parsed = parser.parse(exprStr);
	return parsed.toJSFunction('x,t,b') as SampleProcessor;
}

function beatRateLiteral(bpm: number): string {
	return JSON.stringify(beatAt(1, bpm));
}

function jsExpr(expression: string): string {
	return expression.replace(/\^/g, '**');
}

/**
 * expr-eval's toJSFunction wraps the formula in `with`, which V8 will not optimize.
 * Pasting the formula into a plain loop is the fast path. Expressions that are not
 * valid JavaScript fall back to expr-eval.
 */
function tryInline(body: string, channels: number): ChannelStep | null {
	try {
		const run = new Function('inputs', 'outputs', 'sampleRate', 'startSample', body) as ChannelStep;
		const inputs = Array.from({ length: channels }, () => new Float32Array([0.5, -0.5]));
		const outputs = Array.from({ length: channels }, () => new Float32Array(2));
		run(inputs, outputs, 44100, 0);
		if (outputs.some((channel) => !Number.isFinite(channel[0]))) return null;
		return run;
	} catch {
		return null;
	}
}

function compileGain(expression: string, bpm: number): ChannelStep {
	const expr = jsExpr(expression);
	const beatRate = beatRateLiteral(bpm);
	const inlined = tryInline(
		`
			${MATH_HEADER}
			const len = inputs[0].length;
			const invSr = 1 / sampleRate;
			for (let ch = 0; ch < inputs.length; ch++) {
				const input = inputs[ch];
				const output = outputs[ch];
				for (let i = 0; i < len; i++) {
					const x = input[i];
					const t = (startSample + i) * invSr;
					const b = t * ${beatRate};
					output[i] = (${expr});
				}
			}
		`,
		1
	);
	if (inlined) return inlined;

	const fn = compileSampleFunction(expression);
	const rate = beatAt(1, bpm);
	return (inputs, outputs, sampleRate, startSample) => {
		const len = inputs[0].length;
		const invSr = 1 / sampleRate;
		for (let ch = 0; ch < inputs.length; ch++) {
			const input = inputs[ch];
			const output = outputs[ch];
			for (let i = 0; i < len; i++) {
				const t = (startSample + i) * invSr;
				output[i] = fn(input[i], t, t * rate);
			}
		}
	};
}

function compileDistortion(expression: string, bpm: number): ChannelStep {
	const expr = jsExpr(expression);
	const beatRate = beatRateLiteral(bpm);
	const inlined = tryInline(
		`
			${MATH_HEADER}
			const len = inputs[0].length;
			const invSr = 1 / sampleRate;
			for (let ch = 0; ch < inputs.length; ch++) {
				const input = inputs[ch];
				const output = outputs[ch];
				for (let i = 0; i < len; i++) {
					const x = input[i];
					const t = (startSample + i) * invSr;
					const b = t * ${beatRate};
					const y = (${expr});
					output[i] = Number.isFinite(y) ? Math.tanh(y) : input[i];
				}
			}
		`,
		1
	);
	if (inlined) return inlined;

	const fn = compileSampleFunction(expression);
	const rate = beatAt(1, bpm);
	return (inputs, outputs, sampleRate, startSample) => {
		const len = inputs[0].length;
		const invSr = 1 / sampleRate;
		for (let ch = 0; ch < inputs.length; ch++) {
			const input = inputs[ch];
			const output = outputs[ch];
			for (let i = 0; i < len; i++) {
				const t = (startSample + i) * invSr;
				const y = fn(input[i], t, t * rate);
				output[i] = Number.isFinite(y) ? Math.tanh(y) : input[i];
			}
		}
	};
}

function compilePan(expression: string, bpm: number): ChannelStep {
	const expr = jsExpr(expression);
	const beatRate = beatRateLiteral(bpm);
	const inlined = tryInline(
		`
			${MATH_HEADER}
			const len = inputs[0].length;
			const invSr = 1 / sampleRate;
			const left = inputs[0];
			const right = inputs.length > 1 ? inputs[1] : left;
			const outL = outputs[0];
			const outR = outputs[1];
			const stereo = inputs.length > 1;
			for (let i = 0; i < len; i++) {
				const t = (startSample + i) * invSr;
				const b = t * ${beatRate};
				const x = stereo ? 0.5 * (left[i] + right[i]) : left[i];
				const pRaw = (${expr});
				const p = Number.isFinite(pRaw) ? Math.max(-1, Math.min(1, pRaw)) : 0;
				const angle = ((p + 1) * Math.PI) / 4;
				outL[i] = left[i] * Math.cos(angle);
				outR[i] = right[i] * Math.sin(angle);
			}
		`,
		2
	);
	if (inlined) return inlined;

	const fn = compileSampleFunction(expression);
	const rate = beatAt(1, bpm);
	return (inputs, outputs, sampleRate, startSample) => {
		const len = inputs[0].length;
		const invSr = 1 / sampleRate;
		const left = inputs[0];
		const right = inputs.length > 1 ? inputs[1] : left;
		const outL = outputs[0];
		const outR = outputs[1];
		for (let i = 0; i < len; i++) {
			const t = (startSample + i) * invSr;
			const x = inputs.length > 1 ? 0.5 * (left[i] + right[i]) : left[i];
			const pRaw = fn(x, t, t * rate);
			const p = Number.isFinite(pRaw) ? Math.max(-1, Math.min(1, pRaw)) : 0;
			const angle = ((p + 1) * Math.PI) / 4;
			outL[i] = left[i] * Math.cos(angle);
			outR[i] = right[i] * Math.sin(angle);
		}
	};
}

export function compilePipeline(steps: ModalityFunction[], bpm = 0): CompiledStep[] {
	return steps.map((step) => {
		switch (step.modality) {
			case 'gain':
				return { run: compileGain(step.expression, bpm), outputChannels: (count) => count };
			case 'distortion':
				return { run: compileDistortion(step.expression, bpm), outputChannels: (count) => count };
			case 'pan':
				return { run: compilePan(step.expression, bpm), outputChannels: () => 2 };
			default:
				throw new Error(`Unknown modality: ${step.modality}`);
		}
	});
}

export function processChunk(
	compiled: CompiledStep[],
	inputs: Float32Array[],
	sampleRate: number,
	startSample: number
): { output: Float32Array[]; intermediates: Float32Array[][] } {
	let current = inputs;
	const intermediates: Float32Array[][] = [];
	for (const step of compiled) {
		const outputs = Array.from(
			{ length: step.outputChannels(current.length) },
			() => new Float32Array(current[0].length)
		);
		step.run(current, outputs, sampleRate, startSample);
		intermediates.push(outputs);
		current = outputs;
	}
	return { output: current, intermediates };
}

/**
 * Renders the pipeline in order, invoking onChunk with each piece of the final output
 * as soon as it is ready. Returns the full output of every step, or null if stopped
 * or the intermediate buffers could not be allocated.
 */
export async function renderChannelsInChunks(
	channels: Float32Array[],
	sampleRate: number,
	compiled: CompiledStep[],
	firstChunkFrames: number,
	chunkFrames: number,
	shouldStop: () => boolean,
	onChunk: (output: Float32Array[], start: number) => void
): Promise<Float32Array[][] | null> {
	const total = channels[0].length;
	let full: Float32Array[][] | null = null;
	let cacheFailed = false;
	let start = 0;
	let isFirst = true;

	while (start < total) {
		if (shouldStop()) return null;
		const frames = Math.min(total - start, isFirst ? firstChunkFrames : chunkFrames);
		isFirst = false;
		const slice = channels.map((channel) => channel.subarray(start, start + frames));
		const { output, intermediates } = processChunk(compiled, slice, sampleRate, start);

		// One failed allocation must not leave a zero-padded prefix that later looks complete.
		if (!full && !cacheFailed) {
			try {
				full = intermediates.map((step) => step.map(() => new Float32Array(total)));
			} catch {
				cacheFailed = true;
				full = null;
			}
		}
		if (full) {
			for (let step = 0; step < intermediates.length; step++) {
				for (let channel = 0; channel < intermediates[step].length; channel++) {
					full[step][channel].set(intermediates[step][channel], start);
				}
			}
		}

		onChunk(output, start);
		start += frames;
		if (start < total) await new Promise((resolve) => setTimeout(resolve, 0));
	}

	return cacheFailed ? null : full;
}

export function firstAudibleSample(channels: Float32Array[]): number {
	const length = channels[0].length;
	for (let i = 0; i < length; i++) {
		for (const channel of channels) {
			if (Math.abs(channel[i]) > SILENCE_THRESHOLD) return i;
		}
	}
	return -1;
}
