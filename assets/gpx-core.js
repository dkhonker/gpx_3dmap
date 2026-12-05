/* ============================================================
 * gpx-core.js — 纯浏览器 GPX 解析 / 统计 / 抽稀 / 配色
 * 自带极简 XML 解析器，无任何依赖，浏览器与 Node 同一条代码路径
 * ============================================================ */

/* ---------- 内置配色 ---------- */
export const PALETTES = {
  bright: ['#00E5FF', '#FFD60A', '#FF3D71', '#7CFF4F', '#FF8A00',
           '#E040FB', '#00FFA3', '#FF1744', '#4DA3FF', '#FFFFFF',
           '#FFD1FF', '#9DFFB3', '#FFC2A0', '#A8D8FF', '#F0FF6B'],
  pastel: ['#8ECDF5', '#F5C6A5', '#B5E8A5', '#F2B5D4', '#C9B6F2',
           '#9FE8DB', '#F5E6A5', '#F2AFAF', '#A5C9F5', '#D9D9D9',
           '#BFE3F5', '#E5D9B5', '#C5E5C0', '#F0C9E5', '#D5D9F5'],
  earth:  ['#D1495B', '#ED7D31', '#C7A008', '#2E933C', '#12A594',
           '#2F6DB5', '#6A4C93', '#C44E9C', '#8C564B', '#22333B']
};

/* ---------- 极简 XML 解析 ---------- */
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
function unescape(s) {
  return s.replace(/&(#x?[0-9a-fA-F]+|[a-z]+);/g, (m, g) => {
    if (g[0] === '#') {
      const cp = g[1] === 'x' || g[1] === 'X'
        ? parseInt(g.slice(2), 16) : parseInt(g.slice(1), 10);
      return isFinite(cp) ? String.fromCodePoint(cp) : m;
    }
    return ENT[g] ?? m;
  });
}

function findTagEnd(s, from) {
  let q = null;
  for (let i = from; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === q) q = null; }
    else if (c === '"' || c === "'") q = c;
    else if (c === '>') return i;
  }
  return -1;
}

/** @returns {{name:string, attrs:object, children:Array, text:string}} */
export function parseXML(text) {
  const src = String(text).replace(/^\uFEFF/, '');
  const root = { name: '#root', attrs: {}, children: [], text: '' };
  const stack = [root];
  let i = 0, guard = 0;

  const addText = t => { if (t) stack[stack.length - 1].text += unescape(t); };

  while (i < src.length && guard++ < 5e6) {
    const lt = src.indexOf('<', i);
    if (lt < 0) { addText(src.slice(i)); break; }
    if (lt > i) addText(src.slice(i, lt));

    if (src.startsWith('<!--', lt)) {
      const e = src.indexOf('-->', lt); i = e < 0 ? src.length : e + 3; continue;
    }
    if (src.startsWith('<![CDATA[', lt)) {
      const e = src.indexOf(']]>', lt);
      stack[stack.length - 1].text += src.slice(lt + 9, e < 0 ? src.length : e);
      i = e < 0 ? src.length : e + 3; continue;
    }
    if (src.startsWith('<?', lt)) {
      const e = src.indexOf('?>', lt); i = e < 0 ? src.length : e + 2; continue;
    }
    if (src.startsWith('<!', lt)) {
      const e = src.indexOf('>', lt); i = e < 0 ? src.length : e + 1; continue;
    }

    const gt = findTagEnd(src, lt + 1);
    if (gt < 0) break;
    let body = src.slice(lt + 1, gt);
    i = gt + 1;

    if (body[0] === '/') { if (stack.length > 1) stack.pop(); continue; }

    const selfClose = body.endsWith('/');
    if (selfClose) body = body.slice(0, -1);

    const m = /^([^\s/>]+)([\s\S]*)$/.exec(body);
    const name = (m ? m[1] : body).trim();
    const rest = m ? m[2] : '';
    const attrs = {};
    const re = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    let a;
    while ((a = re.exec(rest))) attrs[a[1].toLowerCase()] = unescape(a[2] ?? a[3] ?? '');

    const node = { name, attrs, children: [], text: '' };
    stack[stack.length - 1].children.push(node);
    if (!selfClose) stack.push(node);
  }
  return root;
}

const local = n => (n.name.includes(':') ? n.name.slice(n.name.indexOf(':') + 1) : n.name).toLowerCase();
function kids(node, name) {
  return node.children.filter(c => local(c) === name);
}
function deep(node, name, out = []) {
  for (const c of node.children) {
    if (local(c) === name) out.push(c);
    deep(c, name, out);
  }
  return out;
}

/* ---------- 几何 ---------- */
const R = 6371008.8;
export function haversine(a, b) {
  const k = Math.PI / 180;
  const la1 = a[0] * k, lo1 = a[1] * k, la2 = b[0] * k, lo2 = b[1] * k;
  const h = Math.sin((la2 - la1) / 2) ** 2 +
            Math.cos(la1) * Math.cos(la2) * Math.sin((lo2 - lo1) / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/* ---------- 时间 ---------- */
/** mode: 'utc' 按真实 UTC 转本地；'local' 把字面时间当本地（行者导出的坑） */
export function fmtTime(iso, mode) {
  if (!iso) return '';
  const s = String(iso).trim();
  if (mode === 'local') {
    return s.replace('T', ' ').replace(/\.\d+/, '').replace(/Z$/i, '').slice(0, 16);
  }
  const hasZone = /(Z|[+-]\d{2}:?\d{2})$/i.test(s);
  const d = new Date(hasZone ? s : s + 'Z');
  if (isNaN(d.getTime())) return s.slice(0, 16).replace('T', ' ');
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ` +
         `${p(d.getHours())}:${p(d.getMinutes())}`;
}

/* ---------- 解析一个 GPX ---------- */
export function parseGPX(text, fileName = 'track.gpx', opts = {}) {
  const tzMode = opts.tzMode || 'local';
  const root = parseXML(text);
  const gpx = deep(root, 'gpx')[0] || root;

  // 轨迹名
  let trackName = '';
  const trk = deep(gpx, 'trk')[0];
  if (trk) {
    const n = kids(trk, 'name')[0];
    if (n) trackName = n.text.trim();
  }

  const segments = [];
  for (const seg of deep(gpx, 'trkseg')) {
    const pts = [];
    for (const p of kids(seg, 'trkpt')) {
      const lat = parseFloat(p.attrs.lat), lon = parseFloat(p.attrs.lon);
      if (!isFinite(lat) || !isFinite(lon) || (lat === 0 && lon === 0)) continue;
      let ele = null, time = null, hr = null, cad = null, power = null, atemp = null;
      for (const c of p.children) {
        const n = local(c);
        if (n === 'ele') { const v = parseFloat(c.text); if (isFinite(v)) ele = v; }
        else if (n === 'time') time = c.text.trim() || null;
        else if (n === 'extensions') {
          for (const e of deep(c, 'hr')) hr = parseFloat(e.text) || hr;
          for (const e of deep(c, 'cad')) cad = parseFloat(e.text) || cad;
          for (const e of deep(c, 'power')) power = parseFloat(e.text) || power;
          for (const e of deep(c, 'atemp')) atemp = parseFloat(e.text) || atemp;
        }
      }
      pts.push({ lat, lon, ele, time, hr, cad, power, atemp });
    }
    if (pts.length >= 2) segments.push(pts);
  }

  // 只有 rtept 的路线文件
  if (!segments.length) {
    const pts = [];
    for (const p of deep(gpx, 'rtept')) {
      const lat = parseFloat(p.attrs.lat), lon = parseFloat(p.attrs.lon);
      if (isFinite(lat) && isFinite(lon)) pts.push({ lat, lon, ele: null, time: null });
    }
    if (pts.length >= 2) segments.push(pts);
  }

  if (!segments.length) throw new Error('没有可用的轨迹点');

  /* ---- 统计 ---- */
  let dist = 0, gain = 0, loss = 0;
  let maxEle = -Infinity, minEle = Infinity;
  let vSum = 0, vMax = 0, vCnt = 0;
  const times = [];

  for (const seg of segments) {
    for (let i = 1; i < seg.length; i++) {
      const a = seg[i - 1], b = seg[i];
      dist += haversine([a.lat, a.lon], [b.lat, b.lon]);

      if (a.ele != null && b.ele != null) {
        const de = b.ele - a.ele;
        if (de > 0.6) gain += de; else if (de < -0.6) loss -= de;
      }
      if (a.time && b.time) {
        const dt = (Date.parse(b.time) - Date.parse(a.time)) / 1000;
        if (dt > 0.2 && dt < 300) {
          const v = haversine([a.lat, a.lon], [b.lat, b.lon]) / dt;
          if (v < 45) { vSum += v; vCnt++; if (v > vMax) vMax = v; }
        }
      }
    }
    for (const p of seg) {
      if (p.ele != null) { if (p.ele > maxEle) maxEle = p.ele; if (p.ele < minEle) minEle = p.ele; }
      if (p.time) times.push(p.time);
    }
  }

  times.sort();
  const startISO = times[0] || null;
  const endISO = times[times.length - 1] || null;
  let duration = null;
  if (startISO && endISO) {
    const d = (Date.parse(endISO) - Date.parse(startISO)) / 1000;
    if (isFinite(d) && d > 0) duration = d;
  }

  return {
    id: fileName,
    name: trackName || fileName.replace(/\.gpx$/i, ''),
    segments,
    stats: {
      dist: dist / 1000,
      gain, loss: loss || 0,
      maxEle: isFinite(maxEle) ? maxEle : null,
      minEle: isFinite(minEle) ? minEle : null,
      speedAvg: vCnt ? vSum / vCnt : null,
      speedMax: vMax || null,
      duration,
      startISO, endISO,
      start: fmtTime(startISO, tzMode),
      points: segments.reduce((n, s) => n + s.length, 0),
      hasEle: isFinite(maxEle),
      hasTime: !!startISO,
      hasHR: segments.some(s => s.some(p => p.hr != null))
    }
  };
}

/* ---------- 抽稀 ---------- */
export function simplify(points, tolerance = 0.00002) {
  const n = points.length;
  if (n <= 2) return points.slice();
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const stack = [[0, n - 1]];
  while (stack.length) {
    const [i0, i1] = stack.pop();
    const x0 = points[i0].lon, y0 = points[i0].lat;
    const x1 = points[i1].lon, y1 = points[i1].lat;
    const dx = x1 - x0, dy = y1 - y0;
    const len = Math.hypot(dx, dy);
    let dmax = -1, idx = -1;
    for (let i = i0 + 1; i < i1; i++) {
      const px = points[i].lon, py = points[i].lat;
      const d = len === 0 ? Math.hypot(px - x0, py - y0)
        : Math.abs(dy * px - dx * py + x1 * y0 - y1 * x0) / len;
      if (d > dmax) { dmax = d; idx = i; }
    }
    if (dmax > tolerance && idx > i0) {
      keep[idx] = 1;
      stack.push([i0, idx], [idx, i1]);
    }
  }
  const out = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(points[i]);
  return out;
}

/* ---------- 生成 GeoJSON ---------- */
export function toGeoJSON(tracks, colors, opts = {}) {
  const tol = opts.tolerance ?? 0.00002;
  const cacheKey = '_simp_' + tol;
  const feats = [];
  tracks.forEach((t, ti) => {
    const color = colors[ti % colors.length];
    // 抽稀结果按容差缓存，切换配色 / 显隐时不必重算
    if (!t[cacheKey]) t[cacheKey] = t.segments.map(s => simplify(s, tol));
    t[cacheKey].forEach((seg, si) => {
      if (seg.length < 2) return;
      const coords = seg.map(p => [p.lon, p.lat]);
      const CHUNK = 600;
      for (let i = 0; i + 1 < coords.length; i += CHUNK) {
        const part = coords.slice(i, Math.min(i + CHUNK + 1, coords.length));
        if (part.length < 2) continue;
        feats.push({
          type: 'Feature',
          properties: {
            idx: ti, tid: t.id, color, name: t.name, seg: si,
            dist: +t.stats.dist.toFixed(2),
            date: t.stats.start ? t.stats.start.slice(0, 10) : '',
            time: t.stats.start ? t.stats.start.slice(11, 16) : ''
          },
          geometry: { type: 'LineString', coordinates: part }
        });
      }
    });
  });
  return { type: 'FeatureCollection', features: feats };
}

export function boundsOf(tracks) {
  let w = 180, s = 90, e = -180, n = -90;
  for (const t of tracks) for (const seg of t.segments) for (const p of seg) {
    if (p.lon < w) w = p.lon;
    if (p.lon > e) e = p.lon;
    if (p.lat < s) s = p.lat;
    if (p.lat > n) n = p.lat;
  }
  return [[w, s], [e, n]];
}

/* ---------- 演示轨迹（无数据时也能看效果） ---------- */
/** 返回 GPX 文本数组，每条一个文件 */
export function demoGPX(count = 4, center = [113.560, 23.330]) {
  const [lon0, lat0] = center;
  const files = [];
  const t0 = Date.UTC(2026, 4, 20, 8, 0, 0);
  for (let k = 0; k < count; k++) {
    const pts = [];
    const seed = k + 1;
    const n = 420;
    const r = 0.009 + k * 0.004;
    const ox = (k - (count - 1) / 2) * 0.006;
    const oy = Math.sin(k * 1.7) * 0.004;
    const start = new Date(t0 + k * 86400000 * 3);
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI * 2;
      const wob = 1 + 0.28 * Math.sin(a * 3 + seed) + 0.12 * Math.sin(a * 7 + seed * 3);
      const lat = lat0 + oy + Math.sin(a + k * 0.6) * r * wob;
      const lon = lon0 + ox + Math.cos(a + k * 0.6) * r * 1.12 * wob;
      const t = new Date(start.getTime() + i * 11000).toISOString();
      const ele = 28 + 26 * (1 + Math.sin(a * 2 + seed)) + 5 * Math.sin(a * 9 + seed * 2);
      pts.push(`<trkpt lat="${lat.toFixed(6)}" lon="${lon.toFixed(6)}">` +
               `<ele>${ele.toFixed(1)}</ele><time>${t}</time></trkpt>`);
    }
    files.push(`<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="gpx-3d demo" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>示例环线 ${seed}</name><trkseg>${pts.join('')}</trkseg></trk>
</gpx>`);
  }
  return files;
}

