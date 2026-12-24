/* 화면. 매매 계산은 전부 engine.js가 하고, 여기서는 보여주기와 이 기기에 저장하기만 한다. */
(() => {
  "use strict";
  const E = window.Engine;
  const RUN_URL = "https://github.com/xo1468-code/stock-signal/actions/workflows/update.yml";
  const LIST_URL = "https://github.com/xo1468-code/stock-signal/edit/main/watchlist.txt";
  const SAMPLE = { account: 5000, currency: "KRW", risk: 0.01 };   // 예시 화면: 5,000만원, 1회 위험 1%
  const RISKS = [[0.005, "안전"], [0.01, "보통"], [0.02, "적극"]];

  // ── 글자 만들기 ───────────────────────────────────────
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const num = v => +String(v ?? "").replace(/[,\s$]/g, "") || 0;
  const sum = (xs, f) => (xs || []).reduce((s, x) => s + f(x), 0);
  const commas = (v, d) => v.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
  const price = v => commas(v, v >= 1000 ? 0 : 2);
  const usd = v => "$" + price(v);
  const sign = v => v > 0 ? "+" : v < 0 ? "−" : "";
  const PERCENT = "%\u2060";   // 뒤에 붙는 조사("10%까지")가 다음 줄로 떨어지지 않게 하는 보이지 않는 글자
  const glue = html => html.replace(/%(?=[가-힣])/g, PERCENT);
  const pct = (v, d = 1) => { const r = +(v * 100).toFixed(d); return sign(r) + commas(Math.abs(r), d) + PERCENT; };
  const share = (v, d = 1) => commas(v * 100, d) + PERCENT;
  const tone = v => v >= 0.0005 ? "up" : v <= -0.0005 ? "down" : "";   // 0.0%로 보이는 값은 무채색
  const whole = p => Math.round(p * 100);
  // 확률 막대. 가운데 눈금이 반반(50%)이고, 더 그럴듯한 쪽을 진하게 칠한다
  const oddsBar = (p, win, lose, cls = "") => `<span class="odds ${cls} ${whole(p) > 50 ? "win" : whole(p) < 50 ? "lose" : ""}"><span><span>${win} <b>${whole(p)}${PERCENT}</b></span><span>${lose} <b>${100 - whole(p)}${PERCENT}</b></span></span><span class="track" aria-hidden="true"><i style="width:${whole(p)}%"></i><i></i></span></span>`;
  const shares = v => commas(v, 2).replace(/\.?0+$/, "") + "주";
  // 12/21(월). 열 달 넘게 지난 날짜에는 연도도 붙인다
  const day = d => {
    const t = new Date(d + "T00:00:00Z"), far = (Date.parse(DATA.date) - t) / 864e5 > 300;
    return `${far ? d.slice(2, 4) + "년 " : ""}${t.getUTCMonth() + 1}/${t.getUTCDate()}(${"일월화수목금토"[t.getUTCDay()]})`;
  };
  const month = d => d.slice(0, 7).replace("-", ".");
  const clock = iso => { const t = new Date(+new Date(iso) + 9 * 36e5).toISOString(); return t.slice(11, 16); };
  // 달러 금액을 설정한 통화로
  function money(v, signed) {
    const a = Math.abs(v), s = signed ? sign(v) : v < 0 ? "−" : "", fx = DATA.usdkrw;
    if (cfg().currency !== "KRW" || !fx) return s + "$" + commas(a, a < 100 ? 2 : 0);
    const man = Math.round(a * fx / 1e4);
    if (man < 1) return s + commas(Math.round(a * fx / 100) * 100, 0) + "원";
    const eok = Math.floor(man / 1e4), rest = man % 1e4;
    return s + (eok ? `${eok}억${rest ? ` ${commas(rest, 0)}만` : ""}` : `${commas(man, 0)}만`) + "원";
  }

  // ── 저장: 이 기기 브라우저에만 ─────────────────────────
  const S = { holdings: [], closed: [], settings: {} };
  // 저장된 값이나 가져온 값은 아는 항목만, 정해진 형식으로만 받는다
  const objects = xs => Array.isArray(xs) ? xs.filter(x => x && typeof x === "object") : [];
  const date = d => /^\d{4}-\d\d-\d\d$/.test(d) ? d : "";
  const clean = h => ({
    ticker: String(h.ticker || "").trim().toUpperCase(), entry: num(h.entry), qty: num(h.qty), date: date(h.date), stop: num(h.stop), target: num(h.target),
    sold: objects(h.sold).map(s => ({ date: date(s.date), qty: num(s.qty), price: num(s.price) })).filter(s => s.date),
    done: date(h.done), kept: !!h.kept, restart: date(h.restart), eve: date(h.eve),   // 처리한 월말 판정 / 1차 목표에서 안 팔기로 함 / 이날 종가부터 새로 관리 / 처리한 실적 발표일
  });
  const holdingsOf = xs => objects(xs).map(clean).filter(h => h.ticker && h.entry > 0 && h.qty > 0);
  const closedOf = xs => holdingsOf(xs).filter(h => h.sold.length);
  const settingsOf = o => {
    const s = o && typeof o === "object" ? o : {}, account = num(s.account);
    return account > 0 ? { account, currency: s.currency === "USD" ? "USD" : "KRW", risk: RISKS.some(r => r[0] === s.risk) ? s.risk : 0.01 } : {};
  };
  function readStore() {
    const get = k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };   // 저장소가 막혔거나 깨진 값
    Object.assign(S, { holdings: holdingsOf(get("holdings")), closed: closedOf(get("closed")), settings: settingsOf(get("settings")) });
  }
  function save(msg) {
    try {
      for (const k of Object.keys(S)) localStorage.setItem(k, JSON.stringify(S[k]));
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist();   // 브라우저가 알아서 지우지 않게 부탁
      if (msg) toast(msg);
    }
    catch { toast("저장하지 못했어요. 브라우저 저장소가 막혀 있어요"); }
    render();
    need(S.holdings.map(h => h.ticker)).then(more => more && render());
  }
  let demo = false;
  const cfg = () => demo && !S.settings.account ? SAMPLE : { currency: "KRW", risk: 0.01, ...S.settings };
  const inUsd = c => !c.account ? 0 : c.currency === "KRW" ? DATA.usdkrw ? c.account * 1e4 / DATA.usdkrw : 0 : c.account;
  const riskText = r => share(r, r * 100 % 1 ? 1 : 0);
  const accountName = c => c.currency === "KRW" ? commas(c.account, 0) + "만원" : "$" + commas(c.account, 0);

  // ── 시간: 장은 뉴욕, 화면은 한국시간 ────────────────────
  const NY = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  function ny(t) {
    const p = Object.fromEntries(NY.formatToParts(t).map(x => [x.type, x.value]));
    return { date: `${p.year}-${p.month}-${p.day}`, min: p.hour * 60 + +p.minute };
  }
  const nyTime = (d, hh, mm) => [4, 5].map(z => new Date(`${d}T${hh}:${mm}:00-0${z}:00`)).find(t => ny(t).min === hh * 60 + +mm);
  const OPEN = 9 * 60 + 30, CLOSE = 16 * 60;
  function market() {
    const n = ny(new Date()), on = E.isSession(n.date), next = E.shiftSession(n.date, 1);
    const g = ny(new Date(Date.now() - 4 * 36e5));   // 마감 뒤 4시간까지는 갱신을 기다려 준다
    return {
      date: n.date, open: on && n.min >= OPEN && n.min < CLOSE,
      nextOpen: nyTime(on && n.min < OPEN ? n.date : next, "09", "30"),
      nextUpdate: nyTime(on && n.min < CLOSE ? n.date : next, "17", "00"),
      closed: on && n.min >= CLOSE ? n.date : E.shiftSession(n.date, -1),   // 마지막으로 끝난 장
      expected: E.isSession(g.date) && g.min >= CLOSE ? g.date : E.shiftSession(g.date, -1),
    };
  }
  function when(t) {
    const a = new Date(+t + 9 * 36e5), gap = Math.floor(a / 864e5) - Math.floor((Date.now() + 9 * 36e5) / 864e5), h = a.getUTCHours(), m = a.getUTCMinutes();
    const d = gap === 0 ? "오늘" : gap === 1 ? "내일" : day(a.toISOString().slice(0, 10));
    return { day: `${d} ${h < 5 ? "새벽" : h < 12 ? "아침" : h < 18 ? "낮" : "밤"}`, time: `${h % 12 || 12}시${m ? ` ${m}분` : ""}` };
  }

  // ── 데이터 ────────────────────────────────────────────
  // list = 화면에 늘 보이는 관심종목, cands = 추천 후보의 확률만 담은 요약, map = 시세까지 받은 종목
  let DATA = { list: [], cands: [], search: [], lever: [], map: new Map(), usdkrw: null }, loadedAt = 0;
  const get = async f => { const r = await fetch(`data/${encodeURIComponent(f)}.json`, { cache: "no-cache" }); if (!r.ok) throw new Error(r.status); return r.json(); };
  async function read(t, market) {
    try { const d = await get(t.ticker); return { ...t, live: d.live, events: d.events, b: E.prepare(d.bars, { ticker: t.ticker, market, events: d.events }) }; }
    catch { return { ...t, error: "데이터를 불러오지 못했어요" }; }
  }
  async function load() {
    const index = await get("index");
    const market = await get("market").catch(() => null);   // 없으면 가격만으로 판단한다
    const cands = await get("candidates").catch(() => []);   // 없으면 관심종목 안에서만 추천한다
    const search = (await get("search").catch(() => [])).map(([ticker, name, alias, type]) => ({ ticker, name, alias, type }));   // 없으면 종목 찾기만 숨긴다
    const lever = await get("lever").catch(() => []);   // 없으면 '하루'에서 개별주만 보여준다
    const pulse = await get("pulse").catch(() => null);   // 없으면 '눈여겨볼 것'만 줄어든다
    const list = await Promise.all(index.tickers.map(t => t.error ? t : read(t, market)));
    DATA = { ...index, market, list, cands, search, pulse, lever, map: new Map(list.map(t => [t.ticker, t])), date: list.map(t => t.b ? t.b.d[t.b.n - 1] : "").sort().pop() };
    loadedAt = Date.now();
    await need(S.holdings.map(h => h.ticker));
  }
  // 관심종목이 아닌 종목의 시세는 필요할 때(추천됐거나 찾았거나 갖고 있을 때)만 받는다. 새로 받은 게 있으면 true
  async function need(tickers) {
    const D = DATA, all = [...D.cands, ...D.search.filter(s => !D.cands.some(c => c.ticker === s.ticker))];
    const xs = all.filter(c => tickers.includes(c.ticker) && !D.map.has(c.ticker));
    for (const t of await Promise.all(xs.map(({ ticker, name, type }) => read({ ticker, name, type }, D.market)))) D.map.set(t.ticker, t);
    return xs.length > 0 && D === DATA;
  }

  // ── 주식 하나의 상태와 할 일 ─────────────────────────
  // 나눠 팔 수량. 1주면 나누지 않고, 소수점 보유면 0.01주 단위
  const partOf = (q, part) => !Number.isInteger(q) ? Math.floor(q * part * 100) / 100 : q > 1 ? Math.max(1, Math.round(q * part)) : 0;
  const thirdOf = q => partOf(q, E.RULES.targetPart);
  const halfOf = q => Number.isInteger(q) ? Math.floor(q / 2) : partOf(q, 0.5);

  function look(h, i) {
    const t = DATA.map.get(h.ticker), v = { h, i, t, name: t ? t.name : h.ticker, left: +(h.qty - sum(h.sold, s => s.qty)).toFixed(4) };
    if (!t || !t.b) return v;
    const b = t.b, last = b.n - 1;
    // 오늘 산 종목은 어제 종가와 비교하면 안 되니 장중 참고가(없으면 매수가)로 본다
    v.px = h.date > b.d[last] ? (t.live ? t.live.price : h.entry) : b.c[last];
    v.cost = h.qty * h.entry;
    v.got = sum(h.sold, s => s.qty * s.price);
    v.pl = v.got + v.left * v.px - v.cost;
    if (t.type === "index") {
      v.s = E.indexState(b);
      v.risk = v.left * v.px * E.RULES.indexStress;
      v.todo = indexTodo(v);
    } else {
      // '오늘부터 새로 관리'를 고른 주식은 그날 종가에 다시 산 것으로 보고 손절선을 잡는다. 손익은 실제 매수가 그대로
      const k = b.d.indexOf(h.restart);
      v.base = k < 0 ? h : { ...h, entry: b.c[k], date: E.shiftSession(h.restart, 1) };
      v.after = h.sold.filter(s => s.date > h.restart);
      v.size = v.left + sum(v.after, s => s.qty);
      v.m = v.base.date ? E.manage(b, v.base) : null;
      if (!v.m) {
        v.todo = {
          act: "edit", label: "매수일 넣기", alt: ["restart", "오늘부터 새로 관리"], head: `${v.name}, 매수일 넣기`,
          why: "매수일이 없는 주식이에요. 매수일을 넣어야 손절선이 어디까지 올라왔는지 계산돼요. 기억나지 않으면 오늘부터 새로 관리해도 돼요.",
        };
        return v;
      }
      v.end = v.got + v.left * v.m.stop - v.cost;        // 손절선에서 끝났을 때 손익
      v.risk = v.m.signal ? 0 : v.left * Math.max(0, v.px - v.m.emergency);
      v.todo = stockTodo(v);
    }
    return v;
  }

  function sellTime() {
    const k = market(), w = when(k.nextOpen);
    return k.open ? { head: "지금", text: "지금 미국장이 열려 있으니 바로" } : { head: w.day, text: `${w.day} ${w.time} 개장하면` };
  }

  // 팔고 나면 바로 오를까 봐 걱정될 때: 방금 첫 손절선에 걸린 주식이 한 달 안에 매수가를 회복할 확률.
  // 손절선을 직접 정했거나 새로 관리하는 주식은 기록과 조건이 달라서 말하지 않는다
  function backOdds({ h, t, m, base }) {
    const s = m && m.signal;
    if (!s || s.stage > 1 || s.date < t.b.d[t.b.n - 1] || base !== h || h.stop > 0) return null;
    return t.back ??= E.backOdds(t.b);
  }

  function stockTodo(v) {
    const { h, t, m, left, name, after, size } = v, s = m.signal, at = sellTime(), back = backOdds(v);
    const comeback = back == null ? "" : ` 버텨서 한 달 안에 본전이 된 건 지난 기록에서 100번 중 ${whole(back)}번이었어요.`;
    // 하루 이상 지난 신호: 이미 팔았으면 기록, 아직이면 "지금 없다면 새로 살 자리인가"로 다시 판단한다
    if (s && s.date < t.b.d[t.b.n - 1]) return {
      rate: SELL, short: "매도 신호가 이미 지난 주식이 있어요", urgent: true, act: "sell", qty: left, label: "매도 기록", alt: ["restart", "오늘부터 새로 관리"], head: `${name}, 지난 매도 신호 확인`,
      why: `${day(s.date)}에 매도 신호가 나왔던 주식이에요. 팔았다면 기록해 주세요. 아직 들고 있다면, ${E.entryState(t.b).ok
        ? "지금은 새로 사도 되는 자리니 지금 종가 기준으로 손절선을 다시 잡아 이어갈 수 있어요."
        : `지금은 새로 살 자리가 아니에요(${rateBuy(t)[1]}). 규칙은 ${at.text} 파는 쪽이에요.`}`,
    };
    if (s) {
      return {
        rate: SELL, short: s.type === "emergency" ? "비상 주문 가격까지 내려갔어요" : s.stage > 1 ? "수익을 지키는 손절선 아래로 마감했어요" : "손절선 아래로 마감했어요",
        urgent: true, act: "sell", qty: left, label: "매도 기록",
        head: `${name}, ${at.head} 전량 매도`,
        why: s.type === "emergency"
          ? `${day(s.date)} 장중에 비상 주문 가격 ${usd(s.line)}까지 내려갔어요. 걸어둔 주문이 체결됐으면 기록하고, 안 걸어뒀다면 ${at.text} ${shares(left)}를 전부 파세요.${comeback}`
          : `${day(s.date)} 종가 ${usd(s.close)}, 손절선 ${usd(s.line)} 아래로 마감했어요. ${at.text} ${shares(left)}를 전부 시장가로 파세요.${comeback}`,
      };
    }
    if (t.live && t.live.price <= m.emergency) return {
      rate: SELL, short: "비상 주문 가격까지 내려갔어요", urgent: true, act: "sell", qty: left, price: m.emergency, label: "매도 기록", head: `${name}, 비상 주문 확인`,
      why: `장중 가격이 비상 주문 가격 ${usd(m.emergency)} 아래로 내려왔어요. 걸어둔 주문이 체결됐는지 증권사 앱에서 확인하세요.`,
    };
    // 다음 거래일 마감 뒤에 실적이 나온다. 쿠션이 얇으면 발표 전에 절반을 줄인다
    const D = t.b.earnings, cut = halfOf(left), k = market();
    if (cut && (k.open || ny(k.nextOpen).date <= D) && t.b.toEarnings[t.b.n - 1] === 1 && h.eve !== D && h.date < D && h.restart < D && !h.sold.some(x => x.date === D) && E.thinCushion(t.b, t.b.n - 1, m.entry)) return {
      rate: ["절반 매도", "b-sell"], short: "실적 발표에서는 위아래 어느 쪽으로든 크게 튀어요", urgent: true, act: "sell", qty: cut, date: D, label: "매도 기록", alt: ["eve", "그대로 둘게요"], head: `${name}, ${at.head} 절반 매도`,
      why: `${day(D)} 미국장이 끝나면 실적이 나와요. 지금 수익이 ${pct(t.b.c[t.b.n - 1] / m.entry - 1)}라 실적 다음 날 평균 변동폭 ${share(t.b.profile.cushion, 0)}를 못 버텨요. ${at.text} ${shares(cut)}를 팔고 절반만 들고 넘어가세요.`,
    };
    const part = thirdOf(size);
    if (m.targetHit && part && !after.length && !h.kept) return {
      rate: ["1/3 매도", "b-sell"], short: "1차 목표에 닿아 1/3만 익절할 차례예요", act: "sell", qty: part, price: m.target, date: m.targetDate, label: "익절 기록", alt: ["skip", "안 팔고 둘게요"], head: `${name}, 1/3 익절 확인`,
      why: `${day(m.targetDate)}에 1차 목표 ${usd(m.target)}에 닿았어요. ${shares(part)} 지정가 주문이 체결됐으면 기록해 주세요. 손절선은 이미 본전 위로 올렸어요.`,
    };
    return null;
  }

  // 월말 판정이 바뀌었는데 아직 처리하지 않은 경우만
  function indexTodo({ h, t, s, left, name }) {
    if (!s.since || h.date > s.since || (h.done || "") >= s.since) return null;
    const at = sellTime(), sold = sum(h.sold, x => x.qty), half = halfOf(left);
    if (!s.full && half && !h.sold.some(x => x.date > s.since)) return {
      rate: ["절반 매도", "b-sell"], short: DIP, act: "sell", qty: half, label: "매도 기록", alt: ["skip", "그대로 둘게요"], head: `${name}, 절반으로 줄이기`,
      why: `${day(s.since)} 월말 종가가 200일선 아래로 내려왔어요. ${at.text} ${shares(half)}를 팔아 절반만 남기세요. 급하진 않아요. ${day(s.nextCheck)} 점검 전까지만 하면 돼요.`,
    };
    if (s.full && sold) return {
      rate: ["다시 매수", "b-buy"], act: "buy", qty: sold, label: "매수 기록", alt: ["skip", "그대로 둘게요"], head: `${name}, 다시 채우기`,
      why: `${day(s.since)} ${s.fear ? `월말 공포지수(VIX)가 ${t.b.profile.fear}을 넘었어요. 이럴 때 산 결과가 가장 좋았어요.` : "월말 종가가 200일선 위로 올라왔어요."} 줄였던 ${shares(sold)}를 ${at.text} 다시 사세요.`,
    };
    return null;
  }

  // 내 주식이 없을 때 보여줄 예시: 실제 시세로 "며칠 전 시가에 규칙대로 샀다면"
  function samples() {
    const c = cfg(), account = inUsd(c), out = [];
    for (const t of DATA.list.filter(t => t.b).slice(0, 3)) {
      const b = t.b, i = b.n - (t.type === "index" ? 120 : out.length ? 10 : 25);
      if (i < 20 || !account) continue;
      const entry = b.o[i], h = clean({ ticker: t.ticker, entry, date: b.d[i], qty: 1 });
      if (t.type === "index") {
        const s = E.indexState(b), k = b.d.indexOf(s.since) + 1;
        h.qty = Math.max(2, Math.floor(account * E.indexWeight(c.risk, true) / entry));
        if (!s.full && s.since >= h.date && k < b.n) Object.assign(h, { done: s.since, sold: [{ date: b.d[k], qty: halfOf(h.qty), price: b.o[k] }] });
      } else {
        const m = E.manage(b, h);
        h.qty = E.sizeFor({ account, risk: c.risk, price: entry, stop: m.initialStop, size: E.entryAt(b, i - 1).size }).qty;
        if (m.targetHit && thirdOf(h.qty)) h.sold = [{ date: m.targetDate, qty: thirdOf(h.qty), price: m.target }];
      }
      if (h.qty > 0) out.push(h);
    }
    return out;
  }

  // ── 화면 그리기 ───────────────────────────────────────
  let views = [];
  function render() {
    if (!DATA.list.length) return;
    demo = !S.holdings.length;
    views = (demo ? samples() : S.holdings).map(look);
    renderHero();
    $("#demo").hidden = !demo;
    $("#homeTip").hidden = navigator.standalone !== false || window !== top;   // 아이폰 사파리에서만 false
    $("#positions").innerHTML = views.map(v => !v.t || !v.t.b ? missingCard(v) : v.s ? indexCard(v) : v.m ? stockCard(v) : missingCard(v)).join("");
    views.forEach((v, k) => {
      const el = $(`#pos${k} [data-chart]`);
      if (el) v.s ? trendChart(el, v.t, v.h) : positionChart(el, v);
    });
    renderRisk();
    renderPick();
    renderCrisis();
    $("#find").hidden = !DATA.search.length;
    $("#watch").innerHTML = DATA.list.map(watchRow).join("");
    renderClosed();
  }

  // 모든 주식이 한꺼번에 최악으로 갔을 때 줄어드는 돈과 한도
  function riskNow() {
    const c = cfg(), account = inUsd(c), total = sum(views, v => v.risk || 0), limit = c.risk * E.RULES.indexRiskMultiple;
    return { c, account, total, limit, ratio: account ? total / account : 0, over: account > 0 && total / account > limit };
  }

  function renderHero() {
    const risk = riskNow(), k = market(), todos = views.filter(v => v.todo).sort((a, b) => !!b.todo.urgent - !!a.todo.urgent), stale = DATA.date < k.expected;
    const free = !todos.length && !risk.over, hope = free ? lead() : null, say = free ? moodText() : null;   // 할 일이 있으면 그것만 보이게 한다
    const open = when(k.nextOpen);
    $("#insight").innerHTML = glue((free ? (hope ? `<p class="hook">${hope[1]}</p><p>${hope[2]}</p>` : say ? `<p class="hook">${say[1]}</p><p>${say[2]}</p>` : "") + (hope ? "" : gauge()) + notable()
        + (hope && say ? more("market", `시장 분위기: ${ZONE[E.mood(DATA.market).zone]}`, `<p><b>${say[0]}.</b> ${say[2]}</p>${gauge()}`) : "") : "")
      + more("when", "언제 보면 돼요?", `<div class="rows"><div><span>오전 10시 이후</span><span>새 안내가 나와 있어요</span></div><div><span>저녁부터 밤 ${open.time} 전</span><span><b>보고 주문하기</b></span></div><div><span>장이 열려 있는 밤</span><span>안내는 그대로예요</span></div></div>
      <p>미국장이 끝난 가격으로 하루 한 번 계산해요. 장중 가격은 계속 흔들려서, 거기에 맞추면 괜히 사고팔게 되거든요.</p>
      <p class="sub">'하루' 추천만 달라요. 그날 안에, 또는 하룻밤 만에 사고파는 방식이라 화면에 나온 시간을 따르세요.</p>`));
    $("#hero").classList.toggle("act", todos.length > 0);
    $("#headline").textContent = todos.length > 1 ? `오늘 할 일 ${todos.length}가지` : todos.length ? todos[0].todo.head : risk.over ? "계좌 위험이 한도를 넘었어요" : hope ? hope[0] : say ? say[0] : "오늘 급하게 할 일은 없어요";
    const timing = k.open ? `지금 미국장이 열려 있어요. 이대로 바로 하면 돼요.`
      : DATA.date < k.closed ? "방금 미국장이 끝났어요. 새 안내는 오전 10시 전에 나와요." : `${open.day} ${open.time} 전에 한 번만 보면 돼요.`;
    $("#asof").innerHTML = stale
      ? `${day(DATA.date)} 종가까지만 반영됐어요. 자동 갱신이 늦어지고 있으니 <a href="${RUN_URL}" target="_blank" rel="noopener">지금 다시 계산</a>을 눌러주세요.`
      : `${timing} <small>${day(DATA.date)} 가격 기준</small>`;
    $("#todo").innerHTML = todos.map(({ todo, i }) => `<div class="todo">
      ${todos.length > 1 ? `<b>${esc(todo.head)}</b>` : ""}<p>${esc(todo.why)}</p>
      ${demo ? "" : `<div class="acts"><button type="button" data-act="${todo.act}" data-i="${i}" data-todo>${todo.label}</button>${todo.alt ? `<button type="button" class="ghost" data-act="${todo.alt[0]}" data-i="${i}">${todo.alt[1]}</button>` : ""}</div>`}</div>`).join("")
      + (risk.over ? `<div class="todo"><p>최악이면 ${money(risk.total)}, 계좌의 ${share(risk.ratio)}까지 줄 수 있어요. 한도는 ${share(risk.limit, 0)}예요. <a href="#riskSec">어느 종목을 줄일지 보기</a></p></div>` : "");
    $("#glance").innerHTML = !demo && views.length > 1 ? views.map(glance).join("") : "";
    paintBar();
  }
  // ── 오늘의 기회: 한 달 추천 종목이 오르면 어디까지 갈 수 있나 ──
  // 겁먹은 날과 급락한 날은 시장 얘기가 먼저다. 추천 칸이 '참으세요'라고 하는 때에도 부추기지 않는다
  const goalPrice = v => "$" + commas(v, v < 100 ? 2 : 0);
  function lead() {
    const m = E.mood(DATA.market), x = (big ? E.pickBig : E.pick)(candidates()), t = x && DATA.map.get(x.ticker);
    const gs = x && (x.goals || (t && t.b && E.goals(t.b, t.type)));   // 예전 요약에는 목표가 없다
    if (!gs || (m && ["fear", "fall"].includes(m.key)) || (t && t.b && tightFor(t))) return null;
    const g = gs[2], report = x.next && x.next <= E.shiftSession(DATA.date, E.RULES.quietDays) ? ` 단, ${day(x.next)} 실적 발표를 보고 사도 늦지 않아요.` : "";
    const far = (x.far || (t && t.b && E.goals(t.b, t.type, 60)) || [])[2];
    return [`${x.name}, 잘 풀리면 ${goalPrice(g.price)}`, `100만원이 ${man(g.gain)}이 돼요`, `한 달 안에 닿을 확률 ${whole(g.p)}%예요.${far ? ` 석 달을 주면 ${goalPrice(far.price)}까지도 열려 있어요.` : ""}${report}`];
  }
  // 최상의 시나리오. 어디서나 같은 뜻이다: 100만원을 넣었을 때 상위 20%에 드는 결과
  const man = gain => `${commas(100 * (1 + gain), 0)}만원`;
  const bestBox = (gain, when) => `<div class="best"><p class="sub">잘 풀리면</p><p><b>100만원 → <span class="up">${man(gain)}</span></b></p><p class="sub">${when} ${whole(E.BEST)}%</p></div>`;
  // 갖고 있는 주식: 한 달 안에 잘 풀렸을 때 내 수익. 팔 일이 있으면 말하지 않는다
  function heldBest(v) {
    const g = !v.todo && !(v.m && v.m.signal) && v.t && v.t.b && E.goals(v.t.b, v.t.type);
    if (!g) return "";
    const pl = v.pl + v.left * (g[2].price - v.px);
    return `<p>잘 풀리면 한 달 안에 <b>${goalPrice(g[2].price)}</b>, ${pl < 0 ? "손실이" : "내 수익"} <b class="${tone(pl)}">${money(pl, true)}</b>${pl < 0 ? "까지 줄어요" : ""}. <span class="sub">확률 ${whole(g[2].p)}%</span></p>`;
  }
  function tightFor(t) {
    const z = plan(t, nowPrice(t)), r = riskNow();
    return z.mine && z.account > 0 && !demo && !views.some(v => v.h.ticker === t.ticker) && (r.total + z.danger) / z.account > r.limit;
  }
  // 목표 세 단계와 차트에서 좋은 점
  function goalRows(t) {
    const g = E.goals(t.b, t.type), far = E.goals(t.b, t.type, 60);
    if (!g) return "";
    const r = (name, x) => `<div><span>${name}</span><span><b>${goalPrice(x.price)}</b> <small class="up">${pct(x.gain, 0)}</small></span><b>${whole(x.p)}%</b></div>`;
    return `<div class="goals"><p class="sub">한 달 안에 닿을 확률</p>${r("잘 풀리면", g[2])}${r("보통이면", g[1])}${r("가까운 목표", g[0])}<p class="sub">석 달 안에 닿을 확률</p>${r("잘 풀리면", far[2])}${r("보통이면", far[1])}</div>`;
  }
  function chartGood(t) {
    const xs = E.chartView(t.b), good = xs.filter(x => x.on), yet = xs.filter(x => !x.on);
    return good.length ? `<p class="chips" role="list" aria-label="차트에서 좋은 점">${good.map(x => `<span role="listitem">✓ ${x.name}</span>`).join("")}</p>${yet.length ? `<p class="sub">아직인 것: ${yet.map(x => x.name).join(", ")}</p>` : ""}` : "";
  }
  const goalNote = () => more("goal", "목표는 어떻게 정했나요?", `<p>이 종목이 최근 석 달 동안 얼마나 크게 움직였는지로 계산해요. 많이 움직이는 종목일수록 목표도 멀어요.</p>
    <p><b>실제로도 맞았어요.</b> 계산에 쓰지 않은 미국 대형주 492개로 확인해 보니 한 달 안에 '가까운 목표'는 71%, '보통이면'은 43%, '잘 풀리면'은 19%가 닿았어요. 석 달 목표도 70%, 42%, 17%로 비슷했어요.</p>
    <p class="sub">목표마다 따로 잰 확률이라 더해서 100%가 되는 숫자가 아니에요. 한 번 닿았다가 다시 내려오는 경우도 들어 있어요. 차트에서 좋은 점은 지금 모습을 알려주는 설명이에요. 이것만 보고 고르면 더 버는지도 확인해 봤는데, 그렇지는 않았어요.</p>`);
  // ── 오늘의 시장 한마디: [제목, 그래서, 근거] ──
  function moodText() {
    const m = E.mood(DATA.market), M = E.MOOD, n = p => `100번 중 ${whole(p)}번`;
    if (!m) return null;
    return {
      fear: ["다들 겁먹은 날이에요", "무서워서 팔기엔 아까운 때예요", `공포지수가 ${commas(m.vix, 0)}까지 올랐어요. 이런 날 S&amp;P500을 샀다면 1년 뒤 ${n(M.fear.year)} 올라 있었어요. 평소에는 ${whole(M.any.year)}번이에요.`],
      fall: [`시장이 하루에 ${share(-m.day)} 빠졌어요`, "놀라서 팔 이유는 아니에요", `이렇게 빠진 날에 사도 한 달 뒤 ${n(M.fall.month)} 올랐어요. 평소(${whole(M.any.month)}번)와 비슷해요. 내 손절선만 지키세요.`],
      rise: [`시장이 하루에 ${share(m.day)} 올랐어요`, "급하게 따라 살 이유는 없어요", `이렇게 오른 날에 사면 한 달 뒤 ${n(M.rise.month)} 올랐어요. 평소(${whole(M.any.month)}번)와 비슷해요.`],
      edge: ["시장이 갈림길에 있어요", "살 거면 아래에 나온 만큼만 사세요", `시장이 ${share(-m.toRisk)} 빠지면 '위험', ${share(m.toCalm)} 오르면 '좋음'으로 넘어가요.`],
      below: ["아직은 조심할 때예요", "새로 산다면 평소보다 적게 사세요", `시장이 ${share(m.toRisk)} 오르면 '위험'에서 벗어나요.`],
      top: ["시장이 최고가 근처예요", "비싸 보여도 겁낼 이유는 아니에요", `최고가 근처에서 산 S&amp;P500은 1년 뒤 ${n(M.top.year)} 올라 있었어요. 아무 날이나 사면 ${whole(M.any.year)}번이에요.`],
      above: ["시장 흐름은 좋은 편이에요", "서둘러 팔 이유는 없어요", `시장이 ${share(-m.toCalm)} 빠지기 전까지는 '좋음'이에요.`],
    }[m.key];
  }
  // 시장 위치 막대와 근거. 막대는 200일 평균 대비 −10%에서 +15%까지
  const ZONE = { risk: "위험", edge: "갈림길", calm: "좋음" };
  function gauge() {
    const m = E.mood(DATA.market), M = E.MOOD;
    if (!m) return "";
    // 세 칸은 같은 크기. 표시는 칸 안에서 옆 칸에 얼마나 가까운지만 나타낸다 (−10%와 +15%가 양 끝)
    const [from, to, k] = { risk: [-0.10, -M.edge, 0], edge: [-M.edge, M.edge, 1], calm: [M.edge, 0.15, 2] }[m.zone], x = (k + Math.min(1, Math.max(0, (m.gap - from) / (to - from)))) / 3 * 100;
    const n = p => whole(p) + "번", when = { risk: "위험할 때", edge: "갈림길에서", calm: "좋을 때" };
    return `<div class="where" style="--x:${x.toFixed(1)}%">
      <p class="now ${x < 12 ? "l" : x > 88 ? "r" : ""}"><b>지금 여기</b></p>
      <div class="track" aria-hidden="true">${E.ZONES.map(z => `<i class="${z.key}${z.key === m.zone ? " on" : ""}"></i>`).join("")}</div>
      <div class="zones">${E.ZONES.map(z => `<span class="${z.key === m.zone ? "on" : ""}">${ZONE[z.key]}</span>`).join("")}</div></div>
      ${more("mood", "왜 그렇게 봐요?", `<p><b>시장이 평소보다 내려앉아 있는지 봤어요.</b> 미국 대표 기술주 100개를 묶은 나스닥100으로 재요.</p>
      <div class="rows"><div><span>지금 가격</span><span><b>${usd(m.now)}</b></span></div><div><span>지난 200일 평균 가격</span><span><b>${usd(m.line)}</b></span></div><div><span>평균보다</span><span><b>${share(Math.abs(m.gap))} ${m.gap < 0 ? "낮아요" : "높아요"}</b></span></div></div>
      <p>평균보다 ${whole(M.edge)}% 넘게 낮으면 '위험', ${whole(M.edge)}% 넘게 높으면 '좋음', 그 사이가 '갈림길'이에요.</p>
      <p><b>'위험'은 내린다는 뜻이 아니라, 크게 출렁인다는 뜻이에요.</b> 크게 오르는 일도, 크게 빠지는 일도 많아요. 그래서 팔라는 게 아니라 적게 사라고 해요.</p>
      <p>나스닥100을 100번 샀다면, 한 달 안에 10% 넘게 움직인 적은 이만큼이에요.</p>
      <div class="rows"><div><span></span><span>오른 적 · 빠진 적</span></div>${E.ZONES.map(z => `<div><span>${when[z.key]}</span><span><b class="up">${n(z.rise)}</b> · <b class="down">${n(z.drop)}</b></span></div>`).join("")}</div>
      <p>한 달 뒤에 올라 있던 적은 위험할 때 ${n(E.ZONES[0].up)}, 갈림길 ${n(E.ZONES[1].up)}, 좋을 때 ${n(E.ZONES[2].up)}이었어요.</p>
      <p class="sub">1999년부터의 기록이에요. 닷컴과 리먼 폭락을 빼고 2010년부터만 보면, 위험할 때 크게 오른 적(${n(E.ZONES[0].late[0])})이 크게 빠진 적(${n(E.ZONES[0].late[1])})보다 많았어요. 이번에도 꼭 그렇다는 뜻은 아니에요.</p>
      <div class="acts"><button type="button" data-find="QQQ">나스닥100 차트 보기</button></div>`)}`;
  }
  // 오늘 눈여겨볼 것: 내 주식 중 손절선에 가장 가까운 것, 시장 전체 분위기, 가장 크게 움직인 종목
  function notable() {
    const u = DATA.pulse, rows = [], line = (attr, name, sub, value, cls = "") => rows.push(`<${attr ? `button type="button" ${attr}` : "div"} class="fact"><span>${name}<small>${sub}</small></span><b class="${cls}">${value}</b></${attr ? "button" : "div"}>`);
    const close = demo ? null : views.filter(v => v.m && !v.m.signal).map(v => ({ v, left: 1 - v.m.stop / v.px })).sort((a, b) => a.left - b.left)[0];
    if (close) line(`data-go="pos${close.v.i}"`, esc(close.v.name), "내 주식 중 손절선에 가장 가까워요", `${share(Math.max(0, close.left))} 남음`);
    if (u && u.date === DATA.date) {
      line("", `${commas(u.n, 0)}개 중 ${commas(u.up, 0)}개가 올랐어요`, u.up / u.n >= 0.6 ? "대부분 같이 오른 날이에요" : u.up / u.n <= 0.4 ? "대부분 같이 내린 날이에요" : "종목마다 갈린 날이에요", `${whole(u.up / u.n)}%`);
      line(`data-find="${esc(u.best[0])}"`, esc(u.best[1]), "하루에 가장 많이 올랐어요", pct(u.best[2]), "up");
      line(`data-find="${esc(u.worst[0])}"`, esc(u.worst[1]), "하루에 가장 많이 내렸어요", pct(u.worst[2]), "down");
    }
    return rows.length ? `<div class="facts">${rows.join("")}</div>` : "";
  }
  // 폰 상태표시줄 색을 맨 위 띠와 맞춘다
  function paintBar() { document.querySelectorAll("meta[name=theme-color]").forEach(m => { m.content = getComputedStyle($("#hero")).backgroundColor; }); }
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", paintBar);

  const STAGES = ["방어", "본전 확보", "수익 추적"];
  // 맨 위에서 주식을 한 줄씩. 누르면 아래 카드로 내려간다
  function glance(v) {
    const o = heldOdds(v), text = v.s && v.todo ? heldText(v)[1] : o ? o.short : !v.m && !v.s ? (v.t && v.t.b ? "매수일이 필요해요" : "계산하지 못했어요") : "";
    return `<a href="#pos${v.i}"><span>${badge(rateHeld(v))}<b>${esc(v.name)}</b> <small>${text}</small></span>${v.cost ? `<b class="${tone(v.pl)}">${pct(v.pl / v.cost)}</b>` : ""}</a>`;
  }

  // 갖고 있는 주식의 확률. 개별주는 목표와 손절선까지 남은 거리로(손절에 걸렸으면 본전으로 돌아올 확률), 지수는 한 달 뒤 오를 확률로
  function heldOdds(v) {
    const back = backOdds(v);
    if (back != null) return { bar: oddsBar(back, "버티면 한 달 안에 본전", "본전 못 감", "hold"), short: `버텨도 본전 ${whole(back)}${PERCENT}` };
    if (v.s) { const p = E.upOdds(v.t.b, v.t.type); return { bar: oddsBar(p, "한 달 뒤 오를 확률", "내릴 확률"), short: `오를 확률 ${whole(p)}${PERCENT}` }; }
    const b = v.t && v.t.b, p = v.m ? E.positionOdds(v.m, v.px, b.atr[b.n - 1]) : null;
    if (p == null) return null;
    // 새로 관리하는 주식은 기준가가 실제 매수가와 달라서 '이익'이라고 말할 수 없다
    if (v.base !== v.h) return v.m.stage > 1 ? null : { bar: oddsBar(p, "목표에 먼저 닿을 확률", "손절", "hold"), short: `목표 먼저 ${whole(p)}${PERCENT}` };
    return { bar: oddsBar(p, "이익으로 끝날 확률", v.m.stage > 1 ? "손실" : "손절", "hold"), short: `이익 확률 ${whole(p)}${PERCENT}` };
  }

  const cardHead = v => `<header><h3>${esc(v.name)} <small>${esc(v.h.ticker)}</small> ${badge(rateHeld(v))}</h3>
    <div class="ret"><b class="${tone(v.pl)}">${pct(v.pl / v.cost)}</b><small>${money(v.pl, true)}</small></div></header>`;
  const cardButtons = (v, more = "") => demo ? "" : `<div class="acts"><button type="button" data-act="sell" data-i="${v.i}">매도 기록</button>${more}<button type="button" data-act="edit" data-i="${v.i}">수정</button></div>`;
  const row = (cond, act, how) => `<div><dt>${cond}</dt><dd>${act}<small>${how}</small></dd></div>`;

  function stockCard(v) {
    const { h, t, m, left } = v, part = thirdOf(v.size), sold = h.qty - left;
    const stages = STAGES.map((s, k) =>
      `<li class="${k + 1 < m.stage ? "done" : k + 1 === m.stage ? "on" : ""}${k ? "" : " first"}"${k + 1 === m.stage ? ' aria-current="step"' : ""}>${s}</li>`).join("");
    const rows = [
      m.targetHit
        ? row("새 최고 종가", "손절선이 따라 올라가요", `지금 최고 종가 ${usd(m.top)}. 내려가는 일은 없어요`)
        : row(`${usd(m.target)} <small>도달</small>`, part ? `${shares(part)}(1/3) 익절하고 손절선을 본전으로` : "손절선을 본전으로 올려요", part ? "지정가 매도 주문을 걸어두세요" : "1주라서 나눠 팔지 않아요"),
      row(`${usd(m.stop)} <small>아래 마감</small>`, "다음 개장 때 전량 매도", "장중에 잠깐 깨지는 건 무시하고, 아침에 이 화면만 확인하세요"),
      row(`${usd(m.emergency)} <small>닿으면</small>`, "장중이라도 전량 매도", "폭락 대비용 스탑(조건) 주문. 손절선이 오르면 같이 올려주세요"),
      soon(t) ? row(`${day(t.b.earnings)} <small>실적</small>`, `수익이 ${share(t.b.profile.cushion, 0)} 안 되면 절반 매도`, halfOf(left) ? "그날 밤 장이 끝난 뒤 발표돼요. 그날 아침에 여기서 알려드려요" : "1주라서 나눠 팔 수 없어요. 들고 갈지 미리 정해두세요") : "",
    ].join("");
    const facts = [
      v.base !== h ? `${day(h.restart)} 종가 ${usd(m.entry)}부터 새로 관리` : m.days > 0 ? `${m.days}거래일째` : "첫 종가를 기다리는 중",
      sold ? `${shares(sold)} 매도, ${shares(left)} 보유` : `${shares(left)} 보유`,
      m.stop > m.initialStop + 0.005 ? `손절선 ${usd(m.initialStop)}에서 ${usd(m.stop)}로 상승` : "",
    ].filter(Boolean).join(" · ");
    return `<article class="pos" id="pos${v.i}">${cardHead(v)}
      ${m.signal ? "" : `<p class="hook">${m.stop >= m.entry ? "번 돈을 지키는 중이에요" : "그대로 두세요"}</p>${heldBest(v)}<p class="sub">${usd(m.stop)} 아래로 마감하면 그때 파세요.</p>`}
      ${(heldOdds(v) || { bar: "" }).bar}
      ${m.signal ? `<p class="warn">매도 신호가 나왔어요. 맨 위 안내를 확인하세요.</p>` : near(t) ? `<p class="warn">${nearText(t)}</p>` : ""}
      ${more("pos" + h.ticker + h.date, "그래프와 파는 계획 보기", `<ol class="stages" aria-label="진행 단계">${stages}</ol>
      <div data-chart></div>
      <p class="line">${m.signal ? "" : `지금 손절선에서 끝나면 <b class="${tone(v.end)}">${money(v.end, true)} (${pct(v.end / v.cost)})</b><br>`}<span class="sub">${facts}${old(t)}</span></p>
      ${m.signal ? "" : `<dl class="next">${rows}</dl>`}`)}
      ${cardButtons(v)}</article>`;
  }

  const soon = t => t.b.profile.cushion > 0 && t.b.toEarnings[t.b.n - 1] > 0 && t.b.toEarnings[t.b.n - 1] <= 15;   // 실적 발표가 3주 안쪽
  const fearText = t => t.b.profile.fear ? `VIX(지금 ${commas(t.b.vix[t.b.n - 1] || 0, 1)})가 ${t.b.profile.fear}을 넘으면 200일선 아래라도 전부 보유` : "";

  // 지수형 주식에서 지금 할 행동: [카드 문장, 한 줄 요약]
  function heldText({ s, h, left, todo }) {
    if (todo) return todo.act === "sell" ? [`지금 ${shares(todo.qty)}를 팔 차례예요`, `${shares(todo.qty)} 팔기`] : [`줄였던 ${shares(todo.qty)}를 다시 살 차례예요`, `${shares(todo.qty)} 다시 사기`];
    if (!s.full && h.sold.some(x => x.date > s.since)) return [`이미 줄였어요. 남은 ${shares(left)}는 팔지 말고 그대로 두세요`, "이미 줄임, 그대로 두기"];
    return ["팔지 말고 그대로 두세요", "그대로 두기"];
  }

  function indexCard(v) {
    const { h, t, s, left } = v, sold = h.qty - left, c = day(s.nextCheck);
    const rows = [
      row(`${c} <small>종가</small>`, `200일선(지금 ${usd(s.line)}) 위면 ${s.full ? "그대로 두기" : sold ? "줄였던 몫 다시 사기" : "그대로 두고, 더 사도 되는 시기"}`, `아래면 ${s.full ? "절반 팔기" : "더 팔지 않고 그대로 두기"}${fearText(t) ? `. 단, ${fearText(t)}` : ""}`),
      row("그 전까지", "아무것도 안 해도 돼요", "매일 확인하면 매매만 서너 배 늘고, 길게는 결과도 더 나빴어요"),
    ].join("");
    return `<article class="pos" id="pos${v.i}">${cardHead(v)}
      <p class="hook">${heldText(v)[0]}</p>${heldBest(v)}${v.todo ? "" : `<p class="sub">${c}에 다시 확인하면 돼요.</p>`}
      ${heldOdds(v).bar}
      ${more("pos" + h.ticker + h.date, "그래프와 파는 계획 보기", `<p class="line"><span class="sub">${s.full ? "" : "200일선 아래라 평소의 절반만 들고 가는 시기. "}${s.decidedOn ? `${day(s.decidedOn)} 월말 ${s.fear ? "공포지수" : "종가"} 기준` : "판정 전"}</span></p>
      <div data-chart></div>
      <p class="line"><span class="sub">${sold ? `${shares(sold)} 매도, ` : ""}${shares(left)} 보유 · 200일선보다 ${share(Math.abs(s.gap))} ${s.gap < 0 ? "아래" : "위"}${old(t)}</span></p>
      <dl class="next">${rows}</dl>`)}
      ${cardButtons(v, `<button type="button" data-act="buy" data-i="${v.i}">추가 매수</button>`)}</article>`;
  }
  const old = t => t.b.d[t.b.n - 1] < DATA.date ? ` · ${day(t.b.d[t.b.n - 1])}까지의 지난 데이터` : "";

  function missingCard(v) {
    return `<article class="pos" id="pos${v.i}">${v.cost ? cardHead(v) : `<header><h3>${esc(v.name)}</h3></header>`}
      <p class="line">${v.cost ? "매수일을 넣으면 손절선과 단계를 계산해요." : v.t ? "시세를 받지 못했어요. 다음 갱신 때 다시 시도해요." : `관심종목 파일에 없어서 계산하지 못해요. <a href="${LIST_URL}" target="_blank" rel="noopener">watchlist.txt</a>에 ${esc(v.h.ticker)}를 추가하면 몇 분 뒤 나와요.`}</p>
      ${cardButtons(v)}</article>`;
  }

  // ── 계좌 전체 위험 ─────────────────────────────────────
  function renderRisk() {
    const { c, account, total, limit, ratio, over } = riskNow(), xs = views.filter(v => v.risk != null);
    $("#riskSec").hidden = !xs.length;
    if (!xs.length) return;
    const twins = [], notes = !account ? [] : xs.map(v => {
      if (v.s) {
        const w = v.left * v.px / account, cap = E.indexWeight(c.risk, true);
        return w > cap * 1.2 ? `${v.name} 비중이 계좌의 ${share(w, 0)}예요. ${share(cap, 0)}까지가 적당해요.` : "";
      }
      if (!v.m) return "";
      const plan = v.m.r * v.size / account;
      if (v.m.stage > 1 || plan <= c.risk * 1.5) return "";
      const fit = E.sizeFor({ account, risk: c.risk, price: v.m.entry, stop: v.m.initialStop });
      return `${v.name} 수량이 많아요. 한 번 틀리면 계좌의 ${share(plan)}를 잃어요. ${shares(fit.qty)} 정도가 ${riskText(c.risk)}에 맞아요.`;
    }).filter(Boolean);
    // 따로 산 두 종목이 사실상 한 베팅인지
    const held = [...new Map(xs.filter(v => v.m && !v.m.signal).map(v => [v.h.ticker, v])).values()];
    held.forEach((v, k) => held.slice(k + 1).forEach(w => {
      const r = E.together(v.t.b, w.t.b);
      if (r >= 0.5) twins.push(`${v.name}와 ${w.name}는 최근 넉 달 같이 움직인 편이에요(상관 ${r.toFixed(2)}, 1이면 똑같이). 둘로 나눴다고 위험이 절반이 되진 않아요.`);
    }));
    const list = `<div class="rows">${xs.map(v => `<div><span>${esc(v.name)} <small>${v.s ? "하락장 −30% 가정" : v.m.signal ? "" : "비상 주문까지"}</small></span><span>${v.m && v.m.signal ? "매도 예정" : money(-v.risk) + (account ? ` <small>${share(v.risk / account)}</small>` : "")}</span></div>`).join("")}</div>`;
    if (!account) {
      $("#risk").innerHTML = `<p class="big">${money(-total)}</p><p class="sub">모든 주식이 한꺼번에 최악으로 가면 줄어드는 금액이에요.</p>${list}
        <div class="acts"><button type="button" class="primary" data-open="settings">계좌 금액 넣고 비율로 보기</button></div>`;
      return;
    }
    const scale = Math.max(limit * 1.5, ratio * 1.05);
    $("#risk").innerHTML = `<p class="big">${money(-total)} <small>계좌의 ${share(ratio)}</small></p>
      <p>${over ? `<span class="warn">한도 ${share(limit, 0)}를 넘었어요. 새로 사지 말고 수량부터 줄이세요.</span>` : "아직 괜찮아요. 한도 안이에요."}</p>
      <div class="meter${over ? " over" : ""}" role="img" aria-label="계좌 위험 ${share(ratio)}, 한도 ${share(limit, 0)}"><i style="width:${(ratio / scale * 100).toFixed(1)}%"></i><u style="left:${(limit / scale * 100).toFixed(1)}%"><span>한도 ${share(limit, 0)}</span></u></div>
      ${notes.map(n => `<p class="warn">${esc(n)}</p>`).join("")}
      ${more("risk", "종목별로 보기", `<p>모든 주식이 한꺼번에 최악으로 가면 줄어드는 금액이에요.</p>${list}${twins.map(n => `<p class="warn">${esc(n)}</p>`).join("")}
      <p class="sub">${c === SAMPLE ? "예시 계좌" : "계좌"} ${accountName(c)}, 한 번에 ${riskText(c.risk)}까지 잃는 설정이에요.</p>`)}`;
  }

  // ── 사기 전에 확인 ─────────────────────────────────────
  // 화면에는 한마디와 숫자 하나만 두고 나머지는 눌렀을 때 보여준다. 다시 그려도 펼친 상태를 기억한다
  const opened = new Set();
  const more = (key, label, html) => `<details class="more" data-k="${key}"${opened.has(key) ? " open" : ""}><summary>${label}</summary>${html}</details>`;
  document.addEventListener("toggle", e => { const k = e.target.dataset && e.target.dataset.k; if (k) opened[e.target.open ? "add" : "delete"](k); }, true);
  const badge = ([word, cls]) => `<span class="badge ${cls}">${word}</span>`;
  const DIP = "200일선 아래에서는 크게 빠지는 일이 잦아요";
  const SELL = ["매도", "b-sell"], KEEP = ["보유", "b-hold"], HOLD = ["보류", "b-wait"], HALF = ["절반만 매수", "b-half"], BUY = ["매수", "b-buy"];
  // 새로 사거나 더 살 때의 평가: [평가, 이유, 언제 바뀌나]
  function rateBuy(t) {
    const b = t.b, q = DATA.map.get("QQQ");
    if (t.type === "index") {
      const s = E.indexState(b), next = `${day(s.nextCheck)} 종가로 다시 평가해요`;
      if (s.full) return [BUY, !s.decidedOn ? "아직 월말 판정 전이에요" : s.fear ? "시장의 공포가 심해요. 이럴 때 산 결과가 가장 좋았어요" : "월말 종가가 200일선 위라 흐름이 좋아요", next, s.fear ? "다들 겁먹었을 때가 오히려 기회였어요" : "흐름이 좋아요"];
      return [HALF, DIP, `${day(s.nextCheck)} 종가가 200일선(지금 ${usd(s.line)}) 위면 매수로 바뀌어요`, "크게 출렁이기 쉬운 때예요"];
    }
    const e = E.entryState(b);
    if (e.quiet) return [HOLD, `${day(b.earnings || b.d[b.n - 1])} 실적 발표가 코앞이에요`, "발표가 나온 뒤 다시 평가해요", "곧 실적 발표라 위험해요"];
    if (!e.ok) return e.ma ? [HOLD, "50일선 아래라 흐름이 약해요", `종가가 50일선(지금 ${usd(e.ma)}) 위로 올라오면 다시 평가해요`, "요즘 힘이 빠졌어요"] : [HOLD, "상장한 지 얼마 안 돼 기록이 부족해요", "50거래일이 지나면 다시 평가해요", "갓 상장해서 아직 몰라요"];
    if (e.short) return [HALF, `상장 ${b.n}거래일째라 아직 기록이 부족해요`, `상장 ${E.RULES.trendMA}거래일이 되면 다시 평가해요`, "상장한 지 얼마 안 됐어요"];
    if (e.below) return [HALF, "200일선 아래라 큰 흐름은 아직 약해요", `종가가 200일선(지금 ${usd(e.trend)}) 위로 올라오면 다시 평가해요`, "아직 힘이 약해요"];
    if (e.market) return [HALF, `${t.name} 흐름은 좋은데 시장(나스닥100)이 약해요`, `나스닥100이 200일선${q && q.b ? `(지금 ${usd(q.b.maTrend[q.b.n - 1])})` : ""} 위로 마감하면 매수로 바뀌어요`, "종목은 괜찮은데 시장이 약해요"];
    return [BUY, b.profile.gate ? "50일선과 200일선 위라 흐름이 좋아요" : "200일선 위라 큰 흐름이 좋아요", "", "흐름이 좋아요"];
  }
  // 이미 가진 주식의 평가
  const rateHeld = v => v.todo ? v.todo.rate || ["확인 필요", "b-wait"] : v.m || v.s ? KEEP : ["확인 필요", "b-wait"];
  const toSell = t => demo ? null : views.find(v => v.h.ticker === t.ticker && v.todo && v.todo.act === "sell");
  // 평가 옆에 놓는 확률: 팔 일이 있으면 그 주식의 확률, 아니면 새로 샀을 때 오를 확률
  const rateBar = (t, label) => { const v = toSell(t); return v ? (heldOdds(v) || { bar: "" }).bar : oddsBar(E.upOdds(t.b, t.type), label, "내릴 확률"); };
  // 종목 하나의 최종 평가. 팔아야 할 주식이 있거나 계좌 위험이 한도를 넘었으면 사라고 하지 않는다
  function rate(t) {
    const v = toSell(t);
    if (v) return [v.todo.rate, v.todo.short, "맨 위 안내를 먼저 확인하세요"];
    const r = rateBuy(t);
    return !demo && riskNow().over && r[0] !== HOLD ? [HOLD, "계좌 전체 위험이 한도를 넘었어요", "수량을 줄인 다음 다시 평가해요", "지금은 수량부터 줄이세요"] : r;
  }
  const change = b => b.n > 1 ? b.c[b.n - 1] / b.c[b.n - 2] - 1 : 0;
  function watchRow(t) {
    if (!t.b) return `<div class="tick"><b>${esc(t.name)} <small>${esc(t.ticker)}</small></b><span class="state sub">시세를 받지 못했어요</span></div>`;
    const [word, why, , easy] = rate(t), ch = change(t.b);
    return `<button type="button" class="tick" data-detail="${esc(t.ticker)}"><b>${esc(t.name)} <small>${esc(t.ticker)}</small></b>
      ${badge(word)}${rateBar(t, "오를 확률")}
      ${!toSell(t) && E.goals(t.b, t.type) ? `<span class="why">잘 풀리면 한 달 안에 <b class="up">${goalPrice(E.goals(t.b, t.type)[2].price)} (${pct(E.goals(t.b, t.type)[2].gain, 0)})</b></span>` : ""}
      <span class="why">${esc(easy || why)}${old(t)}</span>
      <span class="r">${usd(t.b.c[t.b.n - 1])} <span class="${tone(ch)}">${pct(ch)}</span></span></button>`;
  }

  // ── 종목 찾기 ─────────────────────────────────────────
  const plain = s => s.toLowerCase().replace(/[^a-z0-9가-힣&]/g, "");   // 띄어쓰기, 점, 치는 중인 낱자(ㅇ, ㅏ)는 무시한다
  function search(text) {
    const q = plain(text);
    if (!q) return [];
    const score = t => {
      const k = plain(t.ticker), n = plain(t.name), a = plain(t.alias), words = t.alias.split(" ").map(plain);
      return k === q || n === q ? 0 : n.startsWith(q) ? 1 : k.startsWith(q) ? 2 : words.some(w => w.startsWith(q)) || a.startsWith(q) ? 3 : q.length > 1 && (n.includes(q) || a.includes(q)) ? 4 : 9;
    };
    return DATA.search.map(t => [score(t), t]).filter(x => x[0] < 9).sort((a, b) => a[0] - b[0] || a[1].name.length - b[1].name.length).map(x => x[1]);
  }
  function renderFound() {
    const text = $("#q").value, q = plain(text);
    let xs = search(text);
    if (!xs.length && /[가-힣]$/.test(q) && q.length > 1) xs = search(q.slice(0, -1));   // '엔비디'를 치는 중에는 잠깐 '엔빋'이 된다
    $("#found").innerHTML = !q ? "" : xs.length
      ? xs.slice(0, 6).map(t => `<button type="button" class="tick" data-find="${esc(t.ticker)}"><b>${esc(t.name)} <small>${esc(t.ticker)}</small></b><span class="r">보기</span></button>`).join("")
      : `<p>못 찾았어요. 미국 대형주와 인기 종목 ${DATA.search.length}개 안에서 찾아요. <span class="sub">한국 주식은 없고, 2배·3배 ETF는 '하루' 추천에 있어요.</span></p>`;
  }
  $("#q").oninput = renderFound;
  $("#q").onfocus = () => setTimeout(() => $("#find").scrollIntoView(), 300);   // 키보드가 올라온 뒤에도 결과가 보이게 맨 위로
  $("#find").onsubmit = e => { e.preventDefault(); const b = $("#found [data-find]"); if (b) { $("#q").blur(); find(b.dataset.find); } };
  let finding = "";
  async function find(ticker) {
    finding = ticker;
    const label = $(`#found [data-find="${ticker}"] .r`);
    if (label) label.textContent = "여는 중…";
    await need([ticker]);
    if (label) label.textContent = "보기";
    if (finding !== ticker || sheet.open) return;   // 기다리는 사이 다른 종목을 눌렀다
    const t = DATA.map.get(ticker);
    if (t && t.b) return detail(ticker);
    DATA.map.delete(ticker);   // 다시 누르면 새로 받는다
    toast("시세를 받지 못했어요. 잠시 뒤 다시 눌러주세요");
  }

  // ── 지난 거래 ──────────────────────────────────────────
  const result = x => { const cost = x.qty * x.entry, pl = sum(x.sold, s => s.qty * s.price) - cost; return { pl, r: pl / cost }; };
  function renderClosed() {
    const xs = S.closed.map((x, i) => ({ x, i, ...result(x) })).reverse();
    $("#closedSec").hidden = !xs.length;
    if (!xs.length) return;
    const win = xs.filter(v => v.pl > 0), lose = xs.filter(v => v.pl <= 0), avg = v => sum(v, z => z.r) / v.length;
    $("#closed").innerHTML = `<p>${xs.length}번 거래해서 <b class="${tone(sum(xs, v => v.pl))}">${money(sum(xs, v => v.pl), true)}</b>.
      ${win.length && lose.length ? `벌 때 평균 ${pct(avg(win))}, 잃을 때 평균 ${pct(avg(lose))}.` : ""}</p>
      ${xs.slice(0, 20).map(v => `<button type="button" class="tick" data-act="closed" data-i="${v.i}"><b>${esc(v.x.ticker)}</b><span class="r ${tone(v.pl)}">${pct(v.r)}</span>
        <small>${v.x.date ? day(v.x.date) + " ~ " : ""}${day(v.x.sold[v.x.sold.length - 1].date)}</small><small class="r">${money(v.pl, true)}</small></button>`).join("")}`;
  }

  // ── 그래프 ────────────────────────────────────────────
  // 선 그래프 공통 틀. 오른쪽 이름표가 겹치지 않게 벌리고, 손가락·마우스·화살표 키로 값을 읽게 한다
  const ro = new ResizeObserver(es => es.forEach(e => e.target.draw && e.target.draw()));
  let shown = null;
  function chart(el, s) {
    const H = s.height || 230, T = 12, B = 24, G = s.gutter || 100;
    let W = 0, at = -1, x, y;
    el.className = "plot"; el.tabIndex = 0;
    el.setAttribute("role", "img"); el.setAttribute("aria-label", s.aria);
    el.innerHTML = `<svg height="${H}" aria-hidden="true"></svg><div class="tip" hidden></div>`;
    const [svg, tip] = el.children;
    el.draw = () => {
      if (!(W = el.clientWidth)) return;
      const R = W - G;
      x = i => 1 + i / Math.max(1, s.slots - 1) * (R - 2);
      y = v => T + (s.hi - v) / (s.hi - s.lo) * (H - T - B);
      const labels = s.labels.map(l => ({ ...l, y0: y(l.v), y: y(l.v) })).sort((a, b) => a.y - b.y);
      labels.forEach((l, k) => { if (k) l.y = Math.max(l.y, labels[k - 1].y + 18); });
      for (let k = labels.length - 1, max = H - B; k >= 0; k--) { labels[k].y = Math.min(labels[k].y, max); max = labels[k].y - 18; }
      let edge = -99;
      const ticks = s.ticks.map(t => ({ ...t, px: x(t.i) })).sort((a, b) => !!b.keep - !!a.keep).reduce((ok, t) => {
        const w = t.text.length * 7.5, left = Math.min(Math.max(0, t.px - w / 2), R - w);
        return ok.some(o => left < o.left + o.w + 10 && o.left < left + w + 10) ? ok : [...ok, { ...t, left, w }];
      }, []);
      svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
      svg.innerHTML = `<line class="hair" x1="0" x2="${R}" y1="${H - B + 4}" y2="${H - B + 4}"/>` + s.marks(x, y, R)
        + labels.map(l => `<line class="${l.cls}" stroke-width="1.5" x1="${R + 1}" y1="${l.y0}" x2="${R + 9}" y2="${l.y}"/><text x="${R + 13}" y="${l.y + 4.5}">${l.name} <tspan class="v">${l.text}</tspan></text>`).join("")
        + ticks.map(t => `<text x="${t.left}" y="${H - 4}">${t.text}</text>`).join("") + "<g></g>";
      show(at);
    };
    function show(i) {
      at = i; tip.hidden = i < 0;
      const g = svg.lastElementChild;
      if (!g) return;
      if (i < 0) { g.innerHTML = ""; return; }
      if (shown && shown !== el) shown.hide();
      shown = el;
      g.innerHTML = `<line class="cross" x1="${x(i)}" x2="${x(i)}" y1="${T}" y2="${H - B + 4}"/>` + s.dots(i).map(d => `<circle class="${d.cls}" cx="${x(i)}" cy="${y(d.v)}" r="5"/>`).join("");
      tip.innerHTML = s.tip(i);
      tip.style.left = (x(i) > (W - G) / 2 ? 0 : W - G - tip.offsetWidth) + "px";   // 보고 있는 지점을 가리지 않게 반대편에
    }
    el.hide = () => show(-1);
    const pick = e => show(Math.max(0, Math.min(s.n - 1, Math.round((e.clientX - el.getBoundingClientRect().left - 1) / (W - G - 2) * (s.slots - 1)))));
    el.onpointerdown = pick;
    el.onpointermove = e => { if (e.pointerType === "mouse" || e.buttons) pick(e); };
    el.onpointerleave = e => { if (e.pointerType === "mouse") show(-1); };
    el.onblur = el.hide;
    el.onkeydown = e => {
      const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
      if (d) { e.preventDefault(); show(Math.max(0, Math.min(s.n - 1, (at < 0 ? s.n : at) + d))); }
    };
    el.draw(); ro.observe(el);
  }
  document.addEventListener("pointerdown", e => { if (shown && !shown.contains(e.target)) shown.hide(); });

  const line = (pts, x, y) => pts.map(([i, v], k) => `${k ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join("");
  function range(vals, pad = 0.05) {
    const v = vals.filter(z => z != null), lo = Math.min(...v), hi = Math.max(...v), p = (hi - lo || hi * 0.1) * pad;
    return { lo: lo - p, hi: hi + p };
  }

  // 주식: 가격선 아래로 손절선이 계단처럼 따라온다. 매수가 아래는 주황(원금 위험), 위는 초록(확보한 이익)
  function positionChart(el, { t, m, base, h }) {
    const b = t.b, px = b.c[b.n - 1], a = Math.max(0, Math.min(m.from - 15, b.n - 45)), n = b.n - a, from = m.from - a;   // 화면 칸 번호 = 봉 번호 − a
    const closes = b.c.slice(a), stops = m.path.map((p, k) => [from + k, p.stop]);
    if (!m.signal) stops.push([n, m.stop]);          // 마지막 칸 = 다음 장에 적용될 손절선
    const entry = m.entry, word = base === h ? "매수" : "기준", stopOf = i => { const p = stops.find(s => s[0] === i); return p ? p[1] : null; };
    const safe = m.stop >= entry, end = stops.length ? stops[stops.length - 1][0] : n;
    // 손절선 값이 바뀌는 칸에서 수직으로 꺾는 계단
    const stairs = pts => pts.flatMap(([i, v], k) => k ? [[i, pts[k - 1][1]], [i, v]] : [[i, v]]);
    const cut = stops.findIndex(s => s[1] >= entry), risky = cut < 0 ? stops : stops.slice(0, cut), secured = cut < 0 ? [] : stops.slice(cut);
    if (cut > 0) risky.push([stops[cut][0], stops[cut - 1][1]]);
    const zone = (pts, cls, x, y) => {
      if (pts.length < 2) return "";
      const s = stairs(pts);
      return `<path class="w-${cls}" d="${line([...s, [s[s.length - 1][0], entry], [s[0][0], entry]], x, y)}Z"/><path class="l-${cls}" d="${line(s, x, y)}"/>`;
    };
    const hit = m.targetHit ? b.d.indexOf(m.targetDate) - a : -1;
    chart(el, {
      n, slots: n + 1, ...range([...closes, entry, m.targetHit ? null : m.target, ...stops.map(s => s[1])]),
      aria: `${t.name} 가격과 손절선. ${word}가 ${usd(entry)}, 지금 종가 ${usd(px)}, 손절선 ${usd(m.stop)}`,
      labels: [
        { v: px, name: "종가", text: price(px), cls: "l-price" },
        { v: m.stop, name: "손절", text: price(m.stop), cls: safe ? "l-safe" : "l-risk" },
        { v: entry, name: word, text: price(entry), cls: "l-mute" },
        ...(m.targetHit ? [] : [{ v: m.target, name: "목표", text: price(m.target), cls: "l-mute" }]),
      ],
      ticks: [{ i: 0, text: day(b.d[a]) }, { i: Math.min(from, n - 1), text: `${word} ${day(base === h ? h.date : h.restart)}`, keep: true }, { i: n - 1, text: day(b.d[b.n - 1]) }],
      marks: (x, y, R) => {
        const k = Math.min(from, n - 1), pts = closes.map((c, i) => [i, c]);
        return zone(risky, "risk", x, y) + zone(secured, "safe", x, y)
          + `<line class="ref" x1="${x(k)}" x2="${R}" y1="${y(entry)}" y2="${y(entry)}"/>`
          + (m.targetHit ? "" : `<line class="ref" x1="${x(k)}" x2="${R}" y1="${y(m.target)}" y2="${y(m.target)}"/>`)
          + `<path class="l-before" d="${line(pts.slice(0, k + 1), x, y)}"/><path class="l-price" d="${line(pts.slice(k), x, y)}"/>`
          + `<circle class="f-mute" cx="${x(k)}" cy="${y(entry)}" r="5"/>`
          + (hit >= 0 ? `<circle class="f-safe" cx="${x(hit)}" cy="${y(m.target)}" r="5"/>` : "")
          + (m.signal ? `<circle class="f-risk" cx="${x(end)}" cy="${y(closes[end])}" r="6"/>` : `<circle class="f-price" cx="${x(n - 1)}" cy="${y(px)}" r="5"/>`);
      },
      dots: i => [{ v: closes[i], cls: "f-price" }, ...(stopOf(i) == null ? [] : [{ v: stopOf(i), cls: stopOf(i) >= entry ? "f-safe" : "f-risk" }])],
      tip: i => `<b>${day(b.d[a + i])}</b><br>종가 ${usd(closes[i])}${stopOf(i) == null ? "" : `<br>손절선 ${usd(stopOf(i))}`}${i === hit ? `<br>1차 목표 ${usd(m.target)} 도달` : ""}`,
    });
  }

  // 최근 1년 가격과 판단에 쓰는 이동평균선. 지수형은 월말마다 위/아래를 점으로 표시
  function trendChart(el, t, h) {
    const b = t.b, a = Math.max(0, b.n - 252), n = b.n - a, isIndex = t.type === "index", closes = b.c.slice(a);
    const lines = (isIndex ? [["200일", b.maTrend, "l-ma"]] : [["50일", b.maEntry, "l-ma"], ["200일", b.maTrend, "l-mute"]])
      .map(([name, v, cls]) => ({ name, cls, v: v.slice(a) })).filter(l => l.v[n - 1] != null);
    const ends = isIndex ? closes.map((c, i) => i).filter(i => i < n - 1 && b.d[a + i].slice(0, 7) !== b.d[a + i + 1].slice(0, 7) && b.maTrend[a + i] != null) : [];
    const buy = h && h.date ? b.d.findIndex(d => d >= h.date) - a : -1;
    chart(el, {
      n, slots: n, ...range([...closes, ...lines.flatMap(l => l.v), buy >= 0 ? h.entry : null]),
      aria: `${t.name} 최근 1년 가격. 종가 ${usd(closes[n - 1])}, ${lines.map(l => `${l.name}선 ${usd(l.v[n - 1])}`).join(", ")}`,
      labels: [{ v: closes[n - 1], name: "종가", text: price(closes[n - 1]), cls: "l-price" }, ...lines.map(l => ({ v: l.v[n - 1], name: l.name, text: price(l.v[n - 1]), cls: l.cls })),
        ...(buy >= 0 ? [{ v: h.entry, name: "매수", text: price(h.entry), cls: "l-mute" }] : [])],
      ticks: [{ i: 0, text: month(b.d[a]) }, ...(buy >= 0 ? [{ i: buy, text: `매수 ${day(b.d[a + buy])}`, keep: true }] : []), { i: n - 1, text: month(b.d[b.n - 1]) }],
      marks: (x, y, R) => lines.map(l => `<path class="${l.cls}" d="${line(l.v.map((v, i) => [i, v]).filter(p => p[1] != null), x, y)}"/>`).join("")
        + `<path class="l-price" d="${line(closes.map((c, i) => [i, c]), x, y)}"/>`
        + (buy >= 0 ? `<line class="ref" x1="${x(buy)}" x2="${R}" y1="${y(h.entry)}" y2="${y(h.entry)}"/>` : "")
        + ends.map(i => `<circle class="${closes[i] > b.maTrend[a + i] ? "f-safe" : "f-risk"}" cx="${x(i)}" cy="${y(closes[i])}" r="5"/>`).join(""),
      dots: i => [{ v: closes[i], cls: "f-price" }],
      tip: i => `<b>${day(b.d[a + i])}</b><br>종가 ${usd(closes[i])}${lines.map(l => l.v[i] == null ? "" : `<br>${l.name}선 ${usd(l.v[i])}`).join("")}`,
    });
  }

  // 최근 다섯 달 가격과 일목 구름, 그리고 오르면 닿을 목표 셋
  function hopeChart(el, t) {
    const b = t.b, g = E.goals(b, t.type), a = Math.max(0, b.n - 105), n = b.n - a, end = n - 1 + 20, closes = b.c.slice(a), last = closes[n - 1];
    const band = E.cloud(b).slice(a, a + end + 1).map((v, i) => v && [i, ...v]).filter(Boolean);
    chart(el, {
      n, slots: end + 1, height: 220, gutter: 104, ...range([...closes, ...g.map(x => x.price)]),
      aria: `${t.name} 최근 다섯 달 가격과 한 달 목표 ${g.map(x => `${goalPrice(x.price)} 확률 ${whole(x.p)}%`).join(", ")}`,
      labels: [...g.map((x, i) => ({ v: x.price, name: ["가까운", "보통", "최상"][i], text: goalPrice(x.price), cls: "l-hope" })), { v: last, name: "지금", text: goalPrice(last), cls: "l-price" }],
      ticks: [{ i: 0, text: month(b.d[a]) }, { i: end, text: "한 달 뒤", keep: true }],
      marks: (x, y) => { const lim = v => Math.min(196, Math.max(2, y(v)));
        return (band.length ? `<path class="cloud" d="${band.map(([i, , v], k) => `${k ? "L" : "M"}${x(i).toFixed(1)} ${lim(v).toFixed(1)}`).join("")}${band.slice().reverse().map(([i, v]) => `L${x(i).toFixed(1)} ${lim(v).toFixed(1)}`).join("")}Z"/>` : "")
          + `<path class="hope" d="M${x(n - 1)} ${y(last)}L${x(end)} ${y(g[2].price)}L${x(end)} ${y(g[0].price)}Z"/>`
          + g.map(v => `<line class="l-hope" stroke-width="2" x1="${x(n - 1)}" y1="${y(last)}" x2="${x(end)}" y2="${y(v.price)}"/>`).join("") + `<path class="l-price" d="${line(closes.map((c, i) => [i, c]), x, y)}"/>`; },
      dots: i => [{ v: closes[i], cls: "f-price" }],
      tip: i => `<b>${day(b.d[a + i])}</b><br>종가 ${usd(closes[i])}`,
    });
    if (band.length) el.insertAdjacentHTML("afterend", `<p class="sub">회색 띠는 일목 구름. 가격이 위에 있으면 좋은 흐름이에요.</p>`);
  }

  function curveChart(el, a, hold) {
    const n = a.eq.length, A = a.eq.map(v => v / a.eq[0] - 1), H = hold.eq.map(v => v / hold.eq[0] - 1), step = v => v.map((z, i) => [i, z]);
    chart(el, {
      n, slots: n, height: 200, gutter: 88, ...range([...A, ...H]),
      aria: `계좌 비교. 규칙대로 ${pct(a.total)}, 그냥 보유 ${pct(hold.total)}`,
      labels: [{ v: A[n - 1], name: "규칙", text: pct(A[n - 1], 0), cls: "l-safe" }, { v: H[n - 1], name: "보유", text: pct(H[n - 1], 0), cls: "l-mute" }],
      ticks: [{ i: 0, text: month(a.d[0]) }, { i: n - 1, text: month(a.d[n - 1]) }],
      marks: (x, y, R) => `<line class="hair" x1="0" x2="${R}" y1="${y(0)}" y2="${y(0)}"/><path class="l-mute" d="${line(step(H), x, y)}"/><path class="l-safe" d="${line(step(A), x, y)}"/>`,
      dots: i => [{ v: H[i], cls: "f-mute" }, { v: A[i], cls: "f-safe" }],
      tip: i => `<b>${a.d[i].replaceAll("-", ".")}</b><br>규칙대로 ${pct(A[i])}<br>그냥 보유 ${pct(H[i])}`,
    });
  }

  // ── 아래에서 올라오는 창 ────────────────────────────────
  const sheet = $("#sheet");
  function openSheet(title, body) {
    sheet.innerHTML = `<div class="sheet"><header><h2 id="sheetTitle">${esc(title)}</h2><button type="button" data-close>닫기</button></header>${body}</div>`;
    if (!sheet.open) sheet.showModal();
    sheet.scrollTop = 0;
  }
  // 폼을 연다. submit(값)이 문구를 돌려주면 닫지 않고 그 이유를 보여준다
  function openForm(title, body, button, submit) {
    openSheet(title, `<form novalidate>${body}<p class="warn" role="alert" hidden></p><button class="primary full">${button}</button></form>`);
    const f = sheet.querySelector("form"), warn = f.querySelector("[role=alert]");
    f.addEventListener("input", () => { warn.hidden = true; });
    f.addEventListener("submit", e => {
      e.preventDefault();
      const stop = submit(Object.fromEntries(new FormData(f)));
      if (stop) { warn.textContent = stop; warn.hidden = false; warn.scrollIntoView({ block: "nearest" }); } else sheet.close();
    });
    return f;
  }
  const field = (name, label, value = "", hint = "", cls = "") =>
    `<label class="${cls}" for="f-${name}">${label}<input id="f-${name}" name="${name}" inputmode="decimal" autocomplete="off" value="${esc(value)}">${hint ? `<small>${hint}</small>` : ""}</label>`;
  const dateField = (label, value, min = "") =>
    `<label class="full" for="f-date">${label}<input id="f-date" name="date" type="date" value="${value}" min="${min}" max="${market().date}"><small>미국 날짜 기준. 한국에서 자정을 넘겨 체결됐다면 전날이에요</small></label>`;
  const lastSession = () => { const d = market().date; return E.isSession(d) ? d : E.shiftSession(d, -1); };

  function editForm(i = -1, init = {}) {
    const h = i < 0 ? { date: lastSession(), ...init } : S.holdings[i];
    const known = new Map([...DATA.list, ...DATA.cands, ...DATA.search.filter(t => t.ticker === h.ticker)].map(t => [t.ticker, t.name])), options = [...new Set([...(h.ticker ? [h.ticker] : []), ...known.keys()])];
    let asked = "";
    const f = openForm(i < 0 ? "주식 추가" : "주식 수정", `
      <label class="full" for="f-ticker">종목<select id="f-ticker" name="ticker">${options.map(o => `<option value="${esc(o)}"${o === h.ticker ? " selected" : ""}>${esc(known.has(o) ? `${known.get(o)} (${o})` : o)}</option>`).join("")}</select>${DATA.search.length && i < 0 ? "<small>여기 없는 종목은 '종목 찾기'에서 찾은 다음 추가하세요</small>" : ""}</label>
      ${field("entry", "매수가 ($)", h.entry || "")}${field("qty", "수량 (주)", h.qty || "", "소수점 가능")}
      ${dateField("매수일", h.date || "")}
      <details${h.stop || h.target ? " open" : ""}><summary>손절가·목표가 직접 정하기</summary><p class="sub">비워두면 종목의 흔들림에 맞춰 자동으로 정해요. 개별주에만 적용돼요.</p>
        <div class="two">${field("stop", "손절가 ($)", h.stop || "")}${field("target", "1차 목표가 ($)", h.target || "")}</div></details>`,
    "저장", v => {
      const n = clean({ ...h, ...v });
      if (n.ticker !== h.ticker || n.entry !== h.entry || n.date !== h.date) n.restart = "";   // 매수 정보를 고치면 처음부터 다시 계산
      if (!(n.entry > 0) || !(n.qty > 0)) return "매수가와 수량을 숫자로 넣어주세요.";
      if (!n.date) return "매수일을 골라주세요.";
      if (n.date > market().date) return "아직 오지 않은 날짜예요.";
      if (sum(n.sold, s => s.qty) >= n.qty) return "이미 기록한 매도 수량보다 많아야 해요.";
      const b = DATA.map.get(n.ticker) && DATA.map.get(n.ticker).b, k = b ? b.d.indexOf(n.date) : -1, key = JSON.stringify([n.ticker, n.entry, n.date]);
      if (asked !== key) {
        asked = key;
        if (!E.isSession(n.date)) return `${day(n.date)}은 미국 휴장일이에요. 날짜를 확인해 주세요. 맞으면 저장을 한 번 더 누르세요.`;
        if (k >= 0 && (n.entry > b.h[k] * 1.005 || n.entry < b.l[k] * 0.995))
          return `${day(n.date)} 가격 범위는 ${usd(b.l[k])}~${usd(b.h[k])}였어요. 날짜나 매수가를 확인해 주세요. 맞으면 저장을 한 번 더 누르세요.`;
      }
      if (i < 0) S.holdings.push(n); else S.holdings[i] = n;
      save("저장했어요");
    });
    f.elements.ticker.onchange = e => need([e.target.value]);   // 저장할 때 그날 가격 범위와 맞는지 보려고 미리 받는다
    if (i >= 0) confirmButton(f, "이 기록 삭제", "한 번 더 누르면 삭제돼요", () => { S.holdings.splice(i, 1); save("삭제했어요"); });
  }

  // 되돌릴 수 없는 일은 두 번 눌러야 실행된다
  function confirmButton(parent, text, again, run, cls = "danger full") {
    const b = Object.assign(document.createElement("button"), { type: "button", className: cls, textContent: text });
    b.onclick = () => { if (b.dataset.sure) { sheet.close(); run(); } else { b.dataset.sure = 1; b.textContent = again; b.classList.add("warn"); } };
    parent.append(b);
  }

  function sellForm(i, todo) {
    const { h, left, name, s } = views[i];
    openForm(`${name} 매도 기록`, `${field("qty", "판 수량 (주)", (todo && todo.qty) || left, `지금 ${shares(left)} 보유`)}${field("price", "판 가격 ($)", todo && todo.price ? todo.price.toFixed(2) : "", "평균 체결가")}
      ${dateField("판 날짜", (todo && todo.date) || lastSession(), h.date)}`, "저장", v => {
      const q = num(v.qty), p = num(v.price);
      if (!(q > 0) || !(p > 0)) return "수량과 가격을 숫자로 넣어주세요.";
      if (q > left + 1e-6) return `보유 수량(${shares(left)})보다 많아요.`;
      if (!v.date || v.date < h.date) return "매수일 이후 날짜를 골라주세요.";
      const n = { ...h, sold: [...h.sold, { date: v.date, qty: q, price: p }] };
      if (s && todo) n.done = s.since;
      if (left - q < 0.005) { S.closed.push(n); S.holdings.splice(i, 1); save("지난 거래로 옮겼어요"); }
      else { S.holdings[i] = n; save("기록했어요"); }
    });
  }

  function buyForm(i, todo) {
    const { h, left, name, s } = views[i];
    openForm(`${name} 추가 매수`, `${field("qty", "산 수량 (주)", todo ? todo.qty : "")}${field("price", "산 가격 ($)", "", "평균 체결가")}${dateField("산 날짜", lastSession(), h.date)}`, "저장", v => {
      const q = num(v.qty), p = num(v.price);
      if (!(q > 0) || !(p > 0)) return "수량과 가격을 숫자로 넣어주세요.";
      const n = { ...h, qty: +(left + q).toFixed(4), entry: +((left * h.entry + q * p) / (left + q)).toFixed(4), sold: [] };
      if (h.sold.length) S.closed.push({ ...h, qty: sum(h.sold, x => x.qty) });   // 앞서 판 몫은 지난 거래로 남긴다
      if (s) n.done = s.since;
      S.holdings[i] = n; save("평균 매수가를 다시 계산했어요");
    });
  }

  function closedSheet(i) {
    const x = S.closed[i], { pl, r } = result(x);
    openSheet(`${x.ticker} 지난 거래`, `<p class="big ${tone(pl)}">${pct(r)} <small>${money(pl, true)}</small></p>
      <div class="rows"><div><span>매수${x.date ? " " + day(x.date) : ""}</span><span>${shares(x.qty)} × ${usd(x.entry)}</span></div>
      ${x.sold.map(s => `<div><span>매도 ${day(s.date)}</span><span>${shares(s.qty)} × ${usd(s.price)}</span></div>`).join("")}</div>
      <div class="acts"><button type="button" id="undo">마지막 매도 취소하고 보유로</button></div>`);
    $("#undo").onclick = () => { S.closed.splice(i, 1); S.holdings.push({ ...x, sold: x.sold.slice(0, -1) }); sheet.close(); save("보유 중으로 되돌렸어요"); };
    confirmButton(sheet.querySelector(".acts"), "기록 삭제", "한 번 더 누르면 삭제돼요", () => { S.closed.splice(i, 1); save("삭제했어요"); }, "danger");
  }

  function settingsForm() {
    const c = { currency: "KRW", risk: 0.01, ...S.settings };
    openForm("계좌 설정", `
      <label for="f-account">투자 계좌 총액<input id="f-account" name="account" inputmode="decimal" autocomplete="off" value="${c.account ? commas(c.account, 0) : ""}" placeholder="5,000"></label>
      <label for="f-currency">단위<select id="f-currency" name="currency"><option value="KRW"${c.currency === "KRW" ? " selected" : ""}>만원</option><option value="USD"${c.currency === "USD" ? " selected" : ""}>달러</option></select></label>
      <fieldset class="choice full"><legend>한 번 틀렸을 때 잃어도 되는 돈</legend>
        ${RISKS.map(([r, n]) => `<label><input type="radio" name="risk" value="${r}"${r === c.risk ? " checked" : ""}>${n}<small>계좌의 ${riskText(r)}</small></label>`).join("")}</fieldset>
      <p class="sub">주식에 쓰는 돈 전체(현금 포함)를 넣으세요. 이 숫자로 살 수량을 정하고, 이 기기에만 저장돼요. 1%면 열 번 연속 틀려도 계좌가 10%쯤 줄어요.</p>`,
    "저장", v => {
      const account = num(v.account);
      if (!(account > 0)) return "계좌 금액을 숫자로 넣어주세요.";
      if (v.currency === "KRW" && !DATA.usdkrw) return "지금 환율을 받지 못했어요. 달러로 넣어주세요.";
      S.settings = { account, currency: v.currency, risk: +v.risk };
      save("저장했어요");
    });
  }

  // ── 종목 상세: 얼마나 살까 + 근거 ───────────────────────
  function detail(ticker) {
    const t = DATA.map.get(ticker), b = t.b, ch = change(b), isIndex = t.type === "index";
    const start = t.live ? t.live.price : b.c[b.n - 1];
    const [word, why, next] = rate(t), drop = isIndex ? null : E.dropOdds(b);
    const hook = { [BUY[0]]: "지금 사도 돼요", [HALF[0]]: "사도 되지만 절반만", [HOLD[0]]: "지금은 참으세요" }[word[0]];
    openSheet(`${t.name} ${t.ticker}`, glue(`
      ${hook ? `<p class="hook">${hook}</p>` : ""}
      <div class="verdict">${badge(word)}<p><b>${esc(why)}</b>${next ? `<small>${esc(next)}</small>` : ""}</p></div>
      ${rateBar(t, "한 달 뒤 오를 확률")}
      ${goalRows(t)}${chartGood(t)}
      ${drop == null ? "" : `<p class="sub">한 달 안에 10% 넘게 빠질 확률은 ${whole(drop)}%예요.</p>`}
      ${isIndex ? "" : earningsLine(t)}
      <p class="big sheet-price">${usd(b.c[b.n - 1])} <small class="${tone(ch)}">${pct(ch)}</small></p>
      <p class="sub">${day(b.d[b.n - 1])} 종가${t.live ? `, ${clock(t.live.at)} 장중 참고가 ${usd(t.live.price)}` : ""}. ${isIndex ? "점은 월말 점검 결과(초록 = 200일선 위, 주황 = 아래)" : b.profile.gate ? "50일선 위에 있을 때만 새로 사요" : "50일선은 참고용이에요. 이 종목은 사는 조건으로 쓰지 않아요"}</p>
      <div data-chart></div>
      <h3>얼마나 살까</h3>
      <form><label class="full" for="f-buy">살 가격 ($)<input id="f-buy" inputmode="decimal" autocomplete="off" value="${start.toFixed(2)}"></label></form>
      <div id="calc" aria-live="polite"></div>
      ${character(t)}
      ${goalNote()}
      ${more("odds", "확률은 어떻게 나왔나", oddsNote(t))}
      ${more("proof", "이 규칙, 과거엔 어땠나", `<div id="proof"></div>`)}`));
    trendChart(sheet.querySelector("[data-chart]"), t);
    const input = $("#f-buy"), draw = () => { $("#calc").innerHTML = calc(t, num(input.value)); };
    input.oninput = draw; draw();
    input.form.onsubmit = e => { e.preventDefault(); input.blur(); };
    proof(t, 5);
  }

  // 종목마다 규칙이 다른 이유. 숫자는 2026-12-21까지의 일봉으로 계산했다
  const CHARACTER = {
    TSLA: ["실적과 시장에 흔들리는 종목", [
      ["실적 발표 전에 줄이기", "실적 다음 날 평균 7.8% 움직였어요(65번). 평소는 2.4%예요. 세 번에 한 번은 5% 넘게 빠졌고, 밤사이 벌어져서 손절선으로 못 막아요. 그래서 수익이 8% 안 되면 발표 전에 절반을 팔고, 발표 전 5거래일은 새로 안 사요."],
      ["시장이 약하면 절반만", "나스닥100이 200일선 아래일 때 산 테슬라는 2011~2019년에도 2020년 이후에도 평균 손실이었어요. 이익으로 끝난 거래도 평소 100번 중 59번에서 50번으로 줄었고요. 다만 그런 날이 적고 다른 종목에서는 안 통해서, 막지는 않고 수량만 줄여요. 오늘의 추천에서도 빼요."],
      ["안 쓰는 지표", "RSI, ADX, 일목균형표 구름, 거래량도 넣어봤지만 2019년 앞뒤로 방향이 뒤집히거나 힘이 거의 없었어요."],
    ]],
    SPCX: ["아직 성격을 모르는 새내기", [
      ["50일선을 안 봐요", "대형 신규 상장주 20개를 보면 50일선 위에서 산 결과가 아무 날이나 산 것보다 나을 게 없었어요. 20일선과 신고가 돌파도 마찬가지였어요. 타이밍 대신 수량을 절반으로 묶어요."],
      ["실적 발표 전에 줄이기", "두 번의 실적 다음 날 −13.6%, +7.8% 움직였어요(평균 11%). 두 번뿐이라 근거는 약하지만 방향을 맞힐 방법이 없으니, 수익이 11% 안 되면 절반을 팔고 넘어가요."],
      ["락업 해제는 규칙에 안 넣었어요", "물량이 풀린 9번 중 당일 하락이 5번, 상승이 4번이었어요. 날짜만 보고 피할 이유는 없었어요."],
    ]],
    QQQ: ["떨어질 때 파는 게 손해인 지수", [
      ["손절선이 없어요", "개별주 규칙을 넣으면 최근 5년, 10년, 2010년부터, 1999년부터 모두 그냥 보유보다 덜 벌었어요. 그래서 월말에 한 번 비중만 조절해요."],
      ["200일선 아래면 절반만", "한 달 안에 10% 넘게 빠진 적이 200일선 아래에서는 100번 중 30번, 위에서는 8번이었어요. 오를 확률이 반반을 넘어도 수량을 줄이는 이유예요."],
      ["공포가 심하면 안 줄여요", "VIX가 30 이상일 때 사면 1년 뒤 평균 +34%(1999~2009년), +32%(2010년 이후)였어요. 그래서 200일선 아래라도 월말 VIX가 30을 넘으면 전부 들고 가요. 기준을 22~40으로 바꿔도 1999년부터의 수익은 예전 규칙보다 좋았어요."],
      ["대신 버텨야 해요", "2000년대 초 같은 긴 하락장에서는 이 규칙도 58% 빠졌어요. 그래서 처음 비중을 계좌 설정에 맞춰 제한해요."],
    ]],
  };
  // 다음 실적 발표일. 5거래일 안이면 눈에 띄게 알린다
  const near = t => t.b.earnings && t.b.toEarnings[t.b.n - 1] > 0 && t.b.toEarnings[t.b.n - 1] <= E.RULES.quietDays;
  const nearText = t => `${day(t.b.earnings)}에 실적 발표가 있어요. 위로도 아래로도 크게 튈 수 있어요.`;
  function earningsLine(t) {
    const d = t.b.earnings;
    if (!d) return `<p class="sub">다음 실적 발표일을 받지 못했어요. 사기 전에 증권사 앱에서 확인하세요.</p>`;
    return `<p>다음 실적 발표 <b>${d.slice(0, 4) > DATA.date.slice(0, 4) ? d.slice(0, 4) + "년 " : ""}${day(d)}</b> <small>${t.events.guess === false ? "미국 날짜" : "예상일, 미국 날짜"}</small></p>
      ${near(t) ? `<p class="warn">곧 실적 발표예요. 위로도 아래로도 크게 튈 수 있으니, 발표를 보고 사도 늦지 않아요.</p>` : ""}`;
  }
  function character(t) {
    const x = CHARACTER[t.ticker], ev = t.events;
    const dates = ev ? (ev.other || []).map(e => [e.date, e.text]) : [];
    return (dates.length ? `<h3>다가오는 일정</h3><div class="rows">${dates.map(([d, s]) => `<div><span>${esc(s)}</span><span>${d.slice(0, 4) > DATA.date.slice(0, 4) ? d.slice(0, 4) + "년 " : ""}${day(d)}</span></div>`).join("")}</div>` : "")
      + (x ? `<h3>${x[0]}</h3>${x[1].map(([a, b]) => `<p class="line"><b>${a}.</b> ${b}</p>`).join("")}` : "");
  }

  // 확률의 근거. 맞춰본 결과는 2004~2026년 매달 말, 그때까지의 자료만으로 계산한 것
  function oddsNote(t) {
    const kind = E.kindOf(t.b, t.type), rows = [["1주", 5], ["한 달", 21], ["석 달", 63], ["1년", 252]];
    const why = {
      index: "<b>오래 들수록 올라가요.</b> 그래서 사고팔기보다 들고 가는 종목이에요. 이 종목의 최근 10년에 지수 4개의 1999년 이후 기록을 섞었어요. 최근 10년만 보면 오른 해가 많아서 확률이 부풀려지거든요.",
      stock: "<b>반반을 조금 넘는 정도예요.</b> 그래서 맞히려 하기보다 틀렸을 때 적게 잃는 쪽으로 관리해요. 이 종목의 최근 10년에 개별주 34개의 기록을 섞었어요.",
      fresh: "<b>동전 던지기와 비슷해요.</b> 아직 이 종목의 기록이 짧아서, 대형 신규 상장주 24개의 첫 2년 기록을 주로 썼어요.",
    }[kind];
    const check = {
      index: "지수는 60%로 예상했고, 실제로 오른 비율은 62%였어요.",
      stock: "개별주는 57%로 예상했고, 실제로 오른 비율도 57%였어요." + (t.ticker === "TSLA" ? " 테슬라만 보면 57%로 예상했는데 52%였어요." : ""),
      fresh: "신규 상장주는 57%로 예상했는데, 실제로 오른 비율은 49%였어요. 그래서 지금은 50%로 낮춰 봐요.",
    }[kind];
    const drop = t.type === "index" ? null : E.dropOdds(t.b), jump = drop == null ? null : E.jumpOdds(t.b);
    return `<p class="sub">지금 사서 이만큼 지났을 때 올라 있을 확률</p>
      <dl class="spans">${rows.map(([a, d]) => `<div><dt>${a} 뒤</dt><dd>${whole(E.upOdds(t.b, t.type, d))}${PERCENT}</dd></div>`).join("")}</dl>
      <p class="line">${why}</p>
      ${drop == null ? "" : `<p class="line"><b>크게 빠질 확률은 ${whole(drop)}%예요.</b> 산 지 한 달 안에 한 번이라도 10% 넘게 빠질 확률이에요. 이 종목의 지난 10년과 최근 석 달의 흔들림을 반씩 섞었어요. 2005년부터 맞춰보니 평균 15%로 예상했을 때 실제로 15%, 38%로 예상했을 때 35%였어요.</p>
      <p class="line"><b>크게 오를 확률은 ${whole(jump)}%예요.</b> 산 지 한 달 안에 한 번이라도 20% 넘게 오를 확률이에요. 이 확률이 가장 높은 종목을 매달 골라보니, 평균 27%로 예상했고 실제로도 27%였어요.</p>`}
      <p class="line"><b>매일 거의 그대로인 게 정상이에요.</b> 이동평균선이나 공포지수로 상황을 나눠 한 달 뒤를 맞혀봤더니 오히려 조금 더 틀렸어요. 그래서 매일 출렁이는 확률은 보여주지 않아요.</p>
      <p class="line"><b>맞춰본 결과.</b> 2004년부터 매달, 그때까지의 기록만으로 계산해봤어요. ${check}</p>${kind === "stock" ? `<p class="line"><b>처음 보는 종목에도 맞았어요.</b> 계산에 쓰지 않은 미국 대형주 486개의 2015~2018년 기록에 넣어보니, 오를 확률은 56%로 예상했고 실제로 55%였어요. 10% 넘게 빠질 확률은 12%로 예상했고 실제로 13%였어요. 다만 아주 얌전한 종목은 2%로 예상했는데 6%였으니, 낮은 숫자도 안심하지는 마세요.</p>` : ""}`;
  }

  // 이 가격에 산다면 몇 주까지인가. 계좌 금액을 넣기 전에는 예시 계좌로 계산한다
  function plan(t, p) {
    const mine = S.settings.account > 0, c = mine ? cfg() : SAMPLE, account = inUsd(c), b = t.b;
    if (t.type === "index") {
      const s = E.indexState(b), cap = E.indexWeight(c.risk, s.full), exact = account * cap / p, qty = exact >= 1 ? Math.floor(exact) : Math.floor(exact * 100) / 100;
      return { mine, c, account, s, cap, qty, cost: qty * p, weight: qty * p / account, danger: qty * p * E.RULES.indexStress };
    }
    const e = E.entryState(b), pos = E.open(p, b.atr[b.n - 1]), z = E.sizeFor({ account, risk: c.risk, price: p, stop: pos.stop, size: e.size }) || { qty: 0 };
    return { mine, c, account, e, pos, cap: Math.min(1, c.risk * e.size * p / pos.r), ...z, danger: z.qty * (p - E.emergencyOf(pos)) };
  }

  const freshWin = () => share(E.winOdds(E.RULES.stopATR * E.RULES.targetR, E.RULES.stopATR), 0);   // 갓 샀을 때

  // ── 추천 한 종목 ───────────────────────────────────────
  const nowPrice = t => t.live ? t.live.price : t.b.c[t.b.n - 1];
  // 관심종목의 개별주와 후보 전부. 확률과 살 수 있는지(ok)만 있으면 되니 후보는 시세를 받지 않고도 비교한다
  function candidates() {
    const mine = DATA.list.filter(t => t.b && t.type !== "index").map(t => ({ ticker: t.ticker, date: t.b.d[t.b.n - 1], odds: E.upOdds(t.b, t.type), drop: E.dropOdds(t.b), jump: E.jumpOdds(t.b), night: E.nightScore(t.b), next: t.b.earnings, goals: E.goals(t.b, t.type), far: E.goals(t.b, t.type, 60), ok: E.recommendable(t.b, t.type) }));
    const has = new Set(DATA.list.map(t => t.ticker));
    return [...mine, ...DATA.cands.filter(c => !has.has(c.ticker))].map(c => {
      const t = DATA.map.get(c.ticker);
      const usable = c.date >= DATA.date && !(t && (!t.b || toSell(t)));   // 시세가 늦거나 팔 일이 먼저인 종목은 뺀다
      return { ...c, ok: c.ok && usable, free: usable && !(!demo && views.some(v => v.h.ticker === c.ticker)) };   // 하루짜리는 이미 가진 종목과 섞이지 않게 한다
    });
  }
  // ── 위기 매수 ─────────────────────────────────────────
  // 산 날 = S&P500이 고점보다 20% 낮게 마감한 다음날 시가(배당 포함). IMF만 구제금융을 신청한 날의 코스피.
  // 빚 = 내 돈만큼 빌려 두 배로 산 경우. 산 값보다 30% 빠지면 담보 비율이 200%에서 140%로 내려가 강제로 팔린다(이자 제외)
  const CRISES = [
    ["IMF 외환위기", "1997년 11월, 코스피", "7달 동안 45% 더 빠짐", "1년 8달 뒤 +99%", "강제로 팔림"],
    ["닷컴 붕괴", "2001년 3월, S&P500", "19달 동안 33% 더 빠짐", "5년 뒤 +19%", "16달 만에 강제로 팔림"],
    ["리먼 사태", "2008년 7월, S&P500", "8달 동안 43% 더 빠짐", "5년 뒤 +54%", "3달 만에 강제로 팔림"],
    ["코로나", "2020년 3월, S&P500", "며칠 만에 15% 더 빠짐", "5년 뒤 +133%", "버팀"],
    ["금리 급등", "2022년 6월, S&P500", "4달 동안 5% 더 빠짐", "3년 뒤 +65%", "버팀"],
  ];
  $("#crises").innerHTML = CRISES.map(([a, b, c, d, e]) => `<div><span><b>${a}</b><small>${b}</small></span><span>${c}<br><b class="up">${d}</b><small>빚이면 <b${e === "버팀" ? "" : ` class="down"`}>${e}</b></small></span></div>`).join("");
  function renderCrisis() {
    const s = E.crisisState(DATA.market), on = !!(s && s.stage);
    $("#crisisDot").hidden = $("#crisisNote").hidden = !on;   // 위기일 때는 '오늘' 탭에서도 알 수 있게 한다
    if (on) $("#crisisNote").innerHTML = `<b>폭락이에요. 지금이 ${s.stage}차 매수예요.</b> 눌러서 보기`;
    if (!s) { $("#crisis").innerHTML = `<p class="sub">S&amp;P500 시세를 받지 못했어요. 다음 갱신 때 다시 시도해요.</p>`; return; }
    const next = s.levels[s.stage], names = ["1차", "2차", "3차"], W = 0.6;
    const hook = s.stage ? `폭락이에요. 지금이 ${names[s.stage - 1]} 매수예요` : "다음 폭락이 오면 크게 벌 기회예요";
    const line = s.stage ? `위기용 현금의 ${s.stage === 3 ? "전부" : `${s.stage}/3`}까지 S&amp;P500 ETF로 사도 돼요. ${next ? "이미 샀으면 다음 단계까지 기다리세요." : "이미 샀으면 더 할 일은 없어요."}` : "지금은 아직 아니에요. 미국 시장이 고점보다 20% 빠지면 그때가 1차 매수예요.";
    $("#crisis").innerHTML = glue(`<p class="hook">${hook}</p><p>${line}</p>
      <div class="goals"><p class="sub">사서 고점만 되찾아도</p>${s.levels.map((x, i) => `<div><span>${names[i]} 매수</span><span><b>${goalPrice(x.price)}</b></span><b class="up">${pct(1 / (1 - x.p) - 1, 0)}</b></div>`).join("")}</div>
      <p>20% 빠졌을 때 산 사람의 5년 뒤: 코로나 <b class="up">+133%</b>, 리먼 <b class="up">+54%</b>, 닷컴 <b class="up">+19%</b>.</p>
      <p class="num avg"><b class="down">−${share(s.down)}</b><small>지금 S&amp;P500, 고점보다</small></p>
      <div class="gauge" role="img" aria-label="고점보다 ${share(s.down)} 낮음. 위기 단계는 20, 30, 40%"><i style="width:${Math.min(1, s.down / W) * 100}%"></i>${s.levels.map(x => `<span style="left:${x.p / W * 100}%">−${whole(x.p)}%</span>`).join("")}</div>
      ${more("crisis", "언제, 얼마씩 사나요?", `<p>모아둔 위기용 현금을 셋으로 나눠서, 한 단계마다 1/3씩 사요.</p>
      <div class="rows">${s.levels.map((x, i) => `<div><span>${names[i]} <small>SPY ${usd(x.price)} 아래로 마감</small></span><span>${x.hit ? "<b>도달</b>" : `지금보다 ${pct(x.price / s.price - 1, 0)}`}</span></div>`).join("")}</div>
      <p class="sub">SPY는 S&amp;P500을 그대로 따라가는 ETF예요. ${day(s.date)} 종가 ${usd(s.price)}, 고점은 ${day(s.peakDate)} ${usd(s.peak)}. 위기용 현금은 3년 넘게 안 쓸 돈으로만 따로 모아두세요.</p>`)}`);
  }

  // 추천 방식은 이 기기에 기억한다. 한 번에 한 종목만 보여준다
  let big = false;
  try { big = localStorage.getItem("pickBig") === "1"; } catch { /* 저장소가 막히면 안정형 */ }
  $("#pickStyle").onchange = e => {
    big = e.target.value === "big";
    try { localStorage.setItem("pickBig", big ? "1" : "0"); } catch { /* 이번에만 적용 */ }
    if (DATA.list.length) { renderPick(); renderHero(); }
  };
  // 돈을 둘 기간도 기억한다. 이것만 고르면 답이 하나 나온다
  let horizon = "month";
  try { const h = localStorage.getItem("horizon"); if (h === "day" || h === "years") horizon = h; } catch { /* 저장소가 막히면 한 달 */ }
  // 하루 매매: 레버리지 ETF가 기본이고, 개별주 하룻밤은 골라서 본다
  let dayStock = false, etf = "", opens = {};
  $("#dayKind").onchange = e => { dayStock = e.target.value === "stock"; if (DATA.list.length) { renderPick(); renderHero(); } };
  $("#horizon").onchange = e => {
    horizon = e.target.value;
    try { localStorage.setItem("horizon", horizon); } catch { /* 이번에만 적용 */ }
    if (DATA.list.length) { renderPick(); renderHero(); }
  };
  // 한국 시각. "12/24(목) 새벽 6시"
  function seoul(ms) {
    const iso = new Date(ms + 9 * 36e5).toISOString(), h = +iso.slice(11, 13), m = +iso.slice(14, 16);
    return `${day(iso.slice(0, 10))} ${h < 6 || (h === 6 && !m) ? "새벽" : h < 12 ? "아침" : h < 18 ? "낮" : "밤"} ${h % 12 || 12}시${m ? ` ${m}분` : ""}`;
  }
  const CHEAP = 0.07, FULL = 0.25;   // 사고팔 때 각각 떼는 수수료(%). 우대 계좌와 기본 계좌
  const won = v => `${v < 0 ? "−" : "+"}${commas(Math.abs(Math.round(v / 100) * 100), 0)}원`;
  const feeRows = gain => { const row = (name, fee) => `<div><span>${name} <small>사고팔 때 ${fee}%씩</small></span><span><b class="${gain - fee / 50 > 0 ? "up" : "down"}">${won((gain - fee / 50) * 1e6)}</b></span></div>`; return `<div class="rows">${row("수수료 싼 계좌", CHEAP)}${row("보통 계좌", FULL)}</div>`; };
  function renderLever(none) {
    const w = E.nightPlan(DATA.date), xs = DATA.lever.filter(x => x.date === DATA.date), x = xs.find(v => v.ticker === etf) || xs[0];
    if (!x) return none("레버리지 시세를 아직 받지 못했어요.", "다음 갱신 때 다시 나와요.");
    if (Date.now() >= w.buy) return none("오늘 장은 끝났어요.", "새 종가가 반영되면 다음 매수 가격이 나와요.");
    const mine = S.settings.account > 0, c = mine ? cfg() : SAMPLE, cap = Math.min(1, c.risk / x.worst), account = mine ? inUsd(c) : 0;
    const net = x.avg - CHEAP / 50, good = net > 0.0005, key = x.ticker + w.buyDay;
    const today = x.live && x.live.open > 0 && Date.parse(x.live.at) >= w.open ? x.live.open : 0;   // 장중에 갱신됐으면 시작가를 채워둔다
    const list = xs.filter(v => v !== x).map(v => { const g = v.avg - CHEAP / 50; return `<button type="button" class="tick" data-etf="${esc(v.ticker)}"><b>${esc(v.name)} <small>${esc(v.ticker)}</small></b><span class="r ${g > 0 ? "up" : "down"}">평균 ${won(g * 1e6)}</span></button>`; }).join("");
    $("#pick").innerHTML = glue(`<div class="pick day lever"><header><h3>${esc(x.name)} <small>${esc(x.ticker)}</small></h3>${good ? "" : badge(HOLD)}</header>
      <p class="hook">${good ? `시작가보다 ${usd(x.step)} 오르면 사세요` : "벌어도 수수료로 거의 다 나가요"}</p>
      <div class="best"><p class="sub">잘 풀리는 날이면</p><p><b>100만원에 <span class="up">${won((x.best - CHEAP / 50) * 1e6)}</span></b></p><p class="sub">샀을 때 하루에 이만큼 넘게 벌 확률 ${whole(E.BEST)}%, 수수료 빼고</p></div>
      <label class="open">오늘 밤 시작가를 넣으면 매수 가격이 나와요<input id="etfOpen" type="number" inputmode="decimal" min="0" step="0.01" placeholder="예: ${x.close.toFixed(2)}" value="${opens[key] || today || ""}"></label>
      <div id="etfLine" aria-live="polite"></div>
      <div class="rows"><div><span>시작가 확인</span><span><b>${seoul(w.open)}</b></span></div><div><span>사기</span><span><b>시작가 + ${usd(x.step)}</b> <small>닿을 때만</small></span></div><div><span>팔기</span><span><b>${seoul(w.buy)}</b> <small>마감 직전, 무조건</small></span></div></div>
      <p class="sub">안 닿으면 안 사요. 10번 중 ${10 - Math.round(x.often * 10)}번은 쉬는 날이에요.</p>
      <p><b>계좌의 ${share(cap, 0)}까지만</b> 사세요. <span class="sub">가장 나빴던 날은 하루에 ${share(x.worst, 0)} 빠졌어요.</span></p>
      ${net > 0 && x.avg <= FULL / 50 ? `<p class="warn">수수료 싼 계좌에서만 하세요. 보통 계좌면 한 번에 평균 ${won((x.avg - FULL / 50) * 1e6)}이에요.</p>` : ""}
      ${more("lever", "왜 이렇게 사나요?", `${oddsBar(x.win, "팔 때 올라 있을 확률", "내릴 확률")}
      <p>100만원으로 한 번 사고팔 때 평균이에요. ${x.since.slice(0, 4)}년부터 ${commas(x.n, 0)}번 샀을 때 기록이에요.</p>${feeRows(x.avg)}
      <p><b>시작하자마자 사면 손해였어요.</b> 장 시작에 사서 마감에 파는 방식은 SOXL, TQQQ, UPRO, TSLL, NVDL 모두 평균 손해였어요. 전날 움직인 폭의 절반을 넘게 오른 날만 사면 힘이 붙은 날을 고를 수 있어요. '변동성 돌파'라고 불러요.</p>
      <p><b>반도체가 가장 나았어요.</b> 2001년부터 반도체 지수로 확인하니 다섯 기간 중 넷은 이익, 하나는 본전이었어요. 나스닥은 본전, S&amp;P500은 손해였어요.</p>
      <p class="sub">사는 가격이 0.1%만 밀려도 이익이 절반 가까이 줄어요. 증권사 앱의 조건 주문(가격이 닿으면 매수)과 장 마감 주문을 미리 걸어두면 새벽에 안 깨도 돼요. 2배·3배 상품은 오래 들고 있으면 원금이 깎이기 쉬우니 꼭 그날 파세요.</p>`)}
      ${list ? `<div class="etfs"><p class="sub">다른 레버리지, 100만원으로 한 번에</p>${list}</div>` : ""}</div>`);
    const box = $("#etfOpen"), show = () => {
      const o = +box.value; opens[key] = box.value;
      if (!(o > 0)) { $("#etfLine").innerHTML = ""; return; }
      if (Math.abs(o / x.close - 1) > 0.5) { $("#etfLine").innerHTML = `<p class="warn">어제 끝난 가격(${usd(x.close)})과 너무 달라요. 다시 확인해 주세요.</p>`; return; }
      const line = o + x.step, qty = account ? Math.floor(account * cap / line) : 0;
      $("#etfLine").innerHTML = glue(`<p class="num"><b>${usd(line)}</b><small>여기 닿으면 사세요${qty ? `. ${shares(qty)}까지` : ""}</small></p><p>잘 풀리는 날은 <b class="up">${usd(line * (1 + x.best))}</b> 위에서 끝나요. <span class="sub">이미 훌쩍 넘었으면 따라 사지 마세요.</span></p>`);
    };
    box.oninput = show; show();
    $("#pick").querySelectorAll("[data-etf]").forEach(b => { b.onclick = () => { etf = b.dataset.etf; renderPick(); $("#h-pick").scrollIntoView(); }; });
  }
  function renderNight(xs, none) {
    const w = E.nightPlan(DATA.date), N = big ? E.NIGHT_BIG : E.NIGHT, x = (big ? E.pickNightBig : E.pickNight)(xs.map(c => { const e = c.next; return { ...c, free: c.free && !(e && e >= w.buyDay && e <= w.sellDay) }; }));
    if (Date.now() >= w.buy) return none("하루짜리는 다음 계산을 기다리는 중이에요.", "살 시간이 지났어요. 새 종가가 반영되면 다음 종목이 나와요.");
    if (!x) return none("오늘은 하루짜리로 고를 종목이 없어요.", "이런 날은 쉬어도 돼요.");
    const t = DATA.map.get(x.ticker);
    if (!t) { none("추천 종목을 불러오고 있어요.", ""); need([x.ticker]).then(more => { if (more) { renderPick(); renderHero(); } }); return; }
    const mine = S.settings.account > 0, c = mine ? cfg() : SAMPLE, cap = Math.min(1, c.risk / N.worst), account = mine ? inUsd(c) : 0, qty = account ? Math.floor(account * cap / nowPrice(t)) : 0;
    const gain = big ? N.gain : x.night.gain, skip = gain <= CHEAP / 50, days = Math.round((Date.parse(w.sellDay) - Date.parse(w.buyDay)) / 864e5);
    const best = gain - CHEAP / 50;
    const times = `<div class="rows"><div><span>사기</span><span><b>${seoul(w.buy)}</b> <small>마감 직전</small></span></div><div><span>팔기</span><span><b>${seoul(w.sell)}</b> <small>시작하자마자</small></span></div></div>`;
    $("#pick").innerHTML = glue(`<div class="pick day"><header><h3>${esc(t.name)} <small>${esc(t.ticker)}</small></h3>${skip ? badge(HOLD) : ""}</header>
      <p class="hook">${skip ? "오늘은 쉬는 게 돈 버는 거예요" : big ? "하룻밤에 크게 노려보기" : "새벽에 사서 밤에 팔기"}</p>
      ${big ? `<p class="sub">하룻밤에 3% 넘게 오른 적 ${whole(x.night.up)}%, 내린 적 ${whole(x.night.down)}%</p>` : ""}
      ${x.night.best > CHEAP / 50 ? `<div class="best"><p class="sub">잘 풀리는 밤이면</p><p><b>100만원에 <span class="up">${won((x.night.best - CHEAP / 50) * 1e6)}</span></b></p><p class="sub">하룻밤에 이만큼 넘게 벌 확률 ${whole(E.BEST)}%, 수수료 빼고</p></div>` : ""}
      <p class="num avg"><b class="${best > 0 ? "up" : "down"}">${won(best * 1e6)}</b><small>100만원으로 한 번 사고팔 때 평균, 수수료 빼고${best > 0 && gain <= FULL / 50 ? `. <b class="warn">보통 계좌면 ${won((gain - FULL / 50) * 1e6)}</b>` : ""}</small></p>
      ${skip ? "<p>벌어도 수수료가 더 커요.</p>" : `${times}<p><b>재미로 소액만 하세요.</b></p>`}
      ${more("day", "자세히 보기", `${skip ? `<p>그래도 해보고 싶다면 이 시간에 해요.</p>${times}` : ""}
      ${oddsBar(N.win, "팔 때 올라 있을 확률", "내릴 확률")}
      <p>100만원이면 평균 ${won(gain * 1e6)}인데, 수수료를 빼면 이래요.</p>
      ${feeRows(gain)}
      <p>산다면 <b>${qty ? `${shares(qty)}까지</b> (계좌의 ${share(cap, 0)})` : `계좌의 ${share(cap, 0)}까지</b>`}. 가장 나빴던 날은 하룻밤에 ${share(N.worst, 0)} 빠졌어요.${days > 1 ? ` 이번에는 휴일이 끼어 ${days}일을 들고 있어야 해요.` : ""}</p>
      <p class="sub">${big ? `지난 1년 동안 하룻밤에 3% 넘게 오른 밤이 가장 많았던 종목이에요. 2017년부터 매일 이렇게 골랐더니 3% 넘게 오른 밤이 ${whole(N.up)}%, 내린 밤이 ${whole(N.down)}%였어요. 평균 이익은 안정형과 비슷한데 훨씬 크게 출렁여요.` : "2017년부터 매일 이 방식으로 골랐을 때의 기록이고, 최근 2년 반은 이보다 나빴어요."} ${x.next ? `그사이 실적 발표가 있는 종목은 빼고 골랐어요. (이 종목의 다음 발표일 ${day(x.next)})` : "그사이 실적 발표가 있으면 크게 움직이니 증권사 앱에서 발표일을 보고, 겹치면 쉬세요."} 한 달 두고 볼 때의 평가와는 별개예요.</p>`)}</div>`);
  }
  function renderYears() {
    const s = E.crisisState(DATA.market);
    const Y = big ? E.YEARS3_BIG : E.YEARS3, S5 = E.YEARS3;
    const two = `<dl class="spans two"><div><dt>50% 넘게 오를 확률</dt><dd class="up">${whole(Y.jump)}%</dd></div><div><dt>30% 넘게 빠질 확률</dt><dd class="down">${whole(Y.drop)}%</dd></div></dl>`;
    $("#pick").innerHTML = glue(big ? `<div class="pick"><header><h3>나스닥100 ETF <small>QQQ</small></h3></header>
      <p class="hook">두 번에 한 번은 50% 넘게 올랐어요</p>
      ${bestBox(Y.best, "3년 뒤 이만큼 넘게 불어날 확률")}
      <dl class="spans two"><div><dt>50% 넘게 오를 확률</dt><dd class="up">${whole(Y.jump)}%</dd></div><div><dt>3년 뒤 평균</dt><dd class="up">${pct(Y.gain, 0)}</dd></div></dl>
      <p class="sub">10년 넘게 버틸 돈으로만 사세요. 가장 나빴을 때는 ${pct(-Y.worst, 0)}였어요.</p>
      ${more("years", "자세히 보기", `<p>애플, 엔비디아 같은 기술 기업이 많은 100개를 한 번에 사는 상품이에요. 3년 뒤 숫자예요.</p>
      <div class="rows"><div><span></span><span><b>나스닥100</b> · S&amp;P500</span></div><div><span>오를 확률</span><span><b>${whole(Y.win)}%</b> · ${whole(S5.win)}%</span></div><div><span>50% 넘게 오를 확률</span><span><b>${whole(Y.jump)}%</b> · ${whole(S5.jump)}%</span></div><div><span>평균</span><span><b>${pct(Y.gain, 0)}</b> · ${pct(S5.gain, 0)}</span></div><div><span>가장 나빴을 때</span><span><b>${pct(-Y.worst, 0)}</b> · ${pct(-S5.worst, 0)}</span></div></div>
      <p>가장 나빴던 건 2000년 닷컴 거품 꼭대기에서 산 경우예요. 본전까지 15년 걸렸어요. 빚은 안 돼요.</p>
      <p class="sub">둘 다 1999년부터 아무 날에나 샀을 때예요. 개별주는 일부러 안 골랐어요. 망한 회사는 기록에서 빠져서, 3년 성적이 실제보다 좋아 보이거든요. '지금 사도 될까?'의 나스닥100 평가는 한 달 기준이라 여기와 다를 수 있어요.</p>`)}</div>`
    : `<div class="pick"><header><h3>S&amp;P500 ETF <small>SPY</small></h3></header>
      <p class="hook">사놓고 잊어버리세요</p>
      ${bestBox(Y.best, "3년 뒤 이만큼 넘게 불어날 확률")}
      ${oddsBar(Y.win, "3년 뒤 오를 확률", "내릴 확률")}
      <p>3년 안에 안 쓸 돈으로만. 빚은 안 돼요.</p>
      ${more("years", "자세히 보기", `<p>미국 대표 기업 500개를 한 번에 사는 상품이에요. 회사 하나가 망해도 버틸 수 있어요.</p>
      <p>1999년부터 아무 날에나 샀다면 3년 뒤 평균 <b class="up">${pct(Y.gain, 0)}</b>, 가장 나빴을 때 <b class="down">${pct(-Y.worst, 0)}</b>였어요.</p>${two}
      <p class="sub">${!s ? "" : s.stage ? `지금은 위기 ${s.stage}차 매수 구간이에요. ` : `지금은 고점보다 ${share(s.down)} 낮고, 위기는 아니에요. `}폭락 때 더 살 돈은 따로 모아두세요.</p>
      <div class="acts"><button type="button" data-tab="crisis">위기 매수 보기</button></div>`)}</div>`);
  }
  function renderPick() {
    $("#horizon").querySelector(`[value=${horizon}]`).checked = true;
    $("#pickStyle").querySelector(`[value=${big ? "big" : "safe"}]`).checked = true;
    const xs = candidates(), m = (big ? E.pickBig : E.pick)(xs), lev = DATA.lever.length && !dayStock ? DATA.lever[0] : null;
    $("#dayKind").hidden = horizon !== "day" || !DATA.lever.length; $("#pickStyle").hidden = horizon === "day" && !!lev;
    $("#hz-day").textContent = `오를 확률 ${whole(lev ? lev.win : (big ? E.NIGHT_BIG : E.NIGHT).win)}%`; $("#hz-month").textContent = m ? `오를 확률 ${whole(m.odds)}%` : "추천 없음"; $("#hz-years").textContent = `오를 확률 ${whole((big ? E.YEARS3_BIG : E.YEARS3).win)}%`;
    if (horizon === "years") return renderYears();
    const can = xs.filter(x => x.ok).length, x = m, none = (head, more) => { $("#pick").innerHTML = `<p><b>${head}</b> ${more}</p>`; };
    if (!demo && riskNow().over) return none("계좌 위험이 한도를 넘어서 오늘은 추천하지 않아요.", "새로 사기 전에 수량부터 줄이세요.");
    if (horizon === "day") return lev ? renderLever(none) : renderNight(xs, none);
    if (!x && big && can) return none("오늘은 크게 오를 만한 종목이 없어요.", "지금 '매수'인 종목은 모두 얌전한 편이에요. 안정형을 보거나 쉬어도 돼요.");
    if (!x) return none("오늘은 추천할 종목이 없어요.", `개별주 ${xs.length}개 중 지금 사도 되는 종목이 없어요. 이런 날은 새로 사지 않아도 돼요.`);
    const t = DATA.map.get(x.ticker);
    if (!t) { none("추천 종목을 불러오고 있어요.", ""); need([x.ticker]).then(more => { if (more) { renderPick(); renderHero(); } }); return; }
    const p = nowPrice(t), z = plan(t, p), held = demo ? 0 : sum(views.filter(v => v.h.ticker === t.ticker), v => v.left);
    const known = z.mine && z.account > 0, tight = tightFor(t);
    const setMoney = `<button type="button" class="link inline" data-open="settings">계좌 금액</button>`;
    // 한 종목은 한 번만 산다. 이미 갖고 있으면 다음 순위를 권하지 않고 그대로 두라고 한다
    const hook = held ? "이미 샀네요. 그대로 두세요" : tight ? "오늘은 참으세요" : big ? "크게 노려볼 만해요" : "하나만 산다면 이거예요";
    const amount = held ? `${shares(held)}를 갖고 있어요. 더 사지는 마세요.`
      : tight ? "지금 가진 주식만으로도 위험이 꽉 찼어요."
      : known ? (z.qty > 0 ? `<b>${shares(z.qty)}까지만</b> 사세요. ${money(z.cost)}, 계좌의 ${share(z.weight, 0)}예요.` : "계좌 금액으로는 살 수 있는 수량이 안 나와요.")
      : `<b>계좌의 ${share(z.cap, 0)}까지만</b> 사세요. ${z.mine ? "환율을 받지 못해 몇 주인지는 계산하지 못했어요." : `${setMoney}을 넣으면 몇 주인지 나와요.`}`;
    $("#pick").innerHTML = glue(`<div class="pick"><header><h3>${esc(t.name)} <small>${esc(t.ticker)}</small></h3>${badge(held ? KEEP : tight ? HOLD : rate(t)[0])}</header>
      <p class="hook">${hook}</p>
      ${E.goals(t.b, t.type) ? bestBox(E.goals(t.b, t.type)[2].gain, "한 달 안에 여기까지 오를 확률") : ""}
      ${big ? `<p>한 달 안에 20% 넘게 오를 확률은 <b class="up">${whole(x.jump)}%</b>예요.</p>` : oddsBar(x.odds, "한 달 뒤 오를 확률", "내릴 확률")}
      <div data-hope></div>${goalRows(t)}${chartGood(t)}
      <p>${amount}</p>
      <p class="sub">${held || !z.pos ? "" : `빠질 때는 ${usd(z.pos.stop)} 아래로 끝난 다음 날 팔면 돼요. `}한 달 안에 10% 넘게 빠질 확률은 ${whole(x.drop)}%예요.</p>${near(t) ? `<p class="warn">${nearText(t)}${held ? "" : " 발표를 보고 사도 늦지 않아요."}</p>` : ""}
      <div class="acts"><button type="button" class="primary" data-detail="${esc(t.ticker)}">자세히 보기</button></div>${goalNote()}</div>`);
    if (E.goals(t.b, t.type)) hopeChart($("#pick [data-hope]"), t);
  }

  function calc(t, p) {
    const b = t.b, i = b.n - 1, { mine, c, account, ...z } = plan(t, p);
    if (!account) return `<p class="sub">환율을 받지 못해 계산할 수 없어요. 계좌 설정에서 단위를 달러로 바꿔주세요.</p>`;
    if (!(p > 0)) return `<p class="sub">살 가격을 넣어주세요.</p>`;
    const base = `<p class="sub">${mine ? "내 계좌" : "예시 계좌"} ${accountName(c)}, 한 번에 ${riskText(c.risk)}까지 잃는 설정 기준. <button type="button" class="link inline" data-open="settings">${mine ? "바꾸기" : "내 금액 넣기"}</button></p>`;
    const add = q => `<div class="acts"><button type="button" class="primary" data-add="${esc(t.ticker)}" data-price="${p}" data-qty="${q}">샀으면 내 주식에 추가</button></div>`;
    // 이미 가진 주식까지 합쳐 한도를 넘는지
    const heat = risk => {
      const after = ((mine && !demo ? sum(views, v => v.risk || 0) : 0) + risk) / account, limit = c.risk * E.RULES.indexRiskMultiple;
      return after > limit ? `<p class="warn">이만큼 사면 계좌 전체 위험이 ${share(after)}로 한도 ${share(limit, 0)}를 넘어요. 수량을 줄이거나 다음 기회를 기다리세요.</p>` : "";
    };
    const r = (a, z, s = "") => `<div><span>${a}</span><span>${z}${s ? ` <small>${s}</small>` : ""}</span></div>`;
    if (t.type === "index") {
      const s = z.s, q = z.qty;
      return `<div class="box"><p class="big">${shares(q)}까지 <small>${money(q * p)}, 계좌의 ${share(q * p / account, 0)}</small></p>
        <div class="rows">${r("이 수량은", s.full ? "평소 수량" : "이미 절반으로 줄인 수량", s.decidedOn ? `${day(s.decidedOn)} 판정` : "")}${r("다음 점검", day(s.nextCheck) + " 종가")}${t.b.profile.fear ? r("공포지수 VIX", commas(b.vix[i] || 0, 1), `${t.b.profile.fear} 넘으면 전부 보유`) : ""}${r("하락장(−30%)이 오면", money(-q * p * E.RULES.indexStress), `계좌의 ${share(q * p * E.RULES.indexStress / account)}`)}</div>
        ${heat(z.danger)}${add(q)}</div>${base}`;
    }
    const { e, pos } = z;
    if (!(z.qty > 0)) return `<p class="sub">이 가격으로는 계산할 수 없어요.</p>`;
    const why = e.quiet ? `${day(b.earnings || b.d[i])} 실적 발표가 코앞이라 지금은 <b>기다리는 구간</b>이에요. 발표를 보고 나서 사세요.` : !e.ok ? `지금은 <b>기다리는 구간</b>이에요. ${e.ma ? `종가가 50일선(${usd(e.ma)}) 위로 올라온 다음 사세요.` : "상장한 지 50거래일이 안 돼 추세를 볼 수 없어요."}`
      : e.short ? `상장 ${b.n}거래일째라 200일선이 없어요. 데이터가 쌓일 때까지 <b>절반 수량</b>만 사요.`
      : e.below ? `200일선(${usd(e.trend)}) 아래라 <b>절반 수량</b>만 사요.`
      : e.market ? "이 종목은 50일선과 200일선 위지만 나스닥100이 200일선 아래라 <b>절반 수량</b>만 사요." : "50일선과 200일선 위라 <b>정상 수량</b>으로 살 수 있어요.";
    return `<p>${why}</p><div class="box"><p class="big">${shares(z.qty)}까지${e.ok ? "" : " <small>(살 수 있을 때 기준)</small>"} <small>${money(z.cost)}, 계좌의 ${share(z.weight)}</small></p>
      <div class="rows">${e.size < 1 ? r("이 수량은", "이미 절반으로 줄인 수량") : ""}${r("이익으로 끝날 확률", freshWin(), "규칙대로 팔 때")}${r("첫 손절선", usd(pos.stop), pct(pos.stop / p - 1))}${r("비상 주문", usd(E.emergencyOf(pos)), pct(E.emergencyOf(pos) / p - 1))}${r("1차 목표", usd(pos.target), pct(pos.target / p - 1))}${r("틀렸을 때 손실", money(-z.loss), `계좌의 ${share(z.lossPct)}`)}</div>
      ${heat(z.danger)}${add(z.qty)}</div>
      <p class="sub">하루 평균 ${share(e.atrPct)}씩 흔들리는 종목이라 손절선을 그 ${E.RULES.stopATR}배 거리에 둬요.</p>${base}`;
  }

  function proof(t, years) {
    const b = t.b, box = $("#proof"), risk = cfg().risk;
    if (b.n < 300) {
      box.innerHTML = glue(`<p>상장한 지 ${b.n}거래일이라 이 종목 기록만으로는 확인할 수 없어요. 대신 대형 신규 상장주 24개의 첫 500거래일에 같은 규칙을 넣어봤어요.</p>
        <p class="line">손절한 뒤 20거래일 안에 매수가로 돌아온 비율은 <b>45%에서 ${share(E.FRESH_BACK, 0)}</b>로 줄었고, 한 번 살 때 평균 수익은 +2.3%에서 +3.8%가 됐어요. 다만 종목별로는 −11%에서 +33%까지 갈려서, 이 평균을 기대하면 안 돼요.</p>`);
      return;
    }
    const tabs = `<fieldset class="choice years"><legend class="sr">기간</legend>${[1, 3, 5].map(y => `<label><input type="radio" name="years" value="${y}"${y === years ? " checked" : ""}>${y}년</label>`).join("")}</fieldset>`;
    const isIndex = t.type === "index", a = isIndex ? E.indexAccount(b, years) : E.account(b, years, risk), hold = E.hold(b, years, a.d[0]);
    const table = `<div class="legend"><span><i class="ln b-new"></i>규칙대로${isIndex ? "" : ` (한 번에 ${riskText(risk)} 위험)`}</span><span><i class="ln b-old"></i>그냥 보유</span></div><div data-chart></div>
      <div class="rows"><div><span>수익 <small>배당 제외</small></span><span>규칙 ${pct(a.total)} · 보유 ${pct(hold.total)}</span></div><div><span>가장 크게 빠졌을 때</span><span>규칙 ${pct(a.mdd)} · 보유 ${pct(hold.mdd)}</span></div></div>`;
    if (isIndex) {
      box.innerHTML = `${tabs}${table}<p class="line">${years}년 동안 비중을 ${a.switches}번 바꿨어요. 기대할 건 수익이 아니라 <b>덜 빠지는 것</b>이에요. QQQ를 2010년부터 통째로 보면 그냥 들고 있는 쪽이 조금 더 벌었어요.</p>`;
    } else {
      const now = E.replay(b, years), was = E.replay(b, years, E.legacyTradeFrom);
      const pair = (label, k) => `<div class="pair"><p>${label}</p>${[["b-old", was[k]], ["b-new", now[k]]].map(([c, v]) => `<div><i class="${c}" style="width:${(v || 0) * 80}%"></i>${v == null ? "없음" : share(v, 0)}</div>`).join("")}</div>`;
      box.innerHTML = `${tabs}<p class="line">최근 ${years}년, 매일 샀다고 치고(${commas(now.n, 0)}번) 파는 규칙만 바꿔 비교했어요.</p>
        <div class="legend"><span><i class="b-old"></i>예전 규칙 (−8% 손절)</span><span><i class="b-new"></i>새 규칙</span></div>
        ${pair("손절했는데 20거래일 안에 매수가로 돌아온 비율", "regret")}${pair("한때 +5% 넘게 벌다가 손실로 끝난 비율", "flip")}${pair("이익으로 끝난 비율", "win")}
        <p class="sub">새로 살 때 보여주는 '이익으로 끝날 확률 ${freshWin()}'는 종목 38개의 2010년 이후 기록으로 낸 값이에요. 이 종목의 최근 ${years}년은 ${share(now.win, 0)}였어요.</p>
        <div class="rows"><div><span>평균 수익</span><span>예전 ${pct(was.avg)} · 새 규칙 ${pct(now.avg)}</span></div><div><span>가장 나빴던 거래</span><span>예전 ${pct(was.worst, 0)} · 새 규칙 ${pct(now.worst, 0)}</span></div></div>
        <p class="line">${now.worst < was.worst ? "손절선이 먼 만큼 한 번에 더 크게 빠질 수 있어요. 그래서 <b>수량을 줄여서</b> 잃는 돈을 맞춰요. " : ""}실제 계좌로 굴리면 이렇게 돼요.</p>
        ${table}<p class="line">${years}년 동안 ${a.trades.length}번 거래했어요. ${a.total < hold.total ? `이 규칙이 돈을 더 벌어주진 않았어요. 대신 가장 크게 빠진 폭이 ${pct(hold.mdd, 0)}에서 ${pct(a.mdd, 0)}로 줄었고, 대부분은 적게 산 덕분이에요.` : `수익도 지키고 낙폭도 ${pct(hold.mdd, 0)}에서 ${pct(a.mdd, 0)}로 줄었어요.`}</p>`;
    }
    curveChart(box.querySelector("[data-chart]"), a, hold);
    box.querySelector(".years").onchange = e => proof(t, +e.target.value);
  }

  // ── 옮기기: 폰 ↔ PC ────────────────────────────────────
  const pack = o => btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(o)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const unpack = s => JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0))));
  // 예전 백업(보유종목 배열)과 새 백업(전체)을 모두 받는다
  function parseBackup(o) {
    const n = Array.isArray(o) ? { holdings: holdingsOf(o) } : { holdings: holdingsOf(o.holdings), closed: closedOf(o.closed), settings: settingsOf(o.settings) };
    return n.holdings.length || (n.closed && n.closed.length) ? n : null;
  }
  function importSheet(n) {
    openSheet("이 기기로 가져오기", `<p>주식 ${n.holdings.length}개${n.closed && n.closed.length ? `, 지난 거래 ${n.closed.length}개` : ""}를 가져와요.${S.holdings.length ? ` <b>지금 이 기기에 있는 주식 ${S.holdings.length}개는 지워져요.</b>` : ""}</p>
      ${/KAKAOTALK/i.test(navigator.userAgent) ? `<p class="warn">지금은 카카오톡 안에서 열린 화면이라 여기로 가져오면 홈 화면 앱에는 안 보여요. 링크를 복사해 앱의 '다른 기기로 옮기기'에 붙여넣으세요.</p>` : ""}
      <div class="acts"><button type="button" class="primary" id="doImport">가져오기</button><button type="button" data-close>취소</button></div>`);
    $("#doImport").onclick = () => { Object.assign(S, n); sheet.close(); save("가져왔어요"); };
  }
  function moveSheet() {
    const canLink = /github\.io$|^localhost$|^127\./.test(location.hostname), text = JSON.stringify(S);
    openSheet("다른 기기로 옮기기", `<p>보유 내역은 이 기기에만 있어요. 복사해서 카카오톡 '나와의 채팅'으로 보낸 다음, 받는 기기에서 이 화면을 열어 아래 '가져오기' 칸에 붙여넣으세요.</p>
      <p class="sub">${canLink ? "PC에서는 링크를 바로 눌러도 돼요. " : ""}보유 내역이 그대로 들어 있으니 남에게는 보내지 마세요.</p>
      <div class="acts">${canLink ? `<button type="button" class="primary" id="copyLink">링크 복사</button>` : ""}<button type="button" id="copyText">내용 복사</button></div>
      <h3>가져오기</h3><form><label class="full" for="f-paste">복사한 내용 붙여넣기<textarea id="f-paste" rows="4"></textarea></label><p class="warn" role="alert" hidden>내용을 읽지 못했어요. 처음부터 끝까지 복사했는지 확인해 주세요.</p><button class="full">가져오기</button></form>`);
    const copy = async s => {
      try { await navigator.clipboard.writeText(s); toast("복사했어요"); }
      catch { const a = $("#f-paste"); a.value = s; a.select(); toast("아래 칸의 내용을 길게 눌러 복사하세요"); }
    };
    if (canLink) $("#copyLink").onclick = () => copy(`${location.origin}${location.pathname}#p=${pack(S)}`);
    $("#copyText").onclick = () => copy(text);
    const f = sheet.querySelector("form");
    f.onsubmit = e => {
      e.preventDefault();
      let n = null;
      const s = $("#f-paste").value.trim();
      try { n = parseBackup(s.includes("#p=") ? unpack(s.split("#p=")[1]) : JSON.parse(s)); } catch { /* 아래에서 안내 */ }
      if (n) importSheet(n); else f.querySelector("[role=alert]").hidden = false;
    };
  }
  function importFromLink() {
    if (!location.hash.startsWith("#p=")) return;
    let n = null;
    try { n = parseBackup(unpack(location.hash.slice(3))); } catch { /* 잘린 링크 */ }
    history.replaceState(null, "", location.pathname + location.search);
    if (n) importSheet(n); else toast("링크가 잘려서 읽지 못했어요");
  }

  // ── 누르기 ────────────────────────────────────────────
  let toastTimer;
  function toast(s) {
    const el = $("#toast");
    el.textContent = s; el.classList.add("on");
    clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove("on"), 2600);
  }
  // ── 탭 ────────────────────────────────────────────────
  const TABS = ["today", "crisis"], scrolled = {};
  let tab = "today";
  function showTab(name) {
    scrolled[tab] = scrollY; tab = name;
    for (const t of TABS) {
      const on = t === name, b = $(`#t-${t}`);
      $(`#p-${t}`).hidden = !on; b.setAttribute("aria-selected", on); b.tabIndex = on ? 0 : -1;
    }
    scrollTo(0, scrolled[name] || 0);
  }
  $(".tabs").onkeydown = e => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    showTab(TABS[1 - TABS.indexOf(tab)]); $(`#t-${tab}`).focus();
  };
  document.addEventListener("click", e => {
    const go = e.target.closest("[data-tab]");
    if (go) return showTab(go.dataset.tab);
    if (e.target === sheet || e.target.closest("[data-close]")) return sheet.close();
    const b = e.target.closest("[data-open],[data-act],[data-detail],[data-add],[data-find],[data-go]");
    if (!b || !DATA.list.length) return;
    const d = b.dataset, i = +d.i;
    if (d.go) return document.getElementById(d.go).scrollIntoView();
    if (d.find) return find(d.find);
    if (d.detail) return detail(d.detail);
    if (d.add) return editForm(-1, { ticker: d.add, entry: +d.price, qty: +d.qty });
    if (d.open) return { add: () => editForm(), settings: settingsForm, move: moveSheet }[d.open]();
    const todo = "todo" in d ? views[i].todo : null;
    if (d.act === "sell") sellForm(i, todo);
    else if (d.act === "buy") buyForm(i, todo);
    else if (d.act === "edit") editForm(i);
    else if (d.act === "closed") closedSheet(i);
    else if (d.act === "restart") {
      const b = views[i].t.b;
      S.holdings[i] = { ...views[i].h, restart: b.d[b.n - 1], stop: 0, target: 0, kept: false };
      save("지금 종가 기준으로 손절선을 다시 잡았어요");
    } else if (d.act === "eve") { const v = views[i]; S.holdings[i] = { ...v.h, eve: v.t.b.earnings }; save("알겠어요. 이번 실적은 그대로 들고 갈게요"); }
    else if (d.act === "skip") { const v = views[i]; S.holdings[i] = { ...v.h, ...(v.s ? { done: v.s.since } : { kept: true }) }; save("알겠어요. 다시 묻지 않을게요"); }
  });

  async function start() {
    try { await load(); render(); }
    catch (err) {
      console.error(err);
      if (!DATA.list.length) { $("#headline").textContent = "데이터를 불러오지 못했어요"; $("#asof").textContent = "인터넷 연결을 확인하고 새로고침해 주세요."; }
    }
  }
  // 폰에서 앱을 다시 열었을 때 어제 화면이 그대로 있지 않게
  document.addEventListener("visibilitychange", () => { if (!document.hidden && Date.now() - loadedAt > 6e5 && !sheet.open) start(); });
  addEventListener("storage", () => { readStore(); render(); need(S.holdings.map(h => h.ticker)).then(more => more && render()); });

  readStore();
  start().then(importFromLink);
})();
