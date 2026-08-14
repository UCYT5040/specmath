export interface TrackInfo {
    song: string;
    bpm: number;
    type: string; // e.g., "bass" or "drone" (lowercase)
    path: string;
}

interface SongInfo {
    name: string;
    bpm: number;
    tracks: string[]; // In original case
    basePath: string; // this path + name + " " + track + ".wav"
}

const songs: SongInfo[] = [
    {
        name: "1,000,000",
        bpm: 136,
        tracks: [
            "Bass",
            "BV",
            "Drums",
            "expand",
            "Gtr",
            "Gtr2",
            "LV",
            "Rozz",
            "Rozz2",
            "Tamb"
        ],
        basePath: "/tracks/tracksMultitrack.1000000/Audio Files/"
    },
    {
        name: "999,999",
        bpm: 91,
        tracks: [
            "Andromeda",
            "Bass",
            "Drone",
            "Slip"
        ],
        basePath: "/tracks/tracksMultitrack.999999/Audio Files/"
    },
    {
        name: "Corona Radiata",
        bpm: 55,
        tracks: [
            "Drone",
            "Drums",
            "Gtr",
            "Melody 3",
            "Melody",
            "melody2",
            "Noise",
            "Rozz",
            "Sweep",
            "VosSynth",
            "Warped"
        ],
        basePath: "/tracks/tracksMultitrack.Corona.Radiata/Audio Files/"
    },
    {
        name: "Demon Seed",
        bpm: 132,
        tracks: [
            "AnaSynth",
            "Bass",
            "Breakdown",
            "BV",
            "BV2",
            "Drums",
            "Gtr",
            "Keys",
            "Keys2",
            "LV",
            "Pluck Synth",
            "Strings",
            "Tone"
        ],
        basePath: "/tracks/tracksMultitrack.Demon.Seed/Audio Files/"
    },
    {
        name: "Discipline",
        bpm: 122,
        tracks: [
            "Bass",
            "BV",
            "Drums",
            "Lead",
            "Lo Tone",
            "Marimba",
            "Perc",
            "Piano",
            "Riff",
            "Tone",
            "Vostok Bass",
            "Vostok Riff",
            "Woo Voc",
            "Xpander"
        ],
        basePath: "/tracks/tracksMultitrack.Discipline/Audio Files/"
    },
    {
        name: "Echoplex",
        bpm: 124,
        tracks: [
            "Bass",
            "BV",
            "Ch Gtr",
            "Clap",
            "drone",
            "Drums",
            "Ld Voc",
            "Main Riff",
            "outgtr",
            "outriff",
            "outriff2",
            "Perc",
            "Piano",
            "plucks",
            "strumout"
        ],
        basePath: "/tracks/tracksMultitrack.Echoplex/Audio Files/"
    },
    {
        name: "Head Down",
        bpm: 122,
        tracks: [
            "Bass",
            "BV",
            "Chorus Gtr",
            "Crazy Synth",
            "Drone",
            "Drums",
            "Gtr Riff",
            "Lead Voc",
            "Outro Synth",
            "Piano",
            "Riff Mutated"
        ],
        basePath: "/tracks/tracksMultitrack.Head.Down/Audio Files/"
    },
    {
        name: "LettingU",
        bpm: 91,
        tracks: [
            "Bass",
            "BV",
            "Crankmel",
            "drone",
            "Drums",
            "Gtr2",
            "Gtrs",
            "LV",
            "outrosynth",
            "Stabsynth"
        ],
        basePath: "/tracks/tracksMultitrack.Letting.You/Audio FIles/"
    },
    {
        name: "Lights",
        bpm: 55,
        tracks: [
            "Amb"
        ],
        basePath: "/tracks/tracksMultitrack.LITS/Audio Files/"
    },
    {
        name: "LITS",
        bpm: 55,
        tracks: [
            "Flute",
            "Piano",
            "Voc"
        ],
        basePath: "/tracks/tracksMultitrack.LITS/Audio Files/"
    },
    {
        name: "TheFourOfUs",
        bpm: 83,
        tracks: [
            "Bass",
            "Drums",
            "Gtr Drone",
            "Gtr",
            "Keys",
            "weirdGtr"
        ],
        basePath: "/tracks/tracksMultitrack.TFOUAD/Audio Files/"
    }
];

export const tracks: TrackInfo[] = [];

for (const song of songs) {
    for (const track of song.tracks) {
        tracks.push({
            song: song.name,
            bpm: song.bpm,
            type: track.toLowerCase(),
            path: `${song.basePath}${song.name} ${track}.wav`
        });
    }
}

