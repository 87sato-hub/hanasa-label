"use strict";
// 花材ラベル作成アプリ（株式会社花の店サトウ）
// 保存はすべてこの端末のブラウザの中（localStorage）。外へ送る通信はしない。

const APP_VERSION = "1.1.0";
const STORE_KEY = "hanasa-label-v1";

// ── ラベルの大きさ（62mm幅・長尺ロール / 300dpi） ──
const DPI = 300;
const MM = DPI / 25.4;              // 1mm あたりの点の数
const LABEL_W_MM = 62;
const LABEL_W = Math.round(LABEL_W_MM * MM); // 732
const SIDE = Math.round(5 * MM);    // 左右の余白（印刷できない端より内側）
// 印刷のフォント（iPad に入っている物 ＋ Google Fonts）
const FONTS = [
  { id: "hira-mincho", label: "ヒラギノ明朝", note: "iPad標準・上品", css: '"Hiragino Mincho ProN", "Hiragino Mincho Pro", "Yu Mincho", serif' },
  { id: "hira-kaku", label: "ヒラギノ角ゴ", note: "iPad標準・すっきり", css: '"Hiragino Sans", "Hiragino Kaku Gothic ProN", sans-serif' },
  { id: "hira-maru", label: "ヒラギノ丸ゴ", note: "iPad標準・やわらか", css: '"Hiragino Maru Gothic ProN", "Hiragino Sans", sans-serif' },
  { id: "shippori", label: "しっぽり明朝", note: "上品・少し太め", css: '"Shippori Mincho", serif', google: "Shippori+Mincho:wght@400;600" },
  { id: "zen-old", label: "Zen オールド明朝", note: "古風・落ち着き", css: '"Zen Old Mincho", serif', google: "Zen+Old+Mincho:wght@400;600" },
  { id: "klee", label: "クレー", note: "手書き風・あたたか", css: '"Klee One", serif', google: "Klee+One:wght@400;600" },
  { id: "zen-maru", label: "Zen 丸ゴシック", note: "やわらか・読みやすい", css: '"Zen Maru Gothic", sans-serif', google: "Zen+Maru+Gothic:wght@400;700" },
];
function fontDef(id) { return FONTS.find((f) => f.id === (id || S.font)) || FONTS[0]; }
function FACE() { return fontDef().css; }
// Google Fonts は、選んだときだけ読み込む（ネット接続が必要）
function useFont(id) {
  const f = fontDef(id);
  if (!f.google || document.getElementById("gf-" + f.id)) return;
  document.head.append(Object.assign(document.createElement("link"), {
    id: "gf-" + f.id, rel: "stylesheet", href: `https://fonts.googleapis.com/css2?family=${f.google}&display=swap`,
  }));
}
// 文字が読み込まれるのを待つ（読み込む前に描くと、別の字で出てしまうため）
async function fontReady(text) {
  const f = fontDef();
  if (!f.google || !document.fonts) return;
  useFont(f.id);
  try {
    await new Promise((r) => setTimeout(r, 0));
    await Promise.all([document.fonts.load(`400 40px ${f.css}`, text), document.fonts.load(`600 40px ${f.css}`, text)]);
  } catch (e) { /* 読めなければ iPad の字で出る */ }
}
function labelText() { return (S.title || "") + items.map((x) => "・" + x.text).join("") + (S.staffPrefix || "") + (S.selectedStaff || "") + "（花材）"; }

// ────────────────────────────────
// 保存データ
// ────────────────────────────────
function defaultSettings() {
  return {
    version: 1,
    staff: [],
    selectedStaff: null,
    logo: null,          // dataURL
    logoMono: true,
    title: "使用花材のご案内",
    staffPrefix: "担当：",
    autoNext: false,
    font: "hira-mincho",
    master: DEFAULT_FLOWERS.map(([name, ...aliases]) => ({ name, aliases, pinned: false })),
    usage: {},           // 花材名 → 使った回数
  };
}

function loadSettings() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return defaultSettings();
    return { ...defaultSettings(), ...JSON.parse(raw) };
  } catch (e) {
    return defaultSettings();
  }
}

let S = loadSettings();
function save() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(S));
  } catch (e) {
    toast("保存できませんでした。ロゴ画像を小さくしてみてください。");
  }
}
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

// 今回の花材（保存しない）
let items = [];          // { text, known }
const undoStack = [];

// ────────────────────────────────
// 花材名の照合（AIなし・マスター照合）
// ────────────────────────────────
function norm(s) {
  return (s || "")
    .normalize("NFKC")
    .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60)) // カタカナ→ひらがな
    .replace(/[\s・･、。，．,.!！?？「」『』（）()\-－—―〜~]/g, "")
    .toLowerCase();
}

let index = new Map();   // 正規化した言葉 → 花材名
let maxKey = 1;
function buildIndex() {
  index = new Map();
  maxKey = 1;
  for (const f of S.master) {
    for (const w of [f.name, ...f.aliases]) {
      const k = norm(w);
      if (!k) continue;
      if (!index.has(k)) index.set(k, f.name);
      if (k.length > maxKey) maxKey = k.length;
    }
  }
}

// 話した・打った言葉を、花材ごとに切り分ける
const COLORS = ["ぴんく", "しろい", "しろ", "白い", "白", "あかい", "あか", "赤い", "赤", "きいろい", "きいろ", "黄色い", "黄色", "むらさき", "紫", "おれんじ", "あおい", "あお", "青い", "青", "みどり", "緑", "ほわいと", "れっど", "いえろー", "こい", "濃い", "うすい", "薄い", "ちいさい", "小さい", "おおきい", "大きい"];
const FILLERS = ["それから", "それと", "えーと", "えっと", "あとは", "あと", "えー", "あの", "と", "や", "に", "も", "で", "の",
  ...COLORS.flatMap((c) => [c + "の", c])].sort((a, b) => b.length - a.length);
const COUNT_RE = /^([0-9]+|[一二三四五六七八九十百]+)(ほん|ぽん|ぼん|本|りん|輪|えだ|枝|たば|束|つ|こ|個)/;

function parseFlowers(text) {
  const out = [];
  // 「、」や空白で大きく区切ってから、その中をマスターで切り分ける
  const chunks = (text || "").normalize("NFKC").split(/[\s、。,，.．\n]+/).filter(Boolean);
  for (const chunk of chunks) {
    const s = norm(chunk);
    let i = 0;
    let unknown = "";
    const flush = () => {
      let u = unknown;
      // 前後のつなぎ言葉を外す
      let changed = true;
      while (changed && u) {
        changed = false;
        for (const f of FILLERS) {
          if (u.startsWith(f) && u.length > f.length) { u = u.slice(f.length); changed = true; }
          if (u.endsWith(f) && u.length > f.length) { u = u.slice(0, -f.length); changed = true; }
        }
      }
      if (u && !FILLERS.includes(u)) out.push({ text: toKatakana(u), known: false });
      unknown = "";
    };
    while (i < s.length) {
      let hit = null;
      for (let L = Math.min(maxKey, s.length - i); L >= 1; L--) {
        const name = index.get(s.substr(i, L));
        if (name) { hit = { name, L }; break; }
      }
      if (hit) {
        flush();
        out.push({ text: hit.name, known: true });
        i += hit.L;
        continue;
      }
      const m = s.slice(i).match(COUNT_RE);
      if (m) { flush(); i += m[0].length; continue; }   // 「3本」などは外す
      if (!unknown) {
        const f = FILLERS.find((w) => s.startsWith(w, i));
        if (f) { i += f.length; continue; }
      }
      unknown += s[i];
      i++;
    }
    flush();
  }
  return out;
}

function toKatakana(s) {
  return s.replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60));
}

// ────────────────────────────────
// 今回の花材の操作
// ────────────────────────────────
function snapshot() {
  undoStack.push(JSON.stringify(items));
  if (undoStack.length > 50) undoStack.shift();
}

function addItems(list) {
  const fresh = list.filter((it) => !items.some((x) => x.text === it.text));
  if (!fresh.length) return 0;
  snapshot();
  for (const it of fresh) {
    items.push(it);
    if (it.known) S.usage[it.text] = (S.usage[it.text] || 0) + 1;
  }
  save();
  render();
  return fresh.length;
}

function addFromText(text) {
  const parsed = parseFlowers(text);
  if (!parsed.length) { toast("花材が見つかりませんでした。"); return; }
  const n = addItems(parsed);
  const unk = parsed.filter((p) => !p.known).length;
  if (n === 0) toast("もう入っています。");
  else if (unk) toast(`${n}つ追加しました。赤い花材は、タップして直してください。`);
}

function toggleFlower(name) {
  const i = items.findIndex((x) => x.text === name);
  if (i >= 0) { snapshot(); items.splice(i, 1); render(); }
  else addItems([{ text: name, known: true }]);
}

// ────────────────────────────────
// 画面を描く
// ────────────────────────────────
const $ = (id) => document.getElementById(id);
function el(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  Object.assign(e, props);
  for (const k of kids) e.append(k);
  return e;
}

const DEFAULT_QUICK = ["バラ", "スプレーバラ", "カーネーション", "ガーベラ", "カスミソウ", "トルコキキョウ", "アルストロメリア", "スプレーマム", "スターチス", "ユリ", "ユーカリ", "レザーファン", "ドラセナ", "ルスカス", "ゴッドセフィアナ", "ヒペリカム"];

function quickList() {
  const names = new Set(S.master.map((f) => f.name));
  const pinned = S.master.filter((f) => f.pinned).map((f) => f.name);
  const used = Object.entries(S.usage).filter(([n]) => names.has(n)).sort((a, b) => b[1] - a[1]).map(([n]) => n);
  const list = [...new Set([...pinned, ...used, ...DEFAULT_QUICK.filter((n) => names.has(n))])];
  return list.slice(0, Math.max(16, pinned.length));
}

function render() {
  // よく使う花材
  const q = $("quick");
  q.replaceChildren(...quickList().map((n) => {
    const on = items.some((x) => x.text === n);
    return el("button", { className: "chip" + (on ? " used" : ""), textContent: n, onclick: () => toggleFlower(n) });
  }));

  // 今回の花材
  const ol = $("items");
  ol.replaceChildren(...items.map((it, i) => el("li", { className: it.known ? "" : "unknown" },
    el("button", { className: "name", textContent: "・" + it.text, onclick: () => openPick("fix", i) }),
    el("button", { className: "mini", textContent: "↑", ariaLabel: "上へ", disabled: i === 0, onclick: () => { snapshot(); [items[i - 1], items[i]] = [items[i], items[i - 1]]; render(); } }),
    el("button", { className: "mini", textContent: "×", ariaLabel: "消す", onclick: () => { snapshot(); items.splice(i, 1); render(); } }),
  )));
  $("itemsEmpty").hidden = items.length > 0;
  $("count").textContent = items.length ? `（${items.length}）` : "";
  $("btnUndo").disabled = undoStack.length === 0;
  $("btnClear").disabled = items.length === 0;

  // 担当者
  const st = $("staff");
  st.replaceChildren(...S.staff.map((n) => el("button", {
    className: "chip" + (S.selectedStaff === n ? " on" : ""), textContent: n,
    onclick: () => { S.selectedStaff = S.selectedStaff === n ? null : n; save(); render(); },
  })));
  $("staffEmpty").hidden = S.staff.length > 0;

  drawLabel($("label"));
  if (fontDef().google) fontReady(labelText()).then(() => drawLabel($("label")));
  const notes = [];
  if (!items.length) notes.push("花材を入れてください。");
  if (items.some((x) => !x.known)) notes.push("赤い花材（マスターに無い言葉）があります。");
  if (!S.selectedStaff && S.staff.length) notes.push("担当者を選んでください。");
  if (!S.logo) notes.push("ロゴは「設定」から登録できます。");
  $("previewNote").textContent = notes.join(" ");
  $("btnPrint").disabled = $("btnSave").disabled = items.length === 0;
}

// ────────────────────────────────
// ラベルの絵をつくる（300dpi）
// ────────────────────────────────
let logoImage = null;
function loadLogo() {
  logoImage = null;
  if (!S.logo) { render(); return; }
  const img = new Image();
  img.onload = () => { logoImage = S.logoMono ? toMono(img) : img; render(); };
  img.src = S.logo;
}

function toMono(img) {
  const c = document.createElement("canvas");
  c.width = img.naturalWidth; c.height = img.naturalHeight;
  const x = c.getContext("2d");
  x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height);
  x.drawImage(img, 0, 0);
  const d = x.getImageData(0, 0, c.width, c.height);
  const p = d.data;
  for (let i = 0; i < p.length; i += 4) {
    const a = p[i + 3] / 255;
    const y = (0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2]) * a + 255 * (1 - a);
    const v = y < 160 ? 0 : 255;
    p[i] = p[i + 1] = p[i + 2] = v; p[i + 3] = 255;
  }
  x.putImageData(d, 0, 0);
  return c;
}

function drawSpaced(ctx, text, cx, y, spacing) {
  const chars = [...text];
  const widths = chars.map((c) => ctx.measureText(c).width);
  const total = widths.reduce((a, b) => a + b, 0) + spacing * (chars.length - 1);
  let x = cx - total / 2;
  ctx.textAlign = "left";
  chars.forEach((c, i) => { ctx.fillText(c, x, y); x += widths[i] + spacing; });
  return total;
}

function layoutLabel(ctx) {
  const n = Math.max(items.length, 1);
  const cols = n > 12 ? 2 : 1;
  const rows = Math.ceil(n / cols);
  let size = n <= 6 ? 44 : n <= 9 ? 40 : n <= 12 ? 36 : 32;   // 花材が多いほど少し小さく
  const lineH = Math.round(size * 1.72);
  const inner = LABEL_W - SIDE * 2;
  const colW = inner / cols;

  // 一番長い名前が入らないときは、さらに小さく
  ctx.font = `${size}px ${FACE()}`;
  const widest = Math.max(0, ...items.map((it) => ctx.measureText("・" + it.text).width));
  if (widest > colW - 10) size = Math.max(22, Math.floor(size * (colW - 10) / widest));

  const L = { cols, rows, size, lineH: Math.round(size * 1.72), colW, inner };
  let y = Math.round(5 * MM);
  L.titleY = y + 46; y = L.titleY + 26;
  L.ruleY = y; y += 40;
  L.itemsY = y; y += L.rows * L.lineH + 10;
  if (logoImage) {
    const maxW = Math.round(48 * MM), maxH = Math.round(32 * MM);
    const r = Math.min(maxW / logoImage.width, maxH / logoImage.height);
    L.logoW = Math.round(logoImage.width * r);
    L.logoH = Math.round(logoImage.height * r);
    y += 30;
    L.logoY = y; y += L.logoH;
  }
  if (S.selectedStaff) { y += 56; L.staffY = y; y += 14; }
  y += Math.round(5 * MM);
  L.height = y;
  return L;
}

function drawLabel(canvas) {
  const ctx = canvas.getContext("2d");
  const L = layoutLabel(ctx);
  canvas.width = LABEL_W;
  canvas.height = L.height;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#000";
  ctx.textBaseline = "alphabetic";

  // タイトル
  ctx.font = `600 40px ${FACE()}`;
  const tw = drawSpaced(ctx, S.title || "", LABEL_W / 2, L.titleY, 6);
  // 細い線
  const rw = Math.min(L.inner, tw + 40);
  ctx.fillRect(Math.round((LABEL_W - rw) / 2), L.ruleY, Math.round(rw), 2);

  // 花材
  ctx.font = `${L.size}px ${FACE()}`;
  ctx.textAlign = "left";
  const list = items.length ? items : [{ text: "（花材）" }];
  if (!items.length) ctx.fillStyle = "#bbb";
  // 1列のときは、かたまりごと中央に寄せる
  const blockW = L.cols === 1 ? Math.max(...list.map((it) => ctx.measureText("・" + it.text).width)) : L.colW;
  const x0 = L.cols === 1 ? Math.round((LABEL_W - blockW) / 2) : SIDE;
  list.forEach((it, i) => {
    const c = Math.floor(i / L.rows), r = i % L.rows;
    const x = x0 + c * L.colW;
    const y = L.itemsY + r * L.lineH + L.size;
    ctx.fillText("・" + it.text, x, y);
  });
  ctx.fillStyle = "#000";

  // ロゴ
  if (logoImage) {
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(logoImage, Math.round((LABEL_W - L.logoW) / 2), L.logoY, L.logoW, L.logoH);
  }
  // 担当者（ロゴの下）
  if (S.selectedStaff) {
    ctx.font = `30px ${FACE()}`;
    ctx.textAlign = "right";   // 担当者は右寄せ
    ctx.fillText((S.staffPrefix || "") + S.selectedStaff, LABEL_W - SIDE, L.staffY);
  }
  return L;
}

// ────────────────────────────────
// 印刷・画像保存
// ────────────────────────────────
function confirmReady() {
  if (!items.length) return false;
  if (items.some((x) => !x.known) && !confirm("赤い花材（マスターに無い言葉）があります。このまま使いますか？")) return false;
  if (S.staff.length && !S.selectedStaff && !confirm("担当者が選ばれていません。このまま使いますか？")) return false;
  return true;
}


$("btnPrint").onclick = async () => {
  if (!confirmReady()) return;
  await fontReady(labelText());
  const c = document.createElement("canvas");
  const L = drawLabel(c);
  const hmm = (L.height / MM).toFixed(1);
  $("pageStyle").textContent = `@page { size: ${LABEL_W_MM}mm ${hmm}mm; margin: 0; } @media print { #printImg { width: ${LABEL_W_MM}mm; height: ${hmm}mm; } }`;
  const img = $("printImg");
  img.onload = () => { img.onload = null; setTimeout(() => window.print(), 50); };
  img.src = c.toDataURL("image/png");
};
window.addEventListener("afterprint", () => { if (S.autoNext) nextBouquet(); });

$("btnSave").onclick = async () => {
  if (!confirmReady()) return;
  await fontReady(labelText());
  const c = document.createElement("canvas");
  drawLabel(c);
  const blob = await new Promise((r) => c.toBlob(r, "image/png"));
  const png = await withDpi(blob, DPI);
  const d = new Date();
  const p2 = (v) => String(v).padStart(2, "0");
  const fname = `label-${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}.png`;
  const file = new File([png], fname, { type: "image/png" });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file] }); } catch (e) { /* やめたとき */ }
  } else {
    downloadBlob(png, fname);
  }
};

function downloadBlob(blob, name) {
  const a = el("a", { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

// PNG に「300dpi」の情報を入れる（アプリで大きさが合いやすくなる）
async function withDpi(blob, dpi) {
  const buf = new Uint8Array(await blob.arrayBuffer());
  const ppm = Math.round(dpi / 0.0254);
  const data = new Uint8Array(9);
  const dv = new DataView(data.buffer);
  dv.setUint32(0, ppm); dv.setUint32(4, ppm); data[8] = 1;
  const type = new TextEncoder().encode("pHYs");
  const chunk = new Uint8Array(21);
  const cv = new DataView(chunk.buffer);
  cv.setUint32(0, 9); chunk.set(type, 4); chunk.set(data, 8);
  cv.setUint32(17, crc32(chunk.subarray(4, 17)));
  const at = 33; // IHDR の直後
  const out = new Uint8Array(buf.length + 21);
  out.set(buf.subarray(0, at)); out.set(chunk, at); out.set(buf.subarray(at), at + 21);
  return new Blob([out], { type: "image/png" });
}
const CRC_T = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(b) { let c = 0xffffffff; for (const v of b) c = CRC_T[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

function nextBouquet() {
  if (items.length) snapshot();
  items = [];
  $("typeInput").value = "";
  render();
  window.scrollTo({ top: 0, behavior: "smooth" });
  toast("次の花束へ。担当者はそのままです。");
}
$("btnNext").onclick = nextBouquet;
$("btnUndo").onclick = () => { if (!undoStack.length) return; items = JSON.parse(undoStack.pop()); render(); };
$("btnClear").onclick = () => { snapshot(); items = []; render(); };

// ────────────────────────────────
// 音声入力
// ────────────────────────────────
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null, listening = false, pending = "";
function setMic(on, msg) {
  listening = on;
  $("btnMic").classList.toggle("on", on);
  $("micLabel").textContent = on ? "聞いています（押すと止める）" : "花材を話す";
  if (msg) $("micStatus").textContent = msg;
}
if (!SR) {
  $("btnMic").disabled = true;
  $("micStatus").textContent = "この画面では音声ボタンが使えません。下の入力欄で、キーボードのマイクを使ってください。";
}
$("btnMic").onclick = () => {
  if (!SR) return;
  if (listening) { rec && rec.stop(); return; }
  rec = new SR();
  rec.lang = "ja-JP";
  rec.interimResults = true;
  rec.continuous = true;
  pending = "";
  rec.onresult = (e) => {
    let interim = "";
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      if (r.isFinal) { addFromText(r[0].transcript); pending = ""; }
      else interim += r[0].transcript;
    }
    if (interim) { pending = interim; $("micStatus").textContent = "「" + interim + "」"; }
  };
  rec.onerror = (e) => {
    const m = e.error === "not-allowed" || e.error === "service-not-allowed"
      ? "マイクが許可されていません。画面に出る確認で「許可」を押してください。"
      : e.error === "no-speech" ? "声が聞こえませんでした。もう一度押してください。"
      : "音声がうまく動きませんでした。下の入力欄のキーボードのマイクも使えます。";
    setMic(false, m);
  };
  rec.onend = () => {
    if (pending) { addFromText(pending); pending = ""; }
    setMic(false, "終わりました。続けるときは、もう一度押してください。");
  };
  try { rec.start(); setMic(true, "どうぞ、話してください。"); }
  catch (e) { setMic(false, "音声を始められませんでした。もう一度押してください。"); }
};

$("typeForm").onsubmit = (e) => {
  e.preventDefault();
  const v = $("typeInput").value.trim();
  if (!v) return;
  addFromText(v);
  $("typeInput").value = "";
};

// ────────────────────────────────
// 花材を選ぶ・直す
// ────────────────────────────────
let pickMode = "add", pickIndex = -1, pickOriginal = "";
function openPick(mode, i) {
  pickMode = mode; pickIndex = i;
  pickOriginal = mode === "fix" ? items[i].text : "";
  $("pickTitle").textContent = mode === "fix" ? "花材を直す" : "花材を選ぶ";
  $("pickNote").textContent = mode === "fix" && !items[i].known
    ? "正しい花材を選ぶと、次からこの言葉も自動で直ります。" : "";
  $("pickInput").value = pickOriginal;
  $("pickUseAsIs").hidden = $("pickRegister").hidden = mode !== "fix";
  renderPick();
  $("dlgPick").showModal();
  if (mode === "add") $("pickInput").focus();
}
function renderPick() {
  const q = norm($("pickInput").value);
  const match = (f, key) => [f.name, ...f.aliases].some((w) => norm(w).includes(key));
  let list = q ? S.master.filter((f) => match(f, q)) : S.master;
  if (q && !list.length && q.length > 2) list = S.master.filter((f) => match(f, q.slice(0, 2)));
  $("pickList").replaceChildren(...list.map((f) => el("button", {
    type: "button", className: "chip" + (items.some((x) => x.text === f.name) ? " used" : ""),
    textContent: f.name, onclick: () => choose(f.name),
  })));
}
$("pickInput").oninput = renderPick;

function choose(name) {
  if (pickMode === "fix") {
    snapshot();
    const wasUnknown = !items[pickIndex].known;
    items[pickIndex] = { text: name, known: true };
    items = items.filter((x, i) => i === pickIndex || x.text !== name);
    if (wasUnknown && pickOriginal && norm(pickOriginal) !== norm(name)) {
      const f = S.master.find((m) => m.name === name);
      if (f && !f.aliases.some((a) => norm(a) === norm(pickOriginal))) {
        f.aliases.push(pickOriginal);
        buildIndex();
        toast(`「${pickOriginal}」を ${name} として覚えました。`);
      }
    }
    S.usage[name] = (S.usage[name] || 0) + 1;
    save(); render();
    $("dlgPick").close();
  } else {
    toggleFlower(name);
    renderPick();
  }
}
$("pickUseAsIs").onclick = () => {
  const v = $("pickInput").value.trim();
  if (!v) return;
  snapshot();
  items[pickIndex] = { text: v, known: true };
  render();
  $("dlgPick").close();
};
$("pickRegister").onclick = () => {
  const v = $("pickInput").value.trim();
  if (!v) return;
  if (!S.master.some((f) => f.name === v)) {
    const aliases = pickOriginal && norm(pickOriginal) !== norm(v) ? [pickOriginal] : [];
    S.master.push({ name: v, aliases, pinned: false });
    buildIndex();
    toast(`${v} を花材マスターに登録しました。`);
  }
  pickMode = "fix";
  choose(v);
};
$("btnAllFlowers").onclick = () => openPick("add", -1);

// ────────────────────────────────
// 設定
// ────────────────────────────────
$("btnSettings").onclick = () => { renderSettings(); $("settings").hidden = false; document.body.style.overflow = "hidden"; };
$("btnCloseSettings").onclick = () => { $("settings").hidden = true; document.body.style.overflow = ""; render(); };
document.querySelectorAll(".tabs button").forEach((b) => {
  b.onclick = () => {
    document.querySelectorAll(".tabs button").forEach((x) => x.classList.toggle("on", x === b));
    document.querySelectorAll(".settings .tab").forEach((t) => { t.hidden = t.id !== b.dataset.tab; });
  };
});

function renderSettings() {
  // 担当者
  $("staffList").replaceChildren(...S.staff.map((n, i) => el("li", {},
    el("span", { textContent: n }),
    el("button", { className: "mini", textContent: "↑", disabled: i === 0, onclick: () => { [S.staff[i - 1], S.staff[i]] = [S.staff[i], S.staff[i - 1]]; save(); renderSettings(); } }),
    el("button", { className: "mini", textContent: "×", onclick: () => {
      if (!confirm(`${n} を消しますか？`)) return;
      S.staff.splice(i, 1); if (S.selectedStaff === n) S.selectedStaff = null; save(); renderSettings();
    } }),
  )));
  // ロゴ
  if (S.logo) $("logoImg").src = S.logo; else $("logoImg").removeAttribute("src");
  $("logoNone").hidden = !!S.logo;
  $("logoMono").checked = S.logoMono;
  // マスター
  renderMaster();
  // その他
  renderFonts();
  $("titleInput").value = S.title;
  $("staffPrefixInput").value = S.staffPrefix;
  $("autoNext").checked = S.autoNext;
  $("version").textContent = `花材ラベル ${APP_VERSION}`;
}

$("staffForm").onsubmit = (e) => {
  e.preventDefault();
  const v = $("staffInput").value.trim();
  if (!v || S.staff.includes(v)) return;
  S.staff.push(v); $("staffInput").value = ""; save(); renderSettings();
};

$("logoFile").onchange = (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const img = new Image();
  img.onload = () => {
    // 大きすぎる画像は、幅1200点までに小さくして保存
    const r = Math.min(1, 1200 / img.naturalWidth);
    const c = document.createElement("canvas");
    c.width = Math.round(img.naturalWidth * r); c.height = Math.round(img.naturalHeight * r);
    const x = c.getContext("2d");
    x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height);
    x.drawImage(img, 0, 0, c.width, c.height);
    S.logo = c.toDataURL("image/png");
    if (img.naturalWidth < 560) toast("画像が少し小さいです。ぼやける場合は、幅700ピクセル以上の画像にしてください。");
    save(); loadLogo(); renderSettings();
    URL.revokeObjectURL(img.src);
  };
  img.src = URL.createObjectURL(file);
  e.target.value = "";
};
$("btnLogoDel").onclick = () => { if (S.logo && confirm("ロゴを外しますか？")) { S.logo = null; save(); loadLogo(); renderSettings(); } };
$("logoMono").onchange = (e) => { S.logoMono = e.target.checked; save(); loadLogo(); };

function renderMaster() {
  const q = norm($("masterSearch").value);
  const list = S.master.filter((f) => !q || [f.name, ...f.aliases].some((w) => norm(w).includes(q)));
  $("masterCount").textContent = `（${S.master.length}）`;
  $("masterList").replaceChildren(...list.map((f) => el("button", { className: "master-row", onclick: () => openFlower(f) },
    el("b", { textContent: f.name }),
    el("small", { textContent: f.aliases.join("、") }),
    f.pinned ? el("span", { className: "pin", textContent: "よく使う" }) : "",
  )));
}
$("masterSearch").oninput = renderMaster;

let editing = null;
function openFlower(f) {
  editing = f;
  $("flowerTitle").textContent = f ? "花材を直す" : "花材を追加";
  $("flowerName").value = f ? f.name : "";
  $("flowerAliases").value = f ? f.aliases.join("、") : "";
  $("flowerPinned").checked = f ? f.pinned : false;
  $("flowerDelete").hidden = !f;
  $("dlgFlower").showModal();
}
$("btnMasterAdd").onclick = () => openFlower(null);
$("flowerSave").onclick = () => {
  const name = $("flowerName").value.trim();
  if (!name) { toast("名前を入れてください。"); return; }
  const dup = S.master.find((m) => m.name === name && m !== editing);
  if (dup) { toast("同じ名前の花材があります。"); return; }
  const aliases = $("flowerAliases").value.split(/[、,，\n]/).map((s) => s.trim()).filter(Boolean);
  const pinned = $("flowerPinned").checked;
  if (editing) {
    if (editing.name !== name && S.usage[editing.name]) { S.usage[name] = S.usage[editing.name]; delete S.usage[editing.name]; }
    Object.assign(editing, { name, aliases, pinned });
  } else {
    S.master.push({ name, aliases, pinned });
  }
  save(); buildIndex(); renderMaster();
  $("dlgFlower").close();
};
$("flowerDelete").onclick = () => {
  if (!editing || !confirm(`${editing.name} を花材マスターから消しますか？`)) return;
  S.master = S.master.filter((m) => m !== editing);
  save(); buildIndex(); renderMaster();
  $("dlgFlower").close();
};

function renderFonts() {
  FONTS.forEach((f) => useFont(f.id));   // 見本を出すため、設定画面では全部読み込む
  $("fontList").replaceChildren(...FONTS.map((f) => el("button", {
    type: "button", className: "font-opt" + (S.font === f.id ? " on" : ""),
    onclick: () => { S.font = f.id; save(); renderFonts(); render(); },
  }, el("span", { className: "font-sample", textContent: "使用花材のご案内　バラ・カスミソウ", style: `font-family:${f.css}` }),
     el("small", { textContent: `${f.label}（${f.note}）` }))));
}

$("titleInput").onchange = (e) => { S.title = e.target.value; save(); };
$("staffPrefixInput").onchange = (e) => { S.staffPrefix = e.target.value; save(); };
$("autoNext").onchange = (e) => { S.autoNext = e.target.checked; save(); };

$("btnExport").onclick = async () => {
  const d = new Date();
  const name = `hanasa-label-backup-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}.json`;
  const blob = new Blob([JSON.stringify(S, null, 1)], { type: "application/json" });
  const file = new File([blob], name, { type: "application/json" });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file] }); } catch (e) { /* やめたとき */ }
  } else downloadBlob(blob, name);
};
$("importFile").onchange = async (e) => {
  const file = e.target.files[0];
  e.target.value = "";
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (!Array.isArray(data.master) || !Array.isArray(data.staff)) throw new Error("bad");
    if (!confirm("いまの設定を、このファイルの内容に置きかえます。よいですか？")) return;
    S = { ...defaultSettings(), ...data };
    save(); buildIndex(); loadLogo(); renderSettings();
    toast("読み込みました。");
  } catch (err) {
    toast("このファイルは読み込めませんでした。");
  }
};
$("btnResetMaster").onclick = () => {
  if (!confirm("花材マスターを最初の状態に戻します。足した花材や覚えた言葉は消えます。よいですか？")) return;
  S.master = defaultSettings().master;
  save(); buildIndex(); renderMaster();
  toast("最初の状態に戻しました。");
};

// ────────────────────────────────
let toastTimer = null;
function toast(msg) {
  const t = $("toast");
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 3200);
}

if ("serviceWorker" in navigator && location.protocol === "https:") {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}

buildIndex();
useFont(S.font);
loadLogo();
render();

// テスト用
if (typeof window !== "undefined") window.__hanasa = { parseFlowers, norm, get items() { return items; } };
