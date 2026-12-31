import { compilePipeline, renderChannelsInChunks, type ModalityFunction } from './audio-process';

interface RenderRequest {
	type: 'render';
	jobId: number;
	channels: Float32Array[];
	sampleRate: number;
	pipeline: ModalityFunction[];
	bpm: number;
	firstChunkFrames: number;
	chunkFrames: number;
}

interface CancelRequest {
	type: 'cancel';
	jobId: number;
}

interface WorkerScope {
	onmessage: ((event: MessageEvent<RenderRequest | CancelRequest>) => void) | null;
	postMessage(message: unknown, transfer?: Transferable[]): void;
}

const scope = self as unknown as WorkerScope;
const cancelled = new Set<number>();

scope.onmessage = (event) => {
	const message = event.data;
	if (message.type === 'cancel') {
		cancelled.add(message.jobId);
		return;
	}

	void renderJob(message);
};

async function renderJob(message: RenderRequest) {
	const { jobId, channels, sampleRate, pipeline, bpm, firstChunkFrames, chunkFrames } = message;
	try {
		const compiled = compilePipeline(pipeline, bpm);
		const intermediates = await renderChannelsInChunks(
			channels,
			sampleRate,
			compiled,
			firstChunkFrames,
			chunkFrames,
			() => cancelled.has(jobId),
			(output, start) => {
				scope.postMessage(
					{ jobId, done: false as const, start, channels: output },
					output.map((channel) => channel.buffer)
				);
			}
		);
		cancelled.delete(jobId);
		if (!intermediates) return;

		const transfer: ArrayBuffer[] = [];
		for (const step of intermediates) {
			for (const channel of step) transfer.push(channel.buffer as ArrayBuffer);
		}
		scope.postMessage({ jobId, done: true as const, intermediates }, transfer);
	} catch (err) {
		const error = err instanceof Error ? err.message : String(err);
		scope.postMessage({ jobId, error });
	}
}
