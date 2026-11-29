const LANES = ["TOP", "JUNGLE", "MIDDLE", "BOTTOM", "UTILITY"];
const LANE_KO = { TOP: "탑", JUNGLE: "정글", MIDDLE: "미드", BOTTOM: "원딜", UTILITY: "서폿" };
const TIER_KO = { IRON: "아이언", BRONZE: "브론즈", SILVER: "실버", GOLD: "골드", PLATINUM: "플래티넘", EMERALD: "에메랄드", DIAMOND: "다이아", MASTER: "마스터", GRANDMASTER: "그랜드마스터", CHALLENGER: "챌린저" };

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pct = (a, b) => (b ? Math.round((a / b) * 100) + "%" : "-");
const store = {
  get: (k) => { try { return localStorage.getItem(k) || ""; } catch { return ""; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch {} },
};

let PLAYERS = [];
let CHAMP = {};
let DD_VER = "";
const picked = new Map(); // puuid -> lock lane or ""

// On GitHub Pages, api.json points at the current tunnel URL; on the server itself it 404s → same origin.
let API_BASE = "";
async function resolveApi() {
  try {
    const r = await fetch(`api.json?t=${Date.now()}`, { cache: "no-store" });
    if (r.ok) API_BASE = ((await r.json()).api || "").replace(/\/$/, "");
  } catch { /* same origin */ }
}

async function api(path, opts = {}) {
  const headers = { "Content-Type": "application/json" };
  const tok = store.get("adminToken");
  if (tok) headers["X-Admin-Token"] = tok;
  let res;
  try {
    res = await fetch(API_BASE + path, { ...opts, headers: { ...headers, ...(opts.headers || {}) } });
  } catch {
    throw new Error("서버가 꺼져 있어. 방장 PC가 켜져 있는지 확인해줘.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.detail || res.statusText);
  return data;
}

async function loadChamps() {
  try {
    const vers = await (await fetch("https://ddragon.leagueoflegends.com/api/versions.json")).json();
    DD_VER = vers[0];
    const data = await (await fetch(`https://ddragon.leagueoflegends.com/cdn/${DD_VER}/data/ko_KR/champion.json`)).json();
    for (const c of Object.values(data.data)) CHAMP[c.key] = { name: c.name, id: c.id };
  } catch { /* offline: show ids */ }
}
const champImg = (id) => CHAMP[id] ? `<img src="https://ddragon.leagueoflegends.com/cdn/${DD_VER}/img/champion/${CHAMP[id].id}.png" alt="" title="${esc(CHAMP[id].name)}">` : "";
const champName = (id) => CHAMP[id]?.name || `#${id}`;
const pname = (p) => esc(p.nickname || p.game_name);
const APEX = ["MASTER", "GRANDMASTER", "CHALLENGER"];
const tierText = (t, d) => `${TIER_KO[t] || t}${APEX.includes(t) || !d ? "" : " " + d}`;
const soloText = (s) => {
  if (!s) return "솔랭 정보 없음";
  if (s.tier) return `${tierText(s.tier, s.division)} ${s.lp ?? 0}LP`;
  if (s.prev_tier) return `언랭 (지난 시즌 ${tierText(s.prev_tier, s.prev_division)})`;
  return "언랭";
};
const soloRecord = (s) => !s || s.wins == null ? "" : s.losses == null ? ` · 솔랭 ${s.wins}승` : ` · 솔랭 ${s.wins}승 ${s.losses}패`;
const signed = (n) => (n > 0 ? `<span class="up">+${n}</span>` : n < 0 ? `<span class="down">${n}</span>` : "0");

// ---------- tabs ----------
document.querySelectorAll("nav button").forEach((b) => b.addEventListener("click", () => {
  document.querySelectorAll("nav button").forEach((x) => x.classList.toggle("on", x === b));
  document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("on", t.id === b.dataset.tab));
  if (b.dataset.tab === "games") renderGames();
  if (b.dataset.tab === "teams") renderPicks();
}));

// ---------- players ----------
LANES.forEach((l) => $("#laneFilter").insertAdjacentHTML("beforeend", `<option value="${l}">${LANE_KO[l]}</option>`));
$("#search").addEventListener("input", renderPlayers);
$("#laneFilter").addEventListener("change", renderPlayers);

function renderPlayers() {
  const q = $("#search").value.trim().toLowerCase();
  const lane = $("#laneFilter").value;
  let list = PLAYERS.filter((p) => !q || (p.nickname || "").toLowerCase().includes(q) || p.game_name.toLowerCase().includes(q));
  if (lane) list = list.filter((p) => p.main_pos === lane || p.sub_pos === lane).sort((a, b) => b.lanes[lane].rating - a.lanes[lane].rating);
  $("#playerGrid").innerHTML = list.map((p) => {
    const l = lane || p.best_lane;
    const lr = p.lanes[l];
    const perfs = LANES.map((x) => p.lanes[x]).filter((x) => x.perf != null);
    const perf = perfs.length ? Math.round(perfs.reduce((s, x) => s + x.perf * x.games, 0) / perfs.reduce((s, x) => s + x.games, 0)) : "-";
    return `<div class="card" data-puuid="${p.puuid}">
      <div class="card-top">
        <div class="grade ${p.grade}">${p.grade}</div>
        <div>
          <div class="name">${pname(p)} <span class="tag">#${esc(p.tag_line)}</span></div>
          <div class="sub">${soloText(p.solo)} · 코스트 ${p.cost}</div>
          <div style="margin-top:4px">${p.main_pos ? `<span class="pos main">${LANE_KO[p.main_pos]}</span>` : ""}${p.sub_pos ? `<span class="pos">${LANE_KO[p.sub_pos]}</span>` : ""}</div>
        </div>
      </div>
      <div class="stats">
        <div class="stat"><b>${lr.rating}</b><span>${LANE_KO[l]} 점수</span></div>
        <div class="stat"><b>${p.wins}-${p.games - p.wins}</b><span>내전 ${pct(p.wins, p.games)}</span></div>
        <div class="stat"><b>${perf}</b><span>퍼포먼스</span></div>
        <div class="stat"><b>${signed(p.delta)}</b><span>솔랭 대비</span></div>
        <div class="stat"><b>${p.champ_pool}</b><span>챔프 폭</span></div>
        <div class="stat"><b>${p.top3_share != null ? Math.round(p.top3_share * 100) + "%" : "-"}</b><span>주력 3챔 비중</span></div>
      </div>
      <div class="champs">${p.champs.slice(0, 7).map((c) => champImg(c.champion_id)).join("")}</div>
    </div>`;
  }).join("") || `<p class="hint">아직 기록이 없어. 업로더를 돌려서 내전을 올려줘.</p>`;
  document.querySelectorAll(".card").forEach((c) => c.addEventListener("click", () => openPlayer(c.dataset.puuid)));
}

async function openPlayer(puuid) {
  const p = await api(`/api/players/${puuid}`);
  const admin = !!store.get("adminToken");
  const opt = (sel) => `<option value="">자동</option>` + LANES.map((l) => `<option value="${l}" ${sel === l ? "selected" : ""}>${LANE_KO[l]}</option>`).join("");
  $("#modalContent").innerHTML = `
    <div class="card-top"><div class="grade ${p.grade}">${p.grade}</div>
      <div><div class="name">${pname(p)} <span class="tag">${esc(p.game_name)}#${esc(p.tag_line)}</span></div>
      <div class="sub">${soloText(p.solo)}${soloRecord(p.solo)}${p.solo?.highest_tier ? ` · 시즌 최고 ${TIER_KO[p.solo.highest_tier] || p.solo.highest_tier}` : ""} · 내전 ${p.games}판 ${p.wins}승</div></div></div>
    ${admin ? `<div class="toolbar section">
      <input id="ed-nick" placeholder="별명" value="${esc(p.nickname || "")}">
      주 <select id="ed-main">${opt(p.main_pos_set ? p.main_pos : "")}</select>
      부 <select id="ed-sub">${opt(p.sub_pos)}</select>
      <button id="ed-save">저장</button>
      <button id="ed-hide" class="ghost">${p.hidden ? "숨김 해제" : "목록에서 숨기기"}</button></div>` : ""}
    <div class="section scroll"><table>
      <tr><th>라인</th><th>점수</th><th>시작 점수</th><th>판수</th><th>승률</th><th>퍼포먼스</th></tr>
      ${LANES.map((l) => { const x = p.lanes[l]; return `<tr><td>${LANE_KO[l]}${l === p.main_pos ? " ★" : ""}</td><td><b>${x.rating}</b></td><td>${x.initial}</td><td>${x.games}</td><td>${pct(x.wins, x.games)}</td><td>${x.perf ?? "-"}</td></tr>`; }).join("")}
    </table></div>
    <div class="section scroll"><h2>챔피언</h2><table>
      <tr><th>챔피언</th><th>판수</th><th>승률</th></tr>
      ${p.champs.map((c) => `<tr><td>${champImg(c.champion_id)}${esc(champName(c.champion_id))}</td><td>${c.games}</td><td>${pct(c.wins, c.games)}</td></tr>`).join("")}
    </table></div>
    <div class="section scroll"><h2>최근 내전</h2><table>
      <tr><th>날짜</th><th>결과</th><th>라인</th><th>챔피언</th><th>KDA</th><th>킬관여</th><th>딜 비중</th><th>15분 골드차</th><th>15분 CS차</th><th>시야</th><th>퍼포먼스</th></tr>
      ${p.recent.map((r) => `<tr><td>${(r.created_at || "").slice(5, 10)}</td><td>${r.win ? '<span class="up">승</span>' : '<span class="down">패</span>'}</td><td>${LANE_KO[r.lane]}</td>
        <td>${champImg(r.champion_id)}${esc(champName(r.champion_id))}</td><td>${r.kills}/${r.deaths}/${r.assists}</td><td>${Math.round(r.kp * 100)}%</td>
        <td>${Math.round(r.dmg_share * 100)}%</td><td>${r.gd15 != null ? signed(r.gd15) : "-"}</td><td>${r.csd15 != null ? signed(r.csd15) : "-"}</td><td>${r.vision}</td><td>${r.perf}</td></tr>`).join("")}
    </table></div>`;
  $("#modal").classList.remove("hidden");
  if (admin) {
    $("#ed-save").onclick = async () => {
      await api("/api/admin/player", { method: "POST", body: JSON.stringify({ puuid, nickname: $("#ed-nick").value, main_pos: $("#ed-main").value, sub_pos: $("#ed-sub").value }) });
      await refresh(); openPlayer(puuid);
    };
    $("#ed-hide").onclick = async () => {
      await api("/api/admin/player", { method: "POST", body: JSON.stringify({ puuid, hidden: !p.hidden }) });
      await refresh(); $("#modal").classList.add("hidden");
    };
  }
}
$("#modalClose").onclick = () => $("#modal").classList.add("hidden");
$("#modal").addEventListener("click", (e) => { if (e.target.id === "modal") $("#modal").classList.add("hidden"); });

// ---------- team builder ----------
function renderPicks() {
  $("#pickList").innerHTML = PLAYERS.map((p) => {
    const on = picked.has(p.puuid);
    return `<div class="pick ${on ? "sel" : ""}">
      <input type="checkbox" id="pk-${p.puuid}" data-puuid="${p.puuid}" ${on ? "checked" : ""}>
      <label for="pk-${p.puuid}">${p.grade} · ${pname(p)} <span class="sub">${p.main_pos ? LANE_KO[p.main_pos] : ""}${p.sub_pos ? "/" + LANE_KO[p.sub_pos] : ""}</span></label>
      ${on ? `<select data-lock="${p.puuid}"><option value="">라인 자유</option>${LANES.map((l) => `<option value="${l}" ${picked.get(p.puuid) === l ? "selected" : ""}>${LANE_KO[l]} 고정</option>`).join("")}</select>` : ""}
    </div>`;
  }).join("");
  $("#pickCount").textContent = `${picked.size} / 10`;
  $("#buildBtn").disabled = picked.size !== 10;
  document.querySelectorAll("#pickList input[type=checkbox]").forEach((c) => c.addEventListener("change", () => {
    if (c.checked) { if (picked.size >= 10) { c.checked = false; return; } picked.set(c.dataset.puuid, ""); }
    else picked.delete(c.dataset.puuid);
    renderPicks();
  }));
  document.querySelectorAll("#pickList select").forEach((s) => s.addEventListener("change", () => picked.set(s.dataset.lock, s.value)));
}
$("#clearPick").onclick = () => { picked.clear(); renderPicks(); $("#teamResults").innerHTML = ""; };
$("#buildBtn").onclick = async () => {
  const locks = {};
  for (const [k, v] of picked) if (v) locks[k] = v;
  $("#teamResults").innerHTML = `<p class="hint">계산 중...</p>`;
  try {
    const opts = await api("/api/teams", { method: "POST", body: JSON.stringify({ puuids: [...picked.keys()], locks }) });
    const byId = Object.fromEntries(PLAYERS.map((p) => [p.puuid, p]));
    const side = (s, cls, title) => `<div class="side ${cls}"><h3>${title} · 평균 ${s.avg_rating}</h3><table>
      ${s.members.map((m) => { const p = byId[m.puuid]; const off = m.lane !== p.main_pos && m.lane !== p.sub_pos;
        return `<tr><td>${LANE_KO[m.lane]}</td><td><span class="grade ${p.grade}" style="display:inline-grid;width:22px;height:22px;font-size:12px;border-radius:5px">${p.grade}</span> ${pname(p)}${off ? ' <span class="down">(비주력)</span>' : ""}</td><td>${m.rating}</td></tr>`; }).join("")}
      </table></div>`;
    $("#teamResults").innerHTML = opts.map((o, i) => {
      const b = Math.round(o.win_prob_blue * 100);
      return `<div class="option"><b>${i + 1}안</b> — 블루 ${b}% : 레드 ${100 - b}%
        <div class="bar"><div style="width:${b}%"></div></div>
        <div class="sides">${side(o.blue, "blue", "블루")}${side(o.red, "red", "레드")}</div></div>`;
    }).join("");
  } catch (e) { $("#teamResults").innerHTML = `<p class="down">${esc(e.message)}</p>`; }
};

// ---------- games ----------
async function renderGames() {
  const games = await api("/api/games");
  const admin = !!store.get("adminToken");
  $("#gameList").innerHTML = games.map((g) => {
    const blueWin = g.winner === 100;
    const rows = g.parts.map((p) => `<tr class="t${p.team} ${p.win ? "win" : ""}">
      <td>${admin ? `<select data-game="${g.game_id}" data-puuid="${p.puuid}">${LANES.map((l) => `<option value="${l}" ${l === p.lane ? "selected" : ""}>${LANE_KO[l]}</option>`).join("")}</select>` : LANE_KO[p.lane]}${p.lane_manual ? " ✎" : ""}</td>
      <td>${esc(p.name)}</td><td>${champImg(p.champion_id)}${esc(champName(p.champion_id))}</td>
      <td>${p.kills}/${p.deaths}/${p.assists}</td><td>${p.cs}</td><td>${p.dmg.toLocaleString()}</td><td>${p.vision}</td>
      <td>${p.gd15 != null ? signed(p.gd15) : "-"}</td><td>${p.perf ?? "-"}</td></tr>`).join("");
    return `<div class="game ${g.excluded ? "excluded" : ""}">
      <div class="game-head"><b>${(g.created_at || "").slice(0, 16).replace("T", " ")}</b>
        <span>${Math.floor(g.duration / 60)}분</span>
        <span class="${blueWin ? "up" : "down"}">${blueWin ? "블루 승" : "레드 승"}</span>
        ${g.lane_confident ? "" : '<span class="warn">라인 확인 필요</span>'}
        ${g.has_timeline ? "" : '<span class="warn">타임라인 없음</span>'}
        ${g.excluded ? '<span class="warn">집계 제외</span>' : ""}
        <span class="sub">업로드 ${g.upload_count}회</span>
        ${admin ? `<button class="ghost" data-exclude="${g.game_id}" data-val="${g.excluded ? 0 : 1}">${g.excluded ? "집계 포함" : "집계 제외"}</button>` : ""}
      </div>
      <div class="game-body"><table><tr><th>라인</th><th>선수</th><th>챔피언</th><th>KDA</th><th>CS</th><th>딜</th><th>시야</th><th>15분 골드차</th><th>퍼포먼스</th></tr>${rows}</table></div>
    </div>`;
  }).join("") || `<p class="hint">아직 올라온 내전이 없어.</p>`;
  document.querySelectorAll(".game-head").forEach((h) => h.addEventListener("click", (e) => { if (e.target.tagName !== "BUTTON") h.parentElement.classList.toggle("open"); }));
  document.querySelectorAll("[data-exclude]").forEach((b) => b.addEventListener("click", async () => {
    await api("/api/admin/exclude", { method: "POST", body: JSON.stringify({ game_id: +b.dataset.exclude, excluded: b.dataset.val === "1" }) });
    await refresh(); renderGames();
  }));
  document.querySelectorAll("#gameList select").forEach((s) => s.addEventListener("change", async () => {
    await api("/api/admin/lane", { method: "POST", body: JSON.stringify({ game_id: +s.dataset.game, puuid: s.dataset.puuid, lane: s.value }) });
    await refresh();
    const open = [...document.querySelectorAll(".game.open")].map((g) => g.querySelector("[data-game]")?.dataset.game);
    await renderGames();
    document.querySelectorAll(".game").forEach((g) => { if (open.includes(g.querySelector("[data-game]")?.dataset.game)) g.classList.add("open"); });
  }));
}

// ---------- settings ----------
$("#adminToken").value = store.get("adminToken");
$("#saveToken").onclick = () => { store.set("adminToken", $("#adminToken").value.trim()); alert("저장했어"); };
$("#refreshSolo").onclick = async () => {
  $("#soloMsg").textContent = "가져오는 중...";
  try { const r = await api("/api/admin/refresh-solo", { method: "POST" }); $("#soloMsg").textContent = `${r.updated}명 갱신`; await refresh(); }
  catch (e) { $("#soloMsg").textContent = e.message; }
};

async function refresh() {
  PLAYERS = await api("/api/players");
  renderPlayers();
}

(async () => {
  await Promise.all([loadChamps(), resolveApi()]);
  try { await refresh(); }
  catch (e) { $("#playerGrid").innerHTML = `<p class="down">${esc(e.message)}</p>`; }
})();
