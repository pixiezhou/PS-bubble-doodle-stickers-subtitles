/*
 * 精简版 CSInterface —— 只保留本插件用到的部分
 * 依赖 CEP 宿主注入的 window.__adobe_cep__
 */
(function (global) {
    "use strict";

    function CSInterface() { }

    CSInterface.prototype.evalScript = function (script, callback) {
        if (typeof callback !== "function") callback = function () { };
        if (!global.__adobe_cep__) { callback("NO_CEP"); return; }
        global.__adobe_cep__.evalScript(script, callback);
    };

    CSInterface.prototype.getSystemPath = function (pathType) {
        var path = decodeURI(global.__adobe_cep__.getSystemPath(pathType));
        if (typeof path === "string") {
            path = path.replace(/^file:(\/\/)?/, "");
            path = decodeURIComponent(path);
        }
        return path;
    };

    CSInterface.prototype.getHostEnvironment = function () {
        return JSON.parse(global.__adobe_cep__.getHostEnvironment());
    };

    CSInterface.prototype.openURLInDefaultBrowser = function (url) {
        global.__adobe_cep__.openURLInDefaultBrowser(url);
    };

    global.CSInterface = CSInterface;
})(window);
