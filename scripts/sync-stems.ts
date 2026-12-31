import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { tracks } from '../src/lib/tracks.ts';

const execFileAsync = promisify(execFile);

const API_BASE = 'https://cdn.hackclub.com';
const ROOT = path.resolve(import.meta.dirname, '..');
const STATIC_DIR = path.join(ROOT, 'static');
const ENV_PATH = path.join(ROOT, '.env');
const URLS_PATH = path.join(ROOT, 'src', 'lib', 'track-urls.json');

interface CdnUser {
	id: string;
	name: string;
	storage_used: number;
	storage_limit: number;
	quota_tier: string;
}

interface CdnUpload {
	id: string;
	filename: string;
	size: number;
	content_type: string;
	url: string;
	created_at: string;
}

interface CdnErrorBody {
	code?: string;
	message?: string;
	hint?: string;
}

class FatalApiError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'FatalApiError';
	}
}

function loadDotEnv(filePath: string) {
	if (!fs.existsSync(filePath)) return;
	for (const rawLine of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
		const line = rawLine.trim();
		if (!line || line.startsWith('#')) continue;
		const eq = line.indexOf('=');
		if (eq === -1) continue;
		const key = line.slice(0, eq).trim();
		let value = line.slice(eq + 1).trim();
		if (
			(value.startsWith('"') && value.endsWith('"')) ||
			(value.startsWith("'") && value.endsWith("'"))
		) {
			value = value.slice(1, -1);
		}
		if (process.env[key] === undefined) {
			process.env[key] = value;
		}
	}
}

function formatBytes(bytes: number): string {
	const units = ['B', 'KB', 'MB', 'GB', 'TB'];
	let size = bytes;
	let unit = 0;
	while (size >= 1024 && unit < units.length - 1) {
		size /= 1024;
		unit++;
	}
	return `${size.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`;
}

function readUrlsFile(): Record<string, string> {
	if (!fs.existsSync(URLS_PATH)) return {};
	const parsed: unknown = JSON.parse(fs.readFileSync(URLS_PATH, 'utf8'));
	if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
		throw new Error(`Expected JSON object in ${URLS_PATH}`);
	}
	return parsed as Record<string, string>;
}

function writeUrlsFile(urls: Record<string, string>) {
	const sorted = Object.fromEntries(
		Object.entries(urls).sort(([a], [b]) => a.localeCompare(b, 'en'))
	);
	const tmpPath = `${URLS_PATH}.tmp`;
	fs.writeFileSync(tmpPath, `${JSON.stringify(sorted, null, '\t')}\n`, 'utf8');
	fs.renameSync(tmpPath, URLS_PATH);
}

function extractUploadId(cdnUrl: string): string | null {
	try {
		const segment = new URL(cdnUrl).pathname.split('/').filter(Boolean)[0];
		return segment && /^[0-9a-f-]{36}$/i.test(segment) ? segment : null;
	} catch {
		return null;
	}
}

async function fetchQuota(apiKey: string): Promise<CdnUser> {
	const res = await fetch(`${API_BASE}/api/v4/me`, {
		headers: { Authorization: `Bearer ${apiKey}` }
	});
	if (!res.ok) {
		const body = (await res.json().catch(() => ({}))) as CdnErrorBody;
		throw new FatalApiError(
			`Failed to authenticate with Hack Club CDN (${res.status}): ${body.message ?? res.statusText}`
		);
	}
	return (await res.json()) as CdnUser;
}

async function deleteUpload(apiKey: string, id: string): Promise<void> {
	const res = await fetch(`${API_BASE}/api/v4/upload/${id}`, {
		method: 'DELETE',
		headers: { Authorization: `Bearer ${apiKey}` }
	});
	if (!res.ok && res.status !== 404) {
		console.warn(`Warning: failed to delete previous upload ${id} (${res.status})`);
	}
}

async function ensureFfmpeg() {
	try {
		await execFileAsync('ffmpeg', ['-version']);
	} catch {
		throw new Error('ffmpeg is required for FLAC compression. Install ffmpeg or pass --raw.');
	}
}

async function compressToFlac(sourceWav: string, tempDir: string): Promise<string> {
	const base = path.basename(sourceWav, path.extname(sourceWav));
	const outPath = path.join(tempDir, `${base}.flac`);
	await execFileAsync('ffmpeg', [
		'-y',
		'-loglevel',
		'error',
		'-i',
		sourceWav,
		'-c:a',
		'flac',
		'-compression_level',
		'8',
		outPath
	]);
	return outPath;
}

async function uploadFile(
	apiKey: string,
	filePath: string,
	contentType: string,
	retries = 3
): Promise<CdnUpload> {
	const filename = path.basename(filePath);

	for (let attempt = 1; attempt <= retries; attempt++) {
		try {
			const blob = await fs.openAsBlob(filePath, { type: contentType });
			const form = new FormData();
			form.append('file', blob, filename);

			const res = await fetch(`${API_BASE}/api/v4/upload`, {
				method: 'POST',
				headers: { Authorization: `Bearer ${apiKey}` },
				body: form
			});

			if (res.ok) {
				return (await res.json()) as CdnUpload;
			}

			const body = (await res.json().catch(() => ({}))) as CdnErrorBody;
			const detail = [body.code, body.message, body.hint].filter(Boolean).join(' — ');

			if (res.status === 401 || res.status === 402) {
				throw new FatalApiError(`Upload aborted (${res.status}): ${detail || res.statusText}`);
			}

			const retryable = res.status === 429 || res.status >= 500;
			if (!retryable || attempt === retries) {
				throw new Error(
					`Upload failed (${res.status}) for ${filename}: ${detail || res.statusText}`
				);
			}

			const delayMs = 1500 * 2 ** (attempt - 1);
			console.warn(
				`Retrying ${filename} in ${delayMs}ms (attempt ${attempt}/${retries}, status ${res.status})`
			);
			await new Promise((resolve) => setTimeout(resolve, delayMs));
		} catch (err) {
			if (err instanceof FatalApiError || attempt === retries) throw err;
			const delayMs = 1500 * 2 ** (attempt - 1);
			const message = err instanceof Error ? err.message : String(err);
			console.warn(
				`Retrying ${filename} in ${delayMs}ms (attempt ${attempt}/${retries}): ${message}`
			);
			await new Promise((resolve) => setTimeout(resolve, delayMs));
		}
	}

	throw new Error(`Unreachable retry loop end for ${filename}`);
}

async function verifyUrls(
	urls: Record<string, string>,
	expectedPaths: string[],
	concurrency: number
) {
	const entries = expectedPaths
		.filter((trackPath) => Boolean(urls[trackPath]))
		.map((trackPath) => ({ trackPath, url: urls[trackPath] }));

	const missing = expectedPaths.filter((trackPath) => !urls[trackPath]);
	const broken: Array<{ trackPath: string; status: string }> = [];
	let index = 0;

	async function worker() {
		while (index < entries.length) {
			const item = entries[index++];
			try {
				const res = await fetch(item.url, { method: 'HEAD' });
				if (!res.ok) {
					broken.push({ trackPath: item.trackPath, status: `${res.status} ${res.statusText}` });
				}
			} catch (err) {
				broken.push({
					trackPath: item.trackPath,
					status: err instanceof Error ? err.message : String(err)
				});
			}
		}
	}

	await Promise.all(Array.from({ length: Math.min(concurrency, entries.length) }, worker));

	console.log(`Verified ${entries.length - broken.length}/${entries.length} mapped CDN URLs.`);
	if (missing.length > 0) {
		console.log(`Missing mappings (${missing.length}):`);
		for (const item of missing) console.log(`  - ${item}`);
	}
	if (broken.length > 0) {
		console.error(`Broken URLs (${broken.length}):`);
		for (const item of broken) console.error(`  - ${item.trackPath}: ${item.status}`);
		process.exitCode = 1;
	}
}

async function main() {
	const args = process.argv.slice(2);
	const dryRun = args.includes('--dry-run');
	const force = args.includes('--force');
	const verify = args.includes('--verify');
	const raw = args.includes('--raw');
	const concurrencyArg = args.find((arg) => arg.startsWith('--concurrency='));
	const concurrency = concurrencyArg ? Math.max(1, Number(concurrencyArg.split('=')[1])) : 1;

	if (!Number.isInteger(concurrency)) {
		throw new Error(`Invalid --concurrency value: ${concurrencyArg}`);
	}

	loadDotEnv(ENV_PATH);
	const urls = readUrlsFile();
	const uniqueTrackPaths = [...new Set(tracks.map((track) => track.path))];

	if (verify) {
		await verifyUrls(urls, uniqueTrackPaths, Math.max(concurrency, 8));
		return;
	}

	const apiKey = process.env.HC_CDN_API_KEY?.trim();
	if (!apiKey) {
		throw new Error('HC_CDN_API_KEY is not set. Add it to .env or pass it in the environment.');
	}

	if (!raw && !dryRun) {
		await ensureFfmpeg();
	}

	const toUpload: Array<{ trackPath: string; localPath: string; size: number }> = [];
	const missingLocal: string[] = [];

	for (const trackPath of uniqueTrackPaths) {
		if (!force && urls[trackPath]) continue;
		const localPath = path.join(STATIC_DIR, trackPath);
		if (!fs.existsSync(localPath)) {
			missingLocal.push(trackPath);
			continue;
		}
		toUpload.push({ trackPath, localPath, size: fs.statSync(localPath).size });
	}

	const totalSourceBytes = toUpload.reduce((sum, item) => sum + item.size, 0);
	const user = await fetchQuota(apiKey);
	const remainingBytes = Math.max(0, user.storage_limit - user.storage_used);

	console.log(
		`Hack Club CDN account: ${user.name} (${user.quota_tier}) — ${formatBytes(user.storage_used)} / ${formatBytes(user.storage_limit)} used (${formatBytes(remainingBytes)} free)`
	);
	console.log(
		`Stems: ${uniqueTrackPaths.length} total, ${uniqueTrackPaths.length - toUpload.length - missingLocal.length} already synced, ${toUpload.length} to upload (${formatBytes(totalSourceBytes)} source WAV, mode: ${raw ? 'raw WAV' : 'FLAC lossless'})`
	);

	if (missingLocal.length > 0) {
		console.warn(`Missing local files (${missingLocal.length}):`);
		for (const item of missingLocal) console.warn(`  - ${item}`);
	}

	if (toUpload.length === 0) {
		console.log('Everything is already synced.');
		return;
	}

	if (dryRun) {
		console.log('Dry run — files that would be uploaded:');
		for (const item of toUpload) {
			console.log(`  - ${item.trackPath} (${formatBytes(item.size)})`);
		}
		return;
	}

	const tempDir = raw ? null : fs.mkdtempSync(path.join(os.tmpdir(), 'specmath-flac-'));
	let nextIndex = 0;
	let completed = 0;
	let sourceBytes = 0;
	let uploadedBytes = 0;
	let failed = 0;
	let fatalError: FatalApiError | null = null;
	const startedAt = Date.now();

	async function worker() {
		while (true) {
			if (fatalError) return;
			const current = nextIndex++;
			if (current >= toUpload.length) return;

			const item = toUpload[current];
			const fileStart = Date.now();
			let compressedPath: string | null = null;

			try {
				const uploadPath = raw
					? item.localPath
					: (compressedPath = await compressToFlac(item.localPath, tempDir!));
				const uploadSize = fs.statSync(uploadPath).size;
				const contentType = raw ? 'audio/wav' : 'audio/flac';
				const previousUrl = force ? urls[item.trackPath] : undefined;

				const upload = await uploadFile(apiKey!, uploadPath, contentType);
				urls[item.trackPath] = upload.url;
				writeUrlsFile(urls);

				if (previousUrl) {
					const previousId = extractUploadId(previousUrl);
					if (previousId && previousId !== upload.id) {
						await deleteUpload(apiKey!, previousId);
					}
				}

				completed++;
				sourceBytes += item.size;
				uploadedBytes += uploadSize;
				const ratio = (item.size / uploadSize).toFixed(1);
				const elapsedSec = Math.max(0.001, (Date.now() - startedAt) / 1000);
				const fileSec = ((Date.now() - fileStart) / 1000).toFixed(1);
				const avgRate = formatBytes(uploadedBytes / elapsedSec);
				console.log(
					`[${completed}/${toUpload.length}] Uploaded ${item.trackPath} (${formatBytes(item.size)} -> ${formatBytes(uploadSize)}, ${ratio}x, ${fileSec}s, avg ${avgRate}/s)`
				);
			} catch (err) {
				if (err instanceof FatalApiError) {
					fatalError = err;
					return;
				}
				failed++;
				console.error(
					`[FAIL] ${item.trackPath}: ${err instanceof Error ? err.message : String(err)}`
				);
			} finally {
				if (compressedPath && fs.existsSync(compressedPath)) {
					fs.rmSync(compressedPath, { force: true });
				}
			}
		}
	}

	try {
		await Promise.all(Array.from({ length: Math.min(concurrency, toUpload.length) }, worker));
	} finally {
		if (tempDir) {
			fs.rmSync(tempDir, { recursive: true, force: true });
		}
	}

	if (fatalError) {
		throw fatalError;
	}

	const totalSec = ((Date.now() - startedAt) / 1000).toFixed(1);
	const savedPct = sourceBytes > 0 ? ((1 - uploadedBytes / sourceBytes) * 100).toFixed(1) : '0.0';
	console.log(
		`Done in ${totalSec}s: ${completed} uploaded (${formatBytes(sourceBytes)} -> ${formatBytes(uploadedBytes)}, ${savedPct}% smaller), ${failed} failed.`
	);
	if (failed > 0 || missingLocal.length > 0) {
		process.exitCode = 1;
	}
}

main().catch((err) => {
	console.error(err instanceof Error ? err.message : String(err));
	process.exit(1);
});
