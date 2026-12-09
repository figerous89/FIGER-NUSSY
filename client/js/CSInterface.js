/* ============================================================================
 * CSInterface Bridge - Ringan & Kompatibel CEP 9 - 12 (Adobe Premiere Pro)
 * ========================================================================== */

(function (global) {
    "use strict";

    function CSInterface() {
        this.isCEP = typeof window !== "undefined" && typeof window.__adobe_cep__ !== "undefined";
    }

    CSInterface.prototype.evalScript = function (script, callback) {
        var cb = typeof callback === "function" ? callback : function () {};
        if (this.isCEP && window.__adobe_cep__ && typeof window.__adobe_cep__.evalScript === "function") {
            window.__adobe_cep__.evalScript(script, cb);
        } else {
            // Mode simulasi saat dibuka di browser biasa (bukan Premiere Pro)
            setTimeout(function () {
                cb(JSON.stringify({
                    ok: false,
                    demo: true,
                    error: "Mode Preview Browser (buka panel ini di Adobe Premiere Pro untuk menjalankan edit nyata)."
                }));
            }, 80);
        }
    };

    CSInterface.prototype.getHostEnvironment = function () {
        if (this.isCEP && window.__adobe_cep__ && typeof window.__adobe_cep__.getHostEnvironment === "function") {
            try {
                return JSON.parse(window.__adobe_cep__.getHostEnvironment());
            } catch (e) {}
        }
        return {
            appName: "PPRO",
            appVersion: "Preview",
            appSkinInfo: {
                panelBackgroundColor: {
                    color: { red: 35, green: 35, blue: 35, alpha: 255 }
                }
            }
        };
    };

    CSInterface.prototype.addEventListener = function (type, listener, obj) {
        if (this.isCEP && window.__adobe_cep__ && typeof window.__adobe_cep__.addEventListener === "function") {
            window.__adobe_cep__.addEventListener(type, listener, obj);
        }
    };

    CSInterface.THEME_COLOR_CHANGED_EVENT = "com.adobe.csxs.events.ThemeColorChanged";

    global.CSInterface = CSInterface;
})(typeof window !== "undefined" ? window : globalThis);
