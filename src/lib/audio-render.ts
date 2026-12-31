import { compilePipeline, renderChannelsInChunks, type ModalityFunction } from './audio-process';

export interface RenderHandlers {
	onChunk: (channels: Float32Array[], startSample: number) => void;
	onDone: (intermediates: Float32Array[][] | null) => void;
	onError: (message: string) => void;
}

interface ChunkMessage {
	jobId: number;
	done: false;
	start: number;
	channels: Float32Array[];
}

interface DoneMessage {
	jobId: number;
	done: true;
	intermediates: Float32Array[][] | null;
}

interface ErrorMessage {
	jobId: number;
	error: string;
}

type WorkerMessage = ChunkMessage | DoneMessage | ErrorMessage;

const jobs = new Map<number, RenderHandlers>();
let nextJobId = 0;
let worker: Worker | null = null;
let workerFailed = false;

function getWorker(): Worker | null {
	if (workerFailed || typeof Worker === 'undefined') return null;
	if (!worker) {
		try {
			worker = new Worker(new URL('./audio-worker.ts', import.meta.url), { type: 'module' });
			worker.onmessage = (event: MessageEvent<WorkerMessage>) => {
				deliver(event.data);
			};
			worker.onerror = (event) => {
				workerFailed = true;
				const failed = worker;
				worker = null;
				failed?.terminate();
				const message = event.message || 'Audio render worker failed';
				for (const [jobId, handlers] of jobs) {
					jobs.delete(jobId);
					handlers.onError(message);
				}
			};
		} catch (err) {
			workerFailed = true;
			worker = null;
			console.error('Falling back to main-thread audio render', err);
			return null;
		}
	}
	return worker;
}

function deliver(message: WorkerMessage) {
	const handlers = jobs.get(message.jobId);
	if (!handlers) return;
	if ('error' in message) {
		jobs.delete(message.jobId);
		handlers.onError(message.error);
		return;
	}
	if (message.done) {
		jobs.delete(message.jobId);
		handlers.onDone(message.intermediates);
		return;
	}
	handlers.onChunk(message.channels, message.start);
}

/**
 * Copies the source channels and renders them off the main thread.
 * The returned id can be cancelled. The first chunk is half a second so playback
 * can start before the rest of the file is done.
 */
function errorText(err: unknown): string {
	return err instanceof Error ? err.message : String(err);
}

export function beginRender(
	channels: Float32Array[],
	sampleRate: number,
	pipeline: ModalityFunction[],
	bpm: number,
	handlers: RenderHandlers
): number {
	const jobId = ++nextJobId;
	let copies: Float32Array[];
	try {
		copies = channels.map((channel) => {
			const copy = new Float32Array(channel.length);
			copy.set(channel);
			return copy;
		});
	} catch (err) {
		// Report after returning so the caller can store the job id first.
		queueMicrotask(() => handlers.onError(errorText(err)));
		return jobId;
	}

	jobs.set(jobId, handlers);
	const firstChunkFrames = Math.max(1, Math.floor(sampleRate / 2));
	const chunkFrames = Math.max(firstChunkFrames, sampleRate * 4);
	const activeWorker = getWorker();

	if (!activeWorker) {
		void renderOnMainThread(
			jobId,
			copies,
			sampleRate,
			pipeline,
			bpm,
			firstChunkFrames,
			chunkFrames
		);
		return jobId;
	}

	try {
		activeWorker.postMessage(
			{
				type: 'render',
				jobId,
				channels: copies,
				sampleRate,
				pipeline,
				bpm,
				firstChunkFrames,
				chunkFrames
			},
			copies.map((channel) => channel.buffer)
		);
	} catch (err) {
		jobs.delete(jobId);
		queueMicrotask(() => handlers.onError(errorText(err)));
	}
	return jobId;
}

export function cancelRender(jobId: number) {
	jobs.delete(jobId);
	if (!worker) return;
	try {
		worker.postMessage({ type: 'cancel', jobId });
	} catch {
		// The worker has already stopped.
	}
}

async function renderOnMainThread(
	jobId: number,
	channels: Float32Array[],
	sampleRate: number,
	pipeline: ModalityFunction[],
	bpm: number,
	firstChunkFrames: number,
	chunkFrames: number
) {
	const handlers = jobs.get(jobId);
	if (!handlers) return;
	try {
		const compiled = compilePipeline(pipeline, bpm);
		const intermediates = await renderChannelsInChunks(
			channels,
			sampleRate,
			compiled,
			firstChunkFrames,
			chunkFrames,
			() => !jobs.has(jobId),
			(output, start) => {
				if (jobs.has(jobId)) handlers.onChunk(output, start);
			}
		);
		if (!jobs.has(jobId)) return;
		jobs.delete(jobId);
		handlers.onDone(intermediates);
	} catch (err) {
		if (!jobs.has(jobId)) return;
		jobs.delete(jobId);
		handlers.onError(err instanceof Error ? err.message : String(err));
	}
}
