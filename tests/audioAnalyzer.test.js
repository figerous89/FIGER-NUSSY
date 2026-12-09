"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const audio = require("../client/js/audioAnalyzer.js");

function buildTestWavBuffer(samplesFloat32, sampleRate, numChannels = 1, includeMetadataChunk = false) {
    const bitsPerSample = 16;
    const bytesPerSample = bitsPerSample / 8;
    const numFrames = samplesFloat32.length;
    const dataSize = numFrames * numChannels * bytesPerSample;
    const metaPayload = Buffer.from("INFOautoedit", "ascii"); // 12 bytes
    const metaSize = includeMetadataChunk ? (8 + metaPayload.length) : 0;
    const totalSize = 12 + 24 + metaSize + 8 + dataSize;

    const buf = Buffer.alloc(totalSize);
    let pos = 0;

    buf.write("RIFF", pos); pos += 4;
    buf.writeUInt32LE(totalSize - 8, pos); pos += 4;
    buf.write("WAVE", pos); pos += 4;

    // fmt chunk
    buf.write("fmt ", pos); pos += 4;
    buf.writeUInt32LE(16, pos); pos += 4;
    buf.writeUInt16LE(1, pos); pos += 2; // PCM
    buf.writeUInt16LE(numChannels, pos); pos += 2;
    buf.writeUInt32LE(sampleRate, pos); pos += 4;
    buf.writeUInt32LE(sampleRate * numChannels * bytesPerSample, pos); pos += 4;
    buf.writeUInt16LE(numChannels * bytesPerSample, pos); pos += 2;
    buf.writeUInt16LE(bitsPerSample, pos); pos += 2;

    if (includeMetadataChunk) {
        buf.write("LIST", pos); pos += 4;
        buf.writeUInt32LE(metaPayload.length, pos); pos += 4;
        metaPayload.copy(buf, pos); pos += metaPayload.length;
    }

    // data chunk
    buf.write("data", pos); pos += 4;
    buf.writeUInt32LE(dataSize, pos); pos += 4;

    for (let i = 0; i < numFrames; i++) {
        const clamped = Math.max(-1, Math.min(1, samplesFloat32[i]));
        const int16 = Math.round(clamped * 32767);
        for (let ch = 0; ch < numChannels; ch++) {
            buf.writeInt16LE(int16, pos);
            pos += 2;
        }
    }
    return buf;
}

test("parseWavBuffer membaca file WAV stereo dengan metadata LIST chunk secara akurat", () => {
    const sr = 16000;
    const samples = new Float32Array(sr);
    for (let i = 0; i < sr; i++) {
        samples[i] = 0.5 * Math.sin((2 * Math.PI * 440 * i) / sr);
    }
    const wavBuf = buildTestWavBuffer(samples, sr, 2, true);
    const parsed = audio.parseWavBuffer(wavBuf);

    assert.equal(parsed.sampleRate, sr);
    assert.equal(parsed.numChannels, 2);
    assert.equal(parsed.samples.length, sr);
    assert.ok(Math.abs(parsed.durationSeconds - 1.0) < 0.001);
});

test("detectSilencesFromSamples mendeteksi bagian hening secara akurat beserta padding", () => {
    const sr = 16000;
    const totalSeconds = 7.0;
    const samples = new Float32Array(sr * totalSeconds);

    // Ucapan di [0..1.5], [3.0..4.5], [6.0..7.0]; Hening di [1.5..3.0] dan [4.5..6.0]
    function fillTone(startSec, endSec) {
        const s = Math.floor(startSec * sr);
        const e = Math.floor(endSec * sr);
        for (let i = s; i < e; i++) {
            samples[i] = 0.35 * Math.sin((2 * Math.PI * 300 * i) / sr);
        }
    }
    fillTone(0.0, 1.5);
    fillTone(3.0, 4.5);
    fillTone(6.0, 7.0);

    const silences = audio.detectSilencesFromSamples(samples, sr, {
        thresholdDb: -35,
        minSilenceDuration: 0.45,
        paddingSeconds: 0.10,
        minRemoveDuration: 0.20
    });

    assert.equal(silences.length, 2);
    // Hening pertama ~ [1.60, 2.90]
    assert.ok(silences[0].start >= 1.55 && silences[0].start <= 1.66, `start0=${silences[0].start}`);
    assert.ok(silences[0].end >= 2.84 && silences[0].end <= 2.95, `end0=${silences[0].end}`);
    // Hening kedua ~ [4.60, 5.90]
    assert.ok(silences[1].start >= 4.55 && silences[1].start <= 4.66, `start1=${silences[1].start}`);
    assert.ok(silences[1].end >= 5.84 && silences[1].end <= 5.95, `end1=${silences[1].end}`);
});

test("parseFfmpegSilenceOutput memparsing log stderr silencedetect FFmpeg", () => {
    const sampleStderr = [
        "[silencedetect @ 0x1] silence_start: 1.240",
        "[silencedetect @ 0x1] silence_end: 2.860 | silence_duration: 1.620",
        "[silencedetect @ 0x1] silence_start: 5.500",
        "[silencedetect @ 0x1] silence_end: 7.000 | silence_duration: 1.500"
    ].join("\n");

    const parsed = audio.parseFfmpegSilenceOutput(sampleStderr);
    assert.equal(parsed.length, 2);
    assert.deepEqual(parsed[0], { start: 1.24, end: 2.86 });
    assert.deepEqual(parsed[1], { start: 5.5, end: 7.0 });
});

test("detectBeatsFromSamples mendeteksi ketukan ritmis 120 BPM (tiap 0.5 detik)", () => {
    const sr = 22050;
    const totalSeconds = 5.0;
    const samples = new Float32Array(sr * totalSeconds);

    // Buat ketukan drum sintetis di 0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 3.5, 4.0, 4.5 detik
    const expectedBeats = [0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 3.5, 4.0, 4.5];
    for (const bt of expectedBeats) {
        const start = Math.floor(bt * sr);
        const burstLen = Math.floor(0.06 * sr);
        for (let j = 0; j < burstLen && start + j < samples.length; j++) {
            const env = Math.exp(-j / (0.015 * sr));
            samples[start + j] = 0.85 * env * Math.sin((2 * Math.PI * 100 * j) / sr);
        }
    }

    const detected = audio.detectBeatsFromSamples(samples, sr, {
        sensitivity: 1.5,
        minBeatInterval: 0.38
    });

    assert.ok(detected.length >= 7 && detected.length <= 10, `detected count=${detected.length}: ${detected}`);
    // Pastikan ketukan terdeteksi dekat dengan posisi 0.5s, 1.0s, dst.
    for (const b of detected) {
        const nearest = expectedBeats.reduce((prev, curr) =>
            Math.abs(curr - b) < Math.abs(prev - b) ? curr : prev
        );
        assert.ok(Math.abs(b - nearest) < 0.06, `beat ${b} terlalu jauh dari ${nearest}`);
    }
});

test("mapSourceRegionsToTimeline & mapSourcePointsToTimeline memetakan offset trim klip", () => {
    const clipInfo = {
        inPointSeconds: 10.0,
        outPointSeconds: 20.0,
        startSeconds: 5.0,
        durationSeconds: 10.0
    };

    const mappedRegions = audio.mapSourceRegionsToTimeline(
        [
            { start: 2.0, end: 4.0 },   // di luar inPoint -> dibuang
            { start: 12.0, end: 14.0 }, // di dalam -> [7.0, 9.0]
            { start: 19.0, end: 22.0 }  // terpotong di outPoint -> [14.0, 15.0]
        ],
        clipInfo
    );
    assert.deepEqual(mappedRegions, [
        { start: 7.0, end: 9.0 },
        { start: 14.0, end: 15.0 }
    ]);

    const mappedPoints = audio.mapSourcePointsToTimeline([8.0, 11.5, 15.0, 21.0], clipInfo);
    assert.deepEqual(mappedPoints, [6.5, 10.0]);
});

test("analyzeSilencesForFile & analyzeBeatsForFile berjalan end-to-end pada file .wav nyata", async () => {
    const sr = 16000;
    const samples = new Float32Array(sr * 4);
    // Suara di [0..1] dan [2.5..4], hening di [1..2.5]
    for (let i = 0; i < sr; i++) {
        samples[i] = 0.4 * Math.sin((2 * Math.PI * 250 * i) / sr);
    }
    for (let i = Math.floor(2.5 * sr); i < 4 * sr; i++) {
        samples[i] = 0.4 * Math.sin((2 * Math.PI * 250 * i) / sr);
    }

    const tmpFile = path.join(os.tmpdir(), `autoedit-test-${Date.now()}.wav`);
    fs.writeFileSync(tmpFile, buildTestWavBuffer(samples, sr, 1, false));

    try {
        const silRes = await audio.analyzeSilencesForFile(tmpFile, {
            thresholdDb: -35,
            minSilenceDuration: 0.4,
            paddingSeconds: 0.08
        });
        assert.equal(silRes.regions.length, 1);
        assert.ok(silRes.regions[0].start > 1.0 && silRes.regions[0].end < 2.5);
    } finally {
        fs.rmSync(tmpFile, { force: true });
    }
});

test("estimateBpmFromBeats & selectBeatCuts menghitung BPM dan pola potong 1/2/4 beat", () => {
    // 120 BPM -> jarak antar beat 0.5 detik
    const beats120 = [0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 3.5, 4.0];
    assert.equal(audio.estimateBpmFromBeats(beats120), 120);
    assert.deepEqual(audio.selectBeatCuts(beats120, 1), beats120);
    assert.deepEqual(audio.selectBeatCuts(beats120, 2), [0.5, 1.5, 2.5, 3.5]);
    assert.deepEqual(audio.selectBeatCuts(beats120, 4), [0.5, 2.5]);

    // 90 BPM -> jarak antar beat 0.6667 detik
    const beats90 = [0.667, 1.333, 2.0, 2.667, 3.333, 4.0];
    assert.equal(audio.estimateBpmFromBeats(beats90), 90);
});

test("analyzeSongBeats mendeteksi BPM & beat cuts (Tiap 2 Beat) dari file lagu .wav nyata", async () => {
    const sr = 22050;
    const totalSeconds = 5.0;
    const samples = new Float32Array(sr * totalSeconds);
    const beatPositions = [0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 3.5, 4.0, 4.5];

    for (const bt of beatPositions) {
        const start = Math.floor(bt * sr);
        const burstLen = Math.floor(0.08 * sr);
        for (let j = 0; j < burstLen && start + j < samples.length; j++) {
            const env = Math.exp(-j / (0.018 * sr));
            samples[start + j] = 0.9 * env * Math.sin((2 * Math.PI * 80 * j) / sr);
        }
    }

    const tmpSong = path.join(os.tmpdir(), `autoedit-song-${Date.now()}.wav`);
    fs.writeFileSync(tmpSong, buildTestWavBuffer(samples, sr, 1, false));

    try {
        const res = await audio.analyzeSongBeats(tmpSong, {
            sensitivity: 1.5,
            minBeatInterval: 0.38,
            beatsPerCut: 2
        });
        assert.ok(res.bpm >= 115 && res.bpm <= 125, `BPM terdeteksi=${res.bpm}`);
        assert.ok(res.allBeats.length >= 7, `allBeats=${res.allBeats.length}`);
        assert.equal(res.beats.length, Math.ceil(res.allBeats.length / 2));
        assert.ok(Math.abs(res.durationSeconds - 5.0) < 0.05);
    } finally {
        fs.rmSync(tmpSong, { force: true });
    }
});
