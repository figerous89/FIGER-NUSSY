/* ============================================================================
 * AutoEdit 1-Klik - Audio Analyzer (Silence Detection & Beat Detection)
 * ============================================================================
 * Mendukung dua mode:
 *   1. FFmpeg (otomatis mendeteksi MP4, MOV, MKV, MP3, AAC, WAV, dll.)
 *   2. Pure JavaScript WAV/PCM fallback (tanpa FFmpeg untuk file .wav)
 * ========================================================================== */

(function (root, factory) {
    if (typeof module === "object" && module.exports) {
        module.exports = factory();
    } else {
        root.AutoEditAudio = factory();
    }
})(typeof window !== "undefined" ? window : globalThis, function () {
    "use strict";

    var hasNode = (typeof require === "function" && typeof process !== "undefined");
    var fs = hasNode ? require("fs") : null;
    var path = hasNode ? require("path") : null;
    var cp = hasNode ? require("child_process") : null;

    var DEFAULT_SILENCE_OPTIONS = {
        thresholdDb: -35,
        minSilenceDuration: 0.45,
        paddingSeconds: 0.10,
        minRemoveDuration: 0.20
    };

    var DEFAULT_BEAT_OPTIONS = {
        sensitivity: 1.55,
        minBeatInterval: 0.42,
        maxBeats: 200
    };

    // ------------------------------------------------------------------------
    // 1. Pencarian Binary FFmpeg Otomatis (Windows & macOS & Linux)
    // ------------------------------------------------------------------------
    function findFfmpegPath() {
        if (!hasNode || !cp) {
            return null;
        }

        var candidates = ["ffmpeg"];
        if (process.platform === "darwin") {
            candidates.push("/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg", "/usr/bin/ffmpeg");
        } else if (process.platform === "win32") {
            candidates.push(
                "ffmpeg.exe",
                "C:\\ffmpeg\\bin\\ffmpeg.exe",
                "C:\\Program Files\\ffmpeg\\bin\\ffmpeg.exe",
                "C:\\Program Files (x86)\\ffmpeg\\bin\\ffmpeg.exe"
            );
        } else {
            candidates.push("/usr/bin/ffmpeg", "/usr/local/bin/ffmpeg");
        }

        for (var i = 0; i < candidates.length; i++) {
            var bin = candidates[i];
            try {
                if (bin.indexOf("/") !== -1 || bin.indexOf("\\") !== -1) {
                    if (!fs.existsSync(bin)) {
                        continue;
                    }
                }
                var res = cp.spawnSync(bin, ["-version"], {
                    timeout: 3000,
                    stdio: "ignore",
                    windowsHide: true
                });
                if (res && res.status === 0) {
                    return bin;
                }
            } catch (e) {}
        }
        return null;
    }

    // ------------------------------------------------------------------------
    // 2. Parser File WAV Pure-JS (PCM 8/16/24/32-bit & IEEE Float 32-bit)
    // ------------------------------------------------------------------------
    function parseWavBuffer(buffer) {
        if (!buffer || buffer.length < 44) {
            throw new Error("File WAV terlalu kecil atau rusak.");
        }
        var riff = buffer.toString("ascii", 0, 4);
        var wave = buffer.toString("ascii", 8, 12);
        if (riff !== "RIFF" || wave !== "WAVE") {
            throw new Error("Format bukan RIFF WAVE yang valid.");
        }

        var offset = 12;
        var audioFormat = 1;
        var numChannels = 1;
        var sampleRate = 44100;
        var bitsPerSample = 16;
        var dataOffset = -1;
        var dataSize = 0;

        while (offset + 8 <= buffer.length) {
            var chunkId = buffer.toString("ascii", offset, offset + 4);
            var chunkSize = buffer.readUInt32LE(offset + 4);
            var chunkDataStart = offset + 8;

            if (chunkId === "fmt ") {
                audioFormat = buffer.readUInt16LE(chunkDataStart);
                numChannels = buffer.readUInt16LE(chunkDataStart + 2);
                sampleRate = buffer.readUInt32LE(chunkDataStart + 4);
                bitsPerSample = buffer.readUInt16LE(chunkDataStart + 14);
            } else if (chunkId === "data") {
                dataOffset = chunkDataStart;
                dataSize = Math.min(chunkSize, buffer.length - chunkDataStart);
                break;
            }

            offset = chunkDataStart + chunkSize + (chunkSize % 2);
        }

        if (dataOffset === -1 || dataSize <= 0) {
            throw new Error("Chunk data audio tidak ditemukan pada file WAV.");
        }
        if (audioFormat !== 1 && audioFormat !== 3) {
            throw new Error("Format kompresi WAV tidak didukung (hanya PCM / IEEE Float).");
        }

        var bytesPerSample = bitsPerSample / 8;
        var frameStride = bytesPerSample * numChannels;
        var totalFrames = Math.floor(dataSize / frameStride);
        var mono = new Float32Array(totalFrames);

        for (var i = 0; i < totalFrames; i++) {
            var framePos = dataOffset + i * frameStride;
            var sum = 0;
            for (var ch = 0; ch < numChannels; ch++) {
                var pos = framePos + ch * bytesPerSample;
                var val = 0;
                if (audioFormat === 3 && bitsPerSample === 32) {
                    val = buffer.readFloatLE(pos);
                } else if (bitsPerSample === 16) {
                    val = buffer.readInt16LE(pos) / 32768;
                } else if (bitsPerSample === 8) {
                    val = (buffer.readUInt8(pos) - 128) / 128;
                } else if (bitsPerSample === 24) {
                    var b0 = buffer[pos];
                    var b1 = buffer[pos + 1];
                    var b2 = buffer[pos + 2];
                    var int24 = (b2 << 16) | (b1 << 8) | b0;
                    if (int24 & 0x800000) {
                        int24 |= 0xff000000;
                    }
                    val = int24 / 8388608;
                } else if (bitsPerSample === 32) {
                    val = buffer.readInt32LE(pos) / 2147483648;
                }
                sum += val;
            }
            mono[i] = sum / numChannels;
        }

        return {
            sampleRate: sampleRate,
            numChannels: numChannels,
            durationSeconds: totalFrames / sampleRate,
            samples: mono
        };
    }

    function pcm16BufferToFloat32(buffer) {
        var count = Math.floor(buffer.length / 2);
        var out = new Float32Array(count);
        for (var i = 0; i < count; i++) {
            out[i] = buffer.readInt16LE(i * 2) / 32768;
        }
        return out;
    }

    // ------------------------------------------------------------------------
    // 3. Algoritma Deteksi Hening (Silence Detection dari PCM Samples)
    // ------------------------------------------------------------------------
    function detectSilencesFromSamples(samples, sampleRate, opts) {
        var cfg = Object.assign({}, DEFAULT_SILENCE_OPTIONS, opts || {});
        var windowSamples = Math.max(1, Math.round(sampleRate * 0.02)); // 20 ms
        var hopSamples = Math.max(1, Math.round(sampleRate * 0.01));    // 10 ms
        var thresholdAmp = Math.pow(10, cfg.thresholdDb / 20);

        var rawSilences = [];
        var inSilence = false;
        var silenceStart = 0;

        for (var pos = 0; pos + windowSamples <= samples.length; pos += hopSamples) {
            var sumSq = 0;
            for (var j = 0; j < windowSamples; j++) {
                var s = samples[pos + j];
                sumSq += s * s;
            }
            var rms = Math.sqrt(sumSq / windowSamples);
            var t = pos / sampleRate;

            if (rms < thresholdAmp) {
                if (!inSilence) {
                    inSilence = true;
                    silenceStart = t;
                }
            } else if (inSilence) {
                var duration = t - silenceStart;
                if (duration >= cfg.minSilenceDuration) {
                    rawSilences.push({ start: silenceStart, end: t });
                }
                inSilence = false;
            }
        }

        if (inSilence) {
            var totalDur = samples.length / sampleRate;
            if (totalDur - silenceStart >= cfg.minSilenceDuration) {
                rawSilences.push({ start: silenceStart, end: totalDur });
            }
        }

        return applyPaddingToSilences(rawSilences, cfg.paddingSeconds, cfg.minRemoveDuration);
    }

    function applyPaddingToSilences(rawSilences, paddingSeconds, minRemoveDuration) {
        var pad = Math.max(0, paddingSeconds || 0);
        var minRem = Math.max(0.05, minRemoveDuration || 0.2);
        var padded = [];

        for (var i = 0; i < rawSilences.length; i++) {
            var r = rawSilences[i];
            // Jangan beri padding di awal 0.0 jika keheningan dimulai tepat di detik 0
            var s = r.start <= 0.02 ? r.start : r.start + pad;
            var e = r.end - pad;
            if (e - s >= minRem) {
                padded.push({
                    start: Math.round(s * 1000) / 1000,
                    end: Math.round(e * 1000) / 1000
                });
            }
        }

        // Gabungkan interval yang berdekatan/overlap
        if (padded.length <= 1) {
            return padded;
        }
        var merged = [padded[0]];
        for (var m = 1; m < padded.length; m++) {
            var prev = merged[merged.length - 1];
            if (padded[m].start <= prev.end + 0.04) {
                prev.end = Math.max(prev.end, padded[m].end);
            } else {
                merged.push(padded[m]);
            }
        }
        return merged;
    }

    function parseFfmpegSilenceOutput(stderrText, totalDuration) {
        var regions = [];
        var currentStart = null;
        var lines = String(stderrText || "").split(/\r?\n/);

        for (var i = 0; i < lines.length; i++) {
            var line = lines[i];
            var startMatch = line.match(/silence_start:\s*([0-9.+-]+)/);
            if (startMatch) {
                currentStart = parseFloat(startMatch[1]);
                if (currentStart < 0) {
                    currentStart = 0;
                }
                continue;
            }
            var endMatch = line.match(/silence_end:\s*([0-9.+-]+)/);
            if (endMatch && currentStart !== null) {
                var endVal = parseFloat(endMatch[1]);
                if (endVal > currentStart) {
                    regions.push({ start: currentStart, end: endVal });
                }
                currentStart = null;
            }
        }

        if (currentStart !== null && totalDuration && totalDuration > currentStart) {
            regions.push({ start: currentStart, end: totalDuration });
        }
        return regions;
    }

    // ------------------------------------------------------------------------
    // 4. Algoritma Deteksi Ketukan Musik (Dual-Band Kick/Bass + Onset Flux & BPM)
    // ------------------------------------------------------------------------
    function detectBeatsFromSamples(samples, sampleRate, opts) {
        var cfg = Object.assign({}, DEFAULT_BEAT_OPTIONS, opts || {});
        var frameSize = Math.max(64, Math.round(sampleRate * 0.023)); // ~23ms
        var hopSize = Math.max(32, Math.round(sampleRate * 0.01));    // 10ms
        var numFrames = Math.floor((samples.length - frameSize) / hopSize);

        if (numFrames <= 4) {
            return [];
        }

        // Single-pole low-pass filter (~180 Hz) untuk menonjolkan kick drum & bass
        var rc = 1 / (2 * Math.PI * 180);
        var dt = 1 / sampleRate;
        var alpha = dt / (rc + dt);

        var energies = new Float32Array(numFrames);
        var maxEnergy = 0;
        var lpState = 0;

        for (var f = 0; f < numFrames; f++) {
            var start = f * hopSize;
            var sumFull = 0;
            var sumLow = 0;
            for (var j = 0; j < frameSize; j++) {
                var s = samples[start + j];
                lpState = lpState + alpha * (s - lpState);
                sumFull += s * s;
                sumLow += lpState * lpState;
            }
            var rmsFull = Math.sqrt(sumFull / frameSize);
            var rmsLow = Math.sqrt(sumLow / frameSize);
            // Gabungkan bobot bass/kick (65%) + broadband transient (35%)
            var combined = (rmsLow * 0.65) + (rmsFull * 0.35);
            energies[f] = combined;
            if (combined > maxEnergy) {
                maxEnergy = combined;
            }
        }

        if (maxEnergy < 0.004) {
            return []; // Audio terlalu sunyi
        }

        // Hitung positive onset flux (kenaikan energi mendadak)
        var flux = new Float32Array(numFrames);
        for (var k = 1; k < numFrames; k++) {
            var diff = energies[k] - energies[k - 1];
            flux[k] = diff > 0 ? diff : 0;
        }

        // Adaptive moving-average threshold (~0.45 detik radius)
        var halfWin = Math.max(5, Math.round(0.45 / (hopSize / sampleRate)));
        var minGapFrames = Math.max(1, Math.round(cfg.minBeatInterval / (hopSize / sampleRate)));
        var noiseFloor = maxEnergy * 0.04;

        var beats = [];
        var lastBeatFrame = -minGapFrames;

        for (var n = 2; n < numFrames - 2; n++) {
            if (n - lastBeatFrame < minGapFrames) {
                continue;
            }
            // Local maximum check
            var val = flux[n];
            if (val <= noiseFloor) {
                continue;
            }
            if (val < flux[n - 1] || val < flux[n + 1]) {
                continue;
            }

            var wStart = Math.max(0, n - halfWin);
            var wEnd = Math.min(numFrames - 1, n + halfWin);
            var sum = 0;
            for (var w = wStart; w <= wEnd; w++) {
                sum += flux[w];
            }
            var localAvg = sum / (wEnd - wStart + 1);

            if (val > localAvg * cfg.sensitivity) {
                var beatTime = (n * hopSize) / sampleRate;
                beats.push(Math.round(beatTime * 1000) / 1000);
                lastBeatFrame = n;
                if (beats.length >= cfg.maxBeats) {
                    break;
                }
            }
        }

        return beats;
    }

    function estimateBpmFromBeats(beats) {
        if (!beats || beats.length < 3) {
            return 0;
        }
        var intervals = [];
        for (var i = 1; i < beats.length; i++) {
            var diff = beats[i] - beats[i - 1];
            if (diff >= 0.25 && diff <= 2.0) {
                intervals.push(diff);
            }
        }
        if (intervals.length === 0) {
            return 0;
        }
        intervals.sort(function (a, b) {
            return a - b;
        });
        var mid = Math.floor(intervals.length / 2);
        var medianInterval = intervals.length % 2 === 1
            ? intervals[mid]
            : (intervals[mid - 1] + intervals[mid]) / 2;

        var bpm = 60 / medianInterval;
        while (bpm < 70 && bpm > 0) {
            bpm *= 2;
        }
        while (bpm > 180) {
            bpm /= 2;
        }
        return Math.round(bpm);
    }

    function selectBeatCuts(beats, beatsPerCut) {
        if (!beats || beats.length === 0) {
            return [];
        }
        var stride = Math.max(1, parseInt(beatsPerCut, 10) || 1);
        if (stride === 1) {
            return beats.slice(0);
        }
        var selected = [];
        for (var i = 0; i < beats.length; i += stride) {
            selected.push(beats[i]);
        }
        return selected;
    }

    // ------------------------------------------------------------------------
    // 5. Pemetaan Timestamp Media Sumber -> Timestamp Timeline Sequence
    // ------------------------------------------------------------------------
    function mapSourceRegionsToTimeline(sourceRegions, clipInfo) {
        if (!clipInfo) {
            return sourceRegions;
        }
        var inSec = clipInfo.inPointSeconds || 0;
        var outSec = clipInfo.outPointSeconds || (inSec + (clipInfo.durationSeconds || 0));
        var seqStart = clipInfo.startSeconds || 0;
        var mapped = [];

        for (var i = 0; i < sourceRegions.length; i++) {
            var r = sourceRegions[i];
            var clippedStart = Math.max(r.start, inSec);
            var clippedEnd = Math.min(r.end, outSec);
            if (clippedEnd > clippedStart + 0.05) {
                mapped.push({
                    start: Math.round((seqStart + (clippedStart - inSec)) * 1000) / 1000,
                    end: Math.round((seqStart + (clippedEnd - inSec)) * 1000) / 1000
                });
            }
        }
        return mapped;
    }

    function mapSourcePointsToTimeline(sourcePoints, clipInfo) {
        if (!clipInfo) {
            return sourcePoints;
        }
        var inSec = clipInfo.inPointSeconds || 0;
        var outSec = clipInfo.outPointSeconds || (inSec + (clipInfo.durationSeconds || 0));
        var seqStart = clipInfo.startSeconds || 0;
        var mapped = [];

        for (var i = 0; i < sourcePoints.length; i++) {
            var t = sourcePoints[i];
            if (t >= inSec + 0.05 && t <= outSec - 0.05) {
                mapped.push(Math.round((seqStart + (t - inSec)) * 1000) / 1000);
            }
        }
        return mapped;
    }

    // ------------------------------------------------------------------------
    // 6. Entry Point Async untuk File Media Nyata (FFmpeg / WAV Fallback)
    // ------------------------------------------------------------------------
    function runFfmpegSilenceDetect(ffmpegBin, mediaPath, cfg) {
        return new Promise(function (resolve, reject) {
            var args = [
                "-hide_banner",
                "-nostats",
                "-i", mediaPath,
                "-af", "silencedetect=noise=" + cfg.thresholdDb + "dB:d=" + cfg.minSilenceDuration,
                "-f", "null",
                "-"
            ];
            var proc = cp.spawn(ffmpegBin, args, { windowsHide: true });
            var stderr = "";

            proc.stderr.on("data", function (chunk) {
                stderr += chunk.toString();
            });
            proc.on("error", function (err) {
                reject(err);
            });
            proc.on("close", function () {
                var raw = parseFfmpegSilenceOutput(stderr);
                var padded = applyPaddingToSilences(raw, cfg.paddingSeconds, cfg.minRemoveDuration);
                resolve({ regions: padded, engine: "ffmpeg" });
            });
        });
    }

    function decodePcmViaFfmpeg(ffmpegBin, mediaPath, sampleRate) {
        return new Promise(function (resolve, reject) {
            var sr = sampleRate || 22050;
            var args = [
                "-hide_banner",
                "-loglevel", "error",
                "-i", mediaPath,
                "-vn",
                "-ac", "1",
                "-ar", String(sr),
                "-f", "s16le",
                "pipe:1"
            ];
            var proc = cp.spawn(ffmpegBin, args, { windowsHide: true });
            var chunks = [];
            var stderr = "";

            proc.stdout.on("data", function (chunk) {
                chunks.push(chunk);
            });
            proc.stderr.on("data", function (chunk) {
                stderr += chunk.toString();
            });
            proc.on("error", reject);
            proc.on("close", function (code) {
                if (code !== 0 && chunks.length === 0) {
                    return reject(new Error("FFmpeg gagal membaca audio: " + stderr));
                }
                var fullBuf = Buffer.concat(chunks);
                resolve({
                    sampleRate: sr,
                    samples: pcm16BufferToFloat32(fullBuf)
                });
            });
        });
    }

    function analyzeSilencesForFile(mediaPath, opts) {
        var cfg = Object.assign({}, DEFAULT_SILENCE_OPTIONS, opts || {});
        if (!hasNode || !fs) {
            return Promise.reject(new Error("Analisis file audio memerlukan environment CEP Node.js."));
        }
        if (!mediaPath || !fs.existsSync(mediaPath)) {
            return Promise.reject(new Error("File media tidak ditemukan: " + mediaPath));
        }

        var ext = path.extname(mediaPath).toLowerCase();
        var ffmpegBin = findFfmpegPath();

        if (ffmpegBin) {
            return runFfmpegSilenceDetect(ffmpegBin, mediaPath, cfg);
        }

        if (ext === ".wav") {
            return new Promise(function (resolve, reject) {
                try {
                    var buf = fs.readFileSync(mediaPath);
                    var wav = parseWavBuffer(buf);
                    var regions = detectSilencesFromSamples(wav.samples, wav.sampleRate, cfg);
                    resolve({ regions: regions, engine: "wav-js" });
                } catch (err) {
                    reject(err);
                }
            });
        }

        return Promise.reject(
            new Error("FFmpeg belum terpasang untuk membaca file " + ext + ". Install FFmpeg atau gunakan audio .wav.")
        );
    }

    function analyzeBeatsForFile(mediaPath, opts) {
        var cfg = Object.assign({}, DEFAULT_BEAT_OPTIONS, opts || {});
        var beatsPerCut = Math.max(1, parseInt(cfg.beatsPerCut, 10) || 1);

        if (!hasNode || !fs) {
            return Promise.reject(new Error("Analisis beat memerlukan environment CEP Node.js."));
        }
        if (!mediaPath || !fs.existsSync(mediaPath)) {
            return Promise.reject(new Error("File audio musik tidak ditemukan: " + mediaPath));
        }

        var ext = path.extname(mediaPath).toLowerCase();
        var ffmpegBin = findFfmpegPath();

        function buildBeatResult(samples, sampleRate, engine) {
            var allBeats = detectBeatsFromSamples(samples, sampleRate, cfg);
            var bpm = estimateBpmFromBeats(allBeats);
            var cutBeats = selectBeatCuts(allBeats, beatsPerCut);
            return {
                beats: cutBeats,
                allBeats: allBeats,
                bpm: bpm,
                durationSeconds: Math.round((samples.length / sampleRate) * 1000) / 1000,
                engine: engine
            };
        }

        if (ffmpegBin) {
            return decodePcmViaFfmpeg(ffmpegBin, mediaPath, 22050).then(function (pcm) {
                return buildBeatResult(pcm.samples, pcm.sampleRate, "ffmpeg+onset");
            });
        }

        if (ext === ".wav") {
            return new Promise(function (resolve, reject) {
                try {
                    var buf = fs.readFileSync(mediaPath);
                    var wav = parseWavBuffer(buf);
                    resolve(buildBeatResult(wav.samples, wav.sampleRate, "wav-js+onset"));
                } catch (err) {
                    reject(err);
                }
            });
        }

        return Promise.reject(
            new Error("FFmpeg belum terpasang untuk membaca file " + ext + ". Install FFmpeg atau gunakan musik .wav.")
        );
    }

    return {
        DEFAULT_SILENCE_OPTIONS: DEFAULT_SILENCE_OPTIONS,
        DEFAULT_BEAT_OPTIONS: DEFAULT_BEAT_OPTIONS,
        findFfmpegPath: findFfmpegPath,
        parseWavBuffer: parseWavBuffer,
        detectSilencesFromSamples: detectSilencesFromSamples,
        applyPaddingToSilences: applyPaddingToSilences,
        parseFfmpegSilenceOutput: parseFfmpegSilenceOutput,
        detectBeatsFromSamples: detectBeatsFromSamples,
        estimateBpmFromBeats: estimateBpmFromBeats,
        selectBeatCuts: selectBeatCuts,
        mapSourceRegionsToTimeline: mapSourceRegionsToTimeline,
        mapSourcePointsToTimeline: mapSourcePointsToTimeline,
        analyzeSilencesForFile: analyzeSilencesForFile,
        analyzeBeatsForFile: analyzeBeatsForFile,
        analyzeSongBeats: analyzeBeatsForFile
    };
});
