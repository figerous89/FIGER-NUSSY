/* ============================================================================
 * AutoEdit 1-Klik - Panel Controller
 * ========================================================================== */

(function () {
    "use strict";

    var csInterface = new window.CSInterface();
    var audioEngine = window.AutoEditAudio;

    // 3 Preset 1-tap tanpa slider rumit
    var PRESETS = {
        tight: {
            label: "Cepat",
            thresholdDb: -32,
            minSilenceDuration: 0.30,
            paddingSeconds: 0.06,
            minRemoveDuration: 0.16,
            zoomScale: 115,
            beatSensitivity: 1.45,
            minBeatInterval: 0.35
        },
        balanced: {
            label: "Normal",
            thresholdDb: -35,
            minSilenceDuration: 0.45,
            paddingSeconds: 0.10,
            minRemoveDuration: 0.20,
            zoomScale: 112,
            beatSensitivity: 1.55,
            minBeatInterval: 0.45
        },
        relaxed: {
            label: "Santai",
            thresholdDb: -38,
            minSilenceDuration: 0.70,
            paddingSeconds: 0.14,
            minRemoveDuration: 0.25,
            zoomScale: 108,
            beatSensitivity: 1.70,
            minBeatInterval: 0.60
        }
    };

    var currentPresetKey = "balanced";
    var currentBeatStride = 2; // 1 = Tiap Beat, 2 = Tiap 2 Beat, 4 = Tiap 4 Beat
    var selectedSongPath = "";
    var selectedSongName = "";
    var isBusy = false;

    // Elemen DOM
    var elStatusDot = document.getElementById("statusDot");
    var elSeqName = document.getElementById("seqName");
    var elSeqMeta = document.getElementById("seqMeta");
    var elProgressTrack = document.getElementById("progressTrack");
    var elProgressFill = document.getElementById("progressFill");
    var elStatusText = document.getElementById("statusText");
    var elChkDuplicate = document.getElementById("chkDuplicate");
    var elBtnRefresh = document.getElementById("btnRefresh");
    var elBeatCard = document.getElementById("beatCard");
    var elSongLabel = document.getElementById("songLabel");
    var elBtnPickSong = document.getElementById("btnPickSong");
    var elBtnClearSong = document.getElementById("btnClearSong");
    var elSongFileInput = document.getElementById("songFileInput");
    var elBpmBadge = document.getElementById("bpmBadge");
    var actionButtons = Array.prototype.slice.call(document.querySelectorAll("[data-action]"));
    var presetChips = Array.prototype.slice.call(document.querySelectorAll("[data-preset]"));
    var strideChips = Array.prototype.slice.call(document.querySelectorAll("[data-stride]"));

    // ------------------------------------------------------------------------
    // Utilitas UI & Bridge ExtendScript
    // ------------------------------------------------------------------------
    function setStatus(message, type) {
        elStatusText.textContent = message;
        elStatusText.className = "status-text" + (type ? " " + type : "");
    }

    function setProgress(percent) {
        if (percent === null || percent === undefined) {
            elProgressTrack.classList.remove("visible");
            elProgressFill.style.width = "0%";
        } else {
            elProgressTrack.classList.add("visible");
            elProgressFill.style.width = Math.max(4, Math.min(100, percent)) + "%";
        }
    }

    function setBusy(busy) {
        isBusy = busy;
        for (var i = 0; i < actionButtons.length; i++) {
            actionButtons[i].disabled = busy;
        }
        elBtnRefresh.disabled = busy;
        if (elBtnPickSong) elBtnPickSong.disabled = busy;
        if (elBtnClearSong) elBtnClearSong.disabled = busy;
    }

    function extractFileName(filePath) {
        if (!filePath) return "";
        var parts = String(filePath).split(/[\\/]/);
        return parts[parts.length - 1] || filePath;
    }

    function updateSongUI(songPath, songName) {
        selectedSongPath = songPath || "";
        selectedSongName = songName || extractFileName(selectedSongPath);
        if (selectedSongPath) {
            elSongLabel.textContent = "♫ " + selectedSongName;
            elSongLabel.title = selectedSongPath;
            elSongLabel.classList.add("has-song");
            elBtnClearSong.hidden = false;
        } else {
            elSongLabel.textContent = "Lagu: Timeline (A2/A1)";
            elSongLabel.title = "Tarik file lagu ke sini atau klik Pilih Lagu";
            elSongLabel.classList.remove("has-song");
            elBtnClearSong.hidden = true;
            if (elBpmBadge) elBpmBadge.hidden = true;
        }
    }

    function updateBpmBadge(bpm) {
        if (!elBpmBadge) return;
        if (bpm && bpm > 0) {
            elBpmBadge.textContent = bpm + " BPM";
            elBpmBadge.hidden = false;
        } else {
            elBpmBadge.hidden = true;
        }
    }

    function evalHost(fnName, payloadObj) {
        return new Promise(function (resolve, reject) {
            var expr;
            if (typeof payloadObj === "undefined") {
                expr = "$._AutoEdit." + fnName + "()";
            } else {
                var jsonStr = JSON.stringify(payloadObj);
                expr = "$._AutoEdit." + fnName + "(" + JSON.stringify(jsonStr) + ")";
            }

            csInterface.evalScript(expr, function (rawResult) {
                if (!rawResult || rawResult === "EvalScript error.") {
                    return reject(new Error("ExtendScript tidak merespons. Pastikan sequence terbuka di Premiere Pro."));
                }
                try {
                    var parsed = JSON.parse(rawResult);
                    if (parsed && parsed.ok) {
                        resolve(parsed.data);
                    } else {
                        reject(new Error((parsed && parsed.error) || "Terjadi kesalahan di Premiere Pro."));
                    }
                } catch (e) {
                    reject(new Error("Respons host tidak valid: " + rawResult));
                }
            });
        });
    }

    function getCurrentPreset() {
        return PRESETS[currentPresetKey] || PRESETS.balanced;
    }

    function shouldDuplicate() {
        return !!(elChkDuplicate && elChkDuplicate.checked);
    }

    function formatDuration(sec) {
        var s = Math.max(0, Math.round(sec || 0));
        var m = Math.floor(s / 60);
        var rem = s % 60;
        return m + ":" + (rem < 10 ? "0" : "") + rem;
    }

    // ------------------------------------------------------------------------
    // Sinkronisasi Status Sequence & Tema Premiere Pro
    // ------------------------------------------------------------------------
    function syncHostTheme() {
        try {
            var env = csInterface.getHostEnvironment();
            if (env && env.appSkinInfo && env.appSkinInfo.panelBackgroundColor) {
                var c = env.appSkinInfo.panelBackgroundColor.color;
                if (c && typeof c.red === "number") {
                    var bg = "rgb(" + Math.round(c.red) + "," + Math.round(c.green) + "," + Math.round(c.blue) + ")";
                    document.documentElement.style.setProperty("--bg-panel", bg);
                }
            }
        } catch (e) {}
    }

    function refreshSequenceInfo() {
        if (!csInterface.isCEP) {
            elStatusDot.className = "brand-dot preview";
            elSeqName.textContent = "Mode Preview Browser";
            elSeqMeta.textContent = "Buka di Premiere Pro";
            return Promise.resolve(null);
        }

        return evalHost("getSequenceInfo")
            .then(function (info) {
                elStatusDot.className = "brand-dot connected";
                elSeqName.textContent = info.name;
                elSeqMeta.textContent = info.fps + " fps • " + formatDuration(info.durationSeconds);
                return info;
            })
            .catch(function (err) {
                elStatusDot.className = "brand-dot";
                elSeqName.textContent = "Belum ada sequence aktif";
                elSeqMeta.textContent = "—";
                return null;
            });
    }

    // ------------------------------------------------------------------------
    // Analisis & Eksekusi 1-Klik
    // ------------------------------------------------------------------------
    function collectAllSilenceRegions(seqInfo, preset) {
        // Kumpulkan klip unik dari track audio utama (A1) atau video utama (V1)
        var clips = (seqInfo.audioClips || []).filter(function (c) {
            return c.trackIndex === 0 && c.mediaPath;
        });
        if (clips.length === 0 && seqInfo.primaryClip && seqInfo.primaryClip.mediaPath) {
            clips = [seqInfo.primaryClip];
        }
        if (clips.length === 0) {
            return Promise.reject(
                new Error("Tidak ditemukan klip audio/video dengan file media di Track 1.")
            );
        }

        // Cache analisis per mediaPath agar klip terpotong dari file yang sama tidak dianalisis ulang
        var analysisCache = {};
        var allRegions = [];
        var chain = Promise.resolve();

        clips.forEach(function (clip, idx) {
            chain = chain.then(function () {
                var pct = 20 + Math.round(((idx + 1) / clips.length) * 45);
                setProgress(pct);
                setStatus("Menganalisis audio (" + (idx + 1) + "/" + clips.length + ")...");

                var p = analysisCache[clip.mediaPath];
                if (!p) {
                    p = audioEngine.analyzeSilencesForFile(clip.mediaPath, {
                        thresholdDb: preset.thresholdDb,
                        minSilenceDuration: preset.minSilenceDuration,
                        paddingSeconds: preset.paddingSeconds,
                        minRemoveDuration: preset.minRemoveDuration
                    });
                    analysisCache[clip.mediaPath] = p;
                }

                return p.then(function (res) {
                    var mapped = audioEngine.mapSourceRegionsToTimeline(res.regions, clip);
                    allRegions = allRegions.concat(mapped);
                });
            });
        });

        return chain.then(function () {
            return allRegions;
        });
    }

    function runCutSilence(optionsOverride) {
        var preset = getCurrentPreset();
        var duplicateSeq = optionsOverride && typeof optionsOverride.duplicateSequence === "boolean"
            ? optionsOverride.duplicateSequence
            : shouldDuplicate();

        setProgress(10);
        setStatus("Membaca timeline aktif...");

        return evalHost("getSequenceInfo")
            .then(function (seqInfo) {
                return collectAllSilenceRegions(seqInfo, preset);
            })
            .then(function (regions) {
                if (regions.length === 0) {
                    setProgress(100);
                    return { regionsRemoved: 0, savedSeconds: 0, message: "Tidak ada bagian hening yang perlu dipotong." };
                }
                setProgress(75);
                setStatus("Memotong " + regions.length + " bagian hening di timeline...");
                return evalHost("applyCutRegions", {
                    removeRegions: regions,
                    duplicateSequence: duplicateSeq,
                    rippleClose: true
                });
            });
    }

    function runAutoPunchIn() {
        var preset = getCurrentPreset();
        setProgress(50);
        setStatus("Menerapkan zoom dinamis (" + preset.zoomScale + "%)...");

        return evalHost("applyAutoPunchIn", {
            zoomScale: preset.zoomScale,
            baseScale: 100,
            minClipDuration: 0.4,
            trackIndex: 0
        });
    }

    function pickSongDialog() {
        // 1. Gunakan CEP native file dialog bila berjalan di Premiere Pro
        if (window.cep && window.cep.fs && typeof window.cep.fs.showOpenDialogEx === "function") {
            var res = window.cep.fs.showOpenDialogEx(
                false,
                false,
                "Pilih Lagu untuk Auto Beat Video",
                "",
                ["mp3", "wav", "m4a", "aac", "flac", "ogg", "aiff"],
                "File Audio",
                false
            );
            if (res && res.err === 0 && res.data && res.data.length > 0) {
                updateSongUI(res.data[0]);
                setStatus("Lagu dipilih: " + selectedSongName + ". Klik Auto Beat Video untuk menyusun video.");
            }
            return;
        }

        // 2. Fallback ke ExtendScript File.openDialog di CEP
        if (csInterface.isCEP) {
            evalHost("pickSongFile")
                .then(function (data) {
                    if (data && !data.cancelled && data.path) {
                        updateSongUI(data.path, data.name);
                        setStatus("Lagu dipilih: " + selectedSongName + ". Klik Auto Beat Video untuk menyusun video.");
                    }
                })
                .catch(function (err) {
                    setStatus(err.message, "error");
                });
            return;
        }

        // 3. Fallback input file (mode preview browser)
        if (elSongFileInput) {
            elSongFileInput.value = "";
            elSongFileInput.click();
        }
    }

    function runBeatSync() {
        var preset = getCurrentPreset();
        var useExternalSong = !!selectedSongPath;
        setProgress(12);

        if (useExternalSong) {
            setStatus("Mendeteksi beat & BPM dari lagu " + selectedSongName + "...");
            return audioEngine.analyzeSongBeats(selectedSongPath, {
                sensitivity: preset.beatSensitivity,
                minBeatInterval: preset.minBeatInterval,
                beatsPerCut: currentBeatStride
            }).then(function (res) {
                updateBpmBadge(res.bpm);
                if (!res.beats || res.beats.length === 0) {
                    throw new Error("Ketukan (beat) tidak terdeteksi dari lagu yang dipilih.");
                }
                setProgress(65);
                var bpmInfo = res.bpm ? (res.bpm + " BPM, ") : "";
                setStatus("Menyusun video ikut " + res.beats.length + " beat (" + bpmInfo + "mengimpor lagu)...");

                return evalHost("autoBeatVideo", {
                    songPath: selectedSongPath,
                    beatTimes: res.beats,
                    songDuration: res.durationSeconds || 0,
                    bpm: res.bpm || 0,
                    addMarkers: true,
                    pulseZoom: true,
                    zoomScale: 107,
                    duplicateSequence: shouldDuplicate()
                });
            });
        }

        // Tidak memilih file lagu eksternal -> gunakan klip musik di timeline (A2/A1)
        setStatus("Mencari track musik di sequence (A2/A1)...");
        return evalHost("getSequenceInfo")
            .then(function (seqInfo) {
                var musicClip = seqInfo.musicClip;
                if (!musicClip || !musicClip.mediaPath) {
                    throw new Error("Belum ada lagu. Klik 'Pilih Lagu' atau taruh musik di track A2/A1.");
                }
                setProgress(38);
                setStatus("Mendeteksi ketukan (beat) & BPM musik di timeline...");

                return audioEngine.analyzeSongBeats(musicClip.mediaPath, {
                    sensitivity: preset.beatSensitivity,
                    minBeatInterval: preset.minBeatInterval,
                    beatsPerCut: currentBeatStride
                }).then(function (res) {
                    updateBpmBadge(res.bpm);
                    var timelineBeats = audioEngine.mapSourcePointsToTimeline(res.beats, musicClip);
                    if (timelineBeats.length === 0) {
                        throw new Error("Ketukan musik tidak terdeteksi pada rentang klip aktif.");
                    }
                    setProgress(72);
                    setStatus("Menyusun & memotong video sesuai " + timelineBeats.length + " beat...");

                    return evalHost("autoBeatVideo", {
                        songPath: "",
                        beatTimes: timelineBeats,
                        songDuration: musicClip.endSeconds || 0,
                        bpm: res.bpm || 0,
                        addMarkers: true,
                        pulseZoom: true,
                        zoomScale: 107,
                        duplicateSequence: shouldDuplicate()
                    });
                });
            });
    }

    function runCleanGaps() {
        setProgress(45);
        setStatus("Merapatkan celah kosong & menghaluskan transisi audio...");
        return evalHost("closeGapsAndSmooth", {
            addTransitions: true,
            transitionFrames: 4
        });
    }

    function runMagicAutoEdit() {
        var cutSummary = null;
        return runCutSilence({ duplicateSequence: shouldDuplicate() })
            .then(function (res) {
                cutSummary = res;
                setProgress(82);
                setStatus("Merapatkan celah & menghaluskan sambungan audio...");
                return evalHost("closeGapsAndSmooth", {
                    addTransitions: true,
                    transitionFrames: 3
                });
            })
            .then(function () {
                setProgress(92);
                return runAutoPunchIn().catch(function () {
                    // Tetap sukses walau timeline hanya audio tanpa klip video
                    return { zoomedClips: 0 };
                });
            })
            .then(function (zoomRes) {
                var removed = (cutSummary && cutSummary.regionsRemoved) || 0;
                var saved = (cutSummary && cutSummary.savedSeconds) || 0;
                var zoomed = (zoomRes && zoomRes.zoomedClips) || 0;
                return {
                    summary: "Auto Edit selesai! " + removed + " jeda dipotong (hemat " + saved + " dtk), " + zoomed + " klip di-zoom dinamis."
                };
            });
    }

    // ------------------------------------------------------------------------
    // Handler Klik Tombol
    // ------------------------------------------------------------------------
    function handleAction(action) {
        if (isBusy) {
            return;
        }
        setBusy(true);

        var promise;
        if (action === "magic") {
            promise = runMagicAutoEdit().then(function (res) {
                setProgress(100);
                setStatus(res.summary, "success");
            });
        } else if (action === "silence") {
            promise = runCutSilence().then(function (res) {
                setProgress(100);
                if (res.message) {
                    setStatus(res.message, "success");
                } else {
                    setStatus(
                        "Selesai! " + res.regionsRemoved + " jeda hening dipotong (hemat " + res.savedSeconds + " detik).",
                        "success"
                    );
                }
            });
        } else if (action === "punchin") {
            promise = runAutoPunchIn().then(function (res) {
                setProgress(100);
                setStatus(
                    "Selesai! " + res.zoomedClips + " dari " + res.processedClips + " klip diberi zoom " + res.zoomScale + "%.",
                    "success"
                );
            });
        } else if (action === "beatsync") {
            promise = runBeatSync().then(function (res) {
                setProgress(100);
                var bpmPrefix = res.bpm ? (res.bpm + " BPM • ") : "";
                if (res.mode === "montage") {
                    setStatus(
                        "Selesai! " + bpmPrefix + res.clipsArranged + " klip video disusun tepat ikut beat (" + res.markersAdded + " marker).",
                        "success"
                    );
                } else {
                    setStatus(
                        "Selesai! " + bpmPrefix + res.cutsMade + " potongan beat & " + res.markersAdded + " marker diterapkan.",
                        "success"
                    );
                }
            });
        } else if (action === "cleangaps") {
            promise = runCleanGaps().then(function (res) {
                setProgress(100);
                setStatus(
                    "Selesai! " + res.gapsClosed + " celah dirapatkan & " + res.transitionsAdded + " transisi halus ditambahkan.",
                    "success"
                );
            });
        }

        promise
            .then(function () {
                return refreshSequenceInfo();
            })
            .catch(function (err) {
                setProgress(null);
                setStatus(err && err.message ? err.message : "Proses gagal dijalankan.", "error");
            })
            .then(function () {
                setBusy(false);
                setTimeout(function () {
                    if (!isBusy) {
                        setProgress(null);
                    }
                }, 1400);
            });
    }

    // Event bindings
    actionButtons.forEach(function (btn) {
        btn.addEventListener("click", function () {
            handleAction(btn.getAttribute("data-action"));
        });
    });

    presetChips.forEach(function (chip) {
        chip.addEventListener("click", function () {
            currentPresetKey = chip.getAttribute("data-preset");
            presetChips.forEach(function (c) {
                c.classList.toggle("active", c === chip);
            });
            setStatus("Gaya edit: " + getCurrentPreset().label + ".");
        });
    });

    strideChips.forEach(function (chip) {
        chip.addEventListener("click", function () {
            currentBeatStride = parseInt(chip.getAttribute("data-stride"), 10) || 2;
            strideChips.forEach(function (c) {
                c.classList.toggle("active", c === chip);
            });
            var labelMap = { 1: "Tiap Beat (Cepat)", 2: "Tiap 2 Beat (Normal)", 4: "Tiap 4 Beat (Sinematik)" };
            setStatus("Pola beat video: " + (labelMap[currentBeatStride] || (currentBeatStride + " Beat")) + ".");
        });
    });

    if (elBtnPickSong) {
        elBtnPickSong.addEventListener("click", pickSongDialog);
    }

    if (elBtnClearSong) {
        elBtnClearSong.addEventListener("click", function () {
            updateSongUI("");
            setStatus("Menggunakan musik otomatis dari Timeline (A2/A1).");
        });
    }

    if (elSongFileInput) {
        elSongFileInput.addEventListener("change", function () {
            var file = elSongFileInput.files && elSongFileInput.files[0];
            if (file) {
                updateSongUI(file.path || file.name, file.name);
                setStatus("Lagu dipilih: " + file.name + ". Klik Auto Beat Video untuk mulai.");
            }
        });
    }

    // Drag & Drop file lagu langsung ke kartu Auto Beat Video
    if (elBeatCard) {
        elBeatCard.addEventListener("dragover", function (e) {
            e.preventDefault();
            elBeatCard.classList.add("drag-over");
        });
        elBeatCard.addEventListener("dragleave", function () {
            elBeatCard.classList.remove("drag-over");
        });
        elBeatCard.addEventListener("drop", function (e) {
            e.preventDefault();
            elBeatCard.classList.remove("drag-over");
            var file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
            if (file) {
                updateSongUI(file.path || file.name, file.name);
                setStatus("Lagu dimasukkan: " + file.name + ". Klik Auto Beat Video!");
            }
        });
    }

    elBtnRefresh.addEventListener("click", function () {
        refreshSequenceInfo().then(function (info) {
            if (info) {
                setStatus("Sequence aktif: " + info.name);
            }
        });
    });

    csInterface.addEventListener(window.CSInterface.THEME_COLOR_CHANGED_EVENT, syncHostTheme);

    // Inisialisasi awal
    syncHostTheme();
    refreshSequenceInfo();
})();
