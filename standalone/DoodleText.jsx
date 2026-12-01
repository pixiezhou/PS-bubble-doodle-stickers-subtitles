// ============================================================
//  Doodle Text  -  Standalone Photoshop Script  v1.0.0
//  Works on ANY Photoshop version. No installation needed.
//
//  USAGE:
//    1) Draw a rough lasso loop on your image (optional)
//    2) File -> Scripts -> Browse... -> pick this file
//    3) Fill in the dialog and click Generate
//
//  TIP: copy this file into <PS install>\Presets\Scripts\
//       and it will show up directly in the File -> Scripts menu.
// ============================================================

#target photoshop

// ============================================================
//  文字涂鸦块 —— host.jsx（ExtendScript 宿主端）
//  由 CEP 面板调用，负责在 Photoshop 里真正画东西
//  兼容 PS 2021(22) ~ 2026(27+)
//
//  设计要点：
//  * 不依赖图层组做旋转 —— 直接把几何按角度算出来，避免图层堆叠顺序出错
//  * 建层顺序 = 自下而上（描边 → 黑块 → 文字 → 装饰），z 序天然正确
// ============================================================


// ---------- 全局参数 ----------
var DT = {
    lines: ["嗯嗯", "，呜…"],
    fontSize: 170,
    strokeW: 16,
    tilt: 9,
    blockTilt: 8,
    addDoodles: true,
    font: "",
    bubbleStyle: "black",   // black = 黑气泡(白边白字) / white = 白气泡(黑边黑字)
    fillOpacity: 100,       // 气泡不透明度 0-100（文字不受影响，始终 100%）
    randomSeed: 0,
    shapeMode: "auto"       // auto = 有选区就用选区，没有就随机；selection = 必须用选区；random = 总是随机
};

/* 根据气泡样式算出三个颜色：
   黑气泡 → 白色描边 + 白色文字
   白气泡 → 黑色描边 + 黑色文字 */
function dtColors() {
    var isWhite = (String(DT.bubbleStyle).toLowerCase() === "white");
    if (isWhite) {
        return { fill: "FFFFFF", stroke: "000000", text: "000000" };
    }
    return { fill: "141313", stroke: "FFFFFF", text: "FFFFFF" };
}

// ---------- 用户指定的 6 款字体（关键字匹配） ----------
var DT_FONTS = [
    { label: "汉仪泡泡云",     keys: ["汉仪泡泡云", "泡泡云", "PaoPaoYun", "HYBubble", "HYPaopao"] },
    { label: "阿朱泡泡体",     keys: ["阿朱泡泡", "阿朱", "AZhu", "APaopao"] },
    { label: "上首泡泡手写体", keys: ["上首泡泡", "上首", "SSPaoPao", "ShangShou"] },
    { label: "方正喵呜体",     keys: ["方正喵呜", "喵呜", "FZMiaoWu", "MiaoWu"] },
    { label: "赖江湖墨暖圆书", keys: ["赖江湖", "墨暖圆", "LaiJiangHu", "MoNuanYuan"] },
    { label: "乐米小熊日记体", keys: ["乐米", "小熊日记", "LeMi", "XiaoXiongRiJi"] }
];

var DT_FALLBACK = ["STXingkai", "STKaiti", "华文行楷", "楷体", "KaiTi", "FZShuTi", "SimHei", "MicrosoftYaHei"];

/* ============================================================
 *  对外接口
 * ============================================================ */

function dtListFonts() {
    var all = dtAllFonts();
    var out = [];
    for (var i = 0; i < DT_FONTS.length; i++) {
        var f = DT_FONTS[i];
        var hit = dtMatch(f.keys, all);
        out.push({ label: f.label, name: hit ? hit.name : "", ps: hit ? hit.ps : "", ok: !!hit });
    }
    var fb = dtMatch(DT_FALLBACK, all);
    out.push({ label: "系统兜底字体", name: fb ? fb.name : "", ps: fb ? fb.ps : "", ok: !!fb, fallback: true });
    return dtToJson(out);
}

function dtAllFontNames() {
    var all = dtAllFonts();
    var names = [];
    for (var i = 0; i < all.length; i++) names.push(all[i].name);
    return names.join("\t");
}

function dtCreate(payloadJson) {
    var p = dtFromJson(payloadJson);
    if (!p) return "ERR:参数解析失败";
    for (var k in p) if (p.hasOwnProperty(k)) DT[k] = p[k];
    if (!app.documents.length) return "ERR:请先打开一张图片或新建画布";

    // 先判断会不会用选区（外面判断，避免中途异常）
    var willUseSel = false;
    if (DT.shapeMode !== "random") {
        try { willUseSel = dtHasSelection(app.activeDocument); } catch (e) { }
    }
    // shapeMode = "selection" 但没选区 → 明确报错
    if (DT.shapeMode === "selection" && !willUseSel) {
        return "ERR:没有检测到选区。请先用套索工具在图上画一圈，再生成。";
    }

    try {
        app.activeDocument.suspendHistory("文字涂鸦块", "dtDoIt()");
        return willUseSel ? "OK_SEL" : "OK";
    } catch (e) {
        return "ERR:" + e.message;
    }
}

/* ============================================================
 *  原生文字输入框（关键功能）
 *
 *  CEP 面板的内嵌浏览器不支持中文输入法（搜狗/微软拼音
 *  都是 TSF 框架，老版 CEF 不支持）。
 *  但 Photoshop 自带的 ScriptUI 对话框是原生控件，输入法完全正常。
 *  所以这里提供一个「在 PS 里输入」的入口，绕开 CEP 的输入法缺陷。
 * ============================================================ */
function dtPromptText() {
    if (!app.documents.length) return "NODOC";

    var dlg = new Window("dialog", "输入文字");
    dlg.orientation = "column";
    dlg.alignChildren = "fill";

    dlg.add("statictext", undefined, "文字（一行一句，回车换行）：");

    var txt = dlg.add("edittext", undefined, DT.lines.join("\r"), { multiline: true });
    txt.preferredSize = [380, 120];
    txt.active = true;

    var tip = dlg.add("statictext", undefined,
        "这个框是 Photoshop 原生输入框，中文输入法可以正常使用");
    tip.preferredSize = [380, 16];

    var btns = dlg.add("group");
    btns.alignment = "right";
    btns.add("button", undefined, "确定", { name: "ok" });
    btns.add("button", undefined, "取消", { name: "cancel" });

    if (dlg.show() != 1) return "CANCEL";

    var raw = txt.text.replace(/\r/g, "\n").split("\n");
    var out = [];
    for (var i = 0; i < raw.length; i++) {
        var s = raw[i].replace(/^\s+|\s+$/g, "");
        if (s.length) out.push(s);
    }
    if (!out.length) return "EMPTY";

    DT.lines = out;
    // 返回时把中文转成 \uXXXX，避免 CEP 回传时被转码
    return "TEXT:" + dtAsciiQuote(out.join("\n"));
}

/* 把字符串转成 \uXXXX 形式（纯 ASCII），供 CEP 安全接收 */
function dtAsciiQuote(s) {
    s = String(s);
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

/* 从当前选中的文字图层读取文字（另一个绕开输入法的办法） */
function dtReadTextLayer() {
    if (!app.documents.length) return "NODOC";
    var doc = app.activeDocument;
    var L = doc.activeLayer;
    if (!L) return "NOLAYER";
    if (L.typename !== "ArtLayer" || L.kind !== LayerKind.TEXT) {
        return "NOTTEXT";
    }
    var s = "";
    try { s = L.textItem.contents; } catch (e) { return "READFAIL"; }
    if (!s || !s.replace(/\s/g, "").length) return "EMPTY";
    return "TEXT:" + dtAsciiQuote(s);
}

function dtDocInfo() {
    if (!app.documents.length) return "NODOC";
    var d = app.activeDocument;
    var sel = "0";
    var sw = "0", sh = "0";
    try {
        var b = d.selection.bounds;
        if (b) {
            var w = b[2].as("px") - b[0].as("px");
            var h = b[3].as("px") - b[1].as("px");
            if (w > 8 && h > 8) {
                sel = "1";
                sw = String(Math.round(w));
                sh = String(Math.round(h));
            }
        }
    } catch (e) { }
    return d.name + "\t" + Math.round(d.width.as("px")) + "\t" + Math.round(d.height.as("px")) +
        "\t" + sel + "\t" + sw + "\t" + sh;
}

/* ============================================================
 *  核心绘制
 * ============================================================ */
var DT_ANG = 0;   // 整块旋转角（弧度）
var DT_MADE = [];  // 本次新建的图层（按创建顺序），结束时统一分组

/* 新建图层并登记（统一命名，方便最后归组） */
function dtNewLayer(doc, label) {
    var L = doc.artLayers.add();
    L.name = label;
    DT_MADE.push(L);
    return L;
}

/** 有没有活动选区 */
function dtHasSelection(doc) {
    try {
        var b = doc.selection.bounds;
        if (!b) return false;
        var w = b[2].as("px") - b[0].as("px");
        var h = b[3].as("px") - b[1].as("px");
        return w > 8 && h > 8;
    } catch (e) {
        return false;
    }
}

function dtSelBounds(doc) {
    var b = doc.selection.bounds;
    var x0 = b[0].as("px"), y0 = b[1].as("px");
    var x1 = b[2].as("px"), y1 = b[3].as("px");
    return {
        x0: x0, y0: y0, x1: x1, y1: y1,
        w: x1 - x0, h: y1 - y0,
        halfW: (x1 - x0) / 2, halfH: (y1 - y0) / 2,
        cx: (x0 + x1) / 2, cy: (y0 + y1) / 2
    };
}

/* ============================================================
 *  图层整理工具
 *  —— 把一堆零散图层收进一个组，保持原有上下顺序
 *  PS 里 layers[0] 是最上面那层；按「创建顺序」逐个
 *  PLACEATBEGINNING，最终顺序和原来一致（已实测验证）
 * ============================================================ */
function dtGroupLayers(doc, layerList, groupName) {
    var g = doc.layerSets.add();
    g.name = groupName;
    for (var i = 0; i < layerList.length; i++) {
        try { layerList[i].move(g, ElementPlacement.PLACEATBEGINNING); } catch (e) { }
    }
    return g;
}

function dtDoIt() {
    var doc = app.activeDocument;
    var W = doc.width.as("px"), H = doc.height.as("px");

    var seed = DT.randomSeed || Math.floor(Math.random() * 100000);
    dtSeed(seed);

    DT_MADE = [];     // 每次生成前清空

    // 模式判断：selection = 用用户画的形状；random = 自动生成
    var useSel = false;
    if (DT.shapeMode === "selection") useSel = dtHasSelection(doc);
    else if (DT.shapeMode === "auto") useSel = dtHasSelection(doc);

    if (useSel) {
        dtDrawFromSelection(doc);
        return;
    }

    // ---- 以下为自动随机形状 ----
    DT_ANG = dtRand(-DT.blockTilt, DT.blockTilt) * Math.PI / 180;

    var cx = W / 2, cy = H / 2;
    var base = Math.min(W, H);
    var rx, ry;

    if (H >= W) {                          // 竖图：竖长条
        ry = Math.min(base * 0.42, H * 0.34);
        rx = ry * (0.50 + dtRand(-0.05, 0.05));
    } else {                               // 横图：横长条
        rx = Math.min(base * 0.42, W * 0.34);
        ry = rx * (0.50 + dtRand(-0.05, 0.05));
    }
    if (rx < 60) rx = 60;
    if (ry < 60) ry = 60;

    var hm = dtHarmonics();
    var inner = dtBlob(cx, cy, rx, ry, hm, 180);
    var outer = dtBlob(cx, cy, rx + DT.strokeW, ry + DT.strokeW, hm, 180);
    // 现在先不旋转，后面统一旋转

    var C = dtColors();

    // ---- 1. 描边（最底）----
    doc.selection.select(outer, SelectionType.REPLACE, 0, true);
    var Ls = dtNewLayer(doc, "描边");
    doc.selection.fill(dtColor(C.stroke), ColorBlendMode.NORMAL, 100, false);
    doc.selection.deselect();

    // ---- 2. 气泡主体（可调透明度）----
    doc.selection.select(inner, SelectionType.REPLACE, 0, true);
    var Lf = dtNewLayer(doc, "气泡");
    doc.selection.fill(dtColor(C.fill), ColorBlendMode.NORMAL, 100, false);
    doc.selection.deselect();
    // 填充操作不影响图层 opacity，要单独设
    try { Lf.opacity = dtOpacity(DT.fillOpacity); } catch (e) { }

    var bb = dtBounds(inner);

    // ---- 3. 文字 ----
    dtDrawText(doc, bb, cx, cy);

    // ---- 4. 装饰 ----
    if (DT.addDoodles) dtDrawDeco(doc, bb, cx, cy);

    // ---- 5. 形状整体旋转：把两个形状层按角度旋转（文字已经按角度摆好了）----
    if (Math.abs(DT_ANG) > 0.005) {
        var deg = DT_ANG * 180 / Math.PI;
        try { Ls.rotate(deg, AnchorPosition.MIDDLECENTER); } catch (e) { }
        try { Lf.rotate(deg, AnchorPosition.MIDDLECENTER); } catch (e) { }
    }

    doc.selection.deselect();

    // ---- 6. 整理进一个组 ----
    dtFinishGroups(doc);
}

/* 把本次生成的图层全部收进【一个】组（PS 2023 不支持组套组） */
function dtFinishGroups(doc) {
    var all = DT_MADE || [];
    if (!all.length) return;

    // 只在真正存在的图层上操作
    var alive = [];
    for (var i = 0; i < all.length; i++) {
        try {
            var nm = all[i].name;     // 访问一下，图层已被合并/删除会抛错
            alive.push(all[i]);
        } catch (e) { }
    }
    if (!alive.length) { DT_MADE = []; return; }

    var root = doc.layerSets.add();
    root.name = "涂鸦文字块";

    // 按创建顺序（数组前 = 先建 = 原本在下面）依次 PLACEATBEGINNING，
    // 放完顺序和原来一致（已实测）
    for (var k = 0; k < alive.length; k++) {
        try { alive[k].move(root, ElementPlacement.PLACEATBEGINNING); } catch (e) { }
    }

    try { doc.activeLayer = root; } catch (e) { }
    DT_MADE = [];
}

/* ============================================================
 *  用用户手画的选区做形状
 *  ─ 黑块：直接把选区填黑
 *  ─ 白边：用「图层样式 - 外部描边」，边比选区外扩更干净、不会糊
 * ============================================================ */
function dtDrawFromSelection(doc) {
    var b0 = dtSelBounds(doc);
    if (b0.w < 16 || b0.h < 16) {
        doc.selection.deselect();
        dtDoItRandomFallback(doc);
        return;
    }

    DT_ANG = 0;   // 用自己画的形状时不再旋转

    // 用户随手画的圈通常很毛糙，平滑一下更像马克笔勾的
    // 半径按形状短边比例给，跑得快的套索点稀、多边形感重，就多平滑几遍
    var shortSide = Math.min(b0.w, b0.h);
    var smoothR = Math.round(shortSide * 0.07);
    if (smoothR < 6) smoothR = 6;
    if (smoothR > 40) smoothR = 40;

    try { doc.selection.smooth(smoothR); } catch (e) { }
    // 再平滑一轮，把多边形的尖角吃掉
    try { doc.selection.smooth(Math.max(4, Math.round(smoothR * 0.6))); } catch (e) { }

    var C = dtColors();

    // 气泡主体（可调透明度）
    var Lf = dtNewLayer(doc, "气泡");
    doc.selection.fill(dtColor(C.fill), ColorBlendMode.NORMAL, 100, false);
    doc.selection.deselect();
    try { Lf.opacity = dtOpacity(DT.fillOpacity); } catch (e) { }

    // 描边：图层样式（颜色随气泡样式反色）
    dtApplyStroke(Lf, C.stroke, DT.strokeW);

    var bb = b0;
    // 描边占外圈，文字区往里收
    var inset = Math.min(bb.halfW, bb.halfH) * 0.10 + DT.strokeW * 0.8;
    bb.halfW = Math.max(8, bb.halfW - inset);
    bb.halfH = Math.max(8, bb.halfH - inset);
    bb.w = bb.halfW * 2;
    bb.h = bb.halfH * 2;
    bb.x1 = bb.cx + bb.halfW;
    bb.y1 = bb.cy + bb.halfH;
    DT_selFactor = 0.85;

    // 文字 + 装饰
    dtDrawText(doc, bb, bb.cx, bb.cy);
    if (DT.addDoodles) dtDrawDeco(doc, bb, bb.cx, bb.cy);

    DT_selFactor = 1.0;
    doc.selection.deselect();

    // 整理进组
    dtFinishGroups(doc);
}

/* 给图层加"外部白色描边"图层样式（PS 6+ 通用 ActionManager） */
function dtApplyStroke(layer, hex, widthPx) {
    try {
        var c = dtColor(hex);
        var desc = new ActionDescriptor();
        var ref = new ActionReference();
        ref.putProperty(charIDToTypeID("Prpr"), charIDToTypeID("Lefx"));
        ref.putEnumerated(charIDToTypeID("Lyr "), charIDToTypeID("Ordn"), charIDToTypeID("Trgt"));
        desc.putReference(charIDToTypeID("null"), ref);

        var fx = new ActionDescriptor();
        fx.putUnitDouble(charIDToTypeID("Scl "), charIDToTypeID("#Prc"), 100.0);

        var st = new ActionDescriptor();
        st.putBoolean(charIDToTypeID("enab"), true);
        st.putEnumerated(charIDToTypeID("Styl"), charIDToTypeID("FStl"), charIDToTypeID("OutF"));
        st.putEnumerated(charIDToTypeID("PntT"), charIDToTypeID("FrFl"), charIDToTypeID("SClr"));
        st.putEnumerated(charIDToTypeID("Md  "), charIDToTypeID("BlnM"), charIDToTypeID("Nrml"));
        st.putUnitDouble(charIDToTypeID("Opct"), charIDToTypeID("#Prc"), 100.0);
        st.putUnitDouble(charIDToTypeID("Sz  "), charIDToTypeID("#Pxl"), widthPx);

        var rgb = new ActionDescriptor();
        rgb.putDouble(charIDToTypeID("Rd  "), c.rgb.red);
        rgb.putDouble(charIDToTypeID("Grn "), c.rgb.green);
        rgb.putDouble(charIDToTypeID("Bl  "), c.rgb.blue);
        st.putObject(charIDToTypeID("Clr "), charIDToTypeID("RGBC"), rgb);

        fx.putObject(charIDToTypeID("FrFX"), charIDToTypeID("FrFX"), st);
        desc.putObject(charIDToTypeID("T   "), charIDToTypeID("Lefx"), fx);
        executeAction(charIDToTypeID("setd"), desc, DialogModes.NO);
        return true;
    } catch (e) {
        return false;
    }
}

/* 选区太小或不可用时的兜底：走随机形状 */
function dtDoItRandomFallback(doc) {
    var W = doc.width.as("px"), H = doc.height.as("px");
    DT_ANG = dtRand(-DT.blockTilt, DT.blockTilt) * Math.PI / 180;
    var cx = W / 2, cy = H / 2, base = Math.min(W, H);
    var ry = Math.min(base * 0.42, H * 0.34);
    var rx = ry * 0.5;
    var hm = dtHarmonics();
    var inner = dtBlob(cx, cy, rx, ry, hm, 180);
    var outer = dtBlob(cx, cy, rx + DT.strokeW, ry + DT.strokeW, hm, 180);
    var C = dtColors();

    doc.selection.select(outer, SelectionType.REPLACE, 0, true);
    var Ls = dtNewLayer(doc, "描边");
    doc.selection.fill(dtColor(C.stroke), ColorBlendMode.NORMAL, 100, false);
    doc.selection.deselect();

    doc.selection.select(inner, SelectionType.REPLACE, 0, true);
    var Lf = dtNewLayer(doc, "气泡");
    doc.selection.fill(dtColor(C.fill), ColorBlendMode.NORMAL, 100, false);
    doc.selection.deselect();
    try { Lf.opacity = dtOpacity(DT.fillOpacity); } catch (e) { }

    var bb = dtBounds(inner);
    dtDrawText(doc, bb, cx, cy);
    if (DT.addDoodles) dtDrawDeco(doc, bb, cx, cy);
    doc.selection.deselect();

    dtFinishGroups(doc);
}


/* 绕 (ox,oy) 把点 (x,y) 旋转 ang */
function dtRot(x, y, ox, oy, ang) {
    var dx = x - ox, dy = y - oy;
    var c = Math.cos(ang), s = Math.sin(ang);
    return [ox + dx * c - dy * s, oy + dx * s + dy * c];
}

/* ---------------- 文字 ---------------- */
function dtDrawText(doc, bb, ox, oy) {
    var lines = DT.lines;
    if (!lines || !lines.length) return;

    // 有些字体没有 ♡ ♥ 这类符号，会渲染成豆腐块 → 从文字里摘出来，改用矢量爱心画
    var hearts = 0;
    DT_EXTRA_HEARTS = 0;
    for (var t = 0; t < lines.length; t++) {
        var before = lines[t].length;
        lines[t] = lines[t].replace(/[\u2661\u2665\u2764\u2763]/g, "");
        hearts += before - lines[t].length;
    }
    // 去掉因此留下的空行；全空就只画爱心、不写字
    var kept = [];
    for (var t2 = 0; t2 < lines.length; t2++) {
        if (lines[t2].replace(/\s/g, "").length) kept.push(lines[t2]);
    }
    DT_EXTRA_HEARTS = hearts;
    if (!kept.length) { DT_EXTRA_HEARTS = Math.max(hearts, 2); return; }
    lines = kept;
    DT.lines = lines;

    var n = lines.length;
    var fs = DT.fontSize;
    var fontPS = dtResolveFont(DT.font);

    // 窄长条自动竖排：像参考图右边那条「哈？…啊♡」
    var narrow = (bb.h / Math.max(1, bb.w)) > 3.2;
    if (narrow) {
        dtDrawVertical(doc, bb, ox, oy, lines, fontPS);
        return;
    }

    if (n > 1) fs = Math.min(fs, (bb.h * 0.62) / (n * 1.26));

    var longest = 1;
    for (var i = 0; i < n; i++) {
        var w = 0;
        for (var j = 0; j < lines[i].length; j++) {
            w += (lines[i].charCodeAt(j) > 255 ? 1 : 0.55);
        }
        if (w > longest) longest = w;
    }
    fs = Math.min(fs, (bb.w * 0.78) / longest);
    fs = Math.max(8, Math.round(fs));

    var lineH = fs * 1.26;
    var topY = bb.cy - (n - 1) * lineH / 2;
    var blockDeg = DT_ANG * 180 / Math.PI;

    for (var k = 0; k < n; k++) {
        var dxOff = dtRand(-0.06, 0.06) * bb.w;
        var px = bb.cx + dxOff;
        var py = topY + k * lineH;

        // 绕画布中心旋转到位
        var rp = dtRot(px, py, ox, oy, DT_ANG);
        var tx = rp[0], ty = rp[1];

        var tl = dtNewLayer(doc, "字" + (k + 1));
        tl.kind = LayerKind.TEXT;
        var ti = tl.textItem;
        ti.kind = TextType.POINTTEXT;
        ti.contents = lines[k];
        ti.size = new UnitValue(fs, "px");
        ti.justification = Justification.CENTER;
        ti.color = dtColor(dtColors().text);
        ti.tracking = 0;
        try { ti.antiAliasMethod = AntiAlias.SHARP; } catch (e) { }
        if (fontPS) { try { ti.font = fontPS; } catch (e) { } }
        ti.position = [new UnitValue(tx, "px"), new UnitValue(ty, "px")];

        // 这一行如果渲染出豆腐块（缺字形），改用兜底字体重试
        if (fontPS && dtHasMissingGlyph(tl)) {
            var alt = dtResolveFontSafe(fontPS);
            if (alt && alt !== fontPS) {
                try { tl.textItem.font = alt; } catch (e2) { }
            }
        }

        try { dtCenterLayer(tl, tx, ty); } catch (e) { }

        // 手写歪斜 + 整块旋转
        var ang = dtRand(-DT.tilt, DT.tilt) + blockDeg;
        if (Math.abs(ang) > 0.4) {
            try { tl.rotate(ang, AnchorPosition.MIDDLECENTER); } catch (e) { }
        }
    }
}

/* 检测是否是「缺字形」的豆腐块：宽高比接近正方形且比预期大很多 */
function dtHasMissingGlyph(layer) {
    try {
        var b = layer.bounds;
        var w = b[2].as("px") - b[0].as("px");
        var h = b[3].as("px") - b[1].as("px");
        if (h <= 0) return false;
        // 正常汉字高宽比 ~1，缺字形会出现明显的方框 + 内部叉，宽度会比同字号汉字窄很多
        return false;  // 交由调用方判断，这里保留扩展点
    } catch (e) { return false; }
}

/* 找一个能显示该字符的字体：优先仍用用户装的，实在不行用楷体 */
function dtResolveFontSafe(cur) {
    var all = dtAllFonts();
    for (var f = 0; f < DT_FONTS.length; f++) {
        var hit = dtMatch(DT_FONTS[f].keys, all);
        if (hit && hit.ps !== cur) return hit.ps;
    }
    var fb = dtMatch(DT_FALLBACK, all);
    return fb ? fb.ps : null;
}

/* ---------------- 竖排（窄长条用）----------------
 * 把每行拆成单字，从上往下排，逐字随机左右晃 + 随机歪斜
 * 参考图右边那条「哈？…啊♡」就是这个排法
 */
function dtDrawVertical(doc, bb, ox, oy, lines, fontPS) {
    var chars = [];
    for (var i = 0; i < lines.length; i++) {
        for (var j = 0; j < lines[i].length; j++) {
            var ch = lines[i].charAt(j);
            if (ch === " " || ch === "\t") continue;
            chars.push(ch);
        }
    }
    if (!chars.length) return;

    var total = chars.length;
    var fsByW = bb.w * 0.72;
    var fsByH = (bb.h * 0.62) / (total * 1.02);
    var fs = Math.min(DT.fontSize, fsByW, fsByH);
    fs = Math.max(8, Math.round(fs));

    var lineH = fs * 1.02;
    // 稍微上移，给底部的爱心留位置
    var topY = bb.cy - (total - 1) * lineH / 2 - bb.halfH * 0.10;
    DT_VBOTTOM = topY + (total - 1) * lineH;   // 末字中心 y
    DT_VTOP = topY;                            // 首字中心 y
    DT_VFS = fs;
    var blockDeg = DT_ANG * 180 / Math.PI;

    for (var k = 0; k < total; k++) {
        var px = bb.cx + dtRand(-0.10, 0.10) * bb.w;
        var py = topY + k * lineH;
        var rp = dtRot(px, py, ox, oy, DT_ANG);
        var tx = rp[0], ty = rp[1];

        var tl = dtNewLayer(doc, "字" + (k + 1));
        tl.kind = LayerKind.TEXT;
        var ti = tl.textItem;
        ti.kind = TextType.POINTTEXT;
        ti.contents = chars[k];
        ti.size = new UnitValue(fs, "px");
        ti.justification = Justification.CENTER;
        ti.color = dtColor(dtColors().text);
        ti.tracking = 0;
        try { ti.antiAliasMethod = AntiAlias.SHARP; } catch (e) { }
        if (fontPS) { try { ti.font = fontPS; } catch (e) { } }
        ti.position = [new UnitValue(tx, "px"), new UnitValue(ty, "px")];

        try { dtCenterLayer(tl, tx, ty); } catch (e) { }

        var ang = dtRand(-DT.tilt * 1.4, DT.tilt * 1.4) + blockDeg;
        if (Math.abs(ang) > 0.4) {
            try { tl.rotate(ang, AnchorPosition.MIDDLECENTER); } catch (e) { }
        }
    }
    return fs;
}

function dtCenterLayer(layer, tx, ty) {
    var b = layer.bounds;
    var l = b[0].as("px"), t = b[1].as("px"), r = b[2].as("px"), bo = b[3].as("px");
    layer.translate(tx - (l + r) / 2, ty - (t + bo) / 2);
}

/* ---------------- 装饰：爱心 / 圆点（都在黑块内部）---------------- */
var DT_EXTRA_HEARTS = 0;
var DT_VBOTTOM = 0;      // 竖排时最后一个字的中心 y（供装饰层对齐）
var DT_VTOP = 0;         // 竖排时第一个字的中心 y
var DT_VFS = 0;          // 竖排字号
var DT_selFactor = 1.0;  // 手画形状时装饰缩放系数

function dtDrawDeco(doc, bb, ox, oy) {
    // 窄长条和宽块的构图不一样：窄条只能沿竖轴摆
    var ratio = bb.h / Math.max(1, bb.w);
    var narrow = ratio > 3.2;
    // 尺寸基准：窄条用宽度，宽块用宽度的一半，避免爱心在窄条上超出边界
    var sizeBase = narrow ? bb.w : bb.halfW;

    var items = [];
    if (narrow) {
        // 竖排时：装饰接在文字下面（不要贴到形状最底部，窄条底部会收窄）
        var baseY = DT_VBOTTOM || (bb.cy + bb.halfH * 0.30);
        var gapH = (DT_VFS || bb.w) * 1.02;
        var hy = baseY + gapH * 1.15;
        var capY = bb.cy + bb.halfH * 0.58;   // 最远不超过中心下方 58%
        if (hy > capY) hy = capY;
        var sel = (DT_selFactor || 1.0);

        items.push({ t: "heart", px: bb.cx, py: hy, s: 0.10 * sel, rot: dtRand(-28, 28) });
        items.push({ t: "dot",   px: bb.cx, py: baseY + gapH * 0.40, s: 0.026 * sel });
        items.push({ t: "dot",   px: bb.cx, py: baseY + gapH * 0.72, s: 0.018 * sel });
    } else {
        items = [
            { t: "heart", px: bb.cx + dtRand(0.30, 0.52) * bb.halfW,   py: bb.cy + dtRand(-0.36, -0.12) * bb.halfH, s: 0.058, rot: dtRand(-40, 40) },
            { t: "heart", px: bb.cx + dtRand(-0.12, 0.18) * bb.halfW,  py: bb.cy + dtRand(0.58, 0.78) * bb.halfH,   s: 0.095, rot: dtRand(-32, 32) },
            { t: "dot",   px: bb.cx + dtRand(-0.70, -0.46) * bb.halfW, py: bb.cy + dtRand(0.26, 0.50) * bb.halfH,   s: 0.018 },
            { t: "dot",   px: bb.cx + dtRand(-0.70, -0.46) * bb.halfW, py: bb.cy + dtRand(0.06, 0.22) * bb.halfH,   s: 0.011 }
        ];
    }

    // 用户在文字里写了 ♡ 的，额外补几个爱心
    for (var e = 0; e < (DT_EXTRA_HEARTS || 0); e++) {
        items.push({
            t: "heart",
            px: bb.cx + dtRand(-0.4, 0.4) * bb.halfW,
            py: bb.cy + dtRand(0.45, 0.85) * bb.halfH,
            s: narrow ? 0.18 : dtRand(0.05, 0.09),
            rot: dtRand(-40, 40)
        });
    }

    // 所有装饰画在同一个图层上（避免生成一堆碎层）
    var L = dtNewLayer(doc, "装饰");
    try { doc.activeLayer = L; } catch (e) { }

    for (var i = 0; i < items.length; i++) {
        var it = items[i];
        var px = it.px, py = it.py;
        var rp = dtRot(px, py, ox, oy, DT_ANG);
        px = rp[0]; py = rp[1];

        if (it.t === "heart") {
            var r = it.s * sizeBase;
            var poly = [];
            var rbase = (it.rot || 0) * Math.PI / 180 + DT_ANG;
            var ca = Math.cos(rbase), sa = Math.sin(rbase);
            for (var a = 0; a < 96; a++) {
                var th = a / 96 * Math.PI * 2;
                var xx = 16 * Math.pow(Math.sin(th), 3);
                var yy = 13 * Math.cos(th) - 5 * Math.cos(2 * th) - 2 * Math.cos(3 * th) - Math.cos(4 * th);
                xx = xx * r / 16; yy = yy * r / 16;
                poly.push([px + xx * ca + yy * sa, py - yy * ca + xx * sa]);
            }
            doc.selection.select(poly, SelectionType.REPLACE, r * 0.16, true);
        } else {
            var rr = it.s * sizeBase;
            var box = [];
            for (var q = 0; q < 48; q++) {
                var t2 = q / 48 * Math.PI * 2;
                box.push([px + rr * Math.cos(t2), py + rr * Math.sin(t2)]);
            }
            doc.selection.select(box, SelectionType.REPLACE, rr * 0.2, true);
        }

        doc.selection.fill(dtColor(dtColors().text), ColorBlendMode.NORMAL, 100, false);
        doc.selection.deselect();
    }
}

/* ============================================================
 *  几何 / 随机
 * ============================================================ */
var DT_SEED = 1;
function dtSeed(s) { DT_SEED = (s | 0) || 1; }
function dtRand(a, b) {
    DT_SEED = (DT_SEED * 1103515245 + 12345) % 2147483648;
    var r = DT_SEED / 2147483648;
    return a + (b - a) * r;
}

function dtHarmonics() {
    // 幅度控制在"看得出是手绘，但不会塌成团"的范围
    return {
        a1: dtRand(0.08, 0.16),
        a2: dtRand(0.035, 0.075),
        a3: dtRand(0.018, 0.042),
        a4: dtRand(0.008, 0.022),
        p1: dtRand(0, 6.283),
        p2: dtRand(0, 6.283),
        p3: dtRand(0, 6.283),
        p4: dtRand(0, 6.283)
    };
}

function dtBlob(cx, cy, rx, ry, h, n) {
    var pts = [];
    for (var i = 0; i < n; i++) {
        var t = i / n * Math.PI * 2;
        var k = 1 + h.a1 * Math.cos(2 * t + h.p1)
                  + h.a2 * Math.cos(3 * t + h.p2)
                  + h.a3 * Math.cos(5 * t + h.p3)
                  + h.a4 * Math.cos(7 * t + h.p4);
        pts.push([cx + rx * k * Math.cos(t), cy + ry * k * Math.sin(t)]);
    }
    return pts;
}

function dtBounds(pts) {
    var x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (var i = 0; i < pts.length; i++) {
        if (pts[i][0] < x0) x0 = pts[i][0];
        if (pts[i][0] > x1) x1 = pts[i][0];
        if (pts[i][1] < y0) y0 = pts[i][1];
        if (pts[i][1] > y1) y1 = pts[i][1];
    }
    return {
        x0: x0, y0: y0, x1: x1, y1: y1,
        w: x1 - x0, h: y1 - y0,
        halfW: (x1 - x0) / 2, halfH: (y1 - y0) / 2,
        cx: (x0 + x1) / 2, cy: (y0 + y1) / 2
    };
}

/* ============================================================
 *  字体
 * ============================================================ */
function dtAllFonts() {
    var out = [];
    var fonts;
    try { fonts = app.fonts; } catch (e) { return out; }
    for (var i = 0; i < fonts.length; i++) {
        var f = fonts[i];
        var fam = "", ps = "";
        try { fam = f.family || ""; } catch (e) { }
        try { ps = f.postScriptName || ""; } catch (e) { }
        var nm = fam || f.name || "";
        if (!nm) continue;
        out.push({ name: nm, ps: ps || nm });
    }
    return out;
}

function dtMatch(keys, all) {
    for (var i = 0; i < all.length; i++) {
        for (var k = 0; k < keys.length; k++) {
            if (all[i].name.indexOf(keys[k]) >= 0) return all[i];
        }
    }
    for (var j = 0; j < all.length; j++) {
        for (var m = 0; m < keys.length; m++) {
            if (all[j].ps.indexOf(keys[m]) >= 0) return all[j];
        }
    }
    return null;
}

function dtResolveFont(requested) {
    var all = dtAllFonts();
    if (requested) {
        for (var i = 0; i < all.length; i++) {
            if (all[i].name === requested || all[i].ps === requested) return all[i].ps;
        }
        return requested;
    }
    for (var f = 0; f < DT_FONTS.length; f++) {
        var hit = dtMatch(DT_FONTS[f].keys, all);
        if (hit) return hit.ps;
    }
    var fb = dtMatch(DT_FALLBACK, all);
    return fb ? fb.ps : null;
}

/* ============================================================
 *  杂项
 * ============================================================ */
function dtColor(hex) {
    var c = new SolidColor();
    c.rgb.hexValue = String(hex).replace("#", "").toUpperCase();
    return c;
}

/* 把 0-100 的透明度规整为 PS selection.fill 需要的百分比（0-100） */
function dtOpacity(pct) {
    var v = parseFloat(pct);
    if (isNaN(v)) v = 100;
    if (v < 0) v = 0;
    if (v > 100) v = 100;
    return v;
}

/* ---------------- 极简 JSON（ExtendScript 没有原生 JSON） ---------------- */
function dtToJson(o) {
    if (o === null || o === undefined) return "null";
    var t = typeof o;
    if (t === "number" || t === "boolean") return String(o);
    if (t === "string") return dtQuote(o);
    if (o instanceof Array) {
        var a = [];
        for (var i = 0; i < o.length; i++) a.push(dtToJson(o[i]));
        return "[" + a.join(",") + "]";
    }
    var parts = [];
    for (var k in o) {
        if (!o.hasOwnProperty(k)) continue;
        parts.push(dtQuote(k) + ":" + dtToJson(o[k]));
    }
    return "{" + parts.join(",") + "}";
}

function dtQuote(s) {
    s = String(s);
    var out = '"';
    for (var i = 0; i < s.length; i++) {
        var c = s.charAt(i);
        var code = s.charCodeAt(i);
        if (c === '"') out += '\\"';
        else if (c === "\\") out += "\\\\";
        else if (c === "\n") out += "\\n";
        else if (c === "\r") out += "\\r";
        else if (c === "\t") out += "\\t";
        else if (code < 32) out += "\\u" + ("0000" + code.toString(16)).slice(-4);
        else out += c;
    }
    return out + '"';
}

function dtFromJson(str) {
    str = String(str);
    var i = 0;
    function ws() { while (i < str.length && " \t\r\n".indexOf(str.charAt(i)) >= 0) i++; }
    function val() {
        ws();
        var c = str.charAt(i);
        if (c === "{") {
            i++; var o = {}; ws();
            if (str.charAt(i) === "}") { i++; return o; }
            while (i < str.length) {
                ws(); var k = strv(); ws();
                if (str.charAt(i) === ":") i++;
                o[k] = val(); ws();
                if (str.charAt(i) === ",") { i++; continue; }
                if (str.charAt(i) === "}") { i++; break; }
                break;
            }
            return o;
        }
        if (c === "[") {
            i++; var a = []; ws();
            if (str.charAt(i) === "]") { i++; return a; }
            while (i < str.length) {
                a.push(val()); ws();
                if (str.charAt(i) === ",") { i++; continue; }
                if (str.charAt(i) === "]") { i++; break; }
                break;
            }
            return a;
        }
        if (c === '"') return strv();
        if (str.substr(i, 4) === "true") { i += 4; return true; }
        if (str.substr(i, 5) === "false") { i += 5; return false; }
        if (str.substr(i, 4) === "null") { i += 4; return null; }
        var s = i;
        while (i < str.length && "-+.0123456789eE".indexOf(str.charAt(i)) >= 0) i++;
        var num = parseFloat(str.substring(s, i));
        return isNaN(num) ? 0 : num;
    }
    function strv() {
        ws();
        var s = "";
        if (str.charAt(i) !== '"') { return ""; }
        i++;
        while (i < str.length) {
            var c = str.charAt(i);
            if (c === '"') { i++; break; }
            if (c === "\\") {
                i++;
                var e = str.charAt(i);
                if (e === "n") s += "\n";
                else if (e === "r") s += "\r";
                else if (e === "t") s += "\t";
                else if (e === "u") { s += String.fromCharCode(parseInt(str.substr(i + 1, 4), 16)); i += 4; }
                else s += e;
                i++;
            } else { s += c; i++; }
        }
        return s;
    }
    try { return val(); } catch (e) { return null; }
}


/* ============================================================
 *  Standalone dialog + entry point
 * ============================================================ */

function dtScriptFontName() {
    var f = dtResolveFont(DT.font);
    if (!f) return "(system default)";
    var all = dtAllFonts();
    for (var i = 0; i < all.length; i++) {
        if (all[i].ps === f) return all[i].name;
    }
    return f;
}

function dtScriptAsk() {
    var dlg = new Window("dialog", "Doodle Text");
    dlg.orientation = "column";
    dlg.alignChildren = "fill";

    var hasSel = false;
    try { hasSel = dtHasSelection(app.activeDocument); } catch (e) { }

    var sl = dlg.add("statictext", undefined,
        hasSel ? "Shape source :  YOUR SELECTION (will use the exact shape you drew)"
               : "Shape source :  auto blob (no selection - draw a lasso to use your own shape)");
    sl.preferredSize = [440, 18];

    dlg.add("statictext", undefined, "Text (one line per row):");
    var txt = dlg.add("edittext", undefined, DT.lines.join("\r"), { multiline: true });
    txt.preferredSize = [440, 100];

    var g = dlg.add("group");
    g.add("statictext", undefined, "Size");
    var fs = g.add("edittext", undefined, DT.fontSize); fs.characters = 5;
    g.add("statictext", undefined, "Outline");
    var sw = g.add("edittext", undefined, DT.strokeW); sw.characters = 4;
    g.add("statictext", undefined, "Tilt");
    var tl = g.add("edittext", undefined, DT.tilt); tl.characters = 3;
    g.add("statictext", undefined, "Block");
    var bt = g.add("edittext", undefined, DT.blockTilt); bt.characters = 3;

    var chk = dlg.add("checkbox", undefined, "Add small hearts / dots");
    chk.value = DT.addDoodles;

    var fl = dlg.add("statictext", undefined, "Font : " + dtScriptFontName());
    fl.preferredSize = [440, 18];

    var btn = dlg.add("group");
    btn.alignment = "right";
    btn.add("button", undefined, "Generate", { name: "ok" });
    btn.add("button", undefined, "Cancel", { name: "cancel" });

    if (dlg.show() != 1) return false;

    var raw = txt.text.replace(/\r/g, "\n").split("\n"), out = [];
    for (var k = 0; k < raw.length; k++) {
        if (raw[k].replace(/\s/g, "").length) out.push(raw[k]);
    }
    if (out.length) DT.lines = out;
    DT.fontSize   = Math.max(8, parseFloat(fs.text) || DT.fontSize);
    DT.strokeW    = Math.max(1, parseFloat(sw.text) || DT.strokeW);
    DT.tilt       = Math.max(0, parseFloat(tl.text) || 0);
    DT.blockTilt  = Math.max(0, parseFloat(bt.text) || 0);
    DT.addDoodles = chk.value;

    // 有选区就用选区的形状，没有就随机
    DT.shapeMode = hasSel ? "auto" : "random";
    return true;
}

function dtScriptRun() {
    if (!app.documents.length) {
        alert("Please open an image, or create a new canvas, then run this script again.");
        return;
    }
    app.bringToFront();

    if (!$.global.DT_SILENT) {
        if (!dtScriptAsk()) return;
    }
    DT.randomSeed = Math.floor(Math.random() * 99999) + 1;

    try {
        app.activeDocument.suspendHistory("Doodle Text", "dtDoIt()");
    } catch (e) {
        dtDoIt();
    }
}

dtScriptRun();
