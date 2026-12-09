/* ============================================================================
 * AutoEdit 1-Klik - Adobe Premiere Pro ExtendScript Host Engine (ES3 Strict)
 * ============================================================================
 * Kompatibel dengan Adobe Premiere Pro CC 2020 - 2026+ (CEP 9 - 12).
 * Seluruh kode mematuhi standar ES3 (tanpa let/const/arrow/JSON bawaan).
 * ========================================================================== */

if (typeof $._AutoEdit === "undefined") {
    $._AutoEdit = {};
}

(function (ns) {
    var TICKS_PER_SECOND = 254016000000;

    // ------------------------------------------------------------------------
    // ES3 JSON Serializer & Parser (Premiere Pro ExtendScript tidak punya JSON)
    // ------------------------------------------------------------------------
    function escapeString(str) {
        return String(str)
            .replace(/\\/g, "\\\\")
            .replace(/"/g, '\\"')
            .replace(/\n/g, "\\n")
            .replace(/\r/g, "\\r")
            .replace(/\t/g, "\\t");
    }

    function stringifyJSON(val) {
        if (val === null || typeof val === "undefined") {
            return "null";
        }
        var t = typeof val;
        if (t === "number") {
            return isFinite(val) ? String(val) : "null";
        }
        if (t === "boolean") {
            return val ? "true" : "false";
        }
        if (t === "string") {
            return '"' + escapeString(val) + '"';
        }
        if (val instanceof Array) {
            var arrParts = [];
            for (var i = 0; i < val.length; i++) {
                arrParts.push(stringifyJSON(val[i]));
            }
            return "[" + arrParts.join(",") + "]";
        }
        if (t === "object") {
            var objParts = [];
            for (var k in val) {
                if (val.hasOwnProperty(k) && typeof val[k] !== "function" && typeof val[k] !== "undefined") {
                    objParts.push('"' + escapeString(k) + '":' + stringifyJSON(val[k]));
                }
            }
            return "{" + objParts.join(",") + "}";
        }
        return "null";
    }

    function parseJSON(str) {
        if (!str || typeof str !== "string") {
            return {};
        }
        try {
            return eval("(" + str + ")");
        } catch (e) {
            return {};
        }
    }

    // ------------------------------------------------------------------------
    // Helper Premiere Pro DOM & Time Utilities
    // ------------------------------------------------------------------------
    function okResponse(data) {
        return stringifyJSON({ ok: true, data: data });
    }

    function errResponse(message) {
        return stringifyJSON({ ok: false, error: String(message) });
    }

    function getActiveSeq() {
        if (typeof app === "undefined" || !app.project) {
            return null;
        }
        return app.project.activeSequence || null;
    }

    function getSequenceFPS(seq) {
        try {
            var tb = parseFloat(seq.timebase);
            if (tb && tb > 0) {
                return TICKS_PER_SECOND / tb;
            }
        } catch (e) {}
        return 30;
    }

    function secondsToTicksString(seconds) {
        var ticks = Math.round(seconds * TICKS_PER_SECOND);
        if (ticks < 0) {
            ticks = 0;
        }
        return String(ticks);
    }

    function snapToFrame(seconds, fps) {
        if (!fps || fps <= 0) {
            fps = 30;
        }
        return Math.round(seconds * fps) / fps;
    }

    function ensureQE() {
        try {
            app.enableQE();
            if (typeof qe !== "undefined" && qe.project) {
                return qe.project.getActiveSequence();
            }
        } catch (e) {}
        return null;
    }

    function getTimecodeAtSeconds(seq, qeSeq, seconds) {
        var ticksStr = secondsToTicksString(seconds);
        seq.setPlayerPosition(ticksStr);
        return qeSeq.CTI.timecode;
    }

    function extractClipInfo(clip, trackType, trackIndex, clipIndex) {
        var mediaPath = "";
        var itemName = clip.name || "";
        try {
            if (clip.projectItem && typeof clip.projectItem.getMediaPath === "function") {
                mediaPath = clip.projectItem.getMediaPath() || "";
            }
        } catch (e) {}

        var startSec = clip.start ? clip.start.seconds : 0;
        var endSec = clip.end ? clip.end.seconds : 0;
        var inSec = clip.inPoint ? clip.inPoint.seconds : 0;
        var outSec = clip.outPoint ? clip.outPoint.seconds : (endSec - startSec);
        var isSelected = false;
        try {
            isSelected = (typeof clip.isSelected === "function") ? !!clip.isSelected() : false;
        } catch (e2) {}

        return {
            name: itemName,
            mediaPath: mediaPath,
            trackType: trackType,
            trackIndex: trackIndex,
            clipIndex: clipIndex,
            startSeconds: startSec,
            endSeconds: endSec,
            durationSeconds: endSec - startSec,
            inPointSeconds: inSec,
            outPointSeconds: outSec,
            isSelected: isSelected
        };
    }

    function collectTrackClips(tracks, trackType) {
        var result = [];
        if (!tracks) {
            return result;
        }
        for (var t = 0; t < tracks.numTracks; t++) {
            var track = tracks[t];
            if (!track || !track.clips) {
                continue;
            }
            for (var c = 0; c < track.clips.numItems; c++) {
                var clip = track.clips[c];
                if (clip) {
                    result.push(extractClipInfo(clip, trackType, t, c));
                }
            }
        }
        return result;
    }

    // ------------------------------------------------------------------------
    // 1. Inspeksi Sequence Aktif
    // ------------------------------------------------------------------------
    ns.getSequenceInfo = function () {
        try {
            var seq = getActiveSeq();
            if (!seq) {
                return errResponse("Tidak ada Sequence aktif. Buka timeline/sequence terlebih dahulu di Premiere Pro.");
            }

            var fps = getSequenceFPS(seq);
            var videoClips = collectTrackClips(seq.videoTracks, "video");
            var audioClips = collectTrackClips(seq.audioTracks, "audio");

            // Pilih klip audio utama untuk analisis silence (prioritas: klip terpilih -> A1 -> V1)
            var primaryAudioClip = null;
            var musicClip = null;
            var i;

            for (i = 0; i < audioClips.length; i++) {
                if (audioClips[i].isSelected && audioClips[i].mediaPath) {
                    primaryAudioClip = audioClips[i];
                    break;
                }
            }
            if (!primaryAudioClip) {
                for (i = 0; i < audioClips.length; i++) {
                    if (audioClips[i].trackIndex === 0 && audioClips[i].mediaPath) {
                        primaryAudioClip = audioClips[i];
                        break;
                    }
                }
            }
            if (!primaryAudioClip) {
                for (i = 0; i < videoClips.length; i++) {
                    if (videoClips[i].mediaPath) {
                        primaryAudioClip = videoClips[i];
                        break;
                    }
                }
            }

            // Pilih klip musik untuk beat sync (prioritas: A2 terpilih -> A2 -> A1)
            for (i = 0; i < audioClips.length; i++) {
                if (audioClips[i].trackIndex >= 1 && audioClips[i].mediaPath) {
                    musicClip = audioClips[i];
                    break;
                }
            }
            if (!musicClip) {
                musicClip = primaryAudioClip;
            }

            var seqEnd = 0;
            try {
                if (seq.end) {
                    seqEnd = parseFloat(seq.end) / TICKS_PER_SECOND;
                }
            } catch (e) {}

            return okResponse({
                name: seq.name || "Untitled Sequence",
                sequenceID: seq.sequenceID || "",
                fps: Math.round(fps * 1000) / 1000,
                durationSeconds: seqEnd,
                videoTrackCount: seq.videoTracks ? seq.videoTracks.numTracks : 0,
                audioTrackCount: seq.audioTracks ? seq.audioTracks.numTracks : 0,
                videoClipCount: videoClips.length,
                audioClipCount: audioClips.length,
                primaryClip: primaryAudioClip,
                musicClip: musicClip,
                videoClips: videoClips,
                audioClips: audioClips
            });
        } catch (err) {
            return errResponse("Gagal membaca sequence: " + err.message);
        }
    };

    // ------------------------------------------------------------------------
    // 2. Duplikasi Sequence (Non-Destruktif)
    // ------------------------------------------------------------------------
    function cloneSequenceInternal(seq, suffix) {
        if (!seq || typeof seq.clone !== "function") {
            return seq;
        }
        var originalName = seq.name || "Sequence";
        var existingIds = {};
        var i;
        if (app.project && app.project.sequences) {
            for (i = 0; i < app.project.sequences.numSequences; i++) {
                existingIds[app.project.sequences[i].sequenceID] = true;
            }
        }

        seq.clone();

        var clonedSeq = null;
        if (app.project && app.project.sequences) {
            for (i = 0; i < app.project.sequences.numSequences; i++) {
                var candidate = app.project.sequences[i];
                if (!existingIds[candidate.sequenceID]) {
                    clonedSeq = candidate;
                    break;
                }
            }
        }

        if (clonedSeq) {
            try {
                clonedSeq.name = originalName + (suffix || " - AutoEdit");
            } catch (e1) {}
            try {
                app.project.openSequence(clonedSeq.sequenceID);
            } catch (e2) {}
            return clonedSeq;
        }
        return getActiveSeq() || seq;
    }

    ns.cloneActiveSequence = function (suffix) {
        try {
            var seq = getActiveSeq();
            if (!seq) {
                return errResponse("Tidak ada Sequence aktif.");
            }
            var cloned = cloneSequenceInternal(seq, suffix || " - AutoEdit");
            return okResponse({
                name: cloned.name,
                sequenceID: cloned.sequenceID
            });
        } catch (err) {
            return errResponse("Gagal menduplikasi sequence: " + err.message);
        }
    };

    // ------------------------------------------------------------------------
    // 3. Auto-Cut Silence (Razor + Ripple Delete Aman)
    // ------------------------------------------------------------------------
    function razorAllUnlockedTracksAtTime(seq, qeSeq, seconds, maxVideoTracks, maxAudioTracks) {
        var tc = getTimecodeAtSeconds(seq, qeSeq, seconds);
        var i;
        var vCount = Math.min(seq.videoTracks.numTracks, maxVideoTracks);
        var aCount = Math.min(seq.audioTracks.numTracks, maxAudioTracks);

        for (i = 0; i < vCount; i++) {
            try {
                if (!seq.videoTracks[i].isLocked()) {
                    var qeVTrack = qeSeq.getVideoTrackAt(i);
                    if (qeVTrack) {
                        qeVTrack.razor(tc);
                    }
                }
            } catch (e1) {}
        }
        for (i = 0; i < aCount; i++) {
            try {
                if (!seq.audioTracks[i].isLocked()) {
                    var qeATrack = qeSeq.getAudioTrackAt(i);
                    if (qeATrack) {
                        qeATrack.razor(tc);
                    }
                }
            } catch (e2) {}
        }
    }

    function findClipsInInterval(tracks, startSec, endSec, maxTracks) {
        var found = [];
        var count = Math.min(tracks.numTracks, maxTracks);
        for (var t = 0; t < count; t++) {
            var track = tracks[t];
            if (!track || !track.clips) {
                continue;
            }
            try {
                if (track.isLocked()) {
                    continue;
                }
            } catch (e) {}

            for (var c = track.clips.numItems - 1; c >= 0; c--) {
                var clip = track.clips[c];
                if (!clip || !clip.start || !clip.end) {
                    continue;
                }
                var mid = (clip.start.seconds + clip.end.seconds) / 2;
                if (mid >= startSec && mid <= endSec) {
                    found.push({ clip: clip, trackIndex: t });
                }
            }
        }
        return found;
    }

    ns.applyCutRegions = function (payloadJson) {
        try {
            var payload = parseJSON(payloadJson);
            var removeRegions = payload.removeRegions || [];
            var duplicateSeq = payload.duplicateSequence !== false;
            var rippleClose = payload.rippleClose !== false;

            var seq = getActiveSeq();
            if (!seq) {
                return errResponse("Tidak ada Sequence aktif.");
            }
            if (removeRegions.length === 0) {
                return okResponse({
                    cutsApplied: 0,
                    regionsRemoved: 0,
                    savedSeconds: 0,
                    sequenceName: seq.name
                });
            }

            if (duplicateSeq) {
                seq = cloneSequenceInternal(seq, " - AutoEdit");
            }

            var qeSeq = ensureQE();
            if (!qeSeq) {
                return errResponse("QE DOM tidak tersedia di Premiere Pro. Pastikan sequence sedang terbuka.");
            }

            var fps = getSequenceFPS(seq);
            var frameDur = 1 / fps;

            // Normalisasi & snap ke frame, urutkan ascending lalu proses descending
            var normalized = [];
            var i;
            for (i = 0; i < removeRegions.length; i++) {
                var rStart = snapToFrame(removeRegions[i].start, fps);
                var rEnd = snapToFrame(removeRegions[i].end, fps);
                if (rEnd - rStart >= frameDur * 2) {
                    normalized.push({ start: rStart, end: rEnd });
                }
            }

            normalized.sort(function (a, b) {
                return a.start - b.start;
            });

            // Kumpulkan seluruh titik potong unik secara descending (kanan ke kiri)
            var cutPoints = [];
            for (i = normalized.length - 1; i >= 0; i--) {
                cutPoints.push(normalized[i].end);
                cutPoints.push(normalized[i].start);
            }

            var maxV = seq.videoTracks ? seq.videoTracks.numTracks : 0;
            var maxA = seq.audioTracks ? seq.audioTracks.numTracks : 0;

            var cutsMade = 0;
            var lastCut = -1;
            for (i = 0; i < cutPoints.length; i++) {
                var cp = cutPoints[i];
                if (cp > frameDur && Math.abs(cp - lastCut) >= frameDur) {
                    razorAllUnlockedTracksAtTime(seq, qeSeq, cp, maxV, maxA);
                    lastCut = cp;
                    cutsMade++;
                }
            }

            // Hapus bagian hening dari kanan ke kiri agar timestamp kiri tidak bergeser
            var regionsRemoved = 0;
            var savedSeconds = 0;

            for (i = normalized.length - 1; i >= 0; i--) {
                var reg = normalized[i];
                var vMatches = findClipsInInterval(seq.videoTracks, reg.start, reg.end, maxV);
                var aMatches = findClipsInInterval(seq.audioTracks, reg.start, reg.end, maxA);

                if (vMatches.length === 0 && aMatches.length === 0) {
                    continue;
                }

                var j;
                if (rippleClose) {
                    if (vMatches.length > 0) {
                        // Hapus semua klip audio di interval ini non-ripple dulu
                        for (j = 0; j < aMatches.length; j++) {
                            try { aMatches[j].clip.remove(false, false); } catch (eA) {}
                        }
                        // Hapus klip video tambahan non-ripple
                        for (j = 1; j < vMatches.length; j++) {
                            try { vMatches[j].clip.remove(false, false); } catch (eV) {}
                        }
                        // Ripple delete pada klip video utama agar semua track merapat sinkron
                        try {
                            vMatches[0].clip.remove(true, true);
                        } catch (eVP) {}
                    } else {
                        // Timeline hanya audio (podcast/voiceover)
                        for (j = 1; j < aMatches.length; j++) {
                            try { aMatches[j].clip.remove(false, false); } catch (eA2) {}
                        }
                        try {
                            aMatches[0].clip.remove(true, false);
                        } catch (eAP) {}
                    }
                } else {
                    for (j = 0; j < aMatches.length; j++) {
                        try { aMatches[j].clip.remove(false, false); } catch (e1) {}
                    }
                    for (j = 0; j < vMatches.length; j++) {
                        try { vMatches[j].clip.remove(false, false); } catch (e2) {}
                    }
                }

                regionsRemoved++;
                savedSeconds += (reg.end - reg.start);
            }

            return okResponse({
                cutsApplied: cutsMade,
                regionsRemoved: regionsRemoved,
                savedSeconds: Math.round(savedSeconds * 100) / 100,
                sequenceName: seq.name
            });
        } catch (err) {
            return errResponse("Gagal memotong bagian hening: " + err.message);
        }
    };

    // ------------------------------------------------------------------------
    // 4. Auto Punch-In (Dynamic Talking-Head Zoom)
    // ------------------------------------------------------------------------
    function findMotionScaleProperty(clip) {
        if (!clip || !clip.components) {
            return null;
        }
        for (var i = 0; i < clip.components.numItems; i++) {
            var comp = clip.components[i];
            if (!comp) {
                continue;
            }
            var mName = comp.matchName || "";
            var dName = comp.displayName || "";
            if (mName === "ADBE Motion" || dName === "Motion") {
                for (var p = 0; p < comp.properties.numItems; p++) {
                    var prop = comp.properties[p];
                    if (!prop) {
                        continue;
                    }
                    var pMatch = prop.matchName || "";
                    var pName = prop.displayName || "";
                    if (pMatch === "ADBE Scale" || pName === "Scale") {
                        return prop;
                    }
                }
            }
        }
        return null;
    }

    ns.applyAutoPunchIn = function (payloadJson) {
        try {
            var payload = parseJSON(payloadJson);
            var zoomScale = (typeof payload.zoomScale === "number") ? payload.zoomScale : 112;
            var baseScale = (typeof payload.baseScale === "number") ? payload.baseScale : 100;
            var minDuration = (typeof payload.minClipDuration === "number") ? payload.minClipDuration : 0.4;
            var trackIndex = (typeof payload.trackIndex === "number") ? payload.trackIndex : 0;

            var seq = getActiveSeq();
            if (!seq) {
                return errResponse("Tidak ada Sequence aktif.");
            }
            if (!seq.videoTracks || seq.videoTracks.numTracks <= trackIndex) {
                return errResponse("Track video V" + (trackIndex + 1) + " tidak ditemukan.");
            }

            var vTrack = seq.videoTracks[trackIndex];
            if (!vTrack.clips || vTrack.clips.numItems === 0) {
                return errResponse("Tidak ada klip video di track V" + (trackIndex + 1) + ".");
            }

            // Cek apakah user menyeleksi klip tertentu
            var selectedOnly = false;
            var i;
            for (i = 0; i < vTrack.clips.numItems; i++) {
                try {
                    if (vTrack.clips[i].isSelected()) {
                        selectedOnly = true;
                        break;
                    }
                } catch (eSel) {}
            }

            var zoomedCount = 0;
            var processedCount = 0;
            var shouldZoom = false;

            for (i = 0; i < vTrack.clips.numItems; i++) {
                var clip = vTrack.clips[i];
                if (!clip) {
                    continue;
                }
                if (selectedOnly) {
                    try {
                        if (!clip.isSelected()) {
                            continue;
                        }
                    } catch (eSel2) {}
                }

                var dur = (clip.end && clip.start) ? (clip.end.seconds - clip.start.seconds) : 0;
                if (dur < minDuration) {
                    continue;
                }

                var scaleProp = findMotionScaleProperty(clip);
                if (scaleProp) {
                    var targetScale = shouldZoom ? zoomScale : baseScale;
                    scaleProp.setValue(targetScale, true);
                    if (shouldZoom) {
                        zoomedCount++;
                    }
                    shouldZoom = !shouldZoom;
                    processedCount++;
                }
            }

            return okResponse({
                processedClips: processedCount,
                zoomedClips: zoomedCount,
                zoomScale: zoomScale,
                baseScale: baseScale
            });
        } catch (err) {
            return errResponse("Gagal menerapkan Auto Punch-In: " + err.message);
        }
    };

    // ------------------------------------------------------------------------
    // 5. Auto Beat-Sync (Markers + Potong Klip V1 Mengikuti Ketukan Musik)
    // ------------------------------------------------------------------------
    ns.applyBeatSync = function (payloadJson) {
        try {
            var payload = parseJSON(payloadJson);
            var beatTimes = payload.beatTimes || [];
            var addMarkers = payload.addMarkers !== false;
            var cutVideo = payload.cutVideo !== false;
            var duplicateSeq = payload.duplicateSequence === true;

            var seq = getActiveSeq();
            if (!seq) {
                return errResponse("Tidak ada Sequence aktif.");
            }
            if (beatTimes.length === 0) {
                return errResponse("Tidak ada ketukan (beat) yang terdeteksi.");
            }

            if (duplicateSeq) {
                seq = cloneSequenceInternal(seq, " - BeatSync");
            }

            var fps = getSequenceFPS(seq);
            var frameDur = 1 / fps;

            var markersAdded = 0;
            var i;
            if (addMarkers && seq.markers) {
                for (i = 0; i < beatTimes.length; i++) {
                    var t = snapToFrame(beatTimes[i], fps);
                    try {
                        var marker = seq.markers.createMarker(t);
                        if (marker) {
                            marker.name = "Beat " + (i + 1);
                            marker.comments = "AutoEdit 1-Klik Beat Marker";
                            markersAdded++;
                        }
                    } catch (eM) {}
                }
            }

            var cutsMade = 0;
            if (cutVideo && seq.videoTracks && seq.videoTracks.numTracks > 0) {
                var qeSeq = ensureQE();
                if (qeSeq) {
                    var qeV0 = qeSeq.getVideoTrackAt(0);
                    if (qeV0 && !seq.videoTracks[0].isLocked()) {
                        var sorted = beatTimes.slice(0).sort(function (a, b) {
                            return b - a; // Kanan ke kiri
                        });
                        var lastCut = -1;
                        for (i = 0; i < sorted.length; i++) {
                            var bt = snapToFrame(sorted[i], fps);
                            if (bt > frameDur && Math.abs(bt - lastCut) >= frameDur * 2) {
                                var tc = getTimecodeAtSeconds(seq, qeSeq, bt);
                                try {
                                    qeV0.razor(tc);
                                    cutsMade++;
                                    lastCut = bt;
                                } catch (eR) {}
                            }
                        }
                    }
                }
            }

            return okResponse({
                markersAdded: markersAdded,
                cutsMade: cutsMade,
                sequenceName: seq.name
            });
        } catch (err) {
            return errResponse("Gagal menjalankan Beat Sync: " + err.message);
        }
    };

    // ------------------------------------------------------------------------
    // 5B. Auto Beat Video (Impor Lagu + Susun/Potong Video Otomatis Ikut Beat)
    // ------------------------------------------------------------------------
    function normalizeFilePath(p) {
        if (!p) {
            return "";
        }
        return String(p).replace(/\\/g, "/").toLowerCase();
    }

    function isAudioOnlyPath(p) {
        var norm = normalizeFilePath(p);
        return /\.(mp3|wav|m4a|aac|flac|ogg|aif|aiff|wma)$/.test(norm);
    }

    function findProjectItemByPath(parentItem, targetNormPath) {
        if (!parentItem || !parentItem.children) {
            return null;
        }
        for (var i = 0; i < parentItem.children.numItems; i++) {
            var child = parentItem.children[i];
            if (!child) {
                continue;
            }
            try {
                if (typeof child.getMediaPath === "function") {
                    var mp = normalizeFilePath(child.getMediaPath());
                    if (mp && mp === targetNormPath) {
                        return child;
                    }
                }
            } catch (e1) {}
            if (child.children && child.children.numItems > 0) {
                var nested = findProjectItemByPath(child, targetNormPath);
                if (nested) {
                    return nested;
                }
            }
        }
        return null;
    }

    function importOrFindSongItem(songPath) {
        if (!songPath || !app.project || !app.project.rootItem) {
            return { item: null, imported: false };
        }
        var targetNorm = normalizeFilePath(songPath);
        var existing = findProjectItemByPath(app.project.rootItem, targetNorm);
        if (existing) {
            return { item: existing, imported: false };
        }
        try {
            app.project.importFiles([songPath], true, app.project.rootItem, false);
        } catch (eImp) {}
        var found = findProjectItemByPath(app.project.rootItem, targetNorm);
        return { item: found, imported: !!found };
    }

    function getProjectItemDurationSeconds(item) {
        try {
            if (item && typeof item.getOutPoint === "function") {
                var outPt = item.getOutPoint(4);
                if (outPt && typeof outPt.seconds === "number" && outPt.seconds > 0) {
                    return outPt.seconds;
                }
            }
        } catch (e1) {}
        return 0;
    }

    function getSelectedProjectVideoSources() {
        var sources = [];
        if (typeof app.getCurrentProjectViewSelection !== "function") {
            return sources;
        }
        var sel = null;
        try {
            sel = app.getCurrentProjectViewSelection();
        } catch (e) {}
        if (!sel || !sel.length) {
            return sources;
        }
        for (var i = 0; i < sel.length; i++) {
            var item = sel[i];
            if (!item) {
                continue;
            }
            // Lewati bin/folder (type === 2) atau sequence
            try {
                if (typeof item.isSequence === "function" && item.isSequence()) {
                    continue;
                }
                if (item.type === 2) {
                    continue;
                }
                var mp = typeof item.getMediaPath === "function" ? item.getMediaPath() : "";
                if (!mp || isAudioOnlyPath(mp)) {
                    continue;
                }
                sources.push({
                    projectItem: item,
                    inSeconds: 0,
                    maxDuration: getProjectItemDurationSeconds(item)
                });
            } catch (eItem) {}
        }
        return sources;
    }

    function collectV1VideoSources(seq) {
        var sources = [];
        if (!seq || !seq.videoTracks || seq.videoTracks.numTracks === 0) {
            return sources;
        }
        var vTrack = seq.videoTracks[0];
        if (!vTrack || !vTrack.clips) {
            return sources;
        }
        for (var i = 0; i < vTrack.clips.numItems; i++) {
            var cl = vTrack.clips[i];
            if (!cl || !cl.projectItem) {
                continue;
            }
            var inSec = cl.inPoint ? cl.inPoint.seconds : 0;
            var durSec = (cl.end && cl.start) ? (cl.end.seconds - cl.start.seconds) : 0;
            sources.push({
                projectItem: cl.projectItem,
                inSeconds: inSec,
                maxDuration: Math.max(durSec, getProjectItemDurationSeconds(cl.projectItem))
            });
        }
        return sources;
    }

    function clearTrackClips(track) {
        if (!track || !track.clips) {
            return;
        }
        for (var i = track.clips.numItems - 1; i >= 0; i--) {
            try {
                track.clips[i].remove(false, false);
            } catch (e) {}
        }
    }

    function createTimeAtSeconds(seconds) {
        var t = new Time();
        t.seconds = seconds;
        return t;
    }

    ns.autoBeatVideo = function (payloadJson) {
        try {
            var payload = parseJSON(payloadJson);
            var songPath = payload.songPath || "";
            var beatTimes = payload.beatTimes || [];
            var songDuration = (typeof payload.songDuration === "number") ? payload.songDuration : 0;
            var bpm = (typeof payload.bpm === "number") ? payload.bpm : 0;
            var addMarkers = payload.addMarkers !== false;
            var pulseZoom = payload.pulseZoom !== false;
            var duplicateSeq = payload.duplicateSequence !== false;
            var zoomScale = (typeof payload.zoomScale === "number") ? payload.zoomScale : 107;

            var seq = getActiveSeq();
            if (!seq) {
                return errResponse("Tidak ada Sequence aktif. Buka sequence terlebih dahulu di Premiere Pro.");
            }
            if (beatTimes.length === 0) {
                return errResponse("Tidak ada ketukan (beat) yang terdeteksi dari lagu.");
            }

            // Kumpulkan sumber video sebelum clone/modifikasi
            var projectSelectedSources = getSelectedProjectVideoSources();
            var v1Sources = collectV1VideoSources(seq);

            if (projectSelectedSources.length === 0 && v1Sources.length === 0) {
                return errResponse("Masukkan minimal 1 video di track V1 atau pilih beberapa klip video di Project Panel.");
            }

            if (duplicateSeq) {
                seq = cloneSequenceInternal(seq, " - BeatVideo");
            }

            var fps = getSequenceFPS(seq);
            var frameDur = 1 / fps;

            // Normalisasi daftar beat ascending dan unik (jarak min 2 frame)
            var cleanBeats = [];
            var sortedBeats = beatTimes.slice(0).sort(function (a, b) {
                return a - b;
            });
            var i;
            for (i = 0; i < sortedBeats.length; i++) {
                var snapped = snapToFrame(sortedBeats[i], fps);
                if (snapped >= frameDur * 2) {
                    if (cleanBeats.length === 0 || (snapped - cleanBeats[cleanBeats.length - 1]) >= frameDur * 2) {
                        cleanBeats.push(snapped);
                    }
                }
            }

            if (cleanBeats.length === 0) {
                return errResponse("Ketukan beat terlalu rapat dengan awal timeline.");
            }

            // Tambahkan Beat Markers di sequence
            var markersAdded = 0;
            if (addMarkers && seq.markers) {
                var bpmLabel = bpm > 0 ? " (" + bpm + " BPM)" : "";
                for (i = 0; i < cleanBeats.length; i++) {
                    try {
                        var mk = seq.markers.createMarker(cleanBeats[i]);
                        if (mk) {
                            mk.name = "Beat " + (i + 1);
                            mk.comments = "AutoEdit Beat Video" + bpmLabel;
                            markersAdded++;
                        }
                    } catch (eMk) {}
                }
            }

            // Tentukan mode: montage (>=2 klip di Project Panel atau >=2 klip di V1) vs cut (1 klip panjang di V1)
            var useMontage = (projectSelectedSources.length >= 2) || (v1Sources.length >= 2);
            var sourcePool = projectSelectedSources.length >= 2 ? projectSelectedSources : v1Sources;
            var mode = useMontage ? "montage" : "cut";

            var clipsArranged = 0;
            var cutsMade = 0;
            var zoomedClips = 0;
            var vTrack0 = (seq.videoTracks && seq.videoTracks.numTracks > 0) ? seq.videoTracks[0] : null;

            if (useMontage && vTrack0 && typeof vTrack0.overwriteClip === "function") {
                // Bangun slot waktu [0, beat1, beat2, ..., end]
                var boundaries = [0];
                for (i = 0; i < cleanBeats.length; i++) {
                    boundaries.push(cleanBeats[i]);
                }
                var lastBoundary = boundaries[boundaries.length - 1];
                if (songDuration > lastBoundary + frameDur * 4) {
                    boundaries.push(snapToFrame(songDuration, fps));
                }

                // Bersihkan track V1 di sequence hasil duplikasi sebelum menyusun klip ikut beat
                clearTrackClips(vTrack0);

                var usageCount = [];
                for (i = 0; i < sourcePool.length; i++) {
                    usageCount.push(0);
                }

                for (i = 0; i < boundaries.length - 1; i++) {
                    var segStart = boundaries[i];
                    var segEnd = boundaries[i + 1];
                    var segDur = snapToFrame(segEnd - segStart, fps);
                    if (segDur < frameDur * 2) {
                        continue;
                    }

                    var poolIdx = i % sourcePool.length;
                    var src = sourcePool[poolIdx];
                    var cycleNum = usageCount[poolIdx];
                    usageCount[poolIdx] = cycleNum + 1;

                    // Jika klip dipakai ulang, geser sedikit inPoint agar tidak mengulang frame yang sama persis
                    var srcIn = src.inSeconds + (cycleNum * segDur);
                    if (src.maxDuration > 0 && (srcIn + segDur) > src.maxDuration) {
                        srcIn = Math.max(0, src.inSeconds);
                    }
                    var srcOut = srcIn + segDur;

                    try {
                        if (typeof src.projectItem.setInPoint === "function") {
                            src.projectItem.setInPoint(secondsToTicksString(srcIn), 4);
                        }
                        if (typeof src.projectItem.setOutPoint === "function") {
                            src.projectItem.setOutPoint(secondsToTicksString(srcOut), 4);
                        }
                    } catch (eInOut) {}

                    try {
                        vTrack0.overwriteClip(src.projectItem, createTimeAtSeconds(segStart));
                        clipsArranged++;
                    } catch (eOw) {
                        try {
                            vTrack0.overwriteClip(src.projectItem, segStart);
                            clipsArranged++;
                        } catch (eOw2) {}
                    }
                }

                // Pastikan klip kamera di A1 tidak menabrak lagu ketika mode montage
                if (seq.audioTracks && seq.audioTracks.numTracks > 0 && songPath) {
                    try {
                        if (typeof seq.audioTracks[0].setMute === "function") {
                            seq.audioTracks[0].setMute(1);
                        }
                    } catch (eMute) {}
                }
            } else if (vTrack0) {
                // Mode single video: potong klip di V1 tepat mengikuti beat dari kanan ke kiri
                var qeSeq = ensureQE();
                if (qeSeq) {
                    var qeV0 = qeSeq.getVideoTrackAt(0);
                    if (qeV0 && !vTrack0.isLocked()) {
                        for (i = cleanBeats.length - 1; i >= 0; i--) {
                            var bt = cleanBeats[i];
                            var tc = getTimecodeAtSeconds(seq, qeSeq, bt);
                            try {
                                qeV0.razor(tc);
                                cutsMade++;
                            } catch (eRz) {}
                        }
                    }
                }
            }

            // Impor & pasang lagu eksternal yang dipilih user ke track audio (A2 atau A1)
            var songImported = false;
            var songPlaced = false;
            if (songPath && seq.audioTracks && seq.audioTracks.numTracks > 0) {
                var songRes = importOrFindSongItem(songPath);
                songImported = songRes.imported;
                if (songRes.item) {
                    var targetAudioIdx = seq.audioTracks.numTracks >= 2 ? 1 : 0;
                    var musicTrack = seq.audioTracks[targetAudioIdx];
                    if (targetAudioIdx === 1 && typeof seq.audioTracks[0].setMute === "function") {
                        try { seq.audioTracks[0].setMute(1); } catch (eM2) {}
                    }
                    clearTrackClips(musicTrack);
                    try {
                        if (typeof musicTrack.overwriteClip === "function") {
                            musicTrack.overwriteClip(songRes.item, createTimeAtSeconds(0));
                            songPlaced = true;
                        }
                    } catch (eSong) {
                        try {
                            musicTrack.overwriteClip(songRes.item, 0);
                            songPlaced = true;
                        } catch (eSong2) {}
                    }
                }
            }

            // Beri pulse zoom halus bergantian di tiap potongan beat agar terasa dinamis
            if (pulseZoom && vTrack0 && vTrack0.clips) {
                var doZoom = false;
                for (i = 0; i < vTrack0.clips.numItems; i++) {
                    var vClip = vTrack0.clips[i];
                    var scProp = findMotionScaleProperty(vClip);
                    if (scProp) {
                        scProp.setValue(doZoom ? zoomScale : 100, true);
                        if (doZoom) {
                            zoomedClips++;
                        }
                        doZoom = !doZoom;
                    }
                }
            }

            return okResponse({
                mode: mode,
                clipsArranged: clipsArranged,
                cutsMade: cutsMade,
                markersAdded: markersAdded,
                zoomedClips: zoomedClips,
                songImported: songImported,
                songPlaced: songPlaced,
                bpm: bpm,
                sequenceName: seq.name
            });
        } catch (err) {
            return errResponse("Gagal menjalankan Auto Beat Video: " + err.message);
        }
    };

    // ------------------------------------------------------------------------
    // 6. Rapatkan Gap & Transisi Halus (Ripple Close Gaps + Dissolve)
    // ------------------------------------------------------------------------
    ns.closeGapsAndSmooth = function (payloadJson) {
        try {
            var payload = parseJSON(payloadJson);
            var addTransitions = payload.addTransitions !== false;
            var transitionFrames = (typeof payload.transitionFrames === "number") ? payload.transitionFrames : 4;

            var seq = getActiveSeq();
            if (!seq) {
                return errResponse("Tidak ada Sequence aktif.");
            }

            var fps = getSequenceFPS(seq);
            var minGap = (1 / fps) * 1.5;

            var primaryTrack = null;
            if (seq.videoTracks && seq.videoTracks.numTracks > 0 && seq.videoTracks[0].clips.numItems > 0) {
                primaryTrack = seq.videoTracks[0];
            } else if (seq.audioTracks && seq.audioTracks.numTracks > 0 && seq.audioTracks[0].clips.numItems > 0) {
                primaryTrack = seq.audioTracks[0];
            }

            if (!primaryTrack) {
                return errResponse("Tidak ada klip di timeline untuk dirapatkan.");
            }

            // Identifikasi semua gap di track utama
            var gaps = [];
            var i;
            var prevEnd = 0;
            for (i = 0; i < primaryTrack.clips.numItems; i++) {
                var c = primaryTrack.clips[i];
                if (!c || !c.start || !c.end) {
                    continue;
                }
                if (i === 0) {
                    if (c.start.seconds > minGap) {
                        gaps.push({ start: 0, duration: c.start.seconds });
                    }
                } else {
                    var gap = c.start.seconds - prevEnd;
                    if (gap > minGap) {
                        gaps.push({ start: prevEnd, duration: gap });
                    }
                }
                prevEnd = c.end.seconds;
            }

            // Geser klip di semua track tidak terkunci dari kiri ke kanan untuk menutup gap
            var gapsClosed = gaps.length;
            var totalGapSeconds = 0;
            for (i = 0; i < gaps.length; i++) {
                totalGapSeconds += gaps[i].duration;
            }

            function shiftTrackClips(tracks) {
                if (!tracks) {
                    return;
                }
                for (var t = 0; t < tracks.numTracks; t++) {
                    var tr = tracks[t];
                    if (!tr || !tr.clips) {
                        continue;
                    }
                    try {
                        if (tr.isLocked()) {
                            continue;
                        }
                    } catch (eL) {}

                    for (var ci = 0; ci < tr.clips.numItems; ci++) {
                        var cl = tr.clips[ci];
                        if (!cl || !cl.start) {
                            continue;
                        }
                        var shift = 0;
                        for (var g = 0; g < gaps.length; g++) {
                            if (cl.start.seconds >= gaps[g].start - 0.001) {
                                shift += gaps[g].duration;
                            }
                        }
                        if (shift > minGap && typeof cl.move === "function") {
                            try {
                                var deltaTime = new Time();
                                deltaTime.seconds = -shift;
                                cl.move(deltaTime);
                            } catch (eMv) {
                                try {
                                    cl.move(-shift);
                                } catch (eMv2) {}
                            }
                        }
                    }
                }
            }

            if (gapsClosed > 0) {
                shiftTrackClips(seq.videoTracks);
                shiftTrackClips(seq.audioTracks);
            }

            // Tambahkan Constant Power / Cross Dissolve tipis bila diminta
            var transitionsAdded = 0;
            if (addTransitions) {
                var qeSeq = ensureQE();
                if (qeSeq && typeof qe !== "undefined" && qe.project) {
                    var audioTrans = null;
                    try {
                        audioTrans = qe.project.getAudioTransitionByName("Constant Power");
                    } catch (eAT) {}

                    if (audioTrans && seq.audioTracks && seq.audioTracks.numTracks > 0) {
                        var qeA0 = qeSeq.getAudioTrackAt(0);
                        if (qeA0) {
                            for (i = 1; i < qeA0.numItems; i++) {
                                try {
                                    var item = qeA0.getItemAt(i);
                                    if (item && item.type === "Clip") {
                                        item.addTransition(audioTrans, true, String(transitionFrames));
                                        transitionsAdded++;
                                    }
                                } catch (eAddT) {}
                            }
                        }
                    }
                }
            }

            return okResponse({
                gapsClosed: gapsClosed,
                totalGapSeconds: Math.round(totalGapSeconds * 100) / 100,
                transitionsAdded: transitionsAdded
            });
        } catch (err) {
            return errResponse("Gagal merapatkan timeline: " + err.message);
        }
    };

    // ------------------------------------------------------------------------
    // 7. Pemilih File Lagu Native (Fallback jika CEP dialog tidak tersedia)
    // ------------------------------------------------------------------------
    ns.pickSongFile = function () {
        try {
            if (typeof File === "undefined" || typeof File.openDialog !== "function") {
                return errResponse("Dialog pemilih file tidak tersedia di environment ini.");
            }
            var selected = File.openDialog(
                "Pilih Lagu / Audio untuk Auto Beat Video",
                "Audio Files:*.mp3;*.wav;*.m4a;*.aac;*.flac;*.ogg;*.aiff,All Files:*.*"
            );
            if (!selected) {
                return okResponse({ cancelled: true, path: "", name: "" });
            }
            return okResponse({
                cancelled: false,
                path: selected.fsName || "",
                name: selected.displayName || selected.name || ""
            });
        } catch (err) {
            return errResponse("Gagal membuka pemilih lagu: " + err.message);
        }
    };

    // Ekspos utilitas untuk pengujian internal
    ns._stringifyJSON = stringifyJSON;
    ns._parseJSON = parseJSON;
    ns._snapToFrame = snapToFrame;

})(this.$._AutoEdit || ($._AutoEdit = {}));
