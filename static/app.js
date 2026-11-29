// ================= constants =================
const LANES = ["TOP", "JUNGLE", "MIDDLE", "BOTTOM", "UTILITY"];
const LANE_KO = { TOP: "탑", JUNGLE: "정글", MIDDLE: "미드", BOTTOM: "원딜", UTILITY: "서폿" };
const TIER_KO = { IRON: "아이언", BRONZE: "브론즈", SILVER: "실버", GOLD: "골드", PLATINUM: "플래티넘", EMERALD: "에메랄드", DIAMOND: "다이아", MASTER: "마스터", GRANDMASTER: "그랜드마스터", CHALLENGER: "챌린저" };
const APEX = ["MASTER", "GRANDMASTER", "CHALLENGER"];
// validated (dark, surface #171c25): lanes = categorical slots 1-5 in fixed order, teams = blue/red
const COL = {
  blue: "#338ced", red: "#eb6263", grid: "#2a3142", axis: "#3d475c", text3: "#6b7489", surface: "#151a23", line: "#c8cdd8",
  lane: { TOP: "#338ced", JUNGLE: "#e76624", MIDDLE: "#00a888", BOTTOM: "#d28e05", UTILITY: "#e24d8b" },
};
const CDRAGON = "https://raw.communitydragon.org/latest/plugins";

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pct = (a, b) => (b ? Math.round((a / b) * 100) + "%" : "-");
const fmtSigned = (n) => (n > 0 ? "+" : "") + n.toLocaleString();
const signed = (n) => n == null ? "-" : `<span class="${n > 0 ? "up" : n < 0 ? "down" : ""}">${fmtSigned(n)}</span>`;
const date = (s) => (s || "").slice(5, 10).replace("-", ".");
const store = {
  get: (k) => { try { return localStorage.getItem(k) || ""; } catch { return ""; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch {} },
};

let PLAYERS = [];
let BY_ID = {};
let CHAMP = {};
let DD_VER = "15.1.1";
const picked = new Map();
let laneFilter = "";
let search = "";

// ================= api =================
let API_BASE = "";
async function resolveApi() {
  try {
    const r = await fetch(`api.json?t=${Date.now()}`, { cache: "no-store" });
    if (r.ok) API_BASE = ((await r.json()).api || "").replace(/\/$/, "");
  } catch {}
}
async function api(path, opts = {}) {
  const headers = { "Content-Type": "application/json" };
  const tok = store.get("adminToken");
  if (tok) headers["X-Admin-Token"] = tok;
  let res;
  try { res = await fetch(API_BASE + path, { ...opts, headers }); }
  catch { throw new Error("서버가 꺼져 있어. 방장 PC가 켜져 있는지 확인해줘."); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.detail || res.statusText);
  return data;
}
async function loadChamps() {
  try {
    DD_VER = (await (await fetch("https://ddragon.leagueoflegends.com/api/versions.json")).json())[0];
    const data = await (await fetch(`https://ddragon.leagueoflegends.com/cdn/${DD_VER}/data/ko_KR/champion.json`)).json();
    for (const c of Object.values(data.data)) CHAMP[c.key] = { name: c.name, id: c.id };
  } catch {}
}

// ================= small renderers =================
const champName = (id) => CHAMP[id]?.name || `#${id}`;
const champImg = (id, cls = "") => CHAMP[id]
  ? `<img class="champ ${cls}" src="https://ddragon.leagueoflegends.com/cdn/${DD_VER}/img/champion/${CHAMP[id].id}.png" alt="${esc(CHAMP[id].name)}" loading="lazy">`
  : `<span class="champ ${cls}" style="background:var(--surface-3)"></span>`;
const laneIcon = (l) => l ? `<img class="lane-ic" src="${CDRAGON}/rcp-fe-lol-clash/global/default/assets/images/position-selector/positions/icon-position-${l.toLowerCase()}.png" alt="${LANE_KO[l]}">` : "";
const crest = (t) => t ? `<img class="crest" src="${CDRAGON}/rcp-fe-lol-static-assets/global/default/images/ranked-mini-crests/${t.toLowerCase()}.svg" alt="">` : "";
const pname = (p) => esc(p.nickname || p.game_name);
function avatar(p, size = 48, withGrade = false) {
  const inner = p.profile_icon != null
    ? `<img src="https://ddragon.leagueoflegends.com/cdn/${DD_VER}/img/profileicon/${p.profile_icon}.png" alt="" loading="lazy" onerror="this.outerHTML='<div class=ph>${esc((p.nickname || p.game_name || "?")[0])}</div>'">`
    : `<div class="ph">${esc((p.nickname || p.game_name || "?")[0])}</div>`;
  return `<div class="avatar" style="--sz:${size}px">${inner}${withGrade ? `<span class="grade grade-dot ${p.grade}">${p.grade}</span>` : ""}</div>`;
}
const tierText = (t, d) => `${TIER_KO[t] || t}${APEX.includes(t) || !d ? "" : " " + d}`;
function soloText(s) {
  if (!s) return "솔랭 정보 없음";
  if (s.tier) return `${crest(s.tier)} ${tierText(s.tier, s.division)} · ${s.lp ?? 0}LP`;
  if (s.prev_tier) return `${crest(s.prev_tier)} 언랭 <span class="muted">(지난 시즌 ${tierText(s.prev_tier, s.prev_division)})</span>`;
  return "언랭";
}
function avgPerf(p) {
  let s = 0, n = 0;
  for (const l of LANES) { const x = p.lanes[l]; if (x.perf != null) { s += x.perf * x.games; n += x.games; } }
  return n ? Math.round(s / n) : null;
}

// ================= tooltip =================
const tip = $("#tip");
function showTip(html, ev) { tip.innerHTML = html; tip.classList.add("on"); moveTip(ev); }
function moveTip(ev) {
  const w = tip.offsetWidth, h = tip.offsetHeight;
  let x = ev.clientX + 14, y = ev.clientY + 14;
  if (x + w > innerWidth - 8) x = ev.clientX - w - 14;
  if (y + h > innerHeight - 8) y = ev.clientY - h - 14;
  tip.style.left = x + "px"; tip.style.top = y + "px";
}
function hideTip() { tip.classList.remove("on"); }
function bindTips(root) {
  $$("[data-tip]", root).forEach((el) => {
    el.addEventListener("mouseenter", (e) => showTip(el.dataset.tip, e));
    el.addEventListener("mousemove", moveTip);
    el.addEventListener("mouseleave", hideTip);
  });
}
const svgPt = (svg, ev) => {
  const r = svg.getBoundingClientRect(), vb = svg.viewBox.baseVal;
  return { x: ((ev.clientX - r.left) / r.width) * vb.width, y: ((ev.clientY - r.top) / r.height) * vb.height };
};
const niceTicks = (lo, hi, n = 4) => {
  const step0 = (hi - lo) / n, mag = 10 ** Math.floor(Math.log10(step0 || 1));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= step0) || step0;
  const out = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(Math.round(v * 100) / 100);
  return out;
};

// ================= charts =================
// sparkline: cumulative custom-rating change across all lanes
function sparkline(p) {
  const h = p.history || [];
  if (h.length < 2) return `<div class="spark"></div>`;
  let acc = 0;
  const ys = [0, ...h.map((g) => (acc += g.after - g.before))];
  const W = 120, H = 38, lo = Math.min(...ys), hi = Math.max(...ys), span = hi - lo || 1;
  const X = (i) => 2 + (i / (ys.length - 1)) * (W - 4), Y = (v) => H - 3 - ((v - lo) / span) * (H - 6);
  const d = ys.map((v, i) => `${i ? "L" : "M"}${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join("");
  const last = ys[ys.length - 1];
  return `<svg class="spark" viewBox="0 0 ${W} ${H}" aria-label="내전 누적 점수 변화 ${fmtSigned(last)}">
    <line x1="0" x2="${W}" y1="${Y(0)}" y2="${Y(0)}" stroke="${COL.axis}" stroke-dasharray="2 3"/>
    <path d="${d}" fill="none" stroke="${last >= 0 ? COL.blue : COL.red}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
    <circle cx="${X(ys.length - 1)}" cy="${Y(last)}" r="3" fill="${last >= 0 ? COL.blue : COL.red}" stroke="${COL.surface}" stroke-width="2"/></svg>`;
}

// rating trend: one line per lane (fixed lane colors), crosshair tooltip per game
function trendChart(el, p) {
  const h = p.history || [];
  if (!h.length) { el.innerHTML = `<p class="muted">아직 내전 기록이 없어.</p>`; return; }
  const W = 560, H = 220, L = 44, R = 12, T = 12, B = 26;
  const vals = h.flatMap((g) => [g.before, g.after]);
  const lo = Math.min(...vals) - 15, hi = Math.max(...vals) + 15;
  const n = h.length;
  const X = (i) => L + (n === 1 ? (W - L - R) / 2 : (i / (n - 1)) * (W - L - R));
  const Y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const ticks = niceTicks(lo, hi);
  const lanes = LANES.filter((l) => h.some((g) => g.lane === l));
  const paths = lanes.map((l) => {
    const pts = h.map((g, i) => ({ g, i })).filter((x) => x.g.lane === l);
    const d = pts.map(({ g, i }, k) => `${k ? "L" : "M"}${X(i).toFixed(1)},${Y(g.after).toFixed(1)}`).join("");
    const dots = pts.map(({ g, i }) => `<circle cx="${X(i)}" cy="${Y(g.after)}" r="4" fill="${COL.lane[l]}" stroke="${COL.surface}" stroke-width="2"/>`).join("");
    return `<path d="${d}" fill="none" stroke="${COL.lane[l]}" stroke-width="2" stroke-linejoin="round"/>${dots}`;
  }).join("");
  const xEvery = Math.max(1, Math.ceil(n / 8));
  el.innerHTML = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="라인별 내전 점수 추이">
    ${ticks.map((t) => `<line class="grid" x1="${L}" x2="${W - R}" y1="${Y(t)}" y2="${Y(t)}"/><text x="${L - 8}" y="${Y(t) + 4}" text-anchor="end">${t}</text>`).join("")}
    ${h.map((g, i) => i % xEvery === 0 || i === n - 1 ? `<text x="${X(i)}" y="${H - 6}" text-anchor="middle">${i + 1}</text>` : "").join("")}
    <line class="axis" x1="${L}" x2="${W - R}" y1="${H - B}" y2="${H - B}"/>
    ${paths}
    <line id="xh" x1="0" x2="0" y1="${T}" y2="${H - B}" stroke="${COL.axis}" stroke-width="1" visibility="hidden"/>
    <circle id="xd" r="6" fill="none" stroke="#fff" stroke-width="2" visibility="hidden"/>
    <rect x="${L}" y="0" width="${W - L - R}" height="${H}" fill="transparent" id="hit"/>
  </svg>
  <div class="legend">${lanes.map((l) => `<span><i style="background:${COL.lane[l]}"></i>${LANE_KO[l]} ${p.lanes[l].rating}</span>`).join("")}<span class="muted">가로축: 내전 판 순서</span></div>`;
  const svg = $("svg", el), xh = $("#xh", el), xd = $("#xd", el);
  $("#hit", el).addEventListener("mousemove", (ev) => {
    const { x } = svgPt(svg, ev);
    const i = n === 1 ? 0 : Math.max(0, Math.min(n - 1, Math.round(((x - L) / (W - L - R)) * (n - 1))));
    const g = h[i];
    xh.setAttribute("x1", X(i)); xh.setAttribute("x2", X(i)); xh.setAttribute("visibility", "visible");
    xd.setAttribute("cx", X(i)); xd.setAttribute("cy", Y(g.after)); xd.setAttribute("visibility", "visible");
    showTip(`<b>${i + 1}번째 내전</b> · ${date(g.created_at)}<br>${LANE_KO[g.lane]} · ${esc(champName(g.champion_id))} · ${g.win ? '<span class="up">승</span>' : '<span class="down">패</span>'}<br>
      <span class="k">점수</span> ${g.before} → <b>${g.after}</b> (${fmtSigned(g.after - g.before)})<br>
      <span class="k">예상 승률</span> ${Math.round(g.expected * 100)}% · <span class="k">퍼포먼스</span> ${g.perf}`, ev);
  });
  $("#hit", el).addEventListener("mouseleave", () => { hideTip(); xh.setAttribute("visibility", "hidden"); xd.setAttribute("visibility", "hidden"); });
}

// radar: 6 axes as percentile within the group (50 = middle of the group)
const rankText = (pct) => pct >= 50 ? `상위 ${Math.max(1, 100 - pct)}%` : `하위 ${Math.max(1, pct)}%`;
const RADAR = [
  ["combat", "전투", (v) => `KDA ${v.toFixed(2)}`],
  ["damage", "딜", (v) => `팀 내 딜 비중 ${Math.round(v * 100)}%`],
  ["laning", "라인전", (v) => `15분 골드 차 ${fmtSigned(Math.round(v))}`],
  ["growth", "성장", (v) => `분당 골드 ${Math.round(v)}`],
  ["vision", "시야", (v) => `분당 시야 점수 ${v.toFixed(2)}`],
  ["teamplay", "팀플레이", (v) => `킬 관여율 ${Math.round(v * 100)}%`],
];
function radarChart(el, p) {
  if (!p.radar) { el.innerHTML = `<p class="muted">내전 기록이 쌓이면 보여줄게.</p>`; return; }
  const W = 320, H = 280, cx = 160, cy = 142, R = 96, n = RADAR.length;
  const ang = (i) => -Math.PI / 2 + (i * 2 * Math.PI) / n;
  const pt = (i, r) => [cx + Math.cos(ang(i)) * r, cy + Math.sin(ang(i)) * r];
  const ring = (f) => RADAR.map((_, i) => pt(i, R * f).map((v) => v.toFixed(1)).join(",")).join(" ");
  const data = RADAR.map(([k], i) => pt(i, R * Math.max(0.04, p.radar[k].pct / 100)));
  el.innerHTML = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="능력치 레이더">
    ${[0.25, 0.5, 0.75, 1].map((f) => `<polygon points="${ring(f)}" fill="none" stroke="${f === 0.5 ? COL.axis : COL.grid}" ${f === 0.5 ? 'stroke-dasharray="3 3"' : ""}/>`).join("")}
    ${RADAR.map((_, i) => { const [x, y] = pt(i, R); return `<line x1="${cx}" y1="${cy}" x2="${x}" y2="${y}" stroke="${COL.grid}"/>`; }).join("")}
    <polygon points="${data.map((d) => d.join(",")).join(" ")}" fill="${COL.blue}" fill-opacity=".22" stroke="${COL.blue}" stroke-width="2" stroke-linejoin="round"/>
    ${RADAR.map(([k, label], i) => {
      const [x, y] = pt(i, R + 22), [dx, dy] = data[i], v = p.radar[k];
      const anchor = Math.abs(x - cx) < 4 ? "middle" : x > cx ? "start" : "end";
      return `<circle cx="${dx}" cy="${dy}" r="4" fill="${COL.blue}" stroke="${COL.surface}" stroke-width="2"/>
        <text x="${x}" y="${y}" text-anchor="${anchor}" style="fill:var(--text);font-weight:700;font-size:12px">${label}</text>
        <text x="${x}" y="${y + 14}" text-anchor="${anchor}">${rankText(v.pct)}</text>
        <circle cx="${dx}" cy="${dy}" r="16" fill="transparent" data-tip="<b>${label}</b> · 그룹 내 ${rankText(v.pct)}<br>${RADAR[i][2](v.value)}"/>`;
    }).join("")}
  </svg><div class="legend"><span><i style="background:${COL.blue}"></i>${pname(p)}</span><span class="muted">점선 = 그룹 중간값</span></div>`;
  bindTips(el);
}

// lane breakdown: games per lane (one measure → one color), rating & winrate as text
function laneBars(el, p) {
  const max = Math.max(1, ...LANES.map((l) => p.lanes[l].games));
  el.innerHTML = `<div class="stack" style="gap:10px">${LANES.map((l) => {
    const x = p.lanes[l];
    return `<div style="display:grid;grid-template-columns:62px 1fr 128px;gap:10px;align-items:center" data-tip="<b>${LANE_KO[l]}</b><br>${x.games}판 ${x.wins}승 · 승률 ${pct(x.wins, x.games)}<br>점수 ${x.rating} (시작 ${x.initial})${x.perf != null ? `<br>퍼포먼스 ${x.perf}` : ""}">
      <span style="display:flex;gap:6px;align-items:center">${laneIcon(l)}${LANE_KO[l]}</span>
      <div style="height:10px;background:var(--surface-3);border-radius:5px;overflow:hidden"><div style="height:100%;width:${(x.games / max) * 100}%;background:${COL.blue};border-radius:4px"></div></div>
      <span style="font-size:12px;color:var(--text-2);text-align:right;font-variant-numeric:tabular-nums"><b style="color:var(--text)">${x.games}판</b> · ${pct(x.wins, x.games)} · ${x.rating}</span></div>`;
  }).join("")}</div>`;
  bindTips(el);
}

// recent performance: bar per game, 50 = group average for that lane; win/loss = team colors
function perfBars(el, p) {
  const h = (p.history || []).slice(-20);
  if (!h.length) { el.innerHTML = `<p class="muted">아직 기록이 없어.</p>`; return; }
  const W = 560, H = 190, L = 30, R = 8, T = 10, B = 24;
  const bw = Math.min(26, (W - L - R) / h.length - 4);
  const X = (i) => L + ((i + 0.5) * (W - L - R)) / h.length;
  const Y = (v) => T + (1 - v / 100) * (H - T - B);
  el.innerHTML = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="최근 내전 퍼포먼스">
    ${[0, 25, 50, 75, 100].map((t) => `<line class="grid" x1="${L}" x2="${W - R}" y1="${Y(t)}" y2="${Y(t)}" ${t === 50 ? `stroke="${COL.axis}" stroke-dasharray="4 3"` : ""}/><text x="${L - 6}" y="${Y(t) + 4}" text-anchor="end">${t}</text>`).join("")}
    ${h.map((g, i) => {
      const x = X(i) - bw / 2, y = Y(g.perf), hgt = Y(0) - y;
      return `<path d="M${x},${Y(0)} V${y + 4} q0,-4 4,-4 h${bw - 8} q4,0 4,4 V${Y(0)} Z" fill="${g.win ? COL.blue : COL.red}"/>
        <rect x="${X(i) - (W - L - R) / h.length / 2}" y="${T}" width="${(W - L - R) / h.length}" height="${H - T - B}" fill="transparent"
          data-tip="<b>${date(g.created_at)} ${g.win ? "승" : "패"}</b><br>${LANE_KO[g.lane]} · ${esc(champName(g.champion_id))}<br>퍼포먼스 <b>${g.perf}</b>"/>`;
    }).join("")}
    <line class="axis" x1="${L}" x2="${W - R}" y1="${Y(0)}" y2="${Y(0)}"/>
  </svg><div class="legend"><span><i style="background:${COL.blue}"></i>승리</span><span><i style="background:${COL.red}"></i>패배</span><span class="muted">점선 50 = 같은 라인 그룹 평균</span></div>`;
  bindTips(el);
}

// game gold graph: team gold difference (blue − red), area split at zero, objective markers below
async function goldChart(el, gameId) {
  el.innerHTML = `<p class="muted">불러오는 중...</p>`;
  let tl;
  try { tl = await api(`/api/games/${gameId}/timeline`); } catch (e) { el.innerHTML = `<p class="down">${esc(e.message)}</p>`; return; }
  const g = tl.gold;
  if (g.length < 2) { el.innerHTML = `<p class="muted">타임라인이 없는 게임이야.</p>`; return; }
  const W = 760, L = 52, R = 12, T = 12;
  const m = Math.max(1000, ...g.map((x) => Math.abs(x.diff))) * 1.1;
  const maxMin = g[g.length - 1].minute;
  const objs = tl.events.filter((e) => e.type !== "CHAMPION_KILL").sort((a, b) => a.t - b.t);
  const rowEnd = [];
  for (const e of objs) {
    const x = L + (e.t / maxMin) * (W - L - R);
    let r = rowEnd.findIndex((end) => x - end >= 19);
    if (r < 0) { r = rowEnd.length; rowEnd.push(-1e9); }
    rowEnd[r] = x; e.row = r;
  }
  const B = 40 + Math.max(1, rowEnd.length) * 20, H = 176 + B;
  const X = (t) => L + (t / maxMin) * (W - L - R);
  const Y = (v) => T + (1 - (v + m) / (2 * m)) * (H - T - B);
  const line = g.map((x, i) => `${i ? "L" : "M"}${X(x.minute).toFixed(1)},${Y(x.diff).toFixed(1)}`).join("");
  const area = `${line}L${X(maxMin)},${Y(0)}L${X(0)},${Y(0)}Z`;
  const ticks = niceTicks(-m, m, 4);
  const OBJ = { DRAGON: ["드래곤", "D"], BARON_NASHOR: ["바론", "B"], RIFTHERALD: ["전령", "H"], HORDE: ["공허 유충", "V"], ATAKHAN: ["아타칸", "A"] };
  const objLabel = (e) => e.type === "BUILDING_KILL" ? (e.building === "INHIBITOR_BUILDING" ? ["억제기", "I"] : ["포탑", "T"]) : (OBJ[e.monster] || [e.monster || "오브젝트", "?"]);
  const kills = { 100: tl.events.filter((e) => e.type === "CHAMPION_KILL" && e.team === 100).length, 200: tl.events.filter((e) => e.type === "CHAMPION_KILL" && e.team === 200).length };
  const uid = `c${gameId}`;
  el.innerHTML = `<div class="panel-head"><h3>팀 골드 차이 (블루 − 레드)</h3><span class="muted" style="font-size:12px">킬 <b style="color:var(--blue)">${kills[100]}</b> : <b style="color:var(--red)">${kills[200]}</b></span></div>
  <svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="팀 골드 차이 그래프">
    <defs><clipPath id="${uid}a"><rect x="0" y="0" width="${W}" height="${Y(0)}"/></clipPath><clipPath id="${uid}b"><rect x="0" y="${Y(0)}" width="${W}" height="${H}"/></clipPath></defs>
    ${ticks.map((t) => `<line class="grid" x1="${L}" x2="${W - R}" y1="${Y(t)}" y2="${Y(t)}"/><text x="${L - 8}" y="${Y(t) + 4}" text-anchor="end">${t > 0 ? "+" : ""}${(t / 1000).toFixed(t % 1000 ? 1 : 0)}k</text>`).join("")}
    ${niceTicks(0, maxMin, 6).map((t) => `<text x="${X(t)}" y="${H - B + 16}" text-anchor="middle">${t}분</text>`).join("")}
    <path d="${area}" fill="${COL.blue}" fill-opacity=".28" clip-path="url(#${uid}a)"/>
    <path d="${area}" fill="${COL.red}" fill-opacity=".28" clip-path="url(#${uid}b)"/>
    <line x1="${L}" x2="${W - R}" y1="${Y(0)}" y2="${Y(0)}" stroke="${COL.axis}"/>
    <path d="${line}" fill="none" stroke="${COL.line}" stroke-width="2" stroke-linejoin="round"/>
    ${objs.map((e) => { const [nm, ch] = objLabel(e); const c = e.team === 100 ? COL.blue : COL.red; const y = H - B + 34 + e.row * 20;
      return `<g data-tip="<b>${e.team === 100 ? "블루" : "레드"}</b> ${nm} ${Math.floor(e.t)}:${String(Math.round((e.t % 1) * 60)).padStart(2, "0")}">
        <circle cx="${X(e.t)}" cy="${y}" r="8" fill="${c}" stroke="${COL.surface}" stroke-width="2"/><text x="${X(e.t)}" y="${y + 4}" text-anchor="middle" style="fill:#fff;font-size:9px;font-weight:800">${ch}</text></g>`; }).join("")}
    <line id="${uid}x" y1="${T}" y2="${H - B}" stroke="${COL.axis}" visibility="hidden"/>
    <circle id="${uid}d" r="5" fill="${COL.line}" stroke="${COL.surface}" stroke-width="2" visibility="hidden"/>
    <rect x="${L}" y="0" width="${W - L - R}" height="${H - B}" fill="transparent" id="${uid}h"/>
  </svg>
  <div class="legend"><span><i style="background:${COL.blue}"></i>블루 우세</span><span><i style="background:${COL.red}"></i>레드 우세</span><span class="muted">D 드래곤 · B 바론 · H 전령 · V 유충 · T 포탑 · I 억제기</span></div>`;
  bindTips(el);
  const svg = $("svg", el), xh = $(`#${uid}x`, el), xd = $(`#${uid}d`, el);
  $(`#${uid}h`, el).addEventListener("mousemove", (ev) => {
    const { x } = svgPt(svg, ev);
    const i = Math.max(0, Math.min(g.length - 1, Math.round(((x - L) / (W - L - R)) * maxMin)));
    const pnt = g[i];
    xh.setAttribute("x1", X(pnt.minute)); xh.setAttribute("x2", X(pnt.minute)); xh.setAttribute("visibility", "visible");
    xd.setAttribute("cx", X(pnt.minute)); xd.setAttribute("cy", Y(pnt.diff)); xd.setAttribute("visibility", "visible");
    showTip(`<b>${pnt.minute}분</b><br><span style="color:var(--blue)">블루</span> ${pnt.blue.toLocaleString()} · <span style="color:var(--red)">레드</span> ${pnt.red.toLocaleString()}<br>차이 <b>${fmtSigned(pnt.diff)}</b>`, ev);
  });
  $(`#${uid}h`, el).addEventListener("mouseleave", () => { hideTip(); xh.setAttribute("visibility", "hidden"); xd.setAttribute("visibility", "hidden"); });
}

// ================= views =================
const view = $("#view");

function renderPlayers() {
  const q = search.trim().toLowerCase();
  let list = PLAYERS.filter((p) => !q || (p.nickname || "").toLowerCase().includes(q) || p.game_name.toLowerCase().includes(q));
  if (laneFilter) list = list.filter((p) => p.main_pos === laneFilter || p.sub_pos === laneFilter).sort((a, b) => b.lanes[laneFilter].rating - a.lanes[laneFilter].rating);
  view.innerHTML = `
    <div class="panel-head"><div><h2>선수</h2><p class="hint" style="margin:0">${PLAYERS.length}명 · 등급은 그룹 안에서의 상대 위치야</p></div></div>
    <div class="toolbar">
      <input id="search" placeholder="이름 검색" value="${esc(search)}" style="flex:1;min-width:160px;max-width:280px">
      <div class="seg">${["", ...LANES].map((l) => `<button data-lane="${l}" class="${laneFilter === l ? "on" : ""}">${l ? laneIcon(l) + LANE_KO[l] : "전체"}</button>`).join("")}</div>
    </div>
    <div class="cards">${list.map((p) => {
      const l = laneFilter || p.best_lane, lr = p.lanes[l], perf = avgPerf(p);
      return `<a class="card" href="#/p/${p.puuid}">
        <div class="card-top">${avatar(p, 52, true)}
          <div style="min-width:0;flex:1">
            <div class="card-name">${pname(p)} <span class="tagline">#${esc(p.tag_line)}</span></div>
            <div class="card-sub">${soloText(p.solo)}</div>
            <div style="display:flex;gap:4px;margin-top:6px">${p.main_pos ? `<span class="lane-pill main">${laneIcon(p.main_pos)}${LANE_KO[p.main_pos]}</span>` : ""}${p.sub_pos ? `<span class="lane-pill">${laneIcon(p.sub_pos)}${LANE_KO[p.sub_pos]}</span>` : ""}</div>
          </div></div>
        <div class="card-mid">
          <div><div class="big">${lr.rating}</div><div class="lbl">${LANE_KO[l]} 점수 · 코스트 ${p.cost}</div></div>
          <div style="text-align:right">${sparkline(p)}<div class="lbl">내전 누적 ${signed((p.history || []).reduce((s, g) => s + g.after - g.before, 0))}</div></div>
        </div>
        <div class="card-foot">
          <div style="flex:1;max-width:130px">내전 <b style="color:var(--text)">${p.wins}승 ${p.games - p.wins}패</b> ${pct(p.wins, p.games)}<div class="wr-bar"><i style="width:${p.games ? (p.wins / p.games) * 100 : 0}%"></i></div></div>
          <div>퍼포 <b style="color:var(--text)">${perf ?? "-"}</b></div>
          <div class="champ-row">${p.champs.slice(0, 3).map((c) => champImg(c.champion_id, "sm")).join("")}</div>
        </div></a>`;
    }).join("") || `<p class="hint">아직 기록이 없어. 업로더를 돌려서 내전을 올려줘.</p>`}</div>`;
  const s = $("#search");
  s.addEventListener("input", () => { search = s.value; const pos = s.selectionStart; renderPlayers(); const n = $("#search"); n.focus(); n.setSelectionRange(pos, pos); });
  $$(".seg button").forEach((b) => b.addEventListener("click", () => { laneFilter = b.dataset.lane; renderPlayers(); }));
}

async function renderPlayer(puuid) {
  view.innerHTML = `<p class="muted">불러오는 중...</p>`;
  const p = await api(`/api/players/${puuid}`);
  const admin = !!store.get("adminToken");
  const perf = avgPerf(p);
  const opt = (sel) => `<option value="">자동</option>` + LANES.map((l) => `<option value="${l}" ${sel === l ? "selected" : ""}>${LANE_KO[l]}</option>`).join("");
  view.innerHTML = `
    <a class="back" href="#/players">← 선수 목록</a>
    <div class="profile">${avatar(p, 88)}
      <div style="flex:1;min-width:220px">
        <div style="display:flex;align-items:center;gap:10px"><span class="grade lg ${p.grade}">${p.grade}</span><span class="profile-name">${pname(p)}</span><span class="tagline" style="font-size:16px">${esc(p.game_name)}#${esc(p.tag_line)}</span></div>
        <div class="profile-meta">${soloText(p.solo)}${p.solo?.wins != null ? ` · 솔랭 ${p.solo.wins}승${p.solo.losses != null ? ` ${p.solo.losses}패` : ""}` : ""}${p.solo?.highest_tier ? ` · 시즌 최고 ${TIER_KO[p.solo.highest_tier] || p.solo.highest_tier}` : ""}
          · 코스트 ${p.cost} ${p.main_pos ? `<span class="lane-pill main">${laneIcon(p.main_pos)}주 ${LANE_KO[p.main_pos]}</span>` : ""}${p.sub_pos ? `<span class="lane-pill">${laneIcon(p.sub_pos)}부 ${LANE_KO[p.sub_pos]}</span>` : ""}</div>
      </div>
    </div>
    ${admin ? `<div class="panel toolbar" style="margin-top:16px">
      <b>관리</b><input id="ed-nick" placeholder="별명" value="${esc(p.nickname || "")}">
      주 <select id="ed-main">${opt(p.main_pos_set ? p.main_pos : "")}</select> 부 <select id="ed-sub">${opt(p.sub_pos)}</select>
      <button id="ed-save" class="primary">저장</button><button id="ed-hide">${p.hidden ? "숨김 해제" : "목록에서 숨기기"}</button></div>` : ""}
    <div class="tiles">
      <div class="tile"><div class="big">${p.best_rating}</div><div class="lbl">${laneIcon(p.best_lane)} 최고 라인 점수 (${LANE_KO[p.best_lane]})</div></div>
      <div class="tile"><div class="big">${pct(p.wins, p.games)}</div><div class="lbl">내전 승률 · ${p.wins}승 ${p.games - p.wins}패</div></div>
      <div class="tile"><div class="big">${perf ?? "-"}</div><div class="lbl">평균 퍼포먼스 (50 = 그룹 평균)</div></div>
      <div class="tile"><div class="big">${signed(p.delta)}</div><div class="lbl">솔랭 기준 대비 내전 보정</div></div>
    </div>
    <div class="grid2 w57">
      <div class="panel"><div class="panel-head"><h3>능력치 (그룹 내 순위)</h3></div><div id="radar"></div></div>
      <div class="panel"><div class="panel-head"><h3>라인별 내전 점수 추이</h3></div><div id="trend"></div></div>
    </div>
    <div class="grid2" style="margin-top:16px">
      <div class="panel"><div class="panel-head"><h3>라인 분포</h3><span class="muted" style="font-size:12px">판수 · 승률 · 점수</span></div><div id="lanes"></div></div>
      <div class="panel"><div class="panel-head"><h3>최근 퍼포먼스</h3></div><div id="perf"></div></div>
    </div>
    <div class="grid2 w48" style="margin-top:16px">
      <div class="panel scroll"><div class="panel-head"><h3>챔피언</h3><span class="muted" style="font-size:12px">${p.champ_pool}개 · 주력 3개 ${p.top3_share != null ? Math.round(p.top3_share * 100) + "%" : "-"}</span></div>
        <table class="tbl"><tr><th>챔피언</th><th class="num">판</th><th>승률</th></tr>
        ${p.champs.map((c) => `<tr><td>${champImg(c.champion_id, "sm")} ${esc(champName(c.champion_id))}</td><td class="num">${c.games}</td><td><span class="mini-bar"><i style="width:${(c.wins / c.games) * 100}%"></i></span>${pct(c.wins, c.games)}</td></tr>`).join("")}</table></div>
      <div class="panel scroll"><div class="panel-head"><h3>최근 내전</h3></div>
        <table class="tbl"><tr><th></th><th>날짜</th><th>챔피언</th><th>KDA</th><th class="num">킬관여</th><th class="num">딜 비중</th><th class="num">15분 골드</th><th class="num">15분 CS</th><th class="num">시야</th><th class="num">퍼포</th></tr>
        ${p.recent.map((r) => `<tr><td><span class="result ${r.win ? "w" : "l"}"></span></td><td>${date(r.created_at)}</td>
          <td>${laneIcon(r.lane)} ${champImg(r.champion_id, "sm")} ${esc(champName(r.champion_id))}</td><td>${r.kills}/${r.deaths}/${r.assists}</td>
          <td class="num">${Math.round(r.kp * 100)}%</td><td class="num">${Math.round(r.dmg_share * 100)}%</td><td class="num">${signed(r.gd15)}</td><td class="num">${signed(r.csd15)}</td><td class="num">${r.vision}</td><td class="num"><b>${r.perf}</b></td></tr>`).join("")}</table></div>
    </div>`;
  radarChart($("#radar"), p);
  trendChart($("#trend"), p);
  laneBars($("#lanes"), p);
  perfBars($("#perf"), p);
  if (admin) {
    $("#ed-save").onclick = async () => {
      await api("/api/admin/player", { method: "POST", body: JSON.stringify({ puuid, nickname: $("#ed-nick").value, main_pos: $("#ed-main").value, sub_pos: $("#ed-sub").value }) });
      await refresh(); renderPlayer(puuid);
    };
    $("#ed-hide").onclick = async () => {
      await api("/api/admin/player", { method: "POST", body: JSON.stringify({ puuid, hidden: !p.hidden }) });
      await refresh(); location.hash = "#/players";
    };
  }
}

function renderTeams(preset) {
  if (preset) { picked.clear(); preset.split(",").filter((id) => BY_ID[id]).slice(0, 10).forEach((id) => picked.set(id, "")); }
  view.innerHTML = `
    <h2>팀 짜기</h2><p class="hint">10명을 고르면 승률이 50%에 가깝고 주·부포지션을 덜 깨는 조합 3개를 보여줘. 라인 고정은 선택한 사람 옆에서.</p>
    <div class="toolbar"><b id="pickCount"></b><button id="buildBtn" class="primary">팀 짜기</button><button id="clearPick">선택 해제</button><button id="shareLink">링크 복사</button><span id="shareMsg" class="muted"></span></div>
    <div class="picks" id="picks"></div>
    <div id="teamResults"></div>`;
  const drawPicks = () => {
    $("#picks").innerHTML = PLAYERS.map((p) => {
      const on = picked.has(p.puuid);
      return `<span class="chip ${on ? "sel" : ""}" data-puuid="${p.puuid}">${avatar(p, 28)}<span class="grade ${p.grade}" style="width:20px;height:20px;font-size:11px;border-radius:6px;border:0">${p.grade}</span>${pname(p)}
        ${on ? `<select data-lock="${p.puuid}"><option value="">라인 자유</option>${LANES.map((l) => `<option value="${l}" ${picked.get(p.puuid) === l ? "selected" : ""}>${LANE_KO[l]} 고정</option>`).join("")}</select>` : `<span class="muted" style="font-size:12px">${p.main_pos ? LANE_KO[p.main_pos] : ""}${p.sub_pos ? "/" + LANE_KO[p.sub_pos] : ""}</span>`}</span>`;
    }).join("");
    $("#pickCount").textContent = `${picked.size} / 10명`;
    $("#buildBtn").disabled = picked.size !== 10;
    $$("#picks .chip").forEach((c) => c.addEventListener("click", (e) => {
      if (e.target.tagName === "SELECT" || e.target.tagName === "OPTION") return;
      const id = c.dataset.puuid;
      if (picked.has(id)) picked.delete(id); else if (picked.size < 10) picked.set(id, "");
      drawPicks();
    }));
    $$("#picks select").forEach((s) => s.addEventListener("change", () => picked.set(s.dataset.lock, s.value)));
  };
  drawPicks();
  if (preset && picked.size === 10) setTimeout(() => $("#buildBtn").click(), 0);
  $("#shareLink").onclick = async () => {
    const url = `${location.origin}${location.pathname}#/teams/${[...picked.keys()].join(",")}`;
    try { await navigator.clipboard.writeText(url); $("#shareMsg").textContent = "복사했어"; } catch { prompt("이 링크를 복사해", url); }
  };
  $("#clearPick").onclick = () => { picked.clear(); drawPicks(); $("#teamResults").innerHTML = ""; };
  $("#buildBtn").onclick = async () => {
    const locks = {};
    for (const [k, v] of picked) if (v) locks[k] = v;
    $("#teamResults").innerHTML = `<p class="muted">계산 중...</p>`;
    try {
      const opts = await api("/api/teams", { method: "POST", body: JSON.stringify({ puuids: [...picked.keys()], locks }) });
      const all = opts.flatMap((o) => [...o.blue.members, ...o.red.members].map((m) => m.rating));
      const lo = Math.min(...all) - 80, hi = Math.max(...all);
      const wpct = (r) => Math.max(6, ((r - lo) / (hi - lo)) * 100);
      $("#teamResults").innerHTML = opts.map((o, i) => {
        const b = Math.round(o.win_prob_blue * 100);
        const rows = LANES.map((l) => {
          const bm = o.blue.members.find((m) => m.lane === l), rm = o.red.members.find((m) => m.lane === l);
          const bp = BY_ID[bm.puuid], rp = BY_ID[rm.puuid];
          const off = (pl, ln) => ln !== pl.main_pos && ln !== pl.sub_pos ? `<span class="off">비주력</span>` : "";
          return `<div class="side l"><div style="min-width:0"><div class="nm">${off(bp, l)} ${pname(bp)}</div>
              <div style="display:flex;justify-content:flex-end;align-items:center;gap:6px;font-size:12px;color:var(--text-2)">${bm.rating}<div class="mbar" style="width:${wpct(bm.rating) * 0.9}px;background:${COL.blue}"></div></div></div>${avatar(bp, 34)}</div>
            <div class="mid">${laneIcon(l)}</div>
            <div class="side">${avatar(rp, 34)}<div style="min-width:0"><div class="nm">${pname(rp)} ${off(rp, l)}</div>
              <div style="display:flex;align-items:center;gap:6px;font-size:12px;color:var(--text-2)"><div class="mbar" style="width:${wpct(rm.rating) * 0.9}px;background:${COL.red}"></div>${rm.rating}</div></div></div>`;
        }).join("");
        return `<div class="panel option">
          <div class="panel-head"><h3>${i + 1}안</h3><span class="muted" style="font-size:12px">평균 ${o.blue.avg_rating} vs ${o.red.avg_rating} · 포지션 벌점 ${o.blue.penalty + o.red.penalty}</span></div>
          <div class="prob"><span class="b">블루 ${b}%</span><span class="r">${100 - b}% 레드</span></div>
          <div class="prob-bar"><i style="width:${b}%;background:${COL.blue}"></i><i style="flex:1;background:${COL.red}"></i></div>
          <div class="matchup">${rows}</div></div>`;
      }).join("");
    } catch (e) { $("#teamResults").innerHTML = `<p class="down">${esc(e.message)}</p>`; }
  };
}

async function renderGames(openId) {
  view.innerHTML = `<h2>내전 기록</h2><p class="hint">눌러서 골드 그래프와 상세 기록을 봐.</p><div id="gameList"><p class="muted">불러오는 중...</p></div>`;
  const games = await api("/api/games");
  const admin = !!store.get("adminToken");
  $("#gameList").innerHTML = games.map((g) => {
    const blueWin = g.winner === 100;
    const team = (t) => g.parts.filter((p) => p.team === t);
    const rows = g.parts.map((p, i) => `<tr class="t${p.team} ${i === 5 ? "sep" : ""}">
      <td>${admin ? `<select data-game="${g.game_id}" data-puuid="${p.puuid}">${LANES.map((l) => `<option value="${l}" ${l === p.lane ? "selected" : ""}>${LANE_KO[l]}</option>`).join("")}</select>` : `${laneIcon(p.lane)} ${LANE_KO[p.lane]}`}${p.lane_manual ? " ✎" : ""}</td>
      <td><a href="#/p/${p.puuid}" style="display:flex;align-items:center;gap:8px">${avatar(p, 26)}${esc(p.name)}</a></td>
      <td>${champImg(p.champion_id, "sm")} ${esc(champName(p.champion_id))}</td>
      <td>${p.kills}/${p.deaths}/${p.assists}</td><td class="num">${p.cs}</td><td class="num">${p.dmg.toLocaleString()}</td><td class="num">${p.vision}</td>
      <td class="num">${signed(p.gd15)}</td><td class="num"><b>${p.perf ?? "-"}</b></td></tr>`).join("");
    return `<div class="game ${blueWin ? "bw" : "rw"} ${g.excluded ? "excluded" : ""}" data-game="${g.game_id}">
      <div class="game-head">
        <span class="stripe"></span>
        <div class="game-when"><b class="${blueWin ? "" : ""}" style="color:${blueWin ? COL.blue : COL.red}">${blueWin ? "블루 승" : "레드 승"}</b><span>${(g.created_at || "").slice(0, 16).replace("T", " ")} · ${Math.floor(g.duration / 60)}분</span></div>
        <div class="team-icons blue"><span class="tag-t">블루</span>${team(100).map((p) => champImg(p.champion_id)).join("")}</div>
        <div class="team-icons red"><span class="tag-t">레드</span>${team(200).map((p) => champImg(p.champion_id)).join("")}</div>
        <div class="flags">${g.lane_confident ? "" : '<span class="flag warn">라인 확인 필요</span>'}${g.has_timeline ? "" : '<span class="flag warn">타임라인 없음</span>'}${g.excluded ? '<span class="flag warn">집계 제외</span>' : ""}
          <span class="flag">업로드 ${g.upload_count}</span>${admin ? `<button data-exclude="${g.game_id}" data-val="${g.excluded ? 0 : 1}">${g.excluded ? "집계 포함" : "집계 제외"}</button>` : ""}</div>
      </div>
      <div class="game-body"><div class="gold" style="margin:12px 0 16px"></div>
        <div class="scroll"><table class="tbl"><tr><th>라인</th><th>선수</th><th>챔피언</th><th>KDA</th><th class="num">CS</th><th class="num">딜</th><th class="num">시야</th><th class="num">15분 골드</th><th class="num">퍼포</th></tr>${rows}</table></div></div>
    </div>`;
  }).join("") || `<p class="hint">아직 올라온 내전이 없어.</p>`;
  $$(".game").forEach((el) => $(".game-head", el).addEventListener("click", (e) => {
    if (e.target.tagName === "BUTTON") return;
    el.classList.toggle("open");
    const gold = $(".gold", el);
    if (el.classList.contains("open") && !gold.dataset.loaded) { gold.dataset.loaded = 1; goldChart(gold, el.dataset.game); }
  }));
  if (openId) { const el = $(`.game[data-game="${openId}"]`); if (el) { $(".game-head", el).click(); setTimeout(() => el.scrollIntoView({ block: "start" }), 50); } }
  $$("[data-exclude]").forEach((b) => b.addEventListener("click", async () => {
    await api("/api/admin/exclude", { method: "POST", body: JSON.stringify({ game_id: +b.dataset.exclude, excluded: b.dataset.val === "1" }) });
    await refresh(); renderGames();
  }));
  $$("#gameList select").forEach((s) => s.addEventListener("change", async () => {
    await api("/api/admin/lane", { method: "POST", body: JSON.stringify({ game_id: +s.dataset.game, puuid: s.dataset.puuid, lane: s.value }) });
    await refresh();
  }));
}

function renderSettings() {
  view.innerHTML = `<h2>설정</h2>
    <div class="panel" style="margin-top:12px">
      <h3 style="margin-bottom:8px">관리자</h3>
      <p class="hint">관리자 토큰은 서버 폴더 config.json → admin_token. 입력하면 라인 수정, 게임 제외, 주·부포지션 지정이 가능해.</p>
      <div class="toolbar"><input id="adminToken" type="password" placeholder="admin_token" value="${esc(store.get("adminToken"))}"><button id="saveToken" class="primary">저장</button><span id="tokMsg" class="muted"></span></div>
    </div>
    <div class="panel" style="margin-top:16px">
      <h3 style="margin-bottom:8px">점수 계산 방식</h3>
      <p class="hint" style="margin:0">시작 점수 = 솔랭 티어 환산(주 라인 0 / 부 라인 −100 / 그 외 −250) → 내전 결과로 라인별 Elo 갱신.
      퍼포먼스 = 같은 라인 그룹 기록과 비교한 점수(50이 평균). 등급 = 최고 라인 점수의 그룹 내 위치(S·A·B·C·D, 코스트 5~1).</p>
    </div>`;
  $("#saveToken").onclick = () => { store.set("adminToken", $("#adminToken").value.trim()); $("#tokMsg").textContent = "저장했어"; };
}

// ================= router =================
async function route() {
  hideTip();
  const [, page = "players", arg] = (location.hash || "#/players").split("/");
  $$("nav a").forEach((a) => a.classList.toggle("on", a.dataset.nav === (page === "p" ? "players" : page)));
  try {
    if (page === "p" && arg) await renderPlayer(arg);
    else if (page === "teams") renderTeams(arg);
    else if (page === "games") await renderGames(arg);
    else if (page === "settings") renderSettings();
    else renderPlayers();
  } catch (e) { view.innerHTML = `<p class="down">${esc(e.message)}</p>`; }
  window.scrollTo(0, 0);
}
window.addEventListener("hashchange", route);

async function refresh() {
  PLAYERS = await api("/api/players");
  BY_ID = Object.fromEntries(PLAYERS.map((p) => [p.puuid, p]));
}

(async () => {
  await Promise.all([loadChamps(), resolveApi()]);
  try { await refresh(); } catch (e) { view.innerHTML = `<p class="down">${esc(e.message)}</p>`; return; }
  route();
})();
