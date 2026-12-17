(() => {
"use strict";
const $ = id => document.getElementById(id);
const EL = ["목", "화", "토", "금", "수"];
const COLOR = { 목: "#2c9a57", 화: "#de4339", 토: "#f3b90c", 금: "#8a929c", 수: "#2d6cdf" };
const ON = { 토: "#3a2b00" };
const RS_OVER = 80;                       // 이 점수를 "넘는" 종목만 (81점부터)
const RS_SITE = "https://dalinaum.github.io/rs/";
const INK = "#1b2430", MUTE = "#586474";

const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const korDate = iso => { const [y, m, d] = iso.split("-").map(Number); return `${y}년 ${m}월 ${d}일`; };

/* ---------- 점수: 저장본으로 시작하고, 더 새 점수가 올라왔으면 그걸 쓴다 ---------- */
let scores = { ...SNAPSHOT, checked: false };

function parseScores(htmlText) {
  const doc = new DOMParser().parseFromString(htmlText, "text/html");
  const table = [...doc.querySelectorAll("table")].find(t => /상대강도/.test(t.tHead?.textContent || ""));
  const rows = [...(table?.tBodies[0]?.rows || [])].map(r => [...r.cells].map(c => c.textContent.trim()))
    .filter(c => c.length === 6 && parseInt(c[5], 10) >= 1 && parseInt(c[5], 10) <= 99)
    .map(c => [c[0], c[1], c[3], c[4], parseInt(c[5], 10)]);
  if (rows.length < 500) throw new Error("점수표 모양이 달라졌어요");
  return rows;
}

async function findLatest() {
  const signal = AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined;
  const day = new Date(Date.now() + 9 * 3600e3);        // 한국 날짜
  for (let i = 0; i < 21; i++, day.setUTCDate(day.getUTCDate() - 1)) {
    const iso = day.toISOString().slice(0, 10);
    if (iso <= SNAPSHOT.date) break;
    if ([0, 6].includes(day.getUTCDay())) continue;     // 주말에는 장이 안 열림
    const url = `${RS_SITE}rs/${iso.replaceAll("-", "/")}/kospi-rs.html`;
    const res = await fetch(url, { signal });
    if (res.status === 404) continue;
    if (!res.ok) throw new Error(res.status);
    scores = { date: iso, url, rows: parseScores(await res.text()), checked: true };
    return;
  }
  scores.checked = true;
}
const ready = findLatest().catch(e => console.warn("새 점수 확인 실패, 저장본 사용:", e));

/* ---------- 업종 ---------- */
const elementOf = {};
for (const e of EL) for (const ind of OHAENG[e].industries) elementOf[ind] = e;

function stocksFor(element) {
  return scores.rows.filter(r => r[4] > RS_OVER).map(([code, name, close, ret, rs]) => {
    const parent = code.slice(0, 5) + "0";              // 우선주는 업종 칸이 비어 있어 본주 업종을 쓴다
    const own = SNAPSHOT.sectors[code];
    return { code, name, close, ret, rs, parent, industry: own || SNAPSHOT.sectors[parent], viaParent: !own };
  }).filter(s => elementOf[s.industry] === element).map(s => ({ ...s, element }));
}

/* ---------- 입력 ---------- */
const calendar = () => document.querySelector("[name=cal]:checked").value;
document.querySelectorAll("[name=cal]").forEach(r => r.addEventListener("change", () => {
  $("leapRow").hidden = calendar() !== "lunar";
  if (calendar() !== "lunar") $("leap").checked = false;
}));
$("noTime").addEventListener("change", e => { $("time").disabled = e.target.checked; });
for (const [a, b, n] of [["y", "m", 4], ["m", "d", 2]])
  $(a).addEventListener("input", () => { if ($(a).value.length === n) $(b).focus(); });

function readInput() {
  const num = id => /^\d+$/.test($(id).value.trim()) ? Number($(id).value) : NaN;
  const [year, month, day] = ["y", "m", "d"].map(num);
  const lunar = calendar() === "lunar", leap = lunar && $("leap").checked, noTime = $("noTime").checked;
  const fail = (id, msg) => { throw Object.assign(new Error(msg), { field: id }); };
  const now = new Date(Date.now() + 9 * 3600e3);
  if (!(year >= 1901 && year <= now.getUTCFullYear())) fail("y", `태어난 연도를 1901~${now.getUTCFullYear()} 사이 네 자리로 적어 주세요.`);
  if (!(month >= 1 && month <= 12)) fail("m", "태어난 달을 1~12 사이로 적어 주세요.");
  if (!(day >= 1 && day <= (lunar ? 30 : 31))) fail("d", `태어난 날을 1~${lunar ? 30 : 31} 사이로 적어 주세요.`);
  let solar = { year, month, day };
  if (lunar) {
    try { solar = koreanLunarToSolar(year, month, day, leap); }
    catch (e) {
      if (e.message === "leap") fail("leap", `${year}년에는 음력 윤${month}월이 없어요. 윤달 표시를 확인해 주세요.`);
      fail("d", `음력 ${year}년 ${leap ? "윤" : ""}${month}월에는 ${day}일이 없어요.`);
    }
  } else if (new Date(Date.UTC(year, month - 1, day)).getUTCDate() !== day) fail("d", `${year}년 ${month}월에는 ${day}일이 없어요.`);
  if (Date.UTC(solar.year, solar.month - 1, solar.day) > now.getTime()) fail("y", "아직 오지 않은 날이에요. 날짜를 확인해 주세요.");
  if (!noTime && !$("time").value) fail("time", "태어난 시간을 넣거나 ‘시간을 몰라요’를 눌러 주세요.");
  const [hour, minute] = noTime ? [12, 0] : $("time").value.split(":").map(Number);
  return { name: $("name").value.trim(), noTime, solar, args: { year, month, day, hour, minute, calendar: calendar(), leap } };
}

/* ---------- 사주 ---------- */
function analyze(input) {
  const saju = Ssaju.calculateSaju({ ...input.solar, hour: input.args.hour, minute: input.args.minute, calendar: "solar" });
  const chars = { 목: [], 화: [], 토: [], 금: [], 수: [] };
  const pillars = [["year", "연주"], ["month", "월주"], ["day", "일주"], ["hour", "시주"]].map(([key, label]) => {
    if (key === "hour" && input.noTime) return { label, unknown: true };
    const p = saju.pillarDetails[key];
    chars[p.element.stem].push(p.stem);
    chars[p.element.branch].push(p.branch);
    return { label, p };
  });
  const least = Math.min(...EL.map(e => chars[e].length));
  return { pillars, chars, least, total: input.noTime ? 6 : 8, lacking: EL.filter(e => chars[e].length === least) };
}

/* ---------- 화면 ---------- */
function renderSaju(input, a) {
  const { args, solar, noTime } = input, who = input.name ? `${input.name}님` : "나";
  $("sajuTitle").textContent = `${who}의 사주 ${noTime ? "여섯" : "여덟"} 글자`;
  const lunar = args.calendar === "lunar";
  $("birthLine").textContent = `${lunar ? "음력" : "양력"} ${args.year}년 ${args.leap ? "윤" : ""}${args.month}월 ${args.day}일`
    + (lunar ? ` (양력 ${solar.year}년 ${solar.month}월 ${solar.day}일)` : "")
    + (noTime ? ", 시간은 빼고 계산했어요" : ` ${String(args.hour).padStart(2, "0")}:${String(args.minute).padStart(2, "0")}`);
  const glyph = (han, ko, el) => `<div class="glyph" data-el="${el}">${han}<i>${ko} · ${el}</i></div>`;
  $("pillars").innerHTML = a.pillars.map(({ label, p, unknown }) => `<div><small>${label}</small>${unknown
    ? `<div class="glyph none">?<i>모름</i></div>`.repeat(2)
    : glyph(p.stem, p.stemKo, p.element.stem) + glyph(p.branch, p.branchKo, p.element.branch)}</div>`).join("");
  const max = Math.max(4, ...EL.map(e => a.chars[e].length));
  $("bars").innerHTML = EL.map(e => {
    const c = a.chars[e];
    return `<div class="bar${a.lacking.includes(e) ? " is-lack" : ""}" data-el="${e}"><b>${e}<small>${OHAENG[e].nick}</small></b>
      <div class="track"><div class="fill" style="--n:${c.length};--max:${max}" aria-hidden="true">${c.map(x => `<span>${x}</span>`).join("")}</div></div>
      <output>${c.length}개</output></div>`;
  }).join("");
  const marks = a.lacking.map(e => `<mark data-el="${e}">${e} ${OHAENG[e].hanja}</mark>`).join(" ");
  $("lack").innerHTML = a.least === 0
    ? `하나도 없는 오행은 ${marks}${/[목금]$/.test(a.lacking.join("")) ? "이에요" : "예요"}. 이 기운을 채워 줄 업종을 찾아볼게요.`
    : `빠진 오행 없이 골고루 있어요. 그중 가장 적은 ${marks} 쪽을 채워 볼게요.`;
  $("mapping").innerHTML = [...EL].sort((x, y) => a.lacking.includes(y) - a.lacking.includes(x)).map(e => {
    const lack = a.lacking.includes(e);
    return `<details data-el="${e}" class="${lack ? "is-lack" : ""}"${lack ? " open" : ""}><summary><span class="chip">${OHAENG[e].hanja}</span>
      <p><strong>${e}${lack ? " · 부족해요" : ""}</strong><br>${OHAENG[e].why}</p></summary>
      <ul>${OHAENG[e].industries.map(i => `<li>${esc(i)}</li>`).join(" ")}</ul></details>`;
  }).join("");
}

function renderStocks(groups) {
  const total = groups.reduce((n, g) => n + g.list.length, 0);
  $("stockTitle").textContent = `체력 점수 ${RS_OVER}점 넘는 코스피 종목 ${total}개`;
  $("source").innerHTML = `<strong>${korDate(scores.date)} 장 마감 기준</strong>
    <p>출처: <a href="${esc(scores.url)}" target="_blank" rel="noopener">달리나음의 코스피 상대 강도, 이날 점수표</a></p>
    ${scores.checked ? "" : "<p>지금은 새 점수를 확인하지 못해 저장해 둔 점수를 보여드려요.</p>"}`;
  $("stocks").innerHTML = groups.map(({ element: e, list }) => `
    <h3 class="group" data-el="${e}"><span class="chip">${OHAENG[e].hanja}</span>${e} 업종 ${list.length}개</h3>
    ${list.length ? `<ul class="stocks" data-el="${e}">${list.map(s => `<li><a class="stock" href="${RS_SITE}charts/kospi/${encodeURIComponent(s.code)}.html" target="_blank" rel="noopener">
      <b>${esc(s.name)}<small>${esc(s.code)}</small></b>
      <div class="rs"><small>RS</small>${s.rs}</div>
      <em>${esc(s.industry)}${s.viaParent ? " (본주 업종)" : ""}</em>
      <span>종가 ${esc(s.close)}원 · 1년 ${esc(s.ret)}</span></a></li>`).join("")}</ul>`
    : `<p>오늘은 이 업종에서 ${RS_OVER}점 넘는 종목이 없어요.</p>`}`).join("");
}

/* ---------- 자랑 카드 ---------- */
function topThree(groups) {
  const order = new Map(scores.rows.map((r, i) => [r[0], i])), seen = new Set();   // 점수표 순서 그대로
  return groups.flatMap(g => g.list).sort((a, b) => order.get(a.code) - order.get(b.code))
    .filter(s => !seen.has(s.parent) && seen.add(s.parent)).slice(0, 3);            // 본주·우선주는 한 회사로
}

async function drawCard(input, a, top) {
  const W = 1080, H = 1350, P = 72, cv = document.createElement("canvas"), x = cv.getContext("2d");
  cv.width = W; cv.height = H;
  const SERIF = '"Noto Serif KR", serif', SANS = '"IBM Plex Sans KR", "Malgun Gothic", sans-serif';
  const who = input.name ? `${input.name}님` : "나", lackText = a.lacking.join("·");
  const serifText = `${who}의 사주에 부족한 오행은재미로보는거예요木火土金水${lackText}`;
  const sansText = `그걸 채워 줄 강한 종목 TOP 3 코스피 체력 점수(RS) 기준 출처 0123456789.,·${top.map(s => s.name + s.industry).join("")}`;
  await Promise.race([Promise.all([
    document.fonts.load(`900 40px "Noto Serif KR"`, serifText), document.fonts.load(`600 40px "Noto Serif KR"`, serifText),
    ...[400, 500, 700].map(w => document.fonts.load(`${w} 40px "IBM Plex Sans KR"`, sansText)),
  ]).catch(() => {}), new Promise(r => setTimeout(r, 4000))]);

  const box = (l, t, w, h, r, fill) => { x.beginPath(); x.roundRect(l, t, w, h, r); x.fillStyle = fill; x.fill(); };
  // 폭에 맞게 글자를 줄이고, 최소 크기에서도 넘치면 말줄임
  const text = (s, px, py, size, maxW, { font = SANS, weight = 700, color = INK, align = "left", min = size * .55 } = {}) => {
    x.textAlign = align; x.fillStyle = color;
    const set = n => { x.font = `${weight} ${n}px ${font}`; };
    set(size);
    while (x.measureText(s).width > maxW && size > min) set(--size);
    if (x.measureText(s).width > maxW) { while (s && x.measureText(s + "…").width > maxW) s = s.slice(0, -1); s += "…"; }
    x.fillText(s, px, py);
  };

  x.fillStyle = "#f2f5f8"; x.fillRect(0, 0, W, H);
  EL.forEach((e, i) => { x.fillStyle = COLOR[e]; x.fillRect(i * W / 5, 0, W / 5 + 1, 44); });

  // 위: 재미
  text(`${who}의 사주에`, P, 162, 76, W - P * 2 - 250, { font: SERIF, weight: 900 });
  x.setLineDash([7, 6]); x.lineWidth = 2; x.strokeStyle = "#77828f";
  x.beginPath(); x.roundRect(W - P - 226, 108, 226, 56, 28); x.stroke(); x.setLineDash([]);
  text("재미로 보는 거예요", W - P - 113, 145, 24, 200, { font: SERIF, weight: 600, align: "center" });
  const n = a.lacking.length, size = [0, 248, 212, 164, 134][n] || 120, gap = 14, top0 = 214 + (248 - size) / 2;
  a.lacking.forEach((e, i) => {
    const l = P + i * (size + gap);
    box(l, top0, size, size, size * .16, COLOR[e]);
    text(OHAENG[e].hanja, l + size / 2, top0 + size * .75, size * .7, size, { font: SERIF, weight: 900, color: ON[e] || "#fff", align: "center" });
  });
  const tx = P + n * (size + gap) + 26;
  text(a.least === 0 ? "부족한 오행" : "가장 적은 오행", tx, 300, 44, W - P - tx, { font: SERIF, weight: 600, color: MUTE });
  text(n === 1 ? `${lackText} (${OHAENG[lackText].nick})` : lackText, tx, 402, 96, W - P - tx, { font: SERIF, weight: 900, min: 30 });

  // 아래: 실제 점수
  box(40, 510, W - 80, 736, 24, "#fff");
  text(top.length === 3 ? "그걸 채워 줄 강한 종목 TOP 3" : "그걸 채워 줄 강한 종목", P + 8, 580, 50, W - P * 2 - 16);
  text(`코스피 체력 점수(RS) · ${korDate(scores.date)} 기준`, P + 8, 628, 29, W - P * 2, { weight: 500, color: MUTE });
  top.forEach((s, i) => {
    const t = 664 + i * 190;
    box(P, t, W - P * 2, 172, 16, "#f2f5f8");
    box(P, t, 14, 172, [16, 0, 0, 16], COLOR[s.element]);
    text(String(i + 1), P + 66, t + 106, 60, 60, { align: "center" });
    text(s.name, P + 124, t + 88, 62, 590);
    text(`${s.element} · ${s.industry}`, P + 124, t + 136, 28, 590, { weight: 500, color: MUTE, min: 22 });
    text(String(s.rs), W - P - 30, t + 122, 104, 170, { align: "right" });
  });
  if (!top.length) text(`오늘은 ${RS_OVER}점 넘는 종목이 없어요`, W / 2, 920, 44, 800, { align: "center", color: MUTE });
  text("사주는 재미로, 점수는 실제 데이터. 투자 권유가 아니에요.", W / 2, 1288, 27, W - P * 2, { weight: 500, align: "center" });
  text("점수 출처 dalinaum.github.io/rs", W / 2, 1324, 23, W - P * 2, { weight: 400, color: MUTE, align: "center" });
  return cv;
}

/* ---------- 실행 ---------- */
let cardName = "사주종목", run = 0;
$("form").addEventListener("submit", async ev => {
  ev.preventDefault();
  let input;
  document.querySelectorAll("[aria-invalid]").forEach(n => n.removeAttribute("aria-invalid"));
  try { input = readInput(); $("error").hidden = true; }
  catch (e) {
    $("error").textContent = e.message; $("error").hidden = false;
    if (e.field) { $(e.field).setAttribute("aria-invalid", "true"); $(e.field).focus(); }
    return;
  }
  const id = ++run;
  $("go").disabled = true; $("go").textContent = "최신 점수 확인하는 중";
  try {
    await ready;
    const a = analyze(input);
    const groups = a.lacking.map(element => ({ element, list: stocksFor(element) }));
    const top = topThree(groups);
    renderSaju(input, a);
    renderStocks(groups);
    const cv = await drawCard(input, a, top);
    if (id !== run) return;
    $("card").src = cv.toDataURL("image/png");
    $("card").alt = `${input.name || "나"}의 자랑 카드. 부족한 오행 ${a.lacking.join(", ")}. 강한 종목 ${top.map(s => `${s.name} ${s.rs}점`).join(", ")}`;
    cardName = `${(input.name || "나").replace(/[\\/:*?"<>|.]/g, "")}_사주종목_${scores.date}`;
    $("result").hidden = false;
    $("sajuTitle").focus({ preventScroll: true });
    $("result").scrollIntoView();
  } catch (e) {
    console.error(e);
    $("error").textContent = "계산하다가 문제가 생겼어요. 날짜와 시간을 확인하고 다시 눌러 주세요."; $("error").hidden = false;
  } finally { $("go").disabled = false; $("go").textContent = "내 오행 보기"; }
});

let toastTimer;
function toast(msg) {
  $("toast").textContent = msg; $("toast").classList.add("on");
  clearTimeout(toastTimer); toastTimer = setTimeout(() => $("toast").classList.remove("on"), 4500);
}
$("save").addEventListener("click", async () => {
  const url = URL.createObjectURL(await (await fetch($("card").src)).blob());
  const link = Object.assign(document.createElement("a"), { href: url, download: `${cardName}.png` });
  document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  toast("자랑 카드를 저장했어요.");
});
$("copy").addEventListener("click", async () => {
  const link = location.href.split(/[?#]/)[0];
  try { await navigator.clipboard.writeText(link); }
  catch {
    const t = Object.assign(document.createElement("textarea"), { value: link });
    document.body.append(t); t.select();
    const ok = document.execCommand("copy"); t.remove();
    if (!ok) return toast("복사하지 못했어요. 주소창의 주소를 복사해 주세요.");
  }
  const local = location.protocol === "file:" || ["localhost", "127.0.0.1"].includes(location.hostname);
  toast(local ? "복사했어요. 아직 내 컴퓨터에서만 열리는 주소라, 인터넷에 올린 뒤에 공유하세요." : "링크를 복사했어요.");
});
})();
