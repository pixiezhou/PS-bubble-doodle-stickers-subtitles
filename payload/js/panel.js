/* 文字涂鸦块 —— 面板逻辑（CEP 端） */
(function () {
    "use strict";

    var cs = new CSInterface();
    var $ = function (id) { return document.getElementById(id); };

    var statusEl = $("status");
    var goBtn = $("go");

    function setStatus(msg, isErr) {
        statusEl.textContent = msg || "";
        statusEl.className = "status" + (isErr ? " err" : "");
    }

    function esc(s) {
        // 传给 evalScript 的字符串必须严格转义
        return String(s == null ? "" : s)
            .replace(/\\/g, "\\\\")
            .replace(/"/g, '\\"')
            .replace(/\r/g, "\\r")
            .replace(/\n/g, "\\n")
            .replace(/\t/g, "\\t");
    }

    /* 关键：把所有非 ASCII 字符转成 \uXXXX 字面量。
       CEP 的 evalScript 在部分语言环境下会把中文按本地代码页转码，
       导致中文变成乱码或问号。转成纯 ASCII 后再传，就没有编码问题了，
       ExtendScript 侧的 dtFromJson 会把 \uXXXX 正确还原。 */
    function asciiSafe(s) {
        var out = "";
        for (var i = 0; i < s.length; i++) {
            var c = s.charCodeAt(i);
            if (c < 128) {
                out += s.charAt(i);
            } else {
                out += "\\u" + ("0000" + c.toString(16)).slice(-4);
            }
        }
        return out;
    }

    function evalJSX(code, cb) {
        cs.evalScript(code, function (res) {
            if (cb) cb(res);
        });
    }

    /* ---------------- 文档信息 + 选区状态 ---------------- */
    function refreshDoc() {
        evalJSX("dtDocInfo()", function (res) {
            if (!res || res === "EvalScript error." || res === "NODOC") {
                $("docinfo").textContent = "未打开文档 —— 请先打开一张图片或新建画布";
                $("docinfo").className = "docinfo";
                setSelHint(0);
                return;
            }
            // 格式: 名称 \t 宽 \t 高 \t sel(0/1) \t selW \t selH
            var a = res.split("\t");
            $("docinfo").textContent = "当前文档：" + a[0] + "  " + a[1] + " × " + a[2] + " px";
            $("docinfo").className = "docinfo ok";

            var hasSel = a[3] === "1";
            setSelHint(hasSel ? 1 : 0, a[4], a[5]);
        });
    }

    function setSelHint(hasSel, w, h) {
        var el = $("selHint");
        if (!el) return;
        if (hasSel) {
            el.innerHTML = "✔ 检测到选区（" + Math.round(w) + " × " + Math.round(h) +
                " px），会按你画的形状生成";
            el.className = "selhint on";
        } else {
            el.textContent = "○ 没有选区 —— 会用默认竖长条形状";
            el.className = "selhint";
        }
    }

    /* ---------------- 字体 ---------------- */
    function loadFonts() {
        var sel = $("font");
        sel.innerHTML = "";

        // 自动档
        var optAuto = document.createElement("option");
        optAuto.value = "";
        optAuto.textContent = "自动（优先用你装的那 6 款）";
        sel.appendChild(optAuto);

        evalJSX("dtListFonts()", function (res) {
            var list;
            try {
                list = JSON.parse(res);
            } catch (e) {
                setStatus("读取字体失败：" + res, true);
                return;
            }
            if (!list || !list.length) { setStatus("读取字体失败", true); return; }

            var missing = [];
            list.forEach(function (it) {
                if (it.fallback) return;
                if (it.ok) {
                    var o = document.createElement("option");
                    o.value = it.ps || it.name;
                    o.textContent = "✓ " + it.label;
                    sel.appendChild(o);
                } else {
                    missing.push(it.label);
                }
            });

            var fb = list.filter(function (i) { return i.fallback; })[0];
            if (fb && fb.ok) {
                var sep = document.createElement("option");
                sep.disabled = true;
                sep.textContent = "──────────";
                sel.appendChild(sep);
                var fo = document.createElement("option");
                fo.value = fb.ps || fb.name;
                fo.textContent = "系统兜底：" + fb.name;
                sel.appendChild(fo);
            }

            var hint = $("fontHint");
            if (missing.length) {
                hint.innerHTML = "未检测到：" + missing.join("、") +
                    "<br>装好字体后点「刷新」；未装时会自动用系统楷体/行楷代替。";
            } else {
                hint.textContent = "";
            }
        });
    }

    /* ---------------- 生成 ---------------- */
    function generate() {
        goBtn.disabled = true;
        setStatus("正在生成…");

        var lines = $("lines").value.replace(/\r\n/g, "\n").replace(/\r/g, "\n")
            .split("\n")
            .filter(function (s) { return s.replace(/\s/g, "").length > 0; });

        if (!lines.length) {
            setStatus("请先写点文字", true);
            goBtn.disabled = false;
            return;
        }

        var styleEl = document.querySelector('input[name="bubbleStyle"]:checked');

        var payload = {
            lines: lines,
            fontSize: parseFloat($("size").value) || 170,
            strokeW: parseFloat($("strokeW").value) || 16,
            tilt: parseFloat($("tilt").value) || 0,
            blockTilt: parseFloat($("blockTilt").value) || 0,
            addDoodles: $("doodles").checked,
            font: $("font").value || "",
            randomSeed: Math.floor(Math.random() * 99999) + 1,
            shapeMode: $("shapeMode").value || "auto",
            bubbleStyle: styleEl ? styleEl.value : "black",
            fillOpacity: parseFloat($("fillOpacity").value)
        };

        // 先转成纯 ASCII（非 ASCII → \uXXXX），再做字符串转义。
        // 这样 evalScript 传输过程中不可能出现编码损坏。
        var arg = esc(asciiSafe(JSON.stringify(payload)));
        evalJSX('dtCreate("' + arg + '")', function (res) {
            goBtn.disabled = false;
            if (res === "OK") {
                setStatus("✔ 已生成。不满意按 Ctrl+Z 撤销，再点一次会重新随机。");
            } else if (res === "OK_SEL") {
                setStatus("✔ 已按你的选区生成。Ctrl+Z 可撤销。");
            } else if (res && res.indexOf("EvalScript error") === 0) {
                setStatus("脚本执行出错：" + res, true);
            } else if (res && res.indexOf("ERR:") === 0) {
                setStatus(res.slice(4), true);
            } else {
                setStatus("返回：" + res, true);
            }
            refreshDoc();
        });
    }

    /* ---------------- 输入法（IME）支持 ---------------- */
    // CEP 内核对中文输入法的支持不够好，这里做几层兜底：
    // 1) 面板显示时自动聚焦输入框
    // 2) 监听 composition 事件，把输入法组字结果手动写回
    // 3) 生成前做一次「中文体检」，发现异常给出明确提示
    var composing = false;

    function setupIME() {
        var ta = $("lines");
        if (!ta) return;

        // 输入法开始组字
        ta.addEventListener("compositionstart", function () { composing = true; }, true);

        // 输入法组字结束 → 强制触发一次刷新，避免 CEP 丢字
        ta.addEventListener("compositionend", function (e) {
            composing = false;
            try {
                if (e && typeof e.data === "string" && e.data.length) {
                    // 某些 CEP 版本 compositionend 后 value 没更新
                    if (ta.value.indexOf(e.data) < 0) {
                        ta.value = ta.value + e.data;
                    }
                }
            } catch (err) { }
            updateCharCount();
        }, true);

        ta.addEventListener("input", updateCharCount);
        ta.addEventListener("keyup", updateCharCount);

        // 面板打开时自动聚焦，方便直接打字
        setTimeout(function () {
            try { ta.focus(); } catch (e) { }
        }, 300);
    }

    function updateCharCount() {
        var ta = $("lines");
        var cc = $("charCount");
        if (!ta || !cc) return;
        var v = ta.value || "";
        var n = v.replace(/\s/g, "").length;
        cc.textContent = n ? ("已输入 " + n + " 个字") : "";
        cc.style.color = n ? "#8fdc9a" : "#8f8f8f";
    }

    /* ---------------- 用 PS 原生输入框输入中文 ---------------- */
    // CEP 内嵌浏览器不支持中文输入法，所以把输入交给 PS 的 ScriptUI 原生输入框
    function psInputText() {
        setStatus("已弹出输入框，请在 Photoshop 里输入…");
        evalJSX("dtPromptText()", function (res) {
            if (!res || res === "EvalScript error.") {
                setStatus("打开输入框失败", true);
                return;
            }
            if (res === "NODOC") {
                setStatus("请先打开一张图片", true);
                return;
            }
            if (res === "CANCEL") {
                setStatus("");
                return;
            }
            if (res === "EMPTY") {
                setStatus("没有输入内容", true);
                return;
            }
            if (res.indexOf("TEXT:") === 0) {
                var payload = res.slice(5);
                var text = unescapeUnicode(payload);
                $("lines").value = text;
                updateCharCount();
                setStatus("✔ 已回填文字：" + text.replace(/\n/g, " / "));
            }
        });
    }

    /* 从当前文字图层读取 */
    function readTextLayer() {
        setStatus("正在读取当前图层…");
        evalJSX("dtReadTextLayer()", function (res) {
            if (!res || res === "EvalScript error.") { setStatus("读取失败", true); return; }
            if (res === "NODOC") { setStatus("请先打开一张图片", true); return; }
            if (res === "NOLAYER") { setStatus("没有选中图层", true); return; }
            if (res === "NOTTEXT") { setStatus("当前图层不是文字图层。请先选中一个文字图层", true); return; }
            if (res === "EMPTY") { setStatus("这个文字图层是空的", true); return; }
            if (res === "READFAIL") { setStatus("读取文字失败", true); return; }
            if (res.indexOf("TEXT:") === 0) {
                var text = unescapeUnicode(res.slice(5));
                $("lines").value = text;
                updateCharCount();
                setStatus("✔ 已从图层读取：" + text.replace(/\n/g, " / "));
            }
        });
    }

    /* 把 \uXXXX 还原成真实字符 */
    function unescapeUnicode(s) {
        return String(s).replace(/\\u([0-9a-fA-F]{4})/g, function (m, hex) {
            return String.fromCharCode(parseInt(hex, 16));
        });
    }

    /* 中文体检：把当前文字里的字符码打出来，便于判断是输入问题还是传输问题 */
    function codeReport(s) {
        var a = [];
        for (var i = 0; i < s.length && i < 12; i++) {
            a.push(s.charCodeAt(i));
        }
        return a.join(",");
    }

    /* ---------------- 气泡样式 / 不透明度 ---------------- */
    function setupStyleButtons() {
        var btns = document.querySelectorAll(".styleBtn");
        for (var i = 0; i < btns.length; i++) {
            (function (btn) {
                btn.addEventListener("click", function (ev) {
                    if (ev) ev.preventDefault();
                    for (var j = 0; j < btns.length; j++) btns[j].className = "styleBtn";
                    btn.className = "styleBtn active";
                    var radio = btn.querySelector('input[type="radio"]');
                    if (radio) radio.checked = true;
                });
            })(btns[i]);
        }
    }

    function setupOpacity() {
        var inp = $("fillOpacity");
        var btns = document.querySelectorAll(".opbtn");
        if (!inp) return;

        function markActive(val) {
            for (var i = 0; i < btns.length; i++) {
                if (btns[i].getAttribute("data-op") === String(val)) {
                    btns[i].className = "opbtn active";
                } else {
                    btns[i].className = "opbtn";
                }
            }
        }

        for (var k = 0; k < btns.length; k++) {
            (function (btn) {
                btn.addEventListener("click", function (ev) {
                    if (ev) ev.preventDefault();
                    var v = btn.getAttribute("data-op");
                    inp.value = v;
                    markActive(v);
                });
            })(btns[k]);
        }

        inp.addEventListener("input", function () {
            var v = parseInt(inp.value, 10);
            if (isNaN(v)) v = 100;
            if (v < 0) v = 0;
            if (v > 100) v = 100;
            markActive(v);
        });

        markActive(parseInt(inp.value, 10));
    }

    /* ---------------- 事件 ---------------- */
    function init() {
        goBtn.addEventListener("click", generate);
        $("refreshFont").addEventListener("click", function () {
            setStatus("正在扫描字体…");
            loadFonts();
            setTimeout(function () { setStatus(""); }, 800);
        });

        setupIME();
        refreshDoc();
        loadFonts();

        var psBtn = $("psInput");
        if (psBtn) psBtn.addEventListener("click", psInputText);

        var rlBtn = $("readLayer");
        if (rlBtn) rlBtn.addEventListener("click", readTextLayer);

        setupStyleButtons();
        setupOpacity();

        // 打开/切换文档时刷新信息
        try {
            if (window.__adobe_cep__) {
                __adobe_cep__.addEventListener("com.adobe.csxs.events.documentAfterSave",
                    function () { refreshDoc(); });
            }
        } catch (e) { }

        setInterval(refreshDoc, 3000);
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", init);
    } else {
        init();
    }
})();
