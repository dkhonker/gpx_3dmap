/* ============================================================
 * app.js — 上传 GPX → 3D 地形轨迹图
 * 纯静态：无构建、无后端，可直接放 GitHub Pages
 * ============================================================ */
import { parseGPX, toGeoJSON, boundsOf, PALETTES, fmtTime, demoGPX }
  from './gpx-core.js';

const $ = id => document.getElementById(id);
const emptyFC = { type: 'FeatureCollection', features: [] };

let uidSeq = 0;

const state = {
  tracks: [],            // 已解析的轨迹
  palette: 'bright',
  tz: 'local',
  hidden: new Set(),     // 隐藏的轨迹 id
  sel: -1,
  spin: null
};

/* ---------------- 地图 ---------------- */
const map = new maplibregl.Map({
  container: 'map',
  style: {
    version: 8,
    sources: {
      sat: {
        type: 'raster', tileSize: 256, maxzoom: 18,
        tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
        attribution: '影像 © Esri, Maxar'
      },
      gray: {
        type: 'raster', tileSize: 256, maxzoom: 18,
        tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}'],
        attribution: '底图 © Esri'
      },
      dem: {
        type: 'raster-dem', tileSize: 256, maxzoom: 15, encoding: 'terrarium',
        tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
        attribution: '高程 © AWS Terrain Tiles'
      }
    },
    layers: [
      { id: 'bg', type: 'background', paint: { 'background-color': '#0d1017' } },
      { id: 'sat', type: 'raster', source: 'sat',
        paint: { 'raster-opacity': 0.95, 'raster-brightness-max': 0.9 } },
      { id: 'gray', type: 'raster', source: 'gray', layout: { visibility: 'none' },
        paint: { 'raster-opacity': 0.96 } },
      { id: 'hill', type: 'hillshade', source: 'dem', paint: {
          'hillshade-exaggeration': 0.55,
          'hillshade-shadow-color': '#120d08',
          'hillshade-highlight-color': '#fff3e0',
          'hillshade-accent-color': '#2a1f16'
      } }
    ]
  },
  center: [113.56, 23.33],
  zoom: 12,
  pitch: 60,
  bearing: -20,
  maxPitch: 85,
  preserveDrawingBuffer: true,
  dragRotate: true,
  touchZoomRotate: true
});

map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-right');

let styleReady = false;
map.on('load', () => {
  styleReady = true;
  map.addSource('tracks', { type: 'geojson', data: emptyFC, lineMetrics: true });
  map.addLayer({
    id: 'tr-halo', type: 'line', source: 'tracks',
    paint: { 'line-color': '#000', 'line-width': 8, 'line-opacity': .35, 'line-blur': 3 }
  });
  map.addLayer({
    id: 'tr', type: 'line', source: 'tracks',
    paint: { 'line-color': ['get', 'color'], 'line-width': 3.6, 'line-opacity': .98 }
  });

  map.on('click', 'tr', e => {
    const p = e.features[0].properties;
    new maplibregl.Popup({ closeButton: false })
      .setLngLat(e.lngLat)
      .setHTML(`<b>${p.name || '轨迹'}</b><br>${p.date} ${p.time}　${(+p.dist).toFixed(1)} km`)
      .addTo(map);
  });
  map.on('mouseenter', 'tr', () => { map.getCanvas().style.cursor = 'pointer'; });
  map.on('mouseleave', 'tr', () => { map.getCanvas().style.cursor = ''; });
  map.on('move', hud);

  applyTerrain();
  rebuild(false);
});

map.on('error', e => {
  const m = e && e.error && e.error.message;
  if (m && /tile|fetch|Failed to fetch/i.test(m)) return;   // 瓦片偶发失败不打扰用户
  console.warn(e);
});

/* ---------------- 工具 ---------------- */
function toast(msg) {
  const el = $('err');
  el.textContent = msg;
  el.style.display = 'block';
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { el.style.display = 'none'; }, 6000);
}
function hud() {
  $('hud').textContent =
    `倾角 ${map.getPitch().toFixed(0)}°　方位 ${map.getBearing().toFixed(0)}°　` +
    `缩放 ${map.getZoom().toFixed(2)}`;
}
const colors = () => PALETTES[state.palette] || PALETTES.bright;
const trackColor = i => colors()[i % colors().length];

/* ---------------- 载入文件 ---------------- */
async function loadFiles(fileList) {
  const files = [...fileList].filter(f => /\.(gpx|xml)$/i.test(f.name) || f.type.includes('xml'));
  if (!files.length) { toast('没有找到 .gpx 文件'); return; }
  let added = 0;
  for (const f of files) {
    if (f.size > 30 * 1024 * 1024) { toast(`${f.name} 太大（>30MB），已跳过`); continue; }
    try {
      const text = await f.text();
      const t = parseGPX(text, f.name, { tzMode: state.tz });
      t.id = 't' + (++uidSeq);
      state.tracks.push(t);
      added++;
    } catch (err) {
      toast(`${f.name} 解析失败：${err.message}`);
    }
  }
  if (!added) return;
  sortTracks();
  rebuild(true);
}

function sortTracks() {
  state.tracks.sort((a, b) => {
    const ka = a.stats.startISO || '', kb = b.stats.startISO || '';
    return ka < kb ? -1 : ka > kb ? 1 : 0;
  });
}

/* ---------------- 重绘 ---------------- */
function rebuild(fit) {
  const cols = colors();
  const all = toGeoJSON(state.tracks, cols);
  const fc = {
    type: 'FeatureCollection',
    features: all.features.filter(f => !state.hidden.has(f.properties.tid))
  };
  if (styleReady) map.getSource('tracks').setData(fc);
  renderList();
  renderStats();
  $('empty').style.display = state.tracks.length ? 'none' : 'block';
  if (fit && state.tracks.length) fitAll();
  renderProfile();
}

function fitAll() {
  if (!state.tracks.length) return;
  const b = boundsOf(state.tracks);
  const wide = window.innerWidth > 760;
  map.fitBounds(b, {
    padding: { top: 90, bottom: wide ? 150 : 90, left: wide ? 372 : 40, right: 60 },
    maxZoom: 16,
    pitch: map.getPitch(),
    bearing: map.getBearing(),
    duration: 700
  });
}

function renderStats() {
  const n = state.tracks.length;
  if (!n) { $('stats').textContent = '拖入 GPX 文件开始 · 数据只在本机解析'; return; }
  const km = state.tracks.reduce((s, t) => s + t.stats.dist, 0);
  const ds = state.tracks.map(t => t.stats.start).filter(Boolean).sort();
  const span = ds.length ? `${ds[0].slice(5, 10)} → ${ds[ds.length - 1].slice(5, 10)}` : '';
  $('stats').textContent = `${n} 条轨迹 · ${km.toFixed(1)} km${span ? ' · ' + span : ''}`;
  $('listTitle').textContent = `轨迹 (${n})`;
}

function renderList() {
  const box = $('items');
  box.innerHTML = '';
  state.tracks.forEach((t, i) => {
    const row = document.createElement('div');
    const hid = state.hidden.has(t.id);
    row.className = 'item' + (state.sel === i ? ' sel' : '') + (hid ? ' off' : '');
    const time = fmtTime(t.stats.startISO, state.tz);
    row.innerHTML =
      `<span class="dot" style="background:${trackColor(i)}"></span>` +
      `<span class="nm" title="${t.name}">${t.name}</span>` +
      `<span class="mt">${time ? time.slice(5, 16) : '—'}　${t.stats.dist.toFixed(1)}km</span>` +
      `<span class="eye" title="显示 / 隐藏">${hid ? '○' : '◉'}</span>`;
    row.addEventListener('click', e => {
      if (e.target.classList.contains('eye')) {
        state.hidden.has(t.id) ? state.hidden.delete(t.id) : state.hidden.add(t.id);
        rebuild(false);
        return;
      }
      state.sel = state.sel === i ? -1 : i;
      renderList(); renderProfile();
    });
    box.appendChild(row);
  });
}

/* ---------------- 海拔剖面 ---------------- */
function renderProfile() {
  const box = $('prof'), cv = $('profCv'), ctx = cv.getContext('2d');
  const t = state.tracks[state.sel];
  if (!t) { box.classList.remove('on'); return; }

  let seg = t.segments.find(s => s.some(p => p.ele != null));
  if (!seg) {
    box.classList.add('on');
    $('profInfo').textContent = '无海拔数据';
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.fillStyle = '#5b6673';
    ctx.font = '20px "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('这个 GPX 里没有 <ele> 字段', cv.width / 2, cv.height / 2);
    return;
  }
  box.classList.add('on');

  // 采样到 ~600 点，算累计距离
  const step = Math.max(1, Math.floor(seg.length / 600));
  const pts = seg.filter((p, i) => i % step === 0 && p.ele != null);
  if (pts.length < 2) { box.classList.remove('on'); return; }

  const R = 6371008.8, rad = Math.PI / 180;
  const xs = [0];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const h = Math.sin((b.lat - a.lat) * rad / 2) ** 2 +
      Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin((b.lon - a.lon) * rad / 2) ** 2;
    xs.push(xs[i - 1] + 2 * R * Math.asin(Math.min(1, Math.sqrt(h))));
  }
  const total = xs[xs.length - 1] || 1;
  const eles = pts.map(p => p.ele);
  const lo = Math.min(...eles), hi = Math.max(...eles);
  const pad = Math.max(6, (hi - lo) * .18);

  const W = cv.width, H = cv.height, padL = 40, padR = 8, padT = 10, padB = 16;
  ctx.clearRect(0, 0, W, H);

  const X = x => padL + (x / total) * (W - padL - padR);
  const Y = e => padT + (1 - (e - (lo - pad)) / ((hi + pad) - (lo - pad))) * (H - padT - padB);

  // 面积
  const g = ctx.createLinearGradient(0, padT, 0, H - padB);
  g.addColorStop(0, 'rgba(127,209,255,.55)');
  g.addColorStop(1, 'rgba(127,209,255,.04)');
  ctx.beginPath();
  ctx.moveTo(X(xs[0]), Y(eles[0]));
  for (let i = 1; i < pts.length; i++) ctx.lineTo(X(xs[i]), Y(eles[i]));
  ctx.lineTo(X(total), H - padB);
  ctx.lineTo(X(0), H - padB);
  ctx.closePath();
  ctx.fillStyle = g;
  ctx.fill();

  // 折线
  ctx.beginPath();
  ctx.moveTo(X(xs[0]), Y(eles[0]));
  for (let i = 1; i < pts.length; i++) ctx.lineTo(X(xs[i]), Y(eles[i]));
  ctx.strokeStyle = trackColor(state.sel);
  ctx.lineWidth = 1.8;
  ctx.stroke();

  // 刻度
  ctx.fillStyle = '#8c97a4';
  ctx.font = '11px ui-monospace, Consolas, monospace';
  ctx.textAlign = 'left';
  ctx.fillText(`${Math.round(hi)} m`, 2, padT + 9);
  ctx.fillText(`${Math.round(lo)} m`, 2, H - padB - 2);
  ctx.textAlign = 'right';
  ctx.fillText(`${(total / 1000).toFixed(1)} km`, W - padR, H - 3);

  $('profInfo').textContent =
    `爬升 ${Math.round(t.stats.gain)} m　最高 ${Math.round(hi)} m`;
}

/* ---------------- 控件 ---------------- */
const sP = $('sPitch'), sB = $('sBear'), sE = $('sExag');
const oP = $('oPitch'), oB = $('oBear'), oE = $('oExag');

function applyPitch(v) {
  map.jumpTo({ pitch: +v });
  oP.textContent = Math.round(v) + '°';
  $('b3d').classList.toggle('on', +v > 1);
}
function applyBear(v) {
  map.jumpTo({ bearing: +v });
  oB.textContent = Math.round(v) + '°';
}
function applyExag(v) {
  oE.textContent = (+v).toFixed(1) + '×';
  if ($('bTerr').classList.contains('on')) {
    map.setTerrain({ source: 'dem', exaggeration: +v });
  }
}
sP.addEventListener('input', e => applyPitch(e.target.value));
sB.addEventListener('input', e => applyBear(e.target.value));
sE.addEventListener('input', e => applyExag(e.target.value));

map.on('pitchend', () => {
  const v = Math.round(map.getPitch());
  sP.value = v; oP.textContent = v + '°';
  $('b3d').classList.toggle('on', v > 1);
});
map.on('rotateend', () => {
  const v = Math.round(map.getBearing());
  sB.value = v; oB.textContent = v + '°';
});

$('b3d').addEventListener('click', function () {
  const to3 = map.getPitch() <= 1;
  const v = to3 ? 60 : 0;
  map.easeTo({ pitch: v, duration: 700 });
  sP.value = v; oP.textContent = v + '°';
  this.classList.toggle('on', to3);
});

function applyTerrain() {
  const on = $('bTerr').classList.contains('on');
  try { map.setTerrain(on ? { source: 'dem', exaggeration: +sE.value } : null); }
  catch (e) { /* style 未就绪时忽略 */ }
}
$('bTerr').addEventListener('click', function () {
  this.classList.toggle('on');
  applyTerrain();
});

$('bSat').addEventListener('click', function () {
  this.classList.toggle('on');
  const sat = this.classList.contains('on');
  map.setLayoutProperty('sat', 'visibility', sat ? 'visible' : 'none');
  map.setLayoutProperty('gray', 'visibility', sat ? 'none' : 'visible');
});

$('bSpin').addEventListener('click', function () {
  this.classList.toggle('on');
  if (this.classList.contains('on')) {
    state.spin = setInterval(() => {
      map.jumpTo({ bearing: map.getBearing() + 0.7 });
    }, 110);
  } else {
    clearInterval(state.spin);
    state.spin = null;
  }
});

$('bFit').addEventListener('click', () => fitAll());

$('bShot').addEventListener('click', () => {
  map.getCanvas().toBlob(blob => {
    if (!blob) { toast('截图失败，试试先点一下地图'); return; }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'gpx-3d.png';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }, 'image/png');
});

$('bGeo').addEventListener('click', () => {
  if (!state.tracks.length) { toast('还没有轨迹'); return; }
  const cols = colors();
  const fc = toGeoJSON(state.tracks, cols);
  const blob = new Blob([JSON.stringify(fc)], { type: 'application/geo+json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'tracks.geojson';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
});

$('btnAll').addEventListener('click', () => { state.hidden.clear(); rebuild(false); });
$('btnNone').addEventListener('click', () => {
  state.tracks.forEach(t => state.hidden.add(t.id));
  rebuild(false);
});
$('btnClear').addEventListener('click', () => {
  state.tracks = []; state.hidden.clear(); state.sel = -1;
  if (styleReady) map.getSource('tracks').setData(emptyFC);
  renderList(); renderStats(); renderProfile();
  $('empty').style.display = 'block';
});

$('selPal').addEventListener('change', e => {
  state.palette = e.target.value;
  rebuild(false);
  renderProfile();
});
$('selTz').addEventListener('change', e => {
  state.tz = e.target.value;
  renderList();
  renderStats();
});

$('bAdd').addEventListener('click', () => $('file').click());
$('btnPick').addEventListener('click', () => $('file').click());
$('file').addEventListener('change', e => {
  loadFiles(e.target.files);
  e.target.value = '';
});

$('btnDemo').addEventListener('click', () => {
  const list = demoGPX(5);
  list.forEach((txt, i) => {
    try {
      const t = parseGPX(txt, `示例环线-${i + 1}.gpx`, { tzMode: state.tz });
      t.id = 't' + (++uidSeq);
      state.tracks.push(t);
    }
    catch (e) { toast('示例生成失败：' + e.message); }
  });
  sortTracks();
  rebuild(true);
});

/* ---------------- 拖放 ---------------- */
let dragDepth = 0;
const dropEl = $('drop');
window.addEventListener('dragenter', e => {
  e.preventDefault();
  if (![...(e.dataTransfer?.types || [])].includes('Files')) return;
  dragDepth++;
  dropEl.classList.add('on');
});
window.addEventListener('dragover', e => e.preventDefault());
window.addEventListener('dragleave', e => {
  e.preventDefault();
  dragDepth = Math.max(0, dragDepth - 1);
  if (!dragDepth) dropEl.classList.remove('on');
});
window.addEventListener('drop', e => {
  e.preventDefault();
  dragDepth = 0;
  dropEl.classList.remove('on');
  if (e.dataTransfer?.files?.length) loadFiles(e.dataTransfer.files);
});

/* 首屏提示 */
if (!state.tracks.length) $('empty').style.display = 'block';
hud();
