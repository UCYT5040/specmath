import type { ModalityFunction } from './audio-process';
import { tracks, type TrackInfo } from './tracks';

export interface ExampleStem {
	track: TrackInfo;
	funcs: ModalityFunction[];
}

export interface Example {
	id: string;
	name: string;
	stems: ExampleStem[];
}

function stem(song: string, type: string, funcs: ModalityFunction[]): ExampleStem {
	const track = tracks.find((item) => item.song === song && item.type === type);
	if (!track) throw new Error(`No ${type} stem on ${song}`);
	return { track, funcs };
}

/**
 * Mixes built from songs that share a BPM, so `b` falls on the same beat in each file.
 * Corona Radiata, Lights, and LITS are all 55 and are not a pair.
 */
export const examples: Example[] = [
	{
		id: 'trade',
		name: 'Trade — 999,999 & LettingU (91 BPM)',
		stems: [
			stem('LettingU', 'drums', [{ modality: 'gain', expression: 'x', enabled: true }]),
			// Four beats on, four beats off.
			stem('999,999', 'bass', [
				{ modality: 'gain', expression: 'x * (1 - floor(b / 4) % 2)', enabled: true }
			]),
			// The other half of those eight beats.
			stem('LettingU', 'bass', [
				{ modality: 'gain', expression: 'x * (floor(b / 4) % 2)', enabled: true }
			]),
			// One full left-to-right cycle every eight beats.
			stem('999,999', 'slip', [
				{ modality: 'gain', expression: 'x * 0.8', enabled: true },
				{ modality: 'pan', expression: 'sin(b * 2 * PI / 8)', enabled: true }
			]),
			// Opens on each beat, dips in between.
			stem('LettingU', 'stabsynth', [
				{
					modality: 'gain',
					expression: 'x * (0.25 + 0.75 * abs(cos(b * 2 * PI)))',
					enabled: true
				}
			]),
			// Saturation swells and eases across sixteen beats.
			stem('999,999', 'drone', [
				{
					modality: 'distortion',
					expression: 'x * (0.5 + 2.5 * (0.5 + 0.5 * sin(b * 2 * PI / 16)))',
					enabled: true
				}
			])
		]
	},
	{
		id: 'pingpong',
		name: 'Ping-pong — Discipline & Head Down (122 BPM)',
		stems: [
			stem('Discipline', 'drums', [{ modality: 'gain', expression: 'x', enabled: true }]),
			// Three beats on the left, then three on the right. The drums stay in four.
			stem('Head Down', 'gtr riff', [
				{ modality: 'gain', expression: 'x * (1 - floor(b / 3) % 2)', enabled: true },
				{ modality: 'pan', expression: '-0.85', enabled: true }
			]),
			stem('Discipline', 'riff', [
				{ modality: 'gain', expression: 'x * (floor(b / 3) % 2)', enabled: true },
				{ modality: 'pan', expression: '0.85', enabled: true }
			]),
			// Drive peaks on the beat.
			stem('Head Down', 'crazy synth', [
				{
					modality: 'distortion',
					expression: 'x * (1 + 5 * abs(cos(b * 2 * PI)))',
					enabled: true
				}
			]),
			// An eighth-note pulse.
			stem('Discipline', 'marimba', [
				{
					modality: 'gain',
					expression: 'x * (0.15 + 0.85 * abs(cos(b * 2 * PI)))',
					enabled: true
				}
			]),
			// Wanders across the stereo field once every eight beats.
			stem('Head Down', 'drone', [
				{ modality: 'gain', expression: 'x * 0.6', enabled: true },
				{ modality: 'pan', expression: 'sin(b * 2 * PI / 8)', enabled: true }
			])
		]
	}
];
