"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const HOST_JSX_PATH = path.resolve(__dirname, "..", "host", "index.jsx");
const hostCode = fs.readFileSync(HOST_JSX_PATH, "utf8");

function stripCommentsAndStrings(src) {
    return src
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/\/\/.*$/gm, "")
        .replace(/"(?:\\.|[^"\\])*"/g, '""')
        .replace(/'(?:\\.|[^'\\])*'/g, "''");
}

function createMockPremiereContext(options = {}) {
    const TICKS_PER_SECOND = 254016000000;
    const razoredPoints = [];
    const removedClips = [];
    const overwrittenClips = [];
    const importedPaths = [];
    const mutedTracks = [];
    const markers = [];
    const transitionsAdded = [];

    function makeProjectItem(mediaPath, durationSec = 10) {
        let inTicks = 0;
        let outTicks = Math.round(durationSec * TICKS_PER_SECOND);
        return {
            type: 1,
            isSequence: () => false,
            getMediaPath: () => mediaPath,
            setInPoint: (ticksStr) => { inTicks = Number(ticksStr); },
            setOutPoint: (ticksStr) => { outTicks = Number(ticksStr); },
            getOutPoint: () => ({ seconds: durationSec }),
            _getInOutSeconds: () => ({
                inSec: inTicks / TICKS_PER_SECOND,
                outSec: outTicks / TICKS_PER_SECOND
            })
        };
    }

    function makeClip(name, startSec, endSec, mediaPath, initialScale = 100) {
        let scaleVal = initialScale;
        const projItem = makeProjectItem(mediaPath, Math.max(10, endSec - startSec));
        return {
            name,
            start: { seconds: startSec },
            end: { seconds: endSec },
            inPoint: { seconds: 0 },
            outPoint: { seconds: endSec - startSec },
            projectItem: projItem,
            isSelected: () => false,
            move(delta) {
                const d = typeof delta === "number" ? delta : delta.seconds;
                this.start.seconds += d;
                this.end.seconds += d;
            },
            remove(inRipple, inAlign) {
                removedClips.push({ name: this.name, inRipple, inAlign });
                this._removed = true;
            },
            components: {
                numItems: 1,
                0: {
                    matchName: "ADBE Motion",
                    displayName: "Motion",
                    properties: {
                        numItems: 1,
                        0: {
                            matchName: "ADBE Scale",
                            displayName: "Scale",
                            getValue: () => scaleVal,
                            setValue: (v) => { scaleVal = v; }
                        }
                    }
                }
            },
            _getScale: () => scaleVal
        };
    }

    const vClips = options.singleVideo
        ? [makeClip("LongVideo", 0, 10.0, "/media/long.mp4")]
        : [
            makeClip("Clip1", 0, 2.0, "/media/video1.mp4"),
            makeClip("Clip2", 2.0, 4.0, "/media/video2.mp4"),
            makeClip("Clip3", 5.5, 8.0, "/media/video3.mp4") // ada gap [4.0..5.5]
        ];
    const aClips = [
        makeClip("Audio1", 0, 2.0, "/media/video.mp4"),
        makeClip("Audio2", 2.0, 4.0, "/media/video.mp4"),
        makeClip("Audio3", 5.5, 8.0, "/media/video.mp4")
    ];
    const a2Clips = [];
    const rootChildren = [];

    function toCollection(arr) {
        const obj = {};
        Object.defineProperty(obj, "numItems", { get: () => arr.length });
        return new Proxy(obj, {
            get(target, prop) {
                if (prop === "numItems") return arr.length;
                if (typeof prop === "string" && /^\d+$/.test(prop)) return arr[Number(prop)];
                return target[prop];
            }
        });
    }

    function makeTrack(clipsArr, trackName) {
        return {
            clips: toCollection(clipsArr),
            isLocked: () => false,
            setMute: (v) => { mutedTracks.push({ trackName, muted: v }); },
            overwriteClip(item, timeVal) {
                const sec = typeof timeVal === "number" ? timeVal : timeVal.seconds;
                const io = item._getInOutSeconds ? item._getInOutSeconds() : { inSec: 0, outSec: 1 };
                overwrittenClips.push({ trackName, mediaPath: item.getMediaPath(), startSec: sec, inSec: io.inSec, outSec: io.outSec });
                clipsArr.push(makeClip("Placed_" + clipsArr.length, sec, sec + Math.max(0.5, io.outSec - io.inSec), item.getMediaPath()));
            }
        };
    }

    function toTracks(list) {
        const obj = {};
        return new Proxy(obj, {
            get(target, prop) {
                if (prop === "numTracks") return list.length;
                if (typeof prop === "string" && /^\d+$/.test(prop)) return list[Number(prop)];
                return target[prop];
            }
        });
    }

    let playheadTicks = 0;
    const seq = {
        name: "Main Edit",
        sequenceID: "seq-001",
        timebase: String(TICKS_PER_SECOND / 30),
        end: String(8 * TICKS_PER_SECOND),
        videoTracks: toTracks([makeTrack(vClips, "V1")]),
        audioTracks: toTracks([makeTrack(aClips, "A1"), makeTrack(a2Clips, "A2")]),
        setPlayerPosition(ticksStr) {
            playheadTicks = Number(ticksStr);
        },
        clone() {
            const cloned = Object.assign({}, seq, {
                name: seq.name + " Copy",
                sequenceID: "seq-002"
            });
            sequencesList.push(cloned);
            activeSeq = cloned;
        },
        markers: {
            createMarker(t) {
                const m = { start: t, name: "", comments: "" };
                markers.push(m);
                return m;
            }
        }
    };

    const sequencesList = [seq];
    let activeSeq = seq;

    const qeTrackMock = {
        razor(tc) {
            razoredPoints.push(tc);
        },
        numItems: 3,
        getItemAt(idx) {
            return {
                type: "Clip",
                addTransition(trans, isStart, frames) {
                    transitionsAdded.push({ idx, trans, isStart, frames });
                }
            };
        }
    };

    const ctx = vm.createContext({
        $: {},
        Time: function () { this.seconds = 0; },
        app: {
            enableQE: () => true,
            getCurrentProjectViewSelection: () => options.projectSelection || [],
            project: {
                get activeSequence() { return activeSeq; },
                rootItem: {
                    children: toCollection(rootChildren)
                },
                importFiles(paths) {
                    for (const p of paths) {
                        importedPaths.push(p);
                        rootChildren.push(makeProjectItem(p, 30));
                    }
                    return true;
                },
                sequences: new Proxy({}, {
                    get(_, prop) {
                        if (prop === "numSequences") return sequencesList.length;
                        if (typeof prop === "string" && /^\d+$/.test(prop)) return sequencesList[Number(prop)];
                        return undefined;
                    }
                }),
                openSequence(id) {
                    const found = sequencesList.find((s) => s.sequenceID === id);
                    if (found) activeSeq = found;
                }
            }
        },
        qe: {
            project: {
                getActiveSequence: () => ({
                    CTI: {
                        get timecode() {
                            const sec = playheadTicks / TICKS_PER_SECOND;
                            return `TC:${sec.toFixed(3)}`;
                        }
                    },
                    getVideoTrackAt: () => qeTrackMock,
                    getAudioTrackAt: () => qeTrackMock
                }),
                getAudioTransitionByName: (name) => ({ name })
            }
        }
    });

    vm.runInContext(hostCode, ctx);
    return {
        ctx, vClips, aClips, a2Clips,
        razoredPoints, removedClips, overwrittenClips,
        importedPaths, mutedTracks, markers, transitionsAdded
    };
}

test("host/index.jsx mematuhi sintaks ES3 murni (tanpa let, const, arrow, template literal)", () => {
    const cleaned = stripCommentsAndStrings(hostCode);
    assert.equal(/\blet\b/.test(cleaned), false, "Ditemukan keyword ES6 'let'");
    assert.equal(/\bconst\b/.test(cleaned), false, "Ditemukan keyword ES6 'const'");
    assert.equal(/=>/.test(cleaned), false, "Ditemukan arrow function ES6 '=>'");
    assert.equal(/`/.test(cleaned), false, "Ditemukan template literal ES6");
    assert.equal(/\bclass\s+[A-Za-z_]/.test(cleaned), false, "Ditemukan keyword ES6 'class'");
});

test("$._AutoEdit.getSequenceInfo mengembalikan info sequence dan klip aktif", () => {
    const { ctx } = createMockPremiereContext();
    const res = JSON.parse(ctx.$._AutoEdit.getSequenceInfo());

    assert.equal(res.ok, true);
    assert.equal(res.data.name, "Main Edit");
    assert.equal(res.data.fps, 30);
    assert.equal(res.data.videoClipCount, 3);
    assert.equal(res.data.primaryClip.mediaPath, "/media/video.mp4");
});

test("$._AutoEdit.applyCutRegions menduplikasi sequence, memotong & menghapus interval hening", () => {
    const { ctx, razoredPoints, removedClips } = createMockPremiereContext();
    const payload = JSON.stringify({
        removeRegions: [{ start: 2.0, end: 4.0 }],
        duplicateSequence: true,
        rippleClose: true
    });
    const res = JSON.parse(ctx.$._AutoEdit.applyCutRegions(payload));

    assert.equal(res.ok, true);
    assert.equal(res.data.sequenceName, "Main Edit - AutoEdit");
    assert.equal(res.data.regionsRemoved, 1);
    assert.equal(res.data.savedSeconds, 2);
    assert.ok(razoredPoints.length >= 2);
    assert.ok(removedClips.some((c) => c.name === "Clip2" && c.inRipple === true));
});

test("$._AutoEdit.applyAutoPunchIn menerapkan zoom bergantian 100% / 112%", () => {
    const { ctx, vClips } = createMockPremiereContext();
    const res = JSON.parse(ctx.$._AutoEdit.applyAutoPunchIn(JSON.stringify({ zoomScale: 112 })));

    assert.equal(res.ok, true);
    assert.equal(res.data.processedClips, 3);
    assert.equal(res.data.zoomedClips, 1);
    assert.equal(vClips[0]._getScale(), 100);
    assert.equal(vClips[1]._getScale(), 112);
    assert.equal(vClips[2]._getScale(), 100);
});

test("$._AutoEdit.applyBeatSync menambahkan beat markers dan memotong video", () => {
    const { ctx, markers, razoredPoints } = createMockPremiereContext();
    const res = JSON.parse(ctx.$._AutoEdit.applyBeatSync(JSON.stringify({
        beatTimes: [0.5, 1.0, 1.5],
        addMarkers: true,
        cutVideo: true,
        duplicateSequence: false
    })));

    assert.equal(res.ok, true);
    assert.equal(res.data.markersAdded, 3);
    assert.equal(res.data.cutsMade, 3);
    assert.equal(markers.length, 3);
    assert.equal(razoredPoints.length, 3);
});

test("$._AutoEdit.closeGapsAndSmooth menutup celah kosong dan menambahkan transisi audio", () => {
    const { ctx, vClips, transitionsAdded } = createMockPremiereContext();
    const res = JSON.parse(ctx.$._AutoEdit.closeGapsAndSmooth(JSON.stringify({
        addTransitions: true,
        transitionFrames: 4
    })));

    assert.equal(res.ok, true);
    assert.equal(res.data.gapsClosed, 1);
    assert.equal(res.data.totalGapSeconds, 1.5);
    assert.ok(Math.abs(vClips[2].start.seconds - 4.0) < 0.01);
    assert.ok(transitionsAdded.length > 0);
});

test("$._AutoEdit.autoBeatVideo (Montage) mengimpor lagu, menyusun klip sesuai beat, mute A1, dan pasang beat markers", () => {
    const {
        ctx, overwrittenClips, importedPaths, mutedTracks, markers
    } = createMockPremiereContext();

    const res = JSON.parse(ctx.$._AutoEdit.autoBeatVideo(JSON.stringify({
        songPath: "/music/hype-track.mp3",
        beatTimes: [1.0, 2.0, 3.0, 4.0],
        songDuration: 5.0,
        bpm: 120,
        addMarkers: true,
        pulseZoom: true,
        duplicateSequence: true
    })));

    assert.equal(res.ok, true);
    assert.equal(res.data.mode, "montage");
    assert.equal(res.data.sequenceName, "Main Edit - BeatVideo");
    assert.equal(res.data.clipsArranged, 5); // [0..1], [1..2], [2..3], [3..4], [4..5]
    assert.equal(res.data.markersAdded, 4);
    assert.equal(res.data.songImported, true);
    assert.equal(res.data.songPlaced, true);
    assert.equal(res.data.bpm, 120);
    assert.deepEqual(importedPaths, ["/music/hype-track.mp3"]);
    assert.ok(overwrittenClips.some((c) => c.trackName === "A2" && c.mediaPath === "/music/hype-track.mp3" && c.startSec === 0));
    assert.ok(mutedTracks.some((t) => t.trackName === "A1" && t.muted === 1));
    assert.ok(markers[0].comments.includes("120 BPM"));
});

test("$._AutoEdit.autoBeatVideo (Single Video) memotong 1 video panjang di V1 mengikuti beat lagu", () => {
    const { ctx, razoredPoints, markers } = createMockPremiereContext({ singleVideo: true });

    const res = JSON.parse(ctx.$._AutoEdit.autoBeatVideo(JSON.stringify({
        songPath: "/music/beat.wav",
        beatTimes: [0.5, 1.5, 2.5],
        songDuration: 4.0,
        bpm: 120,
        addMarkers: true,
        pulseZoom: true,
        duplicateSequence: false
    })));

    assert.equal(res.ok, true);
    assert.equal(res.data.mode, "cut");
    assert.equal(res.data.cutsMade, 3);
    assert.equal(res.data.markersAdded, 3);
    assert.equal(res.data.songPlaced, true);
    assert.equal(razoredPoints.length, 3);
    assert.equal(markers.length, 3);
});
