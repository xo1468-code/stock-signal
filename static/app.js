/* 화면. 매매 계산은 engine.js, 강의 숫자는 study.js, 글자와 시간은 note.js가 하고, 여기서는 보여주기와 이 기기에 저장하기만 한다. */
(() => {
  "use strict";
  const E = window.Engine, L = window.Study, { commas, price, usd, pct, share, shares, nth, sign, PERCENT, josa, market, when, night, londonTime, sellTime, why, make } = window.Note;
  const RUN_URL = "https://github.com/xo1468-code/stock-signal/actions/workflows/update.yml";
  const LIST_URL = "https://github.com/xo1468-code/stock-signal/edit/main/watchlist.txt";
  const SECRET_URL = "https://github.com/xo1468-code/stock-signal/settings/secrets/actions";
  const SAMPLE = { account: 5000, currency: "KRW", risk: 0.01 };   // 예시 화면: 5,000만원, 1회 위험 1%
  const RISKS = [[0.005, "안전"], [0.01, "보통"], [0.02, "적극"]];

  // ── 글자 만들기 ───────────────────────────────────────
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const num = v => +String(v ?? "").replace(/[,\s$]/g, "") || 0;
  const sum = (xs, f) => (xs || []).reduce((s, x) => s + f(x), 0);
  const glue = html => html.replace(/%(?=[가-힣])/g, PERCENT);
  const tone = v => v >= 0.0005 ? "up" : v <= -0.0005 ? "down" : "";   // 0.0%로 보이는 값은 무채색
  const whole = p => Math.round(p * 100);
  // 확률 막대. 가운데 눈금이 반반(50%)이고, 더 그럴듯한 쪽을 진하게 칠한다
  const oddsBar = (p, win, lose, cls = "") => `<span class="odds ${cls} ${whole(p) > 50 ? "win" : whole(p) < 50 ? "lose" : ""}"><span><span>${win} <b>${whole(p)}${PERCENT}</b></span><span>${lose} <b>${100 - whole(p)}${PERCENT}</b></span></span><span class="track" aria-hidden="true"><i style="width:${whole(p)}%"></i><i></i></span></span>`;
  const day = d => window.Note.day(d, DATA.date);
  const month = d => d.slice(0, 7).replace("-", ".");
  const todayKst = () => new Date(Date.now() + 9 * 36e5).toISOString().slice(0, 10);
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
    done: date(h.done), kept: !!h.kept, restart: date(h.restart), eve: date(h.eve),   // 처리한 월말 판정 / 첫 목표에서 안 팔기로 함 / 이날 종가부터 새로 관리 / 처리한 실적 발표일
    ref: num(h.ref),   // 저장할 때 받은 산 날의 종가. 나중에 달라지면 주식이 나뉘거나 합쳐진 것이다
    first: num(h.first), last: date(h.last), plan: Array.isArray(h.plan) && h.plan.length === 2 ? h.plan.map(q => Math.max(0, num(q))) : [],   // 나눠 사기: 1차 가격(나눠 산 개별주만) / 마지막으로 더 산 날 / 앞으로 살 [2차, 3차] 수량
    planned: date(h.planned), keep: Math.max(0, num(h.keep)),   // 실전 계획을 세운 날 / 그때 정한, 가장 많이 가질 수량(0이면 안 정함)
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
  const store = () => { for (const k of Object.keys(S)) localStorage.setItem(k, JSON.stringify(S[k])); };
  function save(msg) {
    try {
      store();
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist();   // 브라우저가 알아서 지우지 않게 부탁
      if (msg) toast(msg);
    }
    catch { toast("저장하지 못했어요. 브라우저 저장소가 막혀 있어요"); }
    render();
    need(S.holdings.map(h => h.ticker)).then(more => { if (settle() || more) render(); });
  }
  // 주식이 나뉘거나(분할) 합쳐지면(병합) 지난 시세가 통째로 바뀐다. 산 가격과 수량도 같이 맞추지 않으면 −90% 손실과 가짜 매도 신호가 나온다.
  // 1주가 2주, 10주처럼 딱 나뉜 주식만 여기서 맞춘다. 합쳐졌거나 3배 상품이면 정확한 수량을 알 수 없어서 look()이 직접 고쳐달라고 한다
  function settle() {
    const was = JSON.stringify(S.holdings), said = [], fit = v => +v.toFixed(4);
    for (const h of S.holdings) {
      const t = DATA.map.get(h.ticker), c = t && t.b ? E.closeOn(t.b, h.date) : 0;
      if (!c) continue;
      const r = E.splitSince(h, t.b);
      if (r > 1 && Number.isInteger(r) && t.type !== "lever") {
        Object.assign(h, { entry: fit(h.entry / r), qty: fit(h.qty * r), stop: fit(h.stop / r), target: fit(h.target / r), first: fit(h.first / r), plan: h.plan.map(q => fit(q * r)), sold: h.sold.map(s => ({ ...s, qty: fit(s.qty * r), price: fit(s.price / r) })) });
        said.push(`${t.name} 1주가 ${r}주로 나뉘어서 산 가격과 수량을 맞췄어요`);
      }
      else if (r !== 1) continue;
      h.ref = c;
    }
    if (JSON.stringify(S.holdings) === was) return false;
    try { store(); } catch { /* 저장이 막힌 브라우저. 다음에 열 때 다시 맞춘다 */ }
    if (said.length) toast(said.join(". "));
    return said.length > 0;
  }
  let demo = false;
  const cfg = () => demo && !S.settings.account ? SAMPLE : { currency: "KRW", risk: 0.01, ...S.settings };
  const inUsd = c => !c.account ? 0 : c.currency === "KRW" ? DATA.usdkrw ? c.account * 1e4 / DATA.usdkrw : 0 : c.account;
  const riskText = r => share(r, r * 100 % 1 ? 1 : 0);
  const accountName = c => c.currency === "KRW" ? commas(c.account, 0) + "만원" : "$" + commas(c.account, 0);

  // ── 데이터 ────────────────────────────────────────────
  // list = 화면에 늘 보이는 관심종목, cands = 추천 후보의 확률만 담은 요약, map = 시세까지 받은 종목
  let DATA = { list: [], cands: [], search: [], lever: [], map: new Map(), usdkrw: null }, loadedAt = 0;
  const get = async f => { const r = await fetch(`data/${encodeURIComponent(f)}.json`, { cache: "no-cache" }); if (!r.ok) throw new Error(r.status); return r.json(); };
  async function read(t, market) {
    try { const d = await get(t.ticker); return { ...t, live: d.live, events: d.events, b: E.prepare(d.bars, { ticker: t.ticker, market, events: d.events }) }; }
    catch { return { ...t, error: "데이터를 불러오지 못했어요" }; }
  }
  async function load() {
    const soft = (f, none) => get(f).catch(() => none);   // 없어도 되는 파일
    const [index, market, cands, names, lever, pulse] = await Promise.all([get("index"),
      soft("market", null),      // 없으면 가격만으로 판단한다
      soft("candidates", []),    // 없으면 관심종목 안에서만 추천한다
      soft("search", []),        // 없으면 관심종목과 추천 후보만 찾을 수 있다
      soft("lever", []),         // 없으면 '하루'에서 개별주만 보여준다
      soft("pulse", null)]);     // 없으면 '오늘의 시장'에 분위기만 나온다
    const list = await Promise.all(index.tickers.map(t => t.error ? t : read(t, market)));
    const search = names.map(([ticker, name, alias, type, of, us]) => ({ ticker, name, alias, type, of, us: !!us }));
    for (const t of [...list, ...cands]) if (!search.some(s => s.ticker === t.ticker)) search.push({ ticker: t.ticker, name: t.name, alias: "", type: t.type });
    DATA = { ...index, market, list, cands, search, pulse, lever, map: new Map(list.map(t => [t.ticker, t])), date: list.map(t => t.b ? t.b.d[t.b.n - 1] : "").sort().pop() };
    loadedAt = Date.now();
    await need(S.holdings.map(h => h.ticker));
    settle();
  }
  // 관심종목이 아닌 종목의 시세는 필요할 때(추천됐거나 찾았거나 갖고 있을 때)만 받는다. 새로 받은 게 있으면 true
  async function need(tickers) {
    tickers = tickers.flatMap(x => [x, (DATA.search.find(s => s.ticker === x) || {}).of || x]);   // 3배 상품은 원래 주식도 같이
    const D = DATA, all = [...D.cands, ...D.search.filter(s => !D.cands.some(c => c.ticker === s.ticker))];
    const xs = all.filter(c => tickers.includes(c.ticker) && !D.map.has(c.ticker));
    for (const t of await Promise.all(xs.map(({ ticker, name, type, of, us }) => read({ ticker, name, type, of, us }, D.market)))) D.map.set(t.ticker, t);
    return xs.length > 0 && D === DATA;
  }

  // 원화로 번 돈: 산 돈은 산 날, 판 돈은 판 날, 남은 주식은 지금 환율로 바꾼다. 증권사 앱의 원화 손익과 같은 방식이다
  const rateOn = d => { const m = DATA.market; return m && m.krw && d >= m.d[0] ? m.krw[m.d.filter(x => x <= d).length - 1] || 0 : 0; };
  function inWon(h, left, px) {
    const at = rateOn(h.date), now = DATA.usdkrw;
    if (demo || !at || !now || cfg().currency !== "KRW") return null;
    const cost = h.qty * h.entry, usd = sum(h.sold, s => s.qty * s.price) + left * px - cost;
    const pl = (sum(h.sold, s => s.qty * s.price * (rateOn(s.date) || now)) + left * px * now - cost * at) / now;   // 지금 환율로 나눈 달러 값이라 money()에 그대로 넣는다
    return Math.abs(pl - usd) * now < 1e4 || Math.abs(pl - usd) < cost * 0.01 ? null   // 1만원이나 1%가 안 되는 차이는 말하지 않는다
      : { pl, why: `1달러가 산 날 ${commas(at, 0)}원, ${left ? `지금 ${commas(now, 0)}` : `판 날 ${commas(rateOn(h.sold[h.sold.length - 1].date) || now, 0)}`}원이에요.` };
  }
  const wonLine = w => w ? `<p class="sub">환율까지 넣으면 <b>${money(w.pl, true)}</b>. ${w.why}</p>` : "";

  // ── 주식 하나의 상태와 할 일 ─────────────────────────
  // 상태와 할 일의 종류는 engine.js의 check()가 정하고(아침 알림도 같은 계산을 쓴다), 여기서는 문장과 버튼만 붙인다
  const { thirdOf, halfOf } = E;
  // 나눠 팔 수량. 실전 계획에서 줄이기로 했으면 줄인 뒤의 수량으로 센다
  const slim = v => v.h.keep > 0 && v.h.keep < v.left ? v.h.keep : 0, halfNow = v => halfOf(slim(v) || v.left), thirdNow = v => thirdOf(slim(v) || v.size);
  function look(h, i) {
    const t = DATA.map.get(h.ticker), v = { ...E.check(h, t, t && DATA.map.get(t.of)), i, name: t ? t.name : h.ticker };
    if (v.cost) v.won = inWon(h, v.left, v.px);
    if (v.todo) { const at = v.x && !v.t.us ? londonTime() : sellTime(); v.todo = { ...v.todo, at: at.head, ...SAY[v.todo.kind](v, at) }; }
    return v;
  }
  const SAY = {
    fix: v => ({
      act: "edit", label: "가격과 수량 고치기", urgent: true, head: `${v.name}, 가격과 수량 고치기`,
      why: "주식을 합치거나 나누는 일(병합·분할)이 있었어요. 가진 돈은 그대로인데 1주 가격과 수량이 바뀌어요. 증권사 앱에 나온 평균 가격과 수량으로 고쳐주세요. 이미 맞으면 저장만 누르세요.",
    }),
    date: v => ({
      act: "edit", label: "매수일 넣기", alt: ["restart", "오늘부터 새로 보기"], head: `${v.name}, 매수일 넣기`,
      why: "매수일이 없는 주식이에요. 매수일을 넣어야 파는 가격을 계산할 수 있어요. 기억나지 않으면 오늘 가격부터 새로 봐도 돼요.",
    }),
    // 하루 이상 지난 신호: 이미 팔았으면 기록, 아직이면 "지금 없다면 새로 살 자리인가"로 다시 판단한다
    late: (v, at) => ({
      rate: SELL, short: v.x ? "매도 신호가 이미 지났어요" : "매도 신호가 이미 지난 주식이 있어요", urgent: true, act: "sell", label: "매도 기록", alt: ["restart", "오늘부터 새로 보기"], head: `${v.name}, 지난 매도 신호 확인`,
      why: v.x ? `${fell(v)} 이때가 파는 자리였어요. 팔았다면 기록해 주세요. 아직 들고 있다면, ${E.entryState(v.u.b).ok
        ? `지금은 ${v.u.name} 흐름이 다시 좋아졌으니 오늘 가격부터 새로 봐도 돼요.`
        : `${josa(v.u.name, "이가")} 아직 새로 살 자리가 아니에요(${rateBuy(v.u)[1]}). ${at.text} 전부 파는 쪽을 권해요.`}`
        : `${day(v.m.signal.date)}에 매도 신호가 나왔던 주식이에요. 팔았다면 기록해 주세요. 아직 들고 있다면, ${E.entryState(v.t.b).ok
          ? "지금은 새로 사도 되는 자리니 지금 가격에 산 셈 치고 파는 가격을 새로 정해서 이어가도 돼요."
          : `지금은 새로 살 자리가 아니에요(${rateBuy(v.t)[1]}). 규칙은 ${at.text} 파는 쪽이에요.`}`,
    }),
    sell: (v, at) => {
      const s = (v.x || v.m).signal, back = backOdds(v), comeback = back == null ? "" : ` 버텨서 한 달 안에 본전이 된 건 지난 기록에서 100번 중 ${whole(back)}번이었어요.`;
      return {
        rate: SELL, urgent: true, act: "sell", label: "매도 기록", head: `${v.name}, ${at.head} 전부 팔기`,
        short: v.x ? `${josa(v.u.name, "이가")} 가장 높았던 때보다 ${share(v.x.drop, 0)} 넘게 내려왔어요` : s.type === "emergency" ? "비상 주문 가격까지 내려갔어요" : s.stage > 1 ? "번 돈을 지키려고 정한 가격 아래로 마감했어요" : "정해둔 파는 가격 아래로 마감했어요",
        why: v.x ? `${fell(v)} ${at.text} ${shares(v.left)}를 전부 파세요.`
          : s.type === "emergency"
            ? `${day(s.date)} 비상 주문 가격 ${usd(s.line)}까지 내려갔어요. 걸어둔 주문이 팔렸으면 기록하고, 안 걸어뒀다면 ${at.text} ${shares(v.left)}를 전부 파세요.${comeback}`
            : `${day(s.date)} ${usd(s.close)}로 마감했어요. 정해둔 파는 가격 ${usd(s.line)}보다 아래예요. ${at.text} ${shares(v.left)}를 전부 파세요.${comeback}`,
      };
    },
    touch: v => ({
      rate: SELL, short: "비상 주문 가격까지 내려갔어요", urgent: true, act: "sell", label: "매도 기록", head: `${v.name}, 비상 주문 확인`,
      why: `지금 가격이 비상 주문 가격 ${usd(v.m.emergency)} 아래로 내려왔어요. 걸어둔 주문이 팔렸는지 증권사 앱에서 확인하세요.`,
    }),
    eve: (v, at) => ({
      rate: ["절반 매도", "b-sell"], short: "실적 발표에서는 위아래 어느 쪽으로든 크게 튀어요", urgent: true, act: "sell", label: "매도 기록", alt: ["eve", "그대로 둘게요"], head: `${v.name}, ${at.head} 절반 매도`,
      why: v.x ? `${day(v.u.b.earnings)} 미국장이 끝나면 ${v.u.name} 실적이 나와요. 3배 상품은 하룻밤에 크게 튈 수 있어요. ${at.text} ${shares(v.todo.qty)}를 팔고 절반만 들고 넘어가세요.`
        : `${day(v.todo.date)} 미국장이 끝나면 실적이 나와요. 지금 수익이 ${pct(v.t.b.c[v.t.b.n - 1] / v.m.entry - 1)}인데, 실적 다음 날에는 평균 ${share(v.t.b.profile.cushion, 0)}쯤 움직였어요. 한 번에 크게 빠질 수 있어요. ${at.text} ${shares(v.todo.qty)}를 팔고 절반만 들고 넘어가세요.`,
    }),
    gain: (v, at) => ({
      rate: ["절반 매도", "b-sell"], short: `${share(E.X3.take, 0)} 넘게 올랐어요. 절반만 팔아 이익을 챙기세요`, act: "sell", label: "매도 기록", alt: ["skip", "안 팔고 둘게요"], head: `${v.name}, ${at.head} 절반 매도`,
      why: `${v.h.restart ? "새로 보기 시작한" : "산"} 가격보다 ${share(E.X3.take, 0)} 높은 ${usd(v.goal)}까지 올랐어요. ${at.text} ${shares(v.todo.qty)}만 팔아 이익을 챙기고, 나머지는 그대로 두세요.`,
    }),
    // 실전 계획에서 지금보다 적게 갖기로 정했다
    trim: (v, at) => ({
      rate: ["일부 매도", "b-sell"], short: "정한 수량보다 많이 갖고 있어요", act: "sell", label: "매도 기록", alt: ["keep", "그대로 둘게요"], head: `${v.name}, ${at.head} ${shares(v.todo.qty)} 팔기`,
      why: `실전 계획에서 ${shares(v.h.keep)}만 갖기로 정했어요. 지금 ${shares(v.left)}니까 ${at.text} ${shares(v.todo.qty)}를 파세요.`,
    }),
    third: v => ({
      rate: ["1/3 매도", "b-sell"], short: "첫 목표까지 올랐어요. 1/3만 팔아 이익을 챙기세요", act: "sell", label: "매도 기록", alt: ["skip", "안 팔고 둘게요"], head: `${v.name}, 1/3 팔렸는지 확인`,
      why: `${day(v.m.targetDate)}에 첫 목표 ${usd(v.m.target)}까지 올랐어요. 걸어둔 ${shares(v.todo.qty)}가 팔렸으면 기록해 주세요. 남은 주식의 파는 가격은 본전 위로 올려뒀어요.`,
    }),
    half: (v, at) => ({
      rate: ["절반 매도", "b-sell"], short: DIP, act: "sell", label: "매도 기록", alt: ["skip", "그대로 둘게요"], head: `${v.name}, 절반으로 줄이기`,
      why: `${day(v.s.since)} 월말 가격이 200일 평균 아래로 내려왔어요. ${at.text} ${shares(v.todo.qty)}를 팔아 절반만 남기세요. 급하진 않아요. ${day(v.s.nextCheck)} 점검 전까지만 하면 돼요.`,
    }),
    // 나눠 사기의 다음 차례. 개별주는 정해둔 가격 아래로 마감했을 때, 지수는 한 달이 지났을 때
    add: (v, at) => {
      const { steps, qty, line } = v.todo, k = nth(steps), b = v.t.b, was = (v.m || v.h).entry;
      return {
        rate: [`${k} 매수`, "b-buy"], short: v.s ? "한 달에 한 번, 나눠 사는 날이에요" : `정해둔 ${k} 가격까지 내려왔어요`, act: "buy", label: "매수 기록", alt: ["stop", "안 살게요"], head: `${v.name}, ${at.head} ${k} 매수`,
        why: v.s ? `지난번에 산 지 한 달이 지났어요. ${at.text} ${shares(qty)}를 더 사세요. 하루이틀 늦어도 괜찮아요.`
          : `${usd(b.c[b.n - 1])}로 끝나서 정해둔 ${k} 가격 ${usd(line)} 아래로 내려왔어요. ${at.text} ${shares(qty)}만 더 사세요. 평균 가격이 ${usd((was * v.left + v.px * qty) / (v.left + qty))}쯤으로 내려가요.`,
      };
    },
    refill: (v, at) => ({
      rate: ["다시 매수", "b-buy"], act: "buy", label: "매수 기록", alt: ["skip", "그대로 둘게요"], head: `${v.name}, 다시 채우기`,
      why: `${day(v.s.since)} ${v.s.fear ? `월말 공포지수가 ${v.t.b.profile.fear}을 넘었어요. 이럴 때 산 결과가 가장 좋았어요.` : "월말 가격이 200일 평균 위로 올라왔어요."} 줄였던 ${shares(v.todo.qty)}를 ${at.text} 다시 사세요.`,
    }),
  };
  // 3배 상품: 파는 신호는 원래 주식의 종가로, 파는 곳은 런던(SOXL은 미국)
  const fell = ({ x, u }) => `${day(x.signal.date)}에 ${josa(u.name, "이가")} ${usd(x.signal.close)}로 마감했어요. 산 뒤 가장 높았던 ${usd(x.top)}에서 ${share(1 - x.signal.close / x.top, 0)} 내려왔어요.`;

  // 팔고 나면 바로 오를까 봐 걱정될 때: 방금 첫 손절선에 걸린 주식이 한 달 안에 매수가를 회복할 확률.
  // 손절선을 직접 정했거나 새로 관리하는 주식은 기록과 조건이 달라서 말하지 않는다
  function backOdds({ h, t, m, base }) {
    const s = m && m.signal;
    if (!s || s.stage > 1 || s.date < t.b.d[t.b.n - 1] || base !== h || h.stop > 0) return null;
    return (t.back ??= {})[h.first > 0] ??= E.backOdds(t.b, h.first > 0);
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
        const z = E.buyPlan({ account, risk: c.risk, price: entry, atr: b.atr[i - 1], size: E.entryAt(b, i - 1).size }), buys = E.walk(b, i - 1, z.split ? E.SPLIT.parts : [1]).buys;
        const got = z.steps.slice(0, buys.length).map((x, k) => ({ qty: x.qty, ...buys[k] })), last = got[got.length - 1];
        h.qty = +sum(got, x => x.qty).toFixed(2); h.entry = +(sum(got, x => x.qty * x.px) / h.qty).toFixed(4);
        if (z.split) Object.assign(h, { first: entry, last: got.length > 1 ? b.d[last.i] : "", plan: [1, 2].map(k => k < got.length || !z.steps[k] ? 0 : z.steps[k].qty) });
        const m = E.manage(b, h);
        if (m.targetHit && thirdOf(h.qty)) h.sold = [{ date: m.targetDate, qty: thirdOf(h.qty), price: m.target }];
      }
      if (h.qty > 0) out.push(h);
    }
    return out;
  }

  // ── 화면 그리기 ───────────────────────────────────────
  let views = [];
  // 내용이 그대로면 건드리지 않는다. 시세를 더 받아 다시 그릴 때 리본이 깜빡이거나 입력하던 칸이 사라지지 않게
  const put = (el, html) => el.was !== html && (el.innerHTML = el.was = html, true);
  function render() {
    if (!DATA.list.length) return;
    demo = !S.holdings.length;
    views = (demo ? samples() : S.holdings).map(look);
    if (!demo) E.hush(views, riskNow().lim);
    renderHero(); renderMonth(); renderDay(); renderYears(); renderMarket();
    renderStocks(); renderMine(); renderRisk(); renderClosed(); renderStudy(); renderCrisis();
    renderRing();
    $("#feed").hidden = false;
    paintBar();
  }

  // 모든 주식이 한꺼번에 최악으로 갔을 때 줄어드는 돈과 한도
  function riskNow() {
    const c = cfg(), account = inUsd(c), total = sum(views, v => v.risk || 0), levers = views.filter(v => v.x && !v.x.signal).length, limit = E.limitsOf(1, c.risk, levers).all;
    return { c, account, total, limit, lim: E.limitsOf(account, c.risk, levers), ratio: account ? total / account : 0, over: account > 0 && total / account > limit };
  }

  // 할 일을 보고 바로 드는 물음. 누르면 그 강의가 열린다
  const ASK = { sell: ["stop", "팔고 나서 오르면 어떡해요?"], late: ["stop", "안 팔고 버티면 안 돼요?"], third: ["take", "왜 다 안 팔아요?"], add: ["split", "떨어졌는데 왜 더 사요?"] };
  const askWhy = (kind, m, x) => { const a = x ? { sell: ["triple", "왜 전부 팔아요?"], gain: ["take", "왜 절반만 팔아요?"] }[kind] : m && ASK[kind]; return a ? `<p class="ask"><button type="button" class="link inline" data-lesson="${a[0]}">${a[1]}</button></p>` : ""; };

  const PLANNED = ["sell", "gain", "third", "eve", "half"];   // 계획표에 적혀 있는 일
  const turnText = ({ kind, qty, rate }) => `${kind === "trim" ? `${shares(qty)} 팔` : `${rate[0]}할`} 차례예요`;
  // 맨 위: 언제 보면 되는지 한 줄. 할 일이 있거나 시장이 크게 흔들린 날에만 그 얘기가 광고보다 먼저 나온다
  function renderHero() {
    const risk = riskNow(), k = market(), blank = views.filter(v => v.todo && v.todo.kind === "date"), many = blank.length > 1, stale = DATA.date < k.expected, open = when(k.nextOpen);
    const todos = views.filter(v => v.todo && !(many && blank.includes(v))).sort((a, b) => !!b.todo.urgent - !!a.todo.urgent), over = risk.over && !todos.some(v => v.todo.kind === "trim");   // 줄일 수량을 이미 정했으면 계좌 위험을 또 말하지 않는다
    const jobs = todos.map(({ todo, i, m, x, h }) => ({ head: todo.head, html: `<p>${esc(todo.why)}</p>${h.planned && PLANNED.includes(todo.kind) ? `<p class="sub">${day(h.planned)}에 이렇게 하기로 정했어요.</p>` : ""}
      ${demo ? "" : `<div class="acts"><button type="button" class="primary" data-act="${todo.act}" data-i="${i}" data-todo>${todo.label}</button>${todo.alt ? `<button type="button" data-act="${todo.alt[0]}" data-i="${i}">${todo.alt[1]}</button>` : ""}</div>`}${askWhy(todo.kind, m, x)}` }));
    // 산 날을 모르는 주식이 여럿이면 하나씩 묻지 않고 실전 계획으로 보낸다
    if (many) jobs.splice(todos.filter(v => v.todo.urgent).length, 0, { head: `내 주식 ${blank.length}개, 계획부터 세우기`, html: `<p>언제 팔지 아직 안 정했어요. 산 날을 몰라도 질문 몇 개에 답하면 주식마다 계획표가 나와요.</p><div class="acts"><button type="button" class="primary" data-plan="${L.queue(blank)[0].i}">계획 세우기</button></div>` });
    const m = E.mood(DATA.market), say = !jobs.length && !over && m && ["fear", "fall"].includes(m.key) ? moodText() : null;
    const timing = k.open ? "지금 미국장이 열려 있어요. 이대로 바로 하면 돼요."
      : DATA.date < k.closed ? "방금 미국장이 끝났어요. 새 안내는 오전 10시 전에 나와요." : `${open.day} ${open.time} 전에 한 번만 보면 돼요.`;
    put($("#asof"), glue((stale ? `<p>${day(DATA.date)} 마감 가격까지만 반영됐어요. ${E.shiftSession(DATA.date, 3) <= k.expected
      ? `자동 갱신이 멈춘 것 같아요. <a href="${RUN_URL}" target="_blank" rel="noopener">GitHub 화면</a>에서 'Enable workflow'가 보이면 누르고, 이어서 'Run workflow'를 눌러주세요.</p><p class="sub">GitHub는 두 달 동안 고친 게 없으면 자동 갱신을 꺼요. 다시 켤 때까지 새 매도 신호가 나오지 않아요.`
      : `자동 갱신이 늦어지고 있으니 <a href="${RUN_URL}" target="_blank" rel="noopener">지금 다시 계산</a>을 눌러주세요.`}</p>` : "")
      + more("when", stale ? "언제 보면 돼요?" : `<span>${timing} <small>${day(DATA.date)} 가격 기준</small></span>`, `<div class="rows"><div><span>오전 10시 이후</span><span>새 안내가 나와 있어요</span></div><div><span>저녁부터 밤 ${open.time} 전</span><span><b>보고 주문하기</b></span></div><div><span>장이 열려 있는 밤</span><span>안내는 그대로예요</span></div></div>
      <p>미국장이 끝난 가격으로 하루 한 번 계산해요. 장이 열려 있을 때는 가격이 계속 흔들려서, 거기에 맞추면 괜히 자주 사고팔게 되거든요.</p>
      <p class="sub">'하루' 추천만 달라요. 그날 안에, 또는 하룻밤 만에 사고파는 방식이라 화면에 나온 시간을 따르세요.</p>`)));
    $("#say").hidden = !jobs.length && !over && !say;
    $("#say").classList.toggle("act", jobs.length > 0 || over);
    $("#headline").textContent = jobs.length > 1 ? `오늘 할 일 ${jobs.length}가지` : jobs.length ? jobs[0].head : over ? "계좌 위험이 한도를 넘었어요" : say ? say[0] : "";
    put($("#todo"), glue(jobs.map(x => `<div class="todo">${jobs.length > 1 ? `<b>${esc(x.head)}</b>` : ""}${x.html}</div>`).join("")
      + (over ? `<div class="todo"><p>최악이면 ${money(risk.total)}, 계좌의 ${share(risk.ratio)}까지 줄 수 있어요. 한도는 ${share(risk.limit, 0)}예요.</p><div class="acts"><button type="button" data-go="riskSec">어느 종목을 줄일지 보기</button></div></div>` : "")
      + (say ? `<p><b>${say[1]}.</b> ${say[2]}</p><div class="acts"><button type="button" data-go="ch-market">시장 더 보기</button></div>` : "")));
    // 내 주식은 한 줄로만. 누르면 '내 주식' 탭으로 간다
    const cost = sum(views, v => v.cost || 0), pl = sum(views, v => v.pl || 0);
    put($("#glance"), demo || !cost ? "" : `<button type="button" class="mini" data-tab="mine"><span>내 주식 ${views.length}개 <small>${jobs.length || risk.over ? "할 일이 있어요" : "그대로 두세요"}</small></span><b class="${tone(pl / cost)}">${pct(pl / cost)}</b></button>${ringRow(["half", "bad", "lost"])}`);
  }

  // ── 광고 한 장: 평가, 이름, 한 줄, 가격, 버튼, 주가로 빚은 리본 ──
  const METAL = ["#b9a36b", "#9fa6ad", "#c98a5a", "#5fae8f", "#d0604a", "#a788c8", "#7fb0a8", "#d39a3a", "#c96f8e", "#8fa35a"];   // copy.js에 없는 종목의 색
  function copyOf(t) {
    const c = window.Copy && window.Copy[t.ticker];
    if (c) return { color: c[0], say: c[1], dark: !!c[2] };
    let k = 0;
    for (const ch of t.ticker) k = (k * 31 + ch.charCodeAt(0)) % 997;
    return { color: METAL[k % METAL.length], say: chartSay(t), dark: false };
  }
  // copy.js에 없는 종목은 지금 차트 모습을 한 줄로 말한다
  function chartSay({ b, type }) {
    if (type === "index") return "한 번에, 여러 회사.";
    if (!b) return "";
    const i = b.n - 1, c = b.c[i], short = b.maEntry[i], long = b.maTrend[i];
    if (long == null) return "이제 막, 시작.";
    if (c >= Math.max(...b.h.slice(-252)) * 0.95) return "요즘, 제일 높은 곳.";
    return c > long ? c > short ? "꾸준히, 위로." : "잠깐, 숨 고르는 중." : c > short ? "다시, 일어나는 중." : "지금은, 웅크린 중.";
  }
  // 글자 수로 크기를 정해서 이름과 숫자가 어떤 폭에서도 한 줄에 들어가게 한다
  const ems = s => [...s.replace(/<[^>]*>|\u2060/g, "").replace(/&[^;\s]+;/g, "&")].reduce((n, ch) => n + (/[%WMm]/.test(ch) ? 1.02 : /[가-힣→]/.test(ch) ? 0.92 : /[A-Zw]/.test(ch) ? 0.77 : /[&+−\d$]/.test(ch) ? 0.66 : /[ .,]/.test(ch) ? 0.3 : 0.6), 0).toFixed(2);
  // 문장을 배열로 주면 줄이 문장 단위로 바뀐다
  const lines = x => Array.isArray(x) ? x.filter(Boolean).map(s => `<span class="ln">${s}</span>`).join(" ") : x;
  const adTop = ({ name, ticker, mark = "", say, line, note = "", acts }) => `<p class="tag">${mark}<span>${esc(ticker)}</span></p>
    <h3 class="name" style="--n:${ems(name)}">${esc(name)}</h3>${say ? `<p class="say">${esc(say)}</p>` : ""}${line ? `<p class="cost">${lines(line)}</p>` : ""}${note}${acts ? `<p class="cta">${acts}</p>` : ""}`;
  const shotBox = label => `<div class="shot" role="img" aria-label="${esc(label)}"></div>`;
  const skin = (tile, c) => { tile.style.setProperty("--c", c.color); tile.classList.toggle("dark", !!c.dark); };
  const card = (name, fig, small = "", cls = "", attr = "") => { const tag = attr ? "button" : "div"; return `<${tag}${attr ? ` type="button" ${attr}` : ""} class="card ${cls}"><span class="lab">${name}</span><span class="fig" style="--n:${ems(fig)}">${fig}</span>${small ? `<span class="sub">${small}</span>` : ""}</${tag}>`; };
  const track = p => `<span class="odds ${whole(p) > 50 ? "win" : whole(p) < 50 ? "lose" : ""}" aria-hidden="true"><span class="track"><i style="width:${whole(p)}%"></i><i></i></span></span>`;
  // 정해둔 만큼 오를 확률의 막대. 나머지는 '내린다'가 아니라 '거기까지는 못 간다'라서 파란색을 쓰지 않는다
  const fill = p => `<span class="odds reach" aria-hidden="true"><span class="track"><i style="width:${whole(p)}%"></i><i></i></span></span>`;
  // 권할 게 없는 날: 리본 없이 문장만
  function blank(id, title, text) {
    skin($("#" + id).parentNode, { color: "#8e8e93" });
    put($("#" + id), glue(`<h3 class="name" style="--n:${ems(title)}">${title}</h3><p class="cost">${lines(text)}</p>`)); put($(`#${id}More`), "");
  }
  // 주가 리본. 처음 보이거나 종류를 바꿨을 때만 왼쪽부터 그려지는 모습을 보여준다
  const fresh = new Set(["pick", "day", "years"]);
  function shot(el, o, key) {
    if (!el) return;
    if (!o.line || o.line.length < 2) { el.parentElement.was = null; el.remove(); return; }   // 주가를 받으면 다시 그리게 한다
    if (key === "sheet" || fresh.delete(key)) {
      el.classList.add("in");
      el.onanimationend = e => { if (e.target.matches(".goal") || !o.top) el.classList.remove("in"); };
    }
    el.draw = () => ribbon(el, o); ro.observe(el);
  }
  const goalTop = (big, small) => `<b>${big}</b>${small}`;
  const luma = color => { const [r, g, b] = (color.match(/[\d.]+/g) || [0, 0, 0]).map(Number); return (r * 2 + g * 5 + b) / 8; };
  // 실제 종가를 꺾이는 금속 띠처럼 세운다. 오르는 면은 밝고 내리는 면은 어둡다. goal이 있으면 거기까지는 유리처럼 비치게 잇는다
  function ribbon(el, o) {   // o = { line, color: "#rrggbb", goal, ahead, top }
    const W = el.clientWidth, H = el.clientHeight;
    if (!W || !H) return;
    el.innerHTML = '<canvas aria-hidden="true"></canvas>' + (o.top ? `<span class="goal">${o.top}</span>` : "");
    const cv = el.firstChild, tag = el.querySelector(".goal"), g = cv.getContext("2d"), dpr = Math.min(3, Math.max(2, devicePixelRatio || 1)), ink = getComputedStyle(el).color, dark = luma(ink) > 128;
    cv.width = W * dpr; cv.height = H * dpr; g.scale(dpr, dpr);
    const rgb = [1, 3, 5].map(i => parseInt(o.color.slice(i, i + 2), 16));
    const mix = (k, a = 1) => { const t = k > 0 ? 255 : 0, m = Math.min(1, Math.abs(k)); return `rgba(${rgb.map(v => Math.round(v + (t - v) * m)).join()},${a})`; };
    const v = o.line, n = v.length, N = n - 1 + (o.goal ? o.ahead : 0), wide = Math.min(1, W / 900), s = Math.min(1, W / 300), D = [-(30 + 34 * wide) * s, -(30 + 18 * wide) * s];   // s = 작은 그림일수록 띠도 얇게
    const lo = Math.min(...v, o.goal || Infinity), hi = Math.max(...v, o.goal || 0), T = o.goal ? 96 : 54 * s, B = Math.min(40, H * 0.13);
    const x0 = -8, x1 = o.goal ? W - 24 - 60 * wide : W + 8, X = i => x0 + (x1 - x0) * i / N, Y = p => T + (hi - p) / (hi - lo || 1) * (H - T - B);
    // 점 사이를 매끄럽게 잇되, 실제보다 더 높거나 낮은 곳을 지나지 않는 곡선(단조 3차)
    const pts = v.map((p, i) => [X(i), Y(p)]), sl = pts.slice(1).map((p, i) => (p[1] - pts[i][1]) / (p[0] - pts[i][0]));
    const m = pts.map((p, i) => { const a = sl[i - 1], b = sl[i]; return a == null ? b : b == null ? a : a * b <= 0 ? 0 : 2 * a * b / (a + b); });
    const S = [], K = Math.max(8, Math.round(W / n / 1.4));
    for (let i = 0; i < n - 1; i++) for (let k = 0; k < K; k++) {
      const t = k / K, h = pts[i + 1][0] - pts[i][0], u = 1 - t;
      S.push([pts[i][0] + h * t, (1 + 2 * t) * u * u * pts[i][1] + t * u * u * h * m[i] + t * t * (3 - 2 * t) * pts[i + 1][1] - t * t * u * h * m[i + 1]]);
    }
    S.push(pts[n - 1]);
    const e = S[S.length - 1], z = o.goal ? [X(N), Y(o.goal)] : e, c1 = [e[0] + (z[0] - e[0]) * .45, e[1]], c2 = [e[0] + (z[0] - e[0]) * .6, z[1]], up = p => [p[0] + D[0], p[1] + D[1]];
    const curve = () => { g.beginPath(); g.moveTo(...e); g.bezierCurveTo(...c1, ...c2, ...z); };
    // 바닥에 비치는 색
    const f = g.createLinearGradient(0, T, 0, H); f.addColorStop(0, mix(0, s < 1 ? 0 : dark ? .36 : .30)); f.addColorStop(1, mix(0, 0));
    g.beginPath(); g.moveTo(S[0][0], H); S.forEach(p => g.lineTo(...p));
    if (o.goal) g.bezierCurveTo(...c1, ...c2, ...z);
    g.lineTo(z[0], H); g.closePath(); g.fillStyle = f; g.fill();
    if (o.goal) {
      const fade = g.createLinearGradient(e[0] - W * .12, 0, z[0], 0); fade.addColorStop(0, "#000"); fade.addColorStop(1, "transparent");
      g.globalCompositeOperation = "destination-in"; g.fillStyle = fade; g.fillRect(0, 0, W, H); g.globalCompositeOperation = "source-over";
      // 목표까지 이어지는 유리
      const G = g.createLinearGradient(e[0], e[1], z[0], z[1]); G.addColorStop(0, mix(.05, .6)); G.addColorStop(1, mix(.2, .14));
      curve(); g.lineTo(...up(z)); g.bezierCurveTo(...up(c2), ...up(c1), ...up(e)); g.closePath(); g.fillStyle = G; g.fill();
      curve(); g.strokeStyle = mix(dark ? .4 : -.18); g.lineWidth = 1.6; g.setLineDash([1, 5]); g.lineCap = "round"; g.stroke(); g.setLineDash([]);
    }
    for (let i = S.length - 2; i >= 0; i--) {   // 왼쪽이 앞이라 오른쪽부터 그린다
      const a = S[i], b = S[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy), ux = dx / L, uy = dy / L;
      const back = ux * D[1] - uy * D[0] > 0, lit = .62 * ux - .75 * uy - .62, k = back ? -.42 : lit * (lit > 0 ? .55 : .62);
      const G = g.createLinearGradient(...a, ...up(a)); G.addColorStop(0, mix(k + .04)); G.addColorStop(.38, mix(k + .22)); G.addColorStop(1, mix(k - .2));
      g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.lineTo(...up(b)); g.lineTo(...up(a)); g.closePath(); g.fillStyle = g.strokeStyle = G; g.lineWidth = .8; g.fill(); g.stroke();
    }
    g.beginPath(); S.forEach((p, i) => i ? g.lineTo(...p) : g.moveTo(...p)); g.strokeStyle = mix(.6); g.lineWidth = 0.6 + s; g.lineJoin = "round"; g.stroke();
    if (!o.goal) return;
    g.beginPath(); g.arc(...e, 4, 0, 7); g.fillStyle = "#fff"; g.fill(); g.strokeStyle = mix(-.2); g.lineWidth = 2; g.stroke();
    // 목표 이름표는 띠와 겹치지 않게 그 위로
    const w = tag.offsetWidth, h = tag.offsetHeight, right = Math.max(14, W - z[0] - w / 2), left = W - right - w;
    const roof = Math.min(up(z)[1], ...S.filter(p => up(p)[0] > left - 40).map(p => p[1] + D[1])), y = Math.max(0, roof - 10 - h);
    tag.style.right = right + "px"; tag.style.top = y + "px";
    g.beginPath(); g.moveTo(...z); g.lineTo(z[0], y + h + 4); g.strokeStyle = ink; g.globalAlpha = .35; g.lineWidth = 1; g.stroke(); g.globalAlpha = 1;
    g.beginPath(); g.arc(...z, 5, 0, 7); g.fillStyle = ink; g.fill();
  }

  // 오르는 폭을 먼저 정하고(개별주 10%, 지수 5%) 확률을 종목마다 계산한다. 확률을 정해두면 어느 종목이든 같은 숫자가 나와서 근거가 없어 보인다
  const goalPrice = v => "$" + commas(v, v < 100 ? 2 : 0);
  const man = gain => `${commas(100 * (1 + gain), 0)}만원`;
  const up10 = g => `${share(g.gain, 0)} 오를 확률`;
  const bestCard = (name, gain, p, when, why = "") => card(name, `100만원이 <span class="up">${man(gain)}</span>`, `${fill(p)}<b>${when} ${whole(p)}%</b>${why ? `<br>${why}` : ""}`, "wide");
  const basis = g => g.own == null ? "상장한 지 얼마 안 돼서, 최근 석 달 움직임으로만 계산했어요" : `지난 ${g.years}년 기록으로는 ${whole(g.own)}%, 요즘 움직임으로는 ${whole(g.now)}%. 그 중간이에요`;
  const aimCard = g => bestCard(`${share(g.gain, 0)} 오르면`, g.gain, g.p, "한 달 안에 그럴 확률", basis(g));
  // 갖고 있는 주식: 정해둔 만큼 더 올랐을 때 내 수익과 그 확률. 팔 일이 있으면 말하지 않는다
  function heldBest(v) {
    const g = (!v.todo || v.todo.kind === "add") && !(v.m && v.m.signal) && v.t && v.t.b && E.reach(v.t.b, v.t.type);
    if (!g) return "";
    const pl = v.pl + v.left * (g.price - v.px);
    return `<p>${share(g.gain, 0)} 더 올라 <b>${goalPrice(g.price)}</b>면 ${pl < 0 ? "손실이" : "내 수익"} <b class="${tone(pl)}">${money(pl, true)}</b>${pl < 0 ? "까지 줄어요" : ""}. <span class="sub">한 달 안에 그럴 확률 ${whole(g.p)}%</span></p>`;
  }
  function tightFor(t) {
    const z = plan(t, nowPrice(t)), r = riskNow();
    return z.mine && z.account > 0 && !demo && !views.some(v => v.h.ticker === t.ticker) && (r.total + z.danger) / z.account > r.limit;
  }

  // ── 오늘의 시장: 점 하나가 회사 하나 ─────────────────────
  function renderMarket() {
    const u = DATA.pulse, ok = !!u && u.date === DATA.date, m = E.mood(DATA.market), say = moodText();
    $("#ch-market").hidden = !ok && !m;
    $("#h-market").innerHTML = `<b>오늘의 시장.</b>${ok ? " <span>점 하나가 회사 하나예요.</span>" : ""}`;
    const other = ok ? u.n - u.up : 0, moved = (name, x, cls) => card(name, `<span class="${cls}">${pct(x[2])}</span>`, `${esc(x[1])} 보기`, "", `data-find="${esc(x[0])}"`);
    const drawn = put($("#market"), glue((ok ? `<div class="card wide"><span class="lab">미국 대형주와 인기 종목 ${commas(u.n, 0)}개</span><span class="fig" style="--n:${ems(`${commas(u.up, 0)}개가 올랐어요`)}">${commas(u.up, 0)}개가 올랐어요</span>
        <div class="dots" role="img" aria-label="${commas(u.n, 0)}개 중 ${commas(u.up, 0)}개가 올랐어요"></div>
        <span class="legend"><span><i class="k-up"></i>오른 곳 ${commas(u.up, 0)}</span><span><i class="k-down"></i>내리거나 그대로 ${commas(other, 0)}</span></span></div>
        ${moved("가장 많이 오른 곳", u.best, "up")}${moved("가장 많이 내린 곳", u.worst, "down")}` : "")
      + (m ? `<div class="card wide"><span class="lab">시장 분위기</span><span class="fig" style="--n:${ems(say[0])}">${say[0]}</span><p><b>${say[1]}.</b> ${say[2]}</p>${gauge()}</div>` : "")));
    if (drawn && ok) { const el = $("#market .dots"); el.draw = () => dots(el, u.up, other); ro.observe(el); }
  }
  // 왼쪽부터 세로로 채운다. 빨강이 넓을수록 많이 오른 날이다
  function dots(el, up, other) {
    const W = el.clientWidth, n = up + other;
    if (!W) return;
    const step = Math.max(9, Math.sqrt(W * Math.min(260, W * 0.62) / n)), cols = Math.floor(W / step), rows = Math.ceil(n / cols), s = W / cols, at = k => `M${((Math.floor(k / rows) + 0.5) * s).toFixed(1)} ${((k % rows + 0.5) * s).toFixed(1)}h0`;
    const path = (from, to, cls) => `<path class="${cls}" stroke-width="${(s * 0.66).toFixed(1)}" d="${Array.from({ length: to - from }, (_, i) => at(from + i)).join("")}"/>`;
    el.innerHTML = `<svg width="${W}" height="${(rows * s).toFixed(1)}" aria-hidden="true">${path(0, up, "k-up")}${path(up, n, "k-down")}</svg>`;
  }
  // 오늘의 시장 한마디: [제목, 그래서, 근거]
  function moodText() {
    const m = E.mood(DATA.market), M = E.MOOD, n = p => `100번 중 ${whole(p)}번`;
    if (!m) return null;
    return {
      fear: ["다들 겁먹은 날이에요", "무서워서 팔기엔 아까운 때예요", `공포지수가 ${commas(m.vix, 0)}까지 올랐어요. 이런 날 S&amp;P500을 샀다면 1년 뒤 ${n(M.fear.year)} 올라 있었어요. 평소에는 ${whole(M.any.year)}번이에요.`],
      fall: [`시장이 하루에 ${share(-m.day)} 빠졌어요`, "놀라서 팔 이유는 아니에요", `이렇게 빠진 날에 사도 한 달 뒤 ${n(M.fall.month)} 올랐어요. 평소(${whole(M.any.month)}번)와 비슷해요. 내가 정한 파는 가격만 지키세요.`],
      rise: [`시장이 하루에 ${share(m.day)} 올랐어요`, "급하게 따라 살 이유는 없어요", `이렇게 오른 날에 사면 한 달 뒤 ${n(M.rise.month)} 올랐어요. 평소(${whole(M.any.month)}번)와 비슷해요.`],
      edge: ["시장이 갈림길에 있어요", "살 거면 화면에 나온 만큼만 사세요", `${share(-m.toRisk)} 빠지면 '위험', ${share(m.toCalm)} 오르면 '좋음'으로 넘어가요.`],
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
      <div class="acts"><button type="button" data-find="QQQ">나스닥100 보기</button></div>`)}`;
  }
  // 폰 상태표시줄 색을 화면 바탕과 맞추고, 밝기가 바뀌면 리본도 다시 칠한다
  function paintBar() { document.querySelectorAll("meta[name=theme-color]").forEach(m => { m.content = getComputedStyle(document.body).backgroundColor; }); }
  const repaint = () => { paintBar(); document.querySelectorAll(".shot").forEach(el => el.draw && el.draw()); };
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", repaint);
  new MutationObserver(repaint).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

  // ── 내 주식 ───────────────────────────────────────────
  const STAGES = ["손실 막기", "본전 지키기", "이익 키우기"];
  function renderMine() {
    $("#demo").hidden = !demo;
    $("#homeTip").hidden = navigator.standalone !== false || window !== top;   // 아이폰 사파리에서만 false
    // 둘 이상이면 손절선에 가장 가까운 것부터 알려준다
    const near = demo || views.length < 2 ? null : views.filter(v => v.far != null).sort((a, b) => a.far - b.far)[0];
    put($("#close"), near ? `<button type="button" class="mini" data-go="pos${near.i}"><span>${esc(near.name)} <small>${near.x ? `${esc(josa(near.u.name, "이가"))} 파는 가격에` : "파는 가격에"} 가장 가까워요</small></span><b>${share(near.far)} 남음</b></button>` : "");
    const html = views.map(v => !v.t || !v.t.b ? missingCard(v) : v.s ? indexCard(v) : v.x ? leverCard(v) : v.m ? stockCard(v) : missingCard(v)).join("");
    if (!put($("#positions"), glue(html))) return;
    views.forEach((v, k) => {
      const el = $(`#pos${k} [data-chart]`);
      if (el && v.x) positionChart(el, { t: v.u, m: { ...v.x, targetHit: true }, base: v.h.restart ? null : v.h, h: v.h });
      else if (el) v.s ? trendChart(el, v.t, v.h) : positionChart(el, v);
      if (v.t && v.t.b) shot($(`#pos${k} > .shot`), { line: E.shape(v.t.b), color: copyOf(v.t).color });
    });
  }
  const pos = (v, body) => `<article class="pos" id="pos${v.i}" style="--c:${copyOf(v.t || v.h).color}">${body}</article>`;

  // 갖고 있는 주식의 확률. 개별주는 목표와 손절선까지 남은 거리로(손절에 걸렸으면 본전으로 돌아올 확률), 지수는 한 달 뒤 오를 확률로
  function heldOdds(v) {
    const back = backOdds(v);
    if (back != null) return oddsBar(back, "버티면 한 달 안에 본전", "본전 못 감", "hold");
    if (v.x) return v.x.signal ? "" : oddsBar(E.x3Odds(v.u.b), "한 달 뒤 오를 확률", "내릴 확률");
    if (v.s) return oddsBar(E.upOdds(v.t.b, v.t.type), "한 달 뒤 오를 확률", "내릴 확률");
    const b = v.t && v.t.b, p = v.m ? E.positionOdds(v.paused ? { ...v.m, adds: [] } : v.m, v.px, b.atr[b.n - 1], v.left) : null;
    if (p == null) return "";
    // 새로 관리하는 주식은 기준가가 실제 매수가와 달라서 '이익'이라고 말할 수 없다
    if (v.base !== v.h) return v.m.stage > 1 ? "" : oddsBar(p, "먼저 목표까지 오를 확률", "먼저 내릴 확률", "hold");
    return oddsBar(p, "이익으로 끝날 확률", "손해", "hold");
  }

  const cardHead = v => `<header><div><p class="tag">${badge(rateHeld(v))}<span>${esc(v.h.ticker)}</span></p><h3>${esc(v.name)}</h3></div>
    <div class="ret"><b class="${tone(v.pl)}">${pct(v.pl / v.cost)}</b><small>${money(v.pl, true)}</small>${v.won ? `<small>환율까지 넣으면 ${money(v.won.pl, true)}</small>` : ""}</div></header>`;
  const cardButtons = (v, more = "") => demo ? "" : `<div class="acts"><button type="button" data-act="sell" data-i="${v.i}">매도 기록</button>${more}${planButton(v)}<button type="button" data-act="edit" data-i="${v.i}">수정</button></div>`;
  const row = (cond, act, how) => `<div><dt>${cond}</dt><dd>${act}<small>${how}</small></dd></div>`;
  // 나눠 사는 중인 주식: 몇 차까지 샀고 다음은 언제인지. 더 살 때와 팔 때를 나란히 보여준다
  const nextBuy = v => v.adds && v.adds.length ? `<button type="button" data-act="buy" data-i="${v.i}" data-next>${v.adds[0].k}차 매수 기록</button>` : "";
  function buyLine(v) {
    const { h, m, s, adds, paused } = v, n = adds[0], r = (a, b) => `<div><span>${a}</span><span>${b}</span></div>`;
    if (!h.plan.some(q => q > 0)) return m ? `<p class="sub">${usd(m.stop)} 아래로 마감하면 그때 파세요.</p>` : "";
    const sell = m ? r("팔 때", `<b>${usd(m.stop)}</b> 아래로 끝나면 전부`) : "";
    if (!n) return `<div class="rows">${sell}</div><p class="sub">${m.targetHit ? "목표까지 올랐으니" : "한 달이 지났으니"} 나머지는 안 사도 돼요. 지금 가진 만큼만 들고 가세요.</p>`;
    const rest = paused === "one" ? "더 사면 계좌에 비해 너무 많아져요. 지금 가진 만큼만 들고 가세요."
      : paused ? "계좌 위험이 한도를 넘어서 더 사는 건 쉬어요. 수량을 줄이면 다시 알려드려요."
      : s && n.rest ? "월말 가격이 200일 평균 아래로 내려왔어요. 다시 위로 올라오면 이어서 사요."
      : !s && blocked(v.t) ? "실적 발표 전이라 더 사는 건 쉬어요. 발표가 나면 다시 알려드려요." : "";
    const due = v.todo && v.todo.kind === "add", when = rest ? "지금은 쉬어요" : due ? `지금 <b>${shares(v.todo.qty)}</b>` : s ? `<b>${day(n.on)}</b>에 ${shares(n.qty)}` : `<b>${usd(n.line)}</b> 아래로 끝나면 ${shares(n.qty)}`;
    const note = rest || (s || due ? "" : `${day(n.until)}까지 안 내려오면 안 사도 돼요.`);
    return `<ol class="stages buys" aria-label="나눠 사기">${[1, 2, 3].map(k => { const x = adds.find(y => y.k === k); return `<li class="${x ? x === n ? "on" : "" : "done"}">${k}차 ${x ? "" : "✓"}</li>`; }).join("")}</ol>
      <div class="rows">${r("더 살 때", when)}${sell}</div>${note ? `<p class="sub">${note}</p>` : ""}`;
  }

  function stockCard(v) {
    const { h, t, m, left } = v, part = thirdNow(v), sold = h.qty - left;
    const stages = STAGES.map((s, k) =>
      `<li class="${k + 1 < m.stage ? "done" : k + 1 === m.stage ? "on" : ""}${k ? "" : " first"}"${k + 1 === m.stage ? ' aria-current="step"' : ""}>${s}</li>`).join("");
    const rows = [
      m.targetHit
        ? row("더 오르면", "파는 가격도 따라 올라가요", `산 뒤 가장 높았던 가격은 ${usd(m.top)}. 파는 가격이 내려가는 일은 없어요`)
        : row(`${usd(m.target)} <small>까지 오르면</small>`, part ? `${shares(part)}(1/3)만 팔아 이익 챙기기` : "파는 가격을 본전으로 올려요", part ? "이 가격에 팔아달라고 미리 주문(지정가)을 걸어두세요. 남은 주식의 파는 가격은 본전으로 올라가요" : "1주라서 나눠 팔지 않아요"),
      row(`${usd(m.stop)} <small>아래로 끝나면</small>`, "다음에 장이 열리면 전부 팔기", "밤에 잠깐 내려간 건 신경 쓰지 말고, 아침에 이 화면만 보세요"),
      row(`${usd(m.emergency)} <small>까지 빠지면</small>`, "바로 전부 팔기", "갑자기 폭락할 때를 위한 주문이에요. 증권사 앱에서 자동으로 팔리게(스탑·조건 주문) 걸어두세요. 파는 가격이 오르면 같이 올려주세요"),
      ...(v.paused ? [] : v.adds).map(x => row(`${usd(x.line)} <small>아래로 끝나면</small>`, `다음에 장이 열리면 ${shares(x.qty)} 더 사기`, `${x.k}차 매수예요. ${day(x.until)}까지만 봐요${blocked(t) ? ". 실적 발표 전에는 안 사요" : ""}`)),
      soon(t) ? row(`${day(t.b.earnings)} <small>실적</small>`, `수익이 ${share(t.b.profile.cushion, 0)} 안 되면 절반 매도`, halfOf(left) ? "그날 밤 장이 끝난 뒤 발표돼요. 그날 아침에 여기서 알려드려요" : "1주라서 나눠 팔 수 없어요. 들고 갈지 미리 정해두세요") : "",
    ].join("");
    const facts = [
      v.base !== h ? `${day(h.restart)} ${usd(m.entry)}부터 새로 보는 중` : m.days > 0 ? `산 뒤 장이 ${m.days}번 열렸어요` : "첫 마감을 기다리는 중",
      sold ? `${shares(sold)} 매도, ${shares(left)} 보유` : `${shares(left)} 보유`,
      m.stop > m.initialStop + 0.005 ? `파는 가격이 ${usd(m.initialStop)}에서 ${usd(m.stop)}로 올랐어요` : "",
    ].filter(Boolean).join(" · ");
    return pos(v, `${cardHead(v)}
      ${m.signal ? "" : `<p class="hook">${v.todo ? v.todo.kind === "touch" ? "비상 주문부터 확인하세요" : turnText(v.todo) : m.stop >= m.entry ? "번 돈을 지키는 중이에요" : "그대로 두세요"}</p>${heldBest(v)}${buyLine(v)}`}${moveLine(v)}
      ${heldOdds(v)}
      ${m.signal ? `<p class="warn">매도 신호가 나왔어요. '오늘' 탭 맨 위 안내를 확인하세요.</p>` : near(t) ? `<p class="warn">${nearText(t)}</p>` : ""}
      ${more("pos" + h.ticker + h.date, "그래프와 계획 보기", `<ol class="stages" aria-label="진행 단계">${stages}</ol>
      <div data-chart></div>
      <p class="line">${m.signal ? "" : `파는 가격에 팔게 되면 <b class="${tone(v.end)}">${money(v.end, true)} (${pct(v.end / v.cost)})</b><br>`}<span class="sub">${facts}${old(t)}</span></p>${wonLine(v.won)}
      ${m.signal ? "" : `<dl class="next">${rows}</dl>`}`)}
      ${cardButtons(v, nextBuy(v))}${shotBox(`${v.name} 최근 반년 주가`)}`);
  }

  // 3배 상품 카드. 가격은 이 상품으로, 언제 팔지는 원래 주식으로 말한다
  const MONTH = 20;
  const place = t => t.us ? "미국장" : "런던장";
  function leverCard(v) {
    const { h, u, x, left } = v, b = u.b, bad = E.worstDay(b), now = b.c[b.n - 1], un = esc(u.name), sold = h.qty - left, far = 1 - x.stop / now;
    const g = E.reach(b, u.type), best = g && v.px * E.x3Move(b, 1 + g.gain, MONTH), pl = best && v.pl + left * (best - v.px);
    const even = (v.cost - v.got) / left, need = v.pl < 0 && even > v.px ? E.x3Need(b, even / v.px, MONTH) : 0;
    const rows = planRows(v, ["rise", "fall", "report"]) + [
      row("파는 시간", v.t.us ? "한국시간 밤 11시 30분부터 새벽 6시" : "한국시간 오후 5시부터 새벽 1시 30분", `${place(v.t)}이에요. 여름에는 한 시간씩 빨라요`),
      row("갑자기 빠지면", "파는 가격보다 더 아래에서 팔릴 수 있어요", `${un}가 가장 크게 빠진 날은 ${day(bad.d)} ${pct(bad.r, 0)}였어요. 3배면 ${pct(bad.r * E.X3.times, 0)}쯤이에요`),
      row("더 사고 싶을 때", `${esc(h.ticker)} 말고 ${un}로`, `이 상품은 떨어질 때 나눠 사도 소용없었어요. ${un}가 제자리로 와도 본전이 안 될 수 있어요`),
    ].join("");
    return pos(v, `${cardHead(v)}
      ${x.signal ? `<p class="warn">매도 신호가 나왔어요. '오늘' 탭 맨 위 안내를 확인하세요.</p>` : `<p class="hook">${v.todo ? turnText(v.todo) : "그대로 두세요"}</p>
      ${best ? `<p>${un}가 ${share(g.gain, 0)} 더 오르면 <b>약 ${usd(best)}</b>, ${pl < 0 ? "손실이" : "내 수익"} <b class="${tone(pl)}">${money(pl, true)}</b>${pl < 0 ? "까지 줄어요" : ""}. <span class="sub">한 달 안에 그럴 확률 ${whole(g.p)}%</span></p>` : ""}
      ${v.took || v.todo || !halfNow(v) ? "" : `<p><b>${esc(h.ticker)} ${usd(v.goal)}까지 오르면 절반 파세요.</b> <span class="sub">지금 ${usd(v.px)}, ${share(Math.max(0, v.goal / v.px - 1))} 남았어요.</span></p>`}
      <p><b>${un}가 ${usd(x.stop)} 아래로 마감하면 전부 파세요.</b> <span class="sub">지금 ${usd(now)}, ${share(Math.max(0, far))} 남았어요.</span></p>${moveLine(v)}
      ${need ? `<p class="sub">본전은 한 달 안에 ${un}가 약 ${usd(now * need)}(${pct(need - 1, 0)})\u2060까지 오를 때예요. 그럴 확률은 ${whole((E.reach(b, u.type, need - 1) || { p: 0 }).p)}%예요.</p>` : ""}`}
      ${heldOdds(v)}
      ${more("pos" + h.ticker + h.date, "그래프와 파는 계획 보기", `<p class="sub">${un} 주가와 파는 가격이에요.</p><div data-chart></div>
      <p class="line">지금 ${money(left * v.px)}어치가 ${un}${v.t.us ? "" : " 주식"} <b>약 ${money(left * v.px * E.X3.times)}어치</b>처럼 움직여요.<br><span class="sub">${sold > 0 ? `${shares(sold)} 매도, ` : ""}${shares(left)} 보유 · ${v.t.us ? "미국" : "런던"} 마감 ${usd(v.px)}${h.restart ? ` · ${day(h.restart)}부터 새로 보는 중` : ""}${old(v.t)}</span></p>${wonLine(v.won)}
      ${x.signal ? "" : `<dl class="next">${rows}</dl>`}${leverWhy(u)}`)}
      ${cardButtons(v)}${shotBox(`${v.name} 최근 반년 주가`)}`);
  }
  const leverWhy = u => { const young = u.b.n < 500, { hold, rule, drop } = E.x3Rule(u.b), chip = drop === E.X3.chip.drop, r = (a, x, y) => `<div><span>${a}</span><span>${x}</span><b>${y}</b></div>`;
    return more("x3", `왜 ${share(drop, 0)}에서 파나요?`, `<p><b>오래 들수록 깎이는 상품이라서예요.</b> ${esc(u.name)}가 10% 빠졌다가 제자리로 와도 이 상품은 약 7% 손해예요.</p>
      <div class="goals x3">${r("1년 동안", "버티면", "규칙대로")}${r("반토막 넘게 날 확률", whole(hold.half) + "%", whole(rule.half) + "%")}${r("이익일 확률", whole(hold.win) + "%", whole(rule.win) + "%")}${r("가장 잘된 20%는", pct(hold.best, 0), pct(rule.best, 0))}</div>
      <p>${share(E.X3.take, 0)} 올랐을 때 절반을 파는 것까지 넣은 결과예요. 크게 잃는 일은 거의 없어지고 이익으로 끝나는 일은 늘어요. 대신 크게 오를 때는 덜 벌어요.</p>
      <p class="sub">${chip ? "반도체는 자주 출렁여서, 10%로 하면 너무 일찍 팔려 평균이 더 나빴어요. 2001년부터의 반도체 ETF 시세로" : young ? `${esc(u.name)}는 상장한 지 얼마 안 돼서, 에어비앤비·코인베이스 같은 신규 상장주 20개로` : "2010년부터의 테슬라 시세로"} 3배 상품을 만들어 계산한 값이에요(비용 연 12% 가정). 실제 상품 기록과는 조금 달라요.</p>`); };

  const soon = t => t.b.profile.cushion > 0 && t.b.toEarnings[t.b.n - 1] > 0 && t.b.toEarnings[t.b.n - 1] <= 15;   // 실적 발표가 3주 안쪽
  const fearText = t => t.b.profile.fear ? `공포지수(지금 ${commas(t.b.vix[t.b.n - 1] || 0, 1)})가 ${t.b.profile.fear}을 넘으면 팔지 않고 전부 들고 있기` : "";

  // 지수형 주식에서 지금 할 행동
  function heldText({ s, h, left, todo }) {
    if (todo && todo.kind === "add") return `${todo.rate[0]}할 차례예요`;
    if (todo) return todo.act === "sell" ? `지금 ${shares(todo.qty)}를 팔 차례예요` : `줄였던 ${shares(todo.qty)}를 다시 살 차례예요`;
    if (!s.full && h.sold.some(x => x.date > s.since)) return `이미 줄였어요. 남은 ${shares(left)}는 팔지 말고 그대로 두세요`;
    return "팔지 말고 그대로 두세요";
  }

  function indexCard(v) {
    const { h, t, s, left } = v, sold = h.qty - left, c = day(s.nextCheck);
    const rows = [
      row(`${c} <small>마감</small>`, `200일 평균(지금 ${usd(s.line)})보다 높으면 ${s.full ? "그대로 두기" : sold ? "줄였던 몫 다시 사기" : "그대로 두고, 더 사도 되는 시기"}`, `낮으면 ${s.full ? "절반 팔기" : "더 팔지 않고 그대로 두기"}${fearText(t) ? `. 단, ${fearText(t)}` : ""}`),
      row("그 전까지", "아무것도 안 해도 돼요", "매일 확인하면 사고파는 횟수만 서너 배 늘고, 길게 보면 결과도 더 나빴어요"),
    ].join("");
    return pos(v, `${cardHead(v)}
      <p class="hook">${heldText(v)}</p>${heldBest(v)}${v.adds.length ? buyLine(v) : v.todo ? "" : `<p class="sub">${c}에 다시 확인하면 돼요.</p>`}
      ${heldOdds(v)}
      ${more("pos" + h.ticker + h.date, "그래프와 파는 계획 보기", `<p class="line"><span class="sub">${s.full ? "" : "가격이 200일 평균보다 낮아서 절반만 들고 있는 때예요. "}${s.decidedOn ? `${day(s.decidedOn)} 월말 ${s.fear ? "공포지수" : "가격"} 기준` : "아직 월말 확인 전"}</span></p>
      <div data-chart></div>
      <p class="line"><span class="sub">${sold ? `${shares(sold)} 매도, ` : ""}${shares(left)} 보유 · 200일 평균보다 ${share(Math.abs(s.gap))} ${s.gap < 0 ? "낮음" : "높음"}${old(t)}</span></p>${wonLine(v.won)}
      <dl class="next">${rows}</dl>`)}
      ${cardButtons(v, nextBuy(v) || `<button type="button" data-act="buy" data-i="${v.i}">추가 매수</button>`)}${shotBox(`${v.name} 최근 반년 주가`)}`);
  }
  const old = t => t.b.d[t.b.n - 1] < DATA.date ? ` · ${day(t.b.d[t.b.n - 1])}까지의 지난 데이터` : "";

  function missingCard(v) {
    return pos(v, `${v.cost ? cardHead(v) : `<header><h3>${esc(v.name)}</h3></header>`}
      <p class="line">${v.cost ? "계획을 세우면 언제 팔지 알려드려요. 산 날을 몰라도 돼요." : v.todo ? "1주 가격과 수량이 바뀌었어요. 증권사 앱에 나온 숫자로 고쳐주세요." : v.t ? "시세를 받지 못했어요. 다음 갱신 때 다시 시도해요." : `관심종목 파일에 없어서 계산하지 못해요. <a href="${LIST_URL}" target="_blank" rel="noopener">watchlist.txt</a>에 ${esc(v.h.ticker)}를 추가하면 몇 분 뒤 나와요.`}</p>
      ${cardButtons(v)}`);
  }

  // ── 왜 움직였나: 시장을 따라간 몫과 종목 혼자 움직인 몫 ──────
  // 이유를 지어내지 않는다. 숫자로 나눠 보여주고, 혼자 크게 움직인 날은 그날 뉴스로 보낸다
  function moveLine(v) {
    const t = v.u || v.t, f = E.force(t.b, DATA.market);
    return f && (Math.abs(f.r) >= 0.01 || Math.abs(f.z) >= 1) ? `
      <p class="sub">${night(f.d)} ${v.u ? esc(t.name) + " " : ""}<b class="${tone(f.r)}">${pct(f.r)}</b>, ${why(f)}. <button type="button" class="link inline" data-detail="${esc(t.ticker)}" data-at="s-why">${Math.abs(f.z) >= E.FORCE.big ? "이유 찾기" : "자세히"}</button></p>` : "";
  }
  function newsUrl(name, d) {
    const e = new Date(Date.parse(d) + 864e5).toISOString().slice(0, 10), phone = innerWidth < 735, dot = x => x.replace(/-/g, "."), bare = x => x.replace(/-/g, "");   // 미국 밤은 한국 다음 날이라 이틀치를 찾는다
    return `https://${phone ? "m." : ""}search.naver.com/search.naver?where=${phone ? "m_" : ""}news&query=${encodeURIComponent(name + " 주가")}&sort=0&pd=3&ds=${dot(d)}&de=${dot(e)}&nso=${encodeURIComponent(`so:r,p:from${bare(d)}to${bare(e)}`)}`;
  }
  function forcePart({ b, name }) {
    const f = E.force(b, DATA.market), n = esc(name);
    if (!f) return "";
    const round = v => Math.round(v * 1000) / 1000, all = round(f.r), mk = round(f.mk), part = (label, v) => `<span>${label}<b class="${tone(v)}">${pct(v)}</b></span>`;   // 둘을 더하면 화면의 등락과 딱 맞게
    const days = [];
    for (let i = b.n - 1; i > b.n - 22; i--) { const x = E.force(b, DATA.market, i); if (x && Math.abs(x.z) >= E.FORCE.big) days.push({ ...x, report: b.toEarnings[i - 1] === 0 }); }
    return chapter("s-why", "왜 움직였나.", `${why(f)}.`, `<div class="eq" role="group" aria-label="${day(f.d)} 움직임 나누기">${part("시장 따라", mk)}<i>+</i>${part(`${n} 혼자`, all - mk)}<i>=</i>${part(day(f.d), all)}</div>
      <p class="sub">시장이 1% 움직이면 ${josa(n, "은는")} 보통 ${commas(f.beta, 1)}% 움직여요. 그만큼은 시장을 따라간 걸로 쳐요.</p>
      <h3>최근 한 달, 혼자 크게 움직인 날</h3>
      ${days.slice(0, 5).map(x => `<a class="tick" href="${esc(newsUrl(name, x.d))}" target="_blank" rel="noopener"><b>${day(x.d)}</b><span class="r ${tone(x.r)}">${pct(x.r)}</span><small>${x.report ? "실적 발표 다음 날" : why(x)}</small><small class="r">그날 뉴스 ›</small></a>`).join("") || `<p>없어요. 대부분 시장을 따라갔어요.</p>`}
      ${more("force", "크게 움직이면 더 가나요?", `<p><b>아니요.</b> 42개 종목의 지난 기록에서 혼자 크게 오른 날 뒤 한 달을 보면, 오른 비율이 55%로 평소(56%)와 비슷했어요. 혼자 크게 내린 날 뒤에도 54%로 평소(55%)와 비슷했고요.</p><p>그래서 이유는 알아만 두고, 파는 건 정해둔 가격대로 하세요.</p>`)}`);
  }

  // ── 아침 알림 ─────────────────────────────────────────
  // GitHub는 "새 종가가 나왔다"는 신호만 보내고, 무엇을 할지는 폰이 계산한다(sw.js). 보유 내역은 이 기기의 상자(BOX)에 넣어둘 뿐 밖으로 보내지 않는다
  const BOX = "alert", IPHONE = "standalone" in navigator;
  const RING = { ok: window === top && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window, read: false, sub: null, key: null, last: null, on: null, used: false, bad: false };
  // on 연결됨 / off 안 켬 / half 폰만 준비됨 / bad 열쇠가 잘림 / lost 폰이 연결을 끊음 / denied 폰 설정에서 막음 / old 옛 아이폰 / "" 알림을 못 쓰는 곳
  function ringState() {
    if (!RING.ok) return navigator.standalone === true && window === top ? "old" : "";
    if (!RING.read) return "";
    if (Notification.permission === "denied") return "denied";
    if (!RING.sub) return RING.key ? "lost" : "off";
    return RING.on || (RING.on == null && RING.last) ? "on" : RING.bad ? "bad" : "half";
  }
  async function readRing() {
    if (!RING.ok) return;
    const was = ringState();
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      RING.key = JSON.parse(localStorage.getItem("alarm"));
      RING.sub = RING.key && reg ? await reg.pushManager.getSubscription() : null;
      if (RING.sub) {
        navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).catch(() => {});   // 규칙을 고쳐 배포했으면 알림도 새 규칙으로
        const last = await (await caches.open(BOX)).match("last"), site = await get("alert").catch(() => null);
        const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(RING.sub.endpoint + RING.key.x)), id = [...new Uint8Array(hash)].slice(0, 4).map(x => x.toString(16).padStart(2, "0")).join("");
        Object.assign(RING, { last: last ? await last.json() : null, on: site ? site.on.includes(id) : null, used: !!site && (site.bad || site.on.length > 0), bad: !!site && site.bad });
      }
    } catch (e) { console.warn("알림 상태를 읽지 못했어요", e); }
    RING.read = true;
    if (DATA.list.length) { renderHero(); renderRing(); }
    if (sheet.open && sheet.querySelector(".steps") && was !== ringState()) ringSheet();   // 시험 알림이 도착하면 안내 창도 바로 "켜졌어요"로
  }
  // 알림이 읽을 보유 내역과 위험 한도를 상자에 넣어둔다. 앱 아이콘의 숫자는 남은 할 일 수
  let mirrored = "";
  function mirror() {
    if (!RING.sub) return;
    const n = views.filter(v => v.todo).length, text = JSON.stringify({ lim: demo ? null : riskNow().lim, xs: S.holdings.map(h => { const t = DATA.map.get(h.ticker) || DATA.search.find(s => s.ticker === h.ticker) || {}; return { ...h, name: t.name || h.ticker, of: t.of, us: t.us }; }) });
    if (navigator.setAppBadge) (n && !demo ? navigator.setAppBadge(n) : navigator.clearAppBadge()).catch(() => {});
    if (text === mirrored) return;
    caches.open(BOX).then(box => box.put("mine", new Response(text))).then(() => { mirrored = text; }, () => {});
  }
  const agoText = at => { const w = when(new Date(at)); return `${w.day} ${w.time}`; };
  const bubble = (n, at) => `<div class="bubble"><img src="icon-180.png" alt="" width="40" height="40"><p><b>${esc(n.title)}</b><small>${at}</small></p><p>${esc(n.body)}</p></div>`;
  const quiet = () => RING.last ? Date.now() - RING.last.at > 5 * 864e5 : false;   // 연휴를 빼고도 닷새 넘게 안 왔으면 끊긴 것이다
  // 한 줄로 보여주고, 누르면 자세히. '오늘' 탭에는 켜다 말았거나 끊겼을 때만 나온다. 알림만 믿고 있다가 파는 날을 놓치면 안 된다
  function ringRow(only) {
    const st = ringState(), late = st === "on" && quiet();
    if (!st || (only && !late && !only.includes(st))) return "";
    const [text, small] = late ? ["알림이 며칠째 안 왔어요", "눌러서 시험해 보세요"] : {
      on: ["아침 알림 켜짐", RING.last ? `마지막 알림 ${agoText(RING.last.at)}` : "첫 알림을 기다리는 중이에요"],
      off: ["파는 날, 폰이 먼저 알려드려요", "할 일이 생긴 날만 소리가 나요"],
      half: ["알림 연결이 한 단계 남았어요", "GitHub에 열쇠를 넣으면 끝이에요"],
      bad: ["알림 열쇠를 다시 넣어주세요", "GitHub에 넣은 열쇠가 잘렸어요"],
      lost: ["알림이 꺼졌어요", "폰이 연결을 끊었어요. 다시 켜주세요"],
      denied: ["알림이 막혀 있어요", "눌러서 푸는 방법 보기"],
      old: ["파는 날 알림은 iOS 16.4부터 돼요", "눌러서 올리는 방법 보기"],
    }[st];
    return `<button type="button" class="mini" data-ring="sheet"><span>${text} <small>${small}</small></span><b>›</b></button>`;
  }
  const renderRing = () => { mirror(); put($("#ring"), ringRow()); };
  function ringSheet() {
    const st = ringState(), link = (url, text) => `<div class="acts"><a class="btn" href="${url}" target="_blank" rel="noopener">${text}</a></div>`, button = (text, attr) => `<div class="acts"><button type="button" class="primary" ${attr}>${text}</button></div>`;
    const steps = `<ol class="steps">
      <li class="done"><b>알림 켜기</b><p>이 폰은 준비됐어요.</p></li>
      <li id="keyStep"><b>열쇠 복사</b><p>GitHub가 이 폰에 알림을 보낼 때 쓰는 열쇠예요. 내 주식은 들어 있지 않아요. 남에게는 보여주지 마세요.</p><div class="acts"><button type="button" class="primary" data-ring="copy">열쇠 복사</button></div><textarea id="f-key" rows="3" readonly hidden aria-label="열쇠"></textarea></li>
      <li><b>GitHub에 붙여넣기</b><p>${RING.used ? "<b>ALERT</b> 옆 연필을 누르고, 새 열쇠를 붙여넣어 바꾸세요." : "Name 칸에 <b>ALERT</b>, Secret 칸에 열쇠를 붙여넣고 'Add secret'을 누르세요."}</p>${link(SECRET_URL + (RING.used ? "" : "/new"), "GitHub 열기")}</li>
      <li><b>시험하기</b><p>'Run workflow'를 누르고, 한 번 더 누르세요. 3~5분 뒤에 첫 알림이 와요.</p>${link(RUN_URL, "시험하러 가기")}</li></ol>`;
    openSheet("아침 알림", {
      off: `${bubble(make(views, { market: DATA.market }), "지금")}<p class="hook">할 일이 생긴 날만 소리가 나요.</p><p>팔아야 할 때, 나눠 사기의 다음 차례가 됐을 때, 시장이 크게 무너져 살 때예요. 다른 날은 조용히 한 줄만 와요.</p>
        <p class="sub">내 주식은 이 폰 밖으로 나가지 않아요. 알림에 적을 말은 폰이 직접 계산해요.</p>${demo ? `<p class="sub">위는 예시 주식으로 만든 알림이에요. 내 종목을 넣으면 켤 수 있어요.</p>${button("내 종목 추가", 'data-open="add"')}` : button("알림 켜기", 'data-ring="on"')}`,
      lost: `<p class="hook">폰이 연결을 끊었어요.</p><p>다시 켜고, 새 열쇠를 GitHub에 바꿔 넣어주세요.</p>${button("다시 켜기", 'data-ring="on"')}`,
      half: steps,
      bad: `<p class="warn">GitHub에 넣은 열쇠가 잘렸어요. 다시 복사해서 바꿔주세요.</p>${steps}`,
      denied: `<p class="hook">이 폰이 알림을 막고 있어요.</p><p>${IPHONE ? "아이폰 설정 > 알림 > 신호알리미에서 '알림 허용'을 켜고 돌아오세요." : "브라우저의 사이트 설정에서 알림을 허용하고 돌아오세요."}</p>`,
      old: `<p class="hook">아이폰을 먼저 올려주세요.</p><p>아이폰 설정 > 일반 > 소프트웨어 업데이트에서 올리면 켤 수 있어요.</p>`,
      on: `${RING.last ? bubble(RING.last, agoText(RING.last.at)) : ""}
        <div class="rows"><div><span>언제</span><span>미국장이 끝난 다음 날 아침, 8시에서 10시 사이</span></div><div><span>소리</span><span>할 일이 생긴 날만</span></div><div><span>안 오면</span><span>10시 넘어서 앱을 열어보세요</span></div></div>
        <p class="sub">애플이나 GitHub 사정으로 늦거나 빠질 수 있어요. 파는 날을 놓치지 않게 저녁에 한 번은 앱을 여세요.</p>${link(RUN_URL, "시험 알림 보내기")}
        ${more("ringKey", "열쇠 다시 넣기", steps)}`,
    }[st]);
    if (RING.sub) confirmButton(sheet.querySelector(".sheet"), "알림 끄기", "한 번 더 누르면 꺼져요", ringOff);
  }
  const RINGS = { on: ringOn, sheet: ringSheet, copy: async () => { const { endpoint: e, keys: { p256dh: p, auth: a } } = RING.sub.toJSON(); if (await copy(pack({ e, p, a, ...RING.key }), $("#f-key"))) $("#keyStep").classList.add("done"); } };
  async function ringOn() {
    const answer = await Notification.requestPermission();   // 단추를 누른 그 순간에만 물어볼 수 있다
    if (answer !== "granted") { renderRing(); if (answer === "denied") ringSheet(); return toast("알림을 허용해야 켤 수 있어요"); }
    try {
      await navigator.serviceWorker.register("sw.js", { updateViaCache: "none" });
      const reg = await navigator.serviceWorker.ready, old = await reg.pushManager.getSubscription();
      if (old) await old.unsubscribe();
      const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]), { x, y, d } = await crypto.subtle.exportKey("jwk", pair.privateKey);
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: await crypto.subtle.exportKey("raw", pair.publicKey) });
      localStorage.setItem("alarm", JSON.stringify({ x, y, d }));
      await (await caches.open(BOX)).delete("last");
      RING.sub = sub; await readRing();   // GitHub에 전에 넣은 열쇠가 있으면 새로 넣지 말고 바꾸라고 안내한다
      const n = make(views, { market: DATA.market });
      await reg.showNotification("이렇게 알려드려요", { body: `${n.title}. ${n.body}`, lang: "ko", tag: "today", icon: "icon-180.png", navigate: reg.scope });
    } catch (e) { console.warn("알림을 켜지 못했어요", e); return toast("알림을 켜지 못했어요. 잠시 뒤 다시 눌러주세요"); }
    render(); ringSheet();
  }
  async function ringOff() {
    try { await RING.sub.unsubscribe(); await caches.delete(BOX); localStorage.removeItem("alarm"); } catch { /* 이미 끊긴 연결 */ }
    if (navigator.clearAppBadge) navigator.clearAppBadge().catch(() => {});
    Object.assign(RING, { sub: null, key: null, last: null, on: null }); mirrored = "";
    render(); toast("알림을 껐어요");
  }

  // ── 계좌 전체 위험 ─────────────────────────────────────
  function renderRisk() {
    const { c, account, total, limit, ratio, over } = riskNow(), xs = views.filter(v => v.risk != null);
    const going = xs.filter(v => (v.m || v.x || {}).signal), stay = xs.filter(v => !going.includes(v));
    $("#riskSec").hidden = !stay.length;   // 전부 팔 차례면 '최악이면 0원'이라고 안심시키지 않는다
    if (!stay.length) return;
    const root = v => v.x ? v.u : v.t, real = v => v.left * v.px * (v.x ? E.X3.times : 1), tie = (v, w) => E.together(root(v).b, root(w).b);
    const twins = [], notes = [], packed = new Set();
    // 3배 상품은 원래 주식 3배어치로 친다. 같은 주식이거나 요즘 같이 움직이는 주식은 한 덩어리로 보고, 계좌의 절반을 넘으면 가장 큰 3배 상품부터 줄이라고 한다
    let rest = account ? stay.filter(v => !v.s) : [];
    for (let v; (v = rest.filter(w => w.x).sort((a, b) => real(b) - real(a))[0]);) {
      const pack = rest.filter(w => root(w).ticker === root(v).ticker || tie(v, w) >= 0.5), all = sum(pack, real), names = [...new Set(pack.map(w => w.name))];
      rest = rest.filter(w => !pack.includes(w));
      const { fit } = L.sizing(v, account, c.risk);
      if (all < account * 0.5 || !fit && !over) continue;   // 가장 큰 것도 계좌의 10% 안이고 전체 한도도 안 넘었으면 괜찮다
      const mixed = pack.some(w => root(w).ticker !== root(v).ticker);
      pack.forEach(w => packed.add(w));
      notes.push(`${names.length > 1 ? `${names.join(", ")} ${["둘을", "셋을", "넷을"][names.length - 2] || "모두"} 합치면` : `${v.name}는`} ${mixed ? "" : v.u.name + " "}주식 ${money(all)}어치를 가진 것처럼 움직여요. 계좌의 ${share(all / account, 0)}예요. ${mixed ? "요즘 같이 움직여서 나쁜 날도 겹쳐요. " : ""}${v.name}부터 줄이세요.${fit ? ` ${shares(fit)}까지가 알맞아요.` : ""}`);
    }
    if (account) for (const v of stay) {
      if (v.s) {
        const w = v.left * v.px / account, cap = E.indexWeight(c.risk, true);
        if (w > cap * 1.2) notes.push(`${v.name} 한 종목에 계좌의 ${share(w, 0)}가 들어 있어요. ${share(cap, 0)}까지가 적당해요.`);
      }
      if (v.s || packed.has(v)) continue;   // 위에서 무엇부터 줄일지 이미 말했으면 되풀이하지 않는다
      const { w, lose, adds, fit } = L.sizing(v, account, c.risk);
      if (fit) notes.push(v.x ? `${v.name}가 계좌의 ${share(w, 0)}예요. 3배 상품은 하나에 ${share(E.X3.cap, 0)}까지가 알맞아요. ${shares(fit)}예요.` : `${v.name} 수량이 많아요. 한 번 틀리면 계좌의 ${share(lose)}를 잃어요. ${adds.length ? "더 살 몫까지 합쳐 " : ""}${shares(fit)} 정도가 ${riskText(c.risk)}에 맞아요.`);
    }
    // 따로 산 두 종목이 사실상 한 베팅인지
    const held = [...new Map(stay.filter(v => !v.s).map(v => [v.h.ticker, v])).values()];
    held.forEach((v, k) => held.slice(k + 1).forEach(w => {
      const r = root(v).ticker === root(w).ticker ? 0 : tie(v, w);
      if (r >= 0.5) twins.push(`${v.name}와 ${w.name}는 최근 넉 달 같이 움직인 편이에요(상관 ${r.toFixed(2)}, 1이면 똑같이). 둘로 나눴다고 위험이 절반이 되진 않아요.`);
    }));
    const list = `<div class="rows">${xs.map(v => `<div><span>${esc(v.name)} <small>${v.s ? "하락장 −30% 가정" : v.x ? v.x.signal ? "" : `${v.u.name}가 파는 가격을 조금 지나칠 때까지` : v.m.signal ? "" : v.adds.length && v.paused !== "one" ? "더 살 몫을 넣어 비상 주문까지" : "비상 주문까지"}</small></span><span>${(v.m || v.x || {}).signal ? "매도 예정" : money(-v.risk) + (account ? ` <small>${share(v.risk / account)}</small>` : "")}</span></div>`).join("")}</div>`;
    if (!account) {
      $("#risk").innerHTML = `<p class="big">${money(-total)}</p><p class="sub">모든 주식이 한꺼번에 최악으로 가면 줄어드는 금액이에요.</p>${list}
        <div class="acts"><button type="button" class="primary" data-open="settings">계좌 금액 넣고 비율로 보기</button></div>`;
      return;
    }
    const scale = Math.max(limit * 1.5, ratio * 1.05);
    $("#risk").innerHTML = `<p class="big">${money(-total)} <small>계좌의 ${share(ratio)}</small></p>
      <p>${over ? `<span class="warn">한도 ${share(limit, 0)}를 넘었어요. 새로 사지 말고 수량부터 줄이세요.</span>` : "아직 괜찮아요. 한도 안이에요."}${going.length ? ` <small>곧 팔 주식(${going.map(v => esc(v.name)).join(", ")})은 뺐어요.</small>` : ""}</p>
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
  const DIP = "200일 평균보다 낮을 때는 크게 빠지는 일이 잦아요";
  const SELL = ["매도", "b-sell"], KEEP = ["보유", "b-hold"], HOLD = ["보류", "b-wait"], HALF = ["절반만 매수", "b-half"], BUY = ["매수", "b-buy"];
  // 새로 사거나 더 살 때의 평가: [평가, 이유, 언제 바뀌나]
  function rateBuy(t) {
    const b = t.b, q = DATA.map.get("QQQ");
    if (t.type === "index") {
      const s = E.indexState(b), next = `${day(s.nextCheck)} 마감 뒤에 다시 평가해요`;
      if (s.full) return [BUY, !s.decidedOn ? "아직 월말 확인 전이에요" : s.fear ? "시장의 공포가 심해요. 이럴 때 산 결과가 가장 좋았어요" : "가격이 200일 평균보다 높아서 흐름이 좋아요", next, s.fear ? "다들 겁먹었을 때가 오히려 기회였어요" : "흐름이 좋아요"];
      return [HALF, DIP, `${day(s.nextCheck)} 마감 가격이 200일 평균(지금 ${usd(s.line)})보다 높으면 매수로 바뀌어요`, "크게 출렁이기 쉬운 때예요"];
    }
    const e = E.entryState(b);
    if (e.quiet) return [HOLD, `${day(b.earnings || b.d[b.n - 1])} 실적 발표가 코앞이에요`, "발표가 나온 뒤 다시 평가해요", "곧 실적 발표라 위험해요"];
    if (!e.ok) return e.ma ? [HOLD, "가격이 50일 평균보다 낮아서 흐름이 약해요", `50일 평균(지금 ${usd(e.ma)})보다 높게 마감하면 다시 평가해요`, "요즘 힘이 빠졌어요"] : [HOLD, "상장한 지 얼마 안 돼 기록이 부족해요", "50일치 가격이 쌓이면 다시 평가해요", "갓 상장해서 아직 몰라요"];
    if (e.short) return [HALF, `상장한 지 얼마 안 돼 가격 기록이 ${b.n}일치뿐이에요`, `${E.RULES.trendMA}일치가 쌓이면 다시 평가해요`, "상장한 지 얼마 안 됐어요"];
    if (e.below) return [HALF, "가격이 200일 평균보다 낮아서 큰 흐름은 아직 약해요", `200일 평균(지금 ${usd(e.trend)})보다 높게 마감하면 다시 평가해요`, "아직 힘이 약해요"];
    if (e.market) return [HALF, `${t.name} 흐름은 좋은데 시장(나스닥100)이 약해요`, `나스닥100이 200일 평균${q && q.b ? `(지금 ${usd(q.b.maTrend[q.b.n - 1])})` : ""}보다 높게 마감하면 매수로 바뀌어요`, "종목은 괜찮은데 시장이 약해요"];
    return [BUY, b.profile.gate ? "가격이 50일 평균과 200일 평균보다 높아서 흐름이 좋아요" : "가격이 200일 평균보다 높아서 큰 흐름이 좋아요", "", "흐름이 좋아요"];
  }
  // 이미 가진 주식의 평가
  const rateHeld = v => v.todo ? v.todo.rate || ["확인 필요", "b-wait"] : v.m || v.s || v.x ? KEEP : ["확인 필요", "b-wait"];
  const toSell = t => demo ? null : views.find(v => v.h.ticker === t.ticker && v.todo && v.todo.act === "sell");
  // 평가 옆에 놓는 확률: 팔 일이 있으면 그 주식의 확률, 아니면 새로 샀을 때 오를 확률
  const rateBar = (t, label) => { const v = toSell(t); return v ? heldOdds(v) : oddsBar(E.upOdds(t.b, t.type), label, "내릴 확률"); };
  // 종목 하나의 최종 평가. 팔아야 할 주식이 있거나 계좌 위험이 한도를 넘었으면 사라고 하지 않는다
  function rate(t) {
    const v = toSell(t);
    if (v) return [v.todo.rate, v.todo.short, "'오늘' 탭 맨 위 안내를 먼저 확인하세요"];
    const a = !demo && views.find(v => v.h.ticker === t.ticker && v.todo && v.todo.kind === "add");
    if (a) return [a.todo.rate, a.todo.short, "'오늘' 탭 맨 위 안내대로 하면 돼요"];
    const r = rateBuy(t);
    return !demo && riskNow().over && r[0] !== HOLD ? [HOLD, "계좌 전체 위험이 한도를 넘었어요", "수량을 줄인 다음 다시 평가해요", "지금은 수량부터 줄이세요"] : r;
  }
  const change = b => b.n > 1 ? b.c[b.n - 1] / b.c[b.n - 2] - 1 : 0;
  const canBuy = word => word === BUY || word === HALF;
  // 관심종목도 하나씩 광고로. 지금 살 자리가 아니면 '사는 방법'을 내밀지 않는다
  function renderStocks() {
    $("#find").hidden = !DATA.search.length;
    // 둘러보기: 추천 순서가 아니라 티커 순서 그대로
    const tour = DATA.cands.filter(c => c.line && !DATA.list.some(t => t.ticker === c.ticker));
    if (put($("#lineup"), tour.map(c => `<button type="button" data-find="${esc(c.ticker)}"><span class="shot"></span>${esc(c.name)}</button>`).join(""))) tour.forEach((c, k) => shot($(`#lineup > :nth-child(${k + 1}) .shot`), { line: c.line, color: copyOf(c).color }));
    if (!put($("#watch"), glue(DATA.list.map(watchAd).join("")))) return;
    DATA.list.forEach((t, k) => { if (t.b) shot($(`#watch > :nth-child(${k + 1}) .shot`), shotOf(t)); });
  }
  const topGoal = t => toSell(t) ? null : E.reach(t.b, t.type);
  function shotOf(t) {
    const g = topGoal(t);
    return { line: E.shape(t.b), color: copyOf(t).color, ...(g ? { goal: g.price, ahead: 4, top: goalTop(goalPrice(g.price), `${up10(g)} ${whole(g.p)}%`) } : {}) };
  }
  const shotLabel = (name, g) => `${name} 최근 반년 주가${g ? `, ${share(g.gain, 0)} 오르면 ${goalPrice(g.price)}` : ""}`;
  function watchAd(t) {
    if (!t.b) return `<article class="tile">${adTop({ name: t.name, ticker: t.ticker, line: "시세를 받지 못했어요." })}</article>`;
    const c = copyOf(t), [word, why, , easy] = rate(t), ch = change(t.b), g = topGoal(t), id = esc(t.ticker);
    return `<article class="tile${c.dark ? " dark" : ""}" style="--c:${c.color}">${adTop({
      name: t.name, ticker: t.ticker, mark: badge(word), say: c.say,
      line: `지금 <b>${usd(t.b.c[t.b.n - 1])}</b> <span class="${tone(ch)}">${pct(ch)}</span>${g ? `<br>한 달 안에 ${up10(g)} <b>${whole(g.p)}%</b>` : ""}`,
      note: `<p class="why">${esc(easy || why)}${old(t)}</p>`,
      acts: `<button type="button" class="primary" data-detail="${id}">더 알아보기</button>${canBuy(word) ? `<button type="button" class="link go" data-detail="${id}" data-at="s-buy">사는 방법</button>` : ""}`,
    })}${rateBar(t, "한 달 뒤 오를 확률")}${shotBox(shotLabel(t.name, g))}</article>`;
  }

  // ── 종목 찾기 ─────────────────────────────────────────
  // 한글은 자음과 모음으로 풀어서 비교한다. 치는 중인 글자('엔빋')도, 헷갈리는 모음('에플', '앤비디아')도 같은 종목으로 찾는다
  const plain = s => s.toLowerCase().replace(/[^a-z0-9가-힣ㄱ-ㅣ&]/g, "");
  const FIRST = [..."ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ"], MID = "ㅏ ㅐ ㅑ ㅒ ㅓ ㅔ ㅕ ㅖ ㅗ ㅗㅏ ㅗㅐ ㅗㅣ ㅛ ㅜ ㅜㅓ ㅜㅔ ㅜㅣ ㅠ ㅡ ㅡㅣ ㅣ".split(" "), LAST = " ㄱ ㄲ ㄱㅅ ㄴ ㄴㅈ ㄴㅎ ㄷ ㄹ ㄹㄱ ㄹㅁ ㄹㅂ ㄹㅅ ㄹㅌ ㄹㅍ ㄹㅎ ㅁ ㅂ ㅂㅅ ㅅ ㅆ ㅇ ㅈ ㅊ ㅋ ㅌ ㅍ ㅎ".split(" ");
  const LIKE = { ㅔ: "ㅐ", ㅖ: "ㅒ", ㄲ: "ㄱ", ㄸ: "ㄷ", ㅃ: "ㅂ", ㅆ: "ㅅ", ㅉ: "ㅈ" };
  const jamo = s => [...s].map(ch => { const k = ch.charCodeAt(0) - 0xac00; return k < 0 || k > 11171 ? ch : FIRST[k / 588 | 0] + MID[(k % 588) / 28 | 0] + LAST[k % 28]; }).join("").replace(/[ㅔㅖㄲㄸㅃㅆㅉ]/g, c => LIKE[c]);
  const initials = s => [...s].map(ch => { const k = ch.charCodeAt(0) - 0xac00; return k < 0 || k > 11171 ? ch : FIRST[k / 588 | 0]; }).join("");
  const keysOf = t => t.keys ??= (() => { const words = [...t.name.split(" "), ...t.alias.split(" ")].map(plain).filter(Boolean), name = plain(t.name); return { id: plain(t.ticker), name, alias: plain(t.alias), words, first: initials(name), jamo: [name, ...words].map(jamo) }; })();
  // q가 w의 앞부분과 몇 글자나 다른가 (빠짐, 더 침, 바꿔 침, 앞뒤 뒤바뀜)
  function typos(q, w) {
    let old = [], row = Array.from({ length: w.length + 1 }, (_, j) => j);
    for (let i = 1; i <= q.length; i++) {
      const next = [i];
      for (let j = 1; j <= w.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (q[i - 1] !== w[j - 1]), i > 1 && j > 1 && q[i - 1] === w[j - 2] && q[i - 2] === w[j - 1] ? old[j - 2] + 1 : 99);
      old = row; row = next;
    }
    return Math.min(...row);
  }
  // { xs: 찾은 종목, guess: 비슷한 이름으로 짐작한 것이면 true }
  function search(text) {
    const q = plain(text.trim().replace(/\.l$/i, "")), z = jamo(q), sort = (f, max) => DATA.search.filter(t => !DATA.search.some(s => s.us && s.of === t.ticker)).map(t => [f(keysOf(t)), t]).filter(x => x[0] < max).sort((a, b) => a[0] - b[0] || a[1].name.length - b[1].name.length).map(x => x[1]);
    if (!q) return { xs: [] };
    if (/^[ㄱ-ㅎ]+$/.test(q)) return { xs: sort(k => k.first === q ? 0 : k.first.startsWith(q) ? 1 : 9, 9) };
    const xs = LEVERAGE.test(q) ? [] : sort(k => k.id === q || k.name === q ? 0 : k.words.includes(q) ? 1 : k.name.startsWith(q) ? 2 : k.id.startsWith(q) ? 3 : k.words.some(w => w.startsWith(q)) || k.alias.startsWith(q) ? 4
      : k.jamo.some(w => w.startsWith(z)) ? 5 : q.length > 1 && (k.name.includes(q) || k.alias.includes(q)) ? 6 : 9, 9);
    if (xs.length || LEVERAGE.test(q) || NOPE.some(([re]) => re.test(q))) return { xs };
    // '애플 주가', '엔비디아 살까'처럼 이름 뒤에 말이 더 붙은 경우
    const more = sort(k => { const n = Math.max(0, ...k.jamo.filter(w => w.length > 3 && /[ㄱ-ㅣ]/.test(w) && z.startsWith(w)).map(w => w.length)); return n ? 50 - n : 99; }, 99);
    if (more.length) return { xs: more.slice(0, 3) };
    const max = z.length >= 10 ? 2 : z.length >= 5 ? 1 : 0;
    return { xs: max ? sort(k => Math.min(...k.jamo.filter(w => w.length > 3).map(w => typos(z, w))), max + 1).slice(0, 3) : [], guess: true };
  }
  // 목록에 없는 게 당연한 것들은 이유를 말해준다
  const LEVERAGE = /^(tqqq|upro|tsll|nvdl|티큐|레버리지)/;
  // SOXL의 기준이 되는 반도체 ETF(SOXX)는 시세만 쓰고 찾기에는 안 나온다. 개별 매매 규칙이 맞는지 확인하지 않았다
  const NOPE = [
    [/^(삼성|lg|현대|카카오|네이버|기아|셀트리온|한화|포스코|에코프로|두산|코스피|코스닥|\d{6}$)/, "한국 주식은 아직 없어요. 미국에 상장된 주식만 볼 수 있어요."],
    [/^(금|금값|골드|gld|iau|은|slv|채권|국채|tlt|달러|환율|원유|석유|유가|uso)$/, "금, 채권, 원유는 주식과 다르게 움직여서 이 규칙으로 볼 수 없어요."],
    [/^(이더리움|도지|리플|솔라나|ibit|btc|eth|xrp)/, "코인은 다루지 않아요."],
    [/^(soxx|smh|xl[a-z]|jepi|jepq|qyld|arkk|vix)$/, "이 상품은 규칙이 맞는지 아직 확인하지 못해서 넣지 않았어요."],
  ];
  // act: 눌렀을 때 할 일 (find 열어보기, pick 주식 추가에서 고르기)
  function foundList(text, act, word) {
    const q = plain(text), { xs, guess } = search(text), no = NOPE.find(([re]) => re.test(q));
    return !q ? "" : xs.length
      ? (guess ? `<p class="sub">혹시 이 종목인가요?</p>` : "") + xs.slice(0, 6).map(t => `<button type="button" class="tick" data-${act}="${esc(t.ticker)}" style="--c:${copyOf(t).color}"><i></i><b>${esc(t.name)} <small>${esc(t.ticker)}</small></b><span class="r">${word}</span></button>`).join("")
      : LEVERAGE.test(q) ? `<p>2배, 3배 ETF는 하루만 사고팔 때 써요. '오늘' 탭의 '하루'에 있어요.</p>${act === "find" ? `<div class="acts"><button type="button" data-go="ch-day">'하루'로 가기</button></div>` : ""}`
      : `<p>${no ? no[1] : `못 찾았어요. 영어 이름이나 티커로도 쳐보세요. <span class="sub">미국 대형주와 인기 종목 ${DATA.search.length}개 안에서 찾아요.</span>`}</p>`;
  }
  const renderFound = () => { $("#found").innerHTML = foundList($("#q").value, "find", "보기"); };
  $("#q").oninput = renderFound;
  $("#q").onfocus = () => setTimeout(() => $("#find").scrollIntoView(), 300);   // 키보드가 올라온 뒤에도 결과가 보이게 맨 위로
  $("#find").onsubmit = e => { e.preventDefault(); const b = $("#found [data-find]"); if (b) { $("#q").blur(); find(b.dataset.find); } };
  let finding = "";
  // 시세를 아직 안 받은 종목이면 받은 다음에 연다
  async function find(ticker, at) {
    finding = ticker;
    const from = document.querySelectorAll(`[data-find="${ticker}"]`), label = $(`#found [data-find="${ticker}"] .r`);
    from.forEach(b => b.setAttribute("aria-busy", "true"));
    if (label) label.textContent = "여는 중…";
    await need([ticker]);
    if (label) label.textContent = "보기";
    from.forEach(b => b.removeAttribute("aria-busy"));
    if (finding !== ticker || sheet.open) return;   // 기다리는 사이 다른 종목을 눌렀다
    const t = DATA.map.get(ticker);
    if (t && t.b) return detail(ticker, at);
    DATA.map.delete(ticker);   // 다시 누르면 새로 받는다
    toast("시세를 받지 못했어요. 잠시 뒤 다시 눌러주세요");
  }

  // ── 지난 거래 ──────────────────────────────────────────
  const result = x => { const cost = x.qty * x.entry, pl = sum(x.sold, s => s.qty * s.price) - cost; return { pl, r: pl / cost }; };
  // 해외주식 세금: 1년 동안 원화로 번 돈에서 250만원을 빼고 남은 돈의 22%. 산 돈은 산 날, 판 돈은 판 날 환율로 바꾼다.
  // 해는 판 날이 아니라 돈이 들어온 날로 나눈다. 미국 주식은 하루 이틀 뒤에 들어와서, 그해 마지막 거래일 이틀 전까지 판 것이 그해 것이다
  const TAX = { free: 250, rate: 0.22, until: y => E.shiftSession(`${y}-12-31`, -2) };
  function taxPart() {
    const today = new Date(Date.now() + 9 * 36e5).toISOString().slice(0, 10), y = +today.slice(0, 4), at = d => rateOn(d) || DATA.usdkrw, man = v => `${commas(Math.abs(Math.round(v)), 0)}만원`;
    const sells = [...S.closed, ...S.holdings].flatMap(x => x.sold.map(s => ({ d: s.date, won: s.qty * (s.price * at(s.date) - x.entry * at(x.date)) / 1e4 })));
    const line = (y, name, due) => {
      const xs = sells.filter(s => s.d > TAX.until(y - 1) && s.d <= TAX.until(y)), won = sum(xs, s => s.won), tax = Math.round((won - TAX.free) * TAX.rate);
      return !xs.length ? "" : `<p>환율까지 넣으면 ${won < 0 ? `${name} ${man(won)} 손해라 세금이 없어요.` : `${name} 번 돈은 <b>${man(won)}</b>. ${tax > 0 ? `${due} <b>약&nbsp;${man(tax)}</b>이에요.` : won < TAX.free - 1 ? `${man(TAX.free - won)}을 더 벌어도 세금이 없어요.` : "세금은 없어요."}`}</p>`;
    };
    const rows = !DATA.usdkrw ? "" : (today.slice(5, 7) < "06" ? line(y - 1, "작년에", "5월에 낼 세금은") : "") + line(y, "올해", "세금은"), last = TAX.until(y);
    return rows && `${rows}
      ${more("tax", "세금은 어떻게 나와요?", `<p>해외주식은 1년 동안 번 돈에서 ${TAX.free}만원을 빼고, 남은 돈의 22%를 내요. 손해 본 것도 같이 합쳐요. 신고는 다음 해 5월이에요.</p>
      <p>세금은 원화로 계산해요. 산 날과 판 날의 환율이 다르면 달러로 번 돈과 차이가 나요.</p>
      ${today.slice(5, 7) === "12" && market().date <= last ? `<p><b>올해 것으로 넣으려면</b> 미국 주식은 ${day(last)} 밤 장까지 팔아야 해요. 돈이 들어오는 데 하루 이틀 걸려서, 그 뒤에 팔면 내년 것이 돼요.</p>` : ""}
      <p class="sub">수수료를 빼지 않은 대략의 계산이에요. 런던 상품은 기준이 다를 수 있어요. 정확한 금액은 증권사 앱에서 확인하세요.</p>`)}`;
  }
  function renderClosed() {
    const xs = S.closed.map((x, i) => ({ x, i, ...result(x) })).reverse();
    $("#closedSec").hidden = !xs.length;
    if (!xs.length) return;
    const win = xs.filter(v => v.pl > 0), lose = xs.filter(v => v.pl <= 0), avg = v => sum(v, z => z.r) / v.length;
    $("#closed").innerHTML = `<p>${xs.length}번 거래해서 <b class="${tone(sum(xs, v => v.pl))}">${money(sum(xs, v => v.pl), true)}</b>.
      ${win.length && lose.length ? `벌 때 평균 ${pct(avg(win))}, 잃을 때 평균 ${pct(avg(lose))}.` : ""}</p>
      ${xs.slice(0, 20).map(v => `<button type="button" class="tick" data-act="closed" data-i="${v.i}"><b>${esc(v.x.ticker)}</b><span class="r ${tone(v.pl)}">${pct(v.r)}</span>
        <small>${v.x.date ? day(v.x.date) + " ~ " : ""}${day(v.x.sold[v.x.sold.length - 1].date)}</small><small class="r">${money(v.pl, true)}</small></button>`).join("")}${taxPart()}`;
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
      aria: `${t.name} 가격과 파는 가격. ${word}가 ${usd(entry)}, 지금 ${usd(px)}, 파는 가격 ${usd(m.stop)}`,
      labels: [
        { v: px, name: "마감", text: price(px), cls: "l-price" },
        { v: m.stop, name: "팔 가격", text: price(m.stop), cls: safe ? "l-safe" : "l-risk" },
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
      tip: i => `<b>${day(b.d[a + i])}</b><br>마감 ${usd(closes[i])}${stopOf(i) == null ? "" : `<br>파는 가격 ${usd(stopOf(i))}`}${i === hit ? `<br>첫 목표 ${usd(m.target)}까지 오름` : ""}`,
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
      aria: `${t.name} 최근 1년 가격. 마감 ${usd(closes[n - 1])}, ${lines.map(l => `${l.name} 평균 ${usd(l.v[n - 1])}`).join(", ")}`,
      labels: [{ v: closes[n - 1], name: "마감", text: price(closes[n - 1]), cls: "l-price" }, ...lines.map(l => ({ v: l.v[n - 1], name: l.name, text: price(l.v[n - 1]), cls: l.cls })),
        ...(buy >= 0 ? [{ v: h.entry, name: "매수", text: price(h.entry), cls: "l-mute" }] : [])],
      ticks: [{ i: 0, text: month(b.d[a]) }, ...(buy >= 0 ? [{ i: buy, text: `매수 ${day(b.d[a + buy])}`, keep: true }] : []), { i: n - 1, text: month(b.d[b.n - 1]) }],
      marks: (x, y, R) => lines.map(l => `<path class="${l.cls}" d="${line(l.v.map((v, i) => [i, v]).filter(p => p[1] != null), x, y)}"/>`).join("")
        + `<path class="l-price" d="${line(closes.map((c, i) => [i, c]), x, y)}"/>`
        + (buy >= 0 ? `<line class="ref" x1="${x(buy)}" x2="${R}" y1="${y(h.entry)}" y2="${y(h.entry)}"/>` : "")
        + ends.map(i => `<circle class="${closes[i] > b.maTrend[a + i] ? "f-safe" : "f-risk"}" cx="${x(i)}" cy="${y(closes[i])}" r="5"/>`).join(""),
      dots: i => [{ v: closes[i], cls: "f-price" }],
      tip: i => `<b>${day(b.d[a + i])}</b><br>마감 ${usd(closes[i])}${lines.map(l => l.v[i] == null ? "" : `<br>${l.name} 평균 ${usd(l.v[i])}`).join("")}`,
    });
  }

  // 최근 다섯 달 가격과 일목 구름, 그리고 오르면 닿을 목표 셋
  function hopeChart(el, t) {
    const b = t.b, g = E.aims(t.type).map(x => E.reach(b, t.type, x)), a = Math.max(0, b.n - 105), n = b.n - a, end = n - 1 + 20, closes = b.c.slice(a), last = closes[n - 1];
    const band = E.cloud(b).slice(a, a + end + 1).map((v, i) => v && [i, ...v]).filter(Boolean);
    chart(el, {
      n, slots: end + 1, height: 220, gutter: 104, ...range([...closes, ...g.map(x => x.price)]),
      aria: `${t.name} 최근 다섯 달 가격과 한 달 목표 ${g.map(x => `${goalPrice(x.price)} 확률 ${whole(x.p)}%`).join(", ")}`,
      labels: [...g.map(x => ({ v: x.price, name: pct(x.gain, 0), text: goalPrice(x.price), cls: "l-hope" })), { v: last, name: "지금", text: goalPrice(last), cls: "l-price" }],
      ticks: [{ i: 0, text: month(b.d[a]) }, { i: end, text: "한 달 뒤", keep: true }],
      marks: (x, y) => { const lim = v => Math.min(196, Math.max(2, y(v)));
        return (band.length ? `<path class="cloud" d="${band.map(([i, , v], k) => `${k ? "L" : "M"}${x(i).toFixed(1)} ${lim(v).toFixed(1)}`).join("")}${band.slice().reverse().map(([i, v]) => `L${x(i).toFixed(1)} ${lim(v).toFixed(1)}`).join("")}Z"/>` : "")
          + `<path class="hope" d="M${x(n - 1)} ${y(last)}L${x(end)} ${y(g[2].price)}L${x(end)} ${y(g[0].price)}Z"/>`
          + g.map(v => `<line class="l-hope" stroke-width="2" x1="${x(n - 1)}" y1="${y(last)}" x2="${x(end)}" y2="${y(v.price)}"/>`).join("") + `<path class="l-price" d="${line(closes.map((c, i) => [i, c]), x, y)}"/>`; },
      dots: i => [{ v: closes[i], cls: "f-price" }],
      tip: i => `<b>${day(b.d[a + i])}</b><br>마감 ${usd(closes[i])}`,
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
  // act = 제목 옆에 놓는 버튼(사는 방법)
  function openSheet(title, body, act = "") {
    sheet.innerHTML = `<div class="sheet"><header><h2 id="sheetTitle">${esc(title)}</h2><div>${act}<button type="button" data-close>닫기</button></div></header>${body}</div>`;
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
      if (stop) { warn.textContent = stop; warn.hidden = false; warn.scrollIntoView({ block: "nearest" }); } else if (f.isConnected) sheet.close();   // 저장하고 바로 다른 창을 열었으면 그대로 둔다
    });
    return f;
  }
  const field = (name, label, value = "", hint = "", cls = "") =>
    `<label class="${cls}" for="f-${name}">${label}<input id="f-${name}" name="${name}" inputmode="decimal" autocomplete="off" value="${esc(value)}">${hint ? `<small>${hint}</small>` : ""}</label>`;
  const dateField = (label, value, min = "", first = "") =>
    `<label class="full" for="f-date">${label}<input id="f-date" name="date" type="date" value="${value}" min="${min}" max="${market().date}"><small>${first}현지 날짜 기준. 한국 시간 자정을 넘겨 사고팔았다면 전날이에요</small></label>`;
  const lastSession = () => { const d = market().date; return E.isSession(d) ? d : E.shiftSession(d, -1); };

  function editForm(i = -1, init = {}, then) {
    const h = i < 0 ? { date: lastSession(), plan: [], ...init } : S.holdings[i], rest = init.rest || sum(h.plan, q => q);   // rest = 앞으로 더 살 수량
    const of = id => DATA.search.find(t => t.ticker === id) || { ticker: id, name: id, alias: "" };
    const chosen = id => { const t = of(id); return `<div class="chosen" style="--c:${copyOf(t).color}"><i></i><b>${esc(t.name)} <small>${esc(id)}</small></b><button type="button" class="link" data-again>바꾸기</button></div>`; };
    let asked = "";
    const f = openForm(i < 0 ? "주식 추가" : "주식 수정", `
<div class="full stockpick"><input type="hidden" id="f-ticker" name="ticker" value="${esc(h.ticker || "")}"><label for="f-q"${h.ticker ? " hidden" : ""}>종목<input id="f-q" type="search" placeholder="이름이나 티커로 검색" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="search"></label><div class="picks" aria-live="polite">${h.ticker ? chosen(h.ticker) : ""}</div></div>
      ${field("entry", "매수가 ($)", h.entry || "", "나눠 샀으면 평균 가격")}${field("qty", "수량 (주)", h.qty || "", "소수점 가능")}
      ${dateField("매수일", h.date || "", "", "나눠 샀으면 처음 산 날. ")}
      ${field("more", "앞으로 더 살 수량 (주)", rest || "", `<span id="moreHint"></span>`, "full")}
      <details${h.stop || h.target ? " open" : ""}><summary>파는 가격과 목표 직접 정하기</summary><p class="sub">비워두면 종목의 흔들림에 맞춰 자동으로 정해요. 개별주에만 적용되고, 직접 정하면 나눠 사기 안내는 꺼져요.</p>
        <div class="two">${field("stop", "이 아래로 끝나면 팔기 ($)", h.stop || "")}${field("target", "첫 목표가 ($)", h.target || "")}</div></details>`,
    "저장", v => {
      const n = clean({ ...h, ...v, ref: 0 });   // 저장한 뒤 settle()이 지금 시세로 다시 적는다
      if (n.ticker !== h.ticker || n.entry !== h.entry || n.date !== h.date) n.restart = "";   // 매수 정보를 고치면 처음부터 다시 계산
      if (n.ticker !== h.ticker) Object.assign(n, { planned: "", keep: 0 });
      if (!n.ticker) return "종목 이름을 치고, 나온 종목을 눌러 골라주세요.";
      if (!(n.entry > 0) || !(n.qty > 0)) return "매수가와 수량을 숫자로 넣어주세요.";
      if (!n.date) return "매수일을 골라주세요.";
      if (n.date > market().date) return "아직 오지 않은 날짜예요.";
      if (sum(n.sold, s => s.qty) >= n.qty) return "이미 기록한 매도 수량보다 많아야 해요.";
      const b = DATA.map.get(n.ticker) && DATA.map.get(n.ticker).b, k = b ? b.d.indexOf(n.date) : -1, key = JSON.stringify([n.ticker, n.entry, n.date]);
      if (asked !== key) {
        asked = key;
        const lever = DATA.search.some(t => t.ticker === n.ticker && t.type === "lever" && !t.us);
        if (!(lever ? E.isLondon : E.isSession)(n.date)) return `${day(n.date)}은 ${lever ? "런던" : "미국"} 휴장일이에요. 날짜를 확인해 주세요. 맞으면 저장을 한 번 더 누르세요.`;
        if (k >= 0 && (n.entry > b.h[k] * 1.005 || n.entry < b.l[k] * 0.995))
          return `${day(n.date)} 가격 범위는 ${usd(b.l[k])}~${usd(b.h[k])}였어요. 날짜나 매수가를 확인해 주세요. 맞으면 저장을 한 번 더 누르세요.`;
      }
      Object.assign(n, splitPlan(n, h, num(v.more), rest));
      if (i < 0) S.holdings.push(n); else S.holdings[i] = n;
      save("저장했어요");
      if (then) then();
    });
    const q = f.querySelector("#f-q"), picks = f.querySelector(".picks"), ticker = f.elements.ticker;
    // 나눠 사는 방법은 종목마다 다르다. 3배 상품은 나눠 사지 않는다
    const hint = () => { const type = of(ticker.value).type; f.elements.more.parentNode.hidden = type === "lever" || !!h.restart; f.querySelector("#moreHint").textContent = `${type === "index" ? "한 달에 한 번씩, 두 번에 나눠 살 날을" : "가격이 내려오면 두 번에 나눠 살 때를"} 알려드려요. 다 샀으면 비워두세요`; };
    const pick = id => { ticker.value = id; q.parentNode.hidden = true; picks.innerHTML = chosen(id); hint(); need([id]); };   // 저장할 때 그날 가격 범위와 맞는지 보려고 시세를 미리 받는다
    q.oninput = () => { picks.innerHTML = foundList(q.value, "pick", "선택"); };
    q.onkeydown = e => { if (e.key !== "Enter" || e.isComposing) return; e.preventDefault(); const b = picks.querySelector("[data-pick]"); if (b) { pick(b.dataset.pick); f.elements.entry.focus(); } };
    picks.onclick = e => {
      const b = e.target.closest("[data-pick],[data-again]");
      if (!b) return;
      if (b.dataset.pick) { pick(b.dataset.pick); f.elements.entry.focus(); }
      else { ticker.value = ""; q.value = ""; picks.innerHTML = ""; q.parentNode.hidden = false; q.focus(); }
    };
    hint();
    if (i >= 0) confirmButton(f, "이 기록 삭제", "한 번 더 누르면 삭제돼요", () => { S.holdings.splice(i, 1); save("삭제했어요"); });
  }

  // 앞으로 더 살 수량(more)을 2차와 3차로 나눠 적는다. 개별주는 1차 가격(first)이 2차, 3차, 손절선의 기준이다. was = 칸에 미리 채워둔 수량
  function splitPlan(n, h, more, was) {
    const type = (DATA.search.find(t => t.ticker === n.ticker) || {}).type, stock = type !== "index", same = n.ticker === h.ticker && h.qty > 0 && !h.price;
    if (type === "lever" || n.restart || (stock && (n.stop || n.target))) return { first: 0, last: "", plan: [] };
    if (h.price) more = more === was ? Math.max(0, +(h.qty + was - n.qty).toFixed(2)) : more;   // '사는 방법'에서 왔는데 1차를 다르게 샀으면 나머지로 맞춘다
    if (!same) return { first: stock && more ? n.entry : 0, last: "", plan: more ? E.restOf(more) : [] };
    const plan = more === was ? h.plan : h.last && !h.plan[0] ? [0, more] : E.restOf(more), split = h.first > 0 || more > 0;
    return { first: !stock || !split ? 0 : h.first > 0 && (h.last || n.entry === h.entry) ? h.first : n.entry, last: h.last, plan: split || !stock ? plan : [] };
  }
  // 되돌릴 수 없는 일은 두 번 눌러야 실행된다
  function confirmButton(parent, text, again, run, cls = "danger full") {
    const b = Object.assign(document.createElement("button"), { type: "button", className: cls, textContent: text });
    b.onclick = () => { if (b.dataset.sure) { sheet.close(); run(); } else { b.dataset.sure = 1; b.textContent = again; b.classList.add("warn"); } };
    parent.append(b);
  }

  function sellForm(i, todo) {
    const { h, left, name, s } = views[i];
    openForm(`${name} 매도 기록`, `${field("qty", "판 수량 (주)", (todo && todo.qty) || left, `지금 ${shares(left)} 보유`)}${field("price", "판 가격 ($)", todo && todo.price && todo.kind !== "gain" ? todo.price.toFixed(2) : "", "나눠 샀거나 팔았으면 평균 가격")}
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

  // 나눠 사는 중이면 다음 차례의 수량을 채워둔다. 더 많이 샀으면 그만큼 다음 몫에서 뺀다
  function buyForm(i, todo) {
    const { h, left, name, s, adds = [] } = views[i], next = todo && todo.kind === "add" ? todo : !todo && adds[0] ? { qty: adds[0].qty, steps: [adds[0].k] } : null;
    openForm(`${name} ${next ? nth(next.steps) + " 매수 기록" : "추가 매수"}`, `${field("qty", "산 수량 (주)", (next || todo || { qty: "" }).qty)}${field("price", "산 가격 ($)", "", "나눠 샀거나 팔았으면 평균 가격")}${dateField("산 날짜", lastSession(), h.date)}`, "저장", v => {
      const q = num(v.qty), p = num(v.price);
      if (!(q > 0) || !(p > 0)) return "수량과 가격을 숫자로 넣어주세요.";
      if (!v.date || v.date < h.date) return "처음 산 날 이후 날짜를 골라주세요.";
      let extra = next ? q - next.qty : 0;
      const plan = h.plan.map((x, k) => { if (next && next.steps.includes(k + 2)) return 0; const cut = Math.min(x, Math.max(0, extra)); extra -= cut; return +(x - cut).toFixed(4); });
      const n = { ...h, qty: +(left + q).toFixed(4), entry: +((left * h.entry + q * p) / (left + q)).toFixed(4), sold: [], last: v.date, plan };
      if (h.sold.length) S.closed.push({ ...h, qty: sum(h.sold, x => x.qty) });   // 앞서 판 몫은 지난 거래로 남긴다
      if (s) n.done = s.since;
      S.holdings[i] = n; save(`기록했어요. 이제 평균 ${usd(n.entry)}예요`);
    });
  }

  function closedSheet(i) {
    const x = S.closed[i], { pl, r } = result(x);
    openSheet(`${x.ticker} 지난 거래`, `<p class="big ${tone(pl)}">${pct(r)} <small>${money(pl, true)}</small></p>${wonLine(inWon(x, 0, 0))}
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

  // ── 종목 하나의 제품 페이지: 광고, 한눈에, 주가, 어디까지, 사는 방법, 알아둘 점 ──
  function goalRows(t) {
    const [a, m, z] = E.aims(t.type), at = (x, days) => E.reach(t.b, t.type, x, days), mid = at(m);
    if (!mid) return "";
    const r = x => `<div><span>${share(x.gain, 0)} 오르면</span><b>${goalPrice(x.price)}</b><b>${whole(x.p)}%</b></div>`;
    return `<p>그 기간 안에 <b>한 번이라도</b> 그만큼 오를 확률이에요. 종목마다 달라요.</p><div class="goals"><p class="sub">한 달 안에 오를 확률</p>${r(at(a))}${r(mid)}${r(at(z))}<p class="sub">석 달 안에 오를 확률</p>${r(at(m, 60))}${r(at(z, 60))}</div><p class="sub">${share(m, 0)}의 근거: ${basis(mid)}.</p>`;
  }
  function chartGood(t) {
    const xs = E.chartView(t.b), good = xs.filter(x => x.on), yet = xs.filter(x => !x.on);
    return good.length ? `<p class="chips" role="list" aria-label="차트에서 좋은 점">${good.map(x => `<span role="listitem">✓ ${x.name}</span>`).join("")}</p>${yet.length ? `<p class="sub">아직인 것: ${yet.map(x => x.name).join(", ")}</p>` : ""}` : "";
  }
  const goalNote = () => more("goal", "이 확률, 믿어도 되나요?", `<p>두 가지를 반씩 섞어요. 하나는 이 종목이 지난 10년 동안 실제로 그만큼 오른 비율, 하나는 최근 석 달 동안 얼마나 크게 움직였는지예요. 많이 움직이는 종목일수록 확률이 높아요.</p>
    <p><b>실제와 맞춰봤어요.</b> 계산법을 정할 때 안 쓴 미국 대형주 492개의 2013~2018년 기록으로, 한 달 안에 10% 오를 확률을 확인했어요.</p>
    <div class="rows">${[["예상", "실제"], [14, 12], [24, 23], [34, 34], [44, 43]].map(([x, y], k) => `<div><span>${k ? x + "%라고 했을 때" : x}</span><span>${k ? `<b>${y}%</b>` : y}</span></div>`).join("")}</div>
    <p>석 달 확률은 조금 높게 나오는 편이에요. 같은 기록에서 10%는 평균 43%로 예상했고 실제는 39%였어요. 나스닥100과 S&amp;P500도 한 달 안에 5% 오를 확률을 평균 32%로 예상했고 실제는 27%였어요.</p>
    <p class="sub">확률이 높은 종목은 크게 빠질 확률도 높은 편이에요. 한 번 올랐다가 다시 내려온 경우도 들어 있어요. 위의 ✓ 표시는 지금 차트 모습을 알려주는 것뿐이에요. 표시가 많다고 더 오르지는 않았어요.</p>`);
  const chapter = (id, title, sub, html) => `<section class="chap" id="${id}"><h3 class="ttl"><b>${title}</b> <span>${sub}</span></h3>${html}</section>`;
  // 3배 상품의 제품 페이지. 권하는 상품이 아니라서 짧게, 테슬라로 보라는 말부터
  function leverDetail(t) {
    const u = DATA.map.get(t.of), c = copyOf(t), b = t.b, ch = change(b), un = u ? esc(u.name) : "";
    if (!u || !u.b) return toast("시세를 받지 못했어요. 잠시 뒤 다시 눌러주세요");
    const bad = E.worstDay(u.b), r = rate(u), ok = canBuy(r[0]), g = ok && E.reach(u.b, u.type), gain = g && E.x3Move(u.b, 1 + g.gain, MONTH) - 1, odds = E.x3Odds(u.b), mine = !demo && views.find(v => v.h.ticker === t.ticker);
    openSheet(t.name, glue(`
      <div class="tile${c.dark ? " dark" : ""}" style="--c:${c.color}">${adTop({ name: t.name, ticker: t.ticker, mark: badge(ok ? ["짧게만", "b-half"] : HOLD), say: c.say,
        line: ok ? ["<b>며칠에서 몇 주만.</b>", `길게 믿는다면 ${un}${t.us ? "가" : " 주식이"} 나아요.`] : ["<b>지금은 참으세요.</b>", `${un}: ${esc(r[3] || r[1])}.`] })}${shotBox(shotLabel(t.name))}</div>
      <div class="bento">${g ? bestCard(`${un}가 ${share(g.gain, 0)} 오르면`, gain, g.p, "한 달 안에 그럴 확률", basis(g)) : ""}
        ${card("한 달 뒤 오를 확률", `${whole(odds)}%`, `${track(odds)}내릴 확률 ${100 - whole(odds)}%`)}${card(`${un}가 하루 1% 움직이면`, "약 3%", "오를 때도 내릴 때도")}</div>
      ${chapter("s-chart", "주가.", `${usd(b.c[b.n - 1])} <span class="${tone(ch)}">${pct(ch)}</span>`, `<div data-chart></div><p class="sub">${day(b.d[b.n - 1])} ${t.us ? "미국" : "런던"} 마감 가격, 달러 기준</p>`)}
      ${forcePart(u)}
      ${chapter("s-buy", "사는 방법.", "적게, 짧게.", `<div class="rows"><div><span>얼마나</span><span>${un} 살 돈의 <b>1/3</b>, 많아도 <b>계좌의 ${share(E.X3.cap, 0)}</b></span></div><div><span>나눠 사면</span><span>도움이 안 됐어요. 처음부터 적게</span></div><div><span>절반 팔 때</span><span>산 가격보다 <b>${share(E.X3.take, 0)} 오르면</b>${u.b.profile.cushion ? ", 또는 실적 발표 전" : ""}</span></div><div><span>전부 팔 때</span><span>${un}가 산 뒤 가장 높았던 가격보다 <b>${share(E.x3Rule(u.b).drop, 0)} 낮게 마감하면</b></span></div><div><span>어디서</span><span>${t.us ? "미국장, 한국 밤 11시 30분부터 <small>여름은 10시 30분</small>" : "런던장, 한국 오후 5시부터 <small>여름은 4시</small>"}</span></div><div><span>가장 나빴던 하루</span><span>${un} ${pct(bad.r, 0)}, 이 상품은 약 <b>${pct(bad.r * E.X3.times, 0)}</b></span></div></div>
        ${leverWhy(u)}<div class="acts"><button type="button" class="primary" ${mine ? `data-tab="mine">내 주식에서 보기` : `data-add="${esc(t.ticker)}" data-price="" data-qty="">가지고 있으면 내 주식에 추가`}</button></div>`)}`));
    shot(sheet.querySelector(".shot"), { line: E.shape(b), color: c.color }, "sheet");
    trendChart(sheet.querySelector("[data-chart]"), t);
  }
  function detail(ticker, at) {
    if (DATA.map.get(ticker).type === "lever") return leverDetail(DATA.map.get(ticker));
    const t = DATA.map.get(ticker), b = t.b, ch = change(b), isIndex = t.type === "index", c = copyOf(t);
    const start = t.live ? t.live.price : b.c[b.n - 1], px = usd(b.c[b.n - 1]);
    const [word, why, next, easy] = rate(t), drop = isIndex ? null : E.dropOdds(b), odds = E.upOdds(b, t.type), sell = toSell(t);
    const g = topGoal(t), far = g && E.reach(b, t.type, undefined, 60);
    const hook = { [BUY[0]]: "지금 사도 돼요.", [HALF[0]]: "사도 되지만 평소의 절반만.", [HOLD[0]]: "지금은 참으세요." }[word[0]] || "";
    openSheet(t.name, glue(`
      <div class="tile${c.dark ? " dark" : ""}" style="--c:${c.color}">${adTop({ name: t.name, ticker, mark: badge(word), say: c.say, line: [hook ? `<b>${hook}</b>` : "", `${esc(easy || why)}${/[.!?]$/.test(easy || why) ? "" : "."}`] })}${shotBox(shotLabel(t.name, g))}</div>
      <div class="bento">${g ? aimCard(g) : ""}
        ${sell ? `<div class="card wide">${heldOdds(sell)}</div>` : card("한 달 뒤 오를 확률", `${whole(odds)}%`, `${track(odds)}내릴 확률 ${100 - whole(odds)}%`)}
        ${far ? card(`석 달 안에 ${up10(far)}`, `${whole(far.p)}%`, `${goalPrice(far.price)}까지`) : ""}
        ${drop == null ? "" : `<p class="foot-note">한 달 안에 10% 넘게 빠질 확률은 ${whole(drop)}%예요.</p>`}</div>
      ${chapter("s-chart", "주가.", `${px} <span class="${tone(ch)}">${pct(ch)}</span>`, `<p><b>${esc(why)}.</b>${next ? ` ${esc(next)}.` : ""}</p><div data-chart></div>
        <p class="sub">${day(b.d[b.n - 1])} 마감 가격${t.live ? `, 지금은 ${usd(t.live.price)}(${clock(t.live.at)})` : ""}. ${isIndex ? "점은 월말마다 확인한 결과예요. 초록은 200일 평균보다 높았던 달, 주황은 낮았던 달" : b.profile.gate ? "50일 평균보다 높을 때만 새로 사요" : "50일 평균은 참고만 하세요. 이 종목은 이걸로 살지 말지 정하지 않아요"}</p>`)}
      ${isIndex ? "" : forcePart(t)}
      ${E.reach(b, t.type) ? chapter("s-goal", "얼마나 오를까.", "오를 폭마다 확률이 달라요.", `<div data-hope></div>${goalRows(t)}${chartGood(t)}${goalNote()}`) : ""}
      ${chapter("s-buy", "사는 방법.", isIndex ? "한 달에 한 번씩, 세 번." : "먼저 절반, 떨어지면 조금씩.", `${isIndex ? "" : earningsLine(t)}
        <form><label class="full" for="f-buy">살 가격 ($)<input id="f-buy" inputmode="decimal" autocomplete="off" value="${start.toFixed(2)}"></label></form>
        <div id="calc" aria-live="polite"></div>`)}
      ${character(t)}
      <div class="folds">${more("odds", "확률은 어떻게 나왔나", oddsNote(t))}
      ${more("proof", "이 규칙, 과거엔 어땠나", `<div id="proof"></div>`)}</div>`), canBuy(word) ? `<button type="button" class="primary" data-jump="s-buy">사는 방법</button>` : "");
    shot(sheet.querySelector(".shot"), shotOf(t), "sheet");
    trendChart(sheet.querySelector("[data-chart]"), t);
    if (sheet.querySelector("[data-hope]")) hopeChart(sheet.querySelector("[data-hope]"), t);
    const input = $("#f-buy"), draw = () => { $("#calc").innerHTML = calc(t, num(input.value)); };
    input.oninput = draw; draw();
    input.form.onsubmit = e => { e.preventDefault(); input.blur(); };
    proof(t, 5);
    if (at) $("#" + at).scrollIntoView();
  }

  // 종목마다 규칙이 다른 이유. 숫자는 2026-12-21까지의 일봉으로 계산했다
  const CHARACTER = {
    TSLA: ["실적과 시장에 흔들리는 종목", [
      ["실적 발표 전에 줄이기", "실적 다음 날 평균 7.8% 움직였어요(65번). 평소는 2.4%예요. 세 번에 한 번은 5% 넘게 빠졌고, 밤사이 한 번에 빠져서 파는 가격을 정해둬도 못 막아요. 그래서 수익이 8% 안 되면 발표 전에 절반을 팔고, 발표 전 일주일은 새로 안 사요."],
      ["시장이 약하면 절반만", "나스닥100이 200일 평균보다 낮을 때 산 테슬라는 2011~2019년에도 2020년 이후에도 평균 손실이었어요. 이익으로 끝난 거래도 평소 100번 중 62번에서 33번으로 줄었고요. 다만 그런 날이 적고 다른 종목에서는 안 통해서, 막지는 않고 수량만 줄여요. 오늘의 추천에서도 빼요."],
      ["안 쓰는 지표", "RSI, ADX, 일목균형표 구름, 거래량도 넣어봤지만 2019년 앞뒤로 방향이 뒤집히거나 힘이 거의 없었어요."],
    ]],
    SPCX: ["아직 성격을 모르는 새내기", [
      ["50일 평균을 안 봐요", "대형 신규 상장주 20개를 보면 50일 평균보다 높을 때 샀다고 아무 날이나 산 것보다 낫지 않았어요. 20일 평균을 보거나 최고가를 새로 넘었을 때 사도 마찬가지였어요. 그래서 날을 고르는 대신 절반만 사요."],
      ["실적 발표 전에 줄이기", "두 번의 실적 다음 날 −13.6%, +7.8% 움직였어요(평균 11%). 두 번뿐이라 근거는 약하지만 방향을 맞힐 방법이 없으니, 수익이 11% 안 되면 절반을 팔고 넘어가요."],
      ["묶였던 주식이 풀리는 날도 안 피해요", "직원과 초기 투자자의 주식이 풀린(락업 해제) 9번 중 그날 내린 게 5번, 오른 게 4번이었어요. 날짜만 보고 피할 이유는 없었어요."],
    ]],
    QQQ: ["떨어질 때 파는 게 손해인 지수", [
      ["떨어져도 팔지 않아요", "개별주 규칙을 넣으면 최근 5년, 10년, 2010년부터, 1999년부터 모두 그냥 보유보다 덜 벌었어요. 그래서 한 달에 한 번, 전부 들고 있을지 절반만 들고 있을지만 정해요."],
      ["200일 평균보다 낮으면 절반만", "한 달 안에 10% 넘게 빠진 적이 200일 평균보다 낮을 때는 100번 중 30번, 높을 때는 8번이었어요. 오를 확률이 반반을 넘어도 수량을 줄이는 이유예요."],
      ["공포가 심하면 안 줄여요", "공포지수(VIX)는 시장이 얼마나 겁먹었는지 보여주는 숫자예요. 30 이상일 때 사면 1년 뒤 평균 +34%(1999~2009년), +32%(2010년 이후)였어요. 그래서 가격이 200일 평균보다 낮아도 월말 공포지수가 30을 넘으면 전부 들고 가요. 기준을 22~40으로 바꿔도 1999년부터의 수익은 예전 규칙보다 좋았어요."],
      ["대신 버텨야 해요", "2000년대 초 같은 긴 하락장에서는 이 규칙도 58% 빠졌어요. 그래서 처음부터 계좌에 맞는 만큼만 사게 해요."],
    ]],
  };
  // 다음 실적 발표일. 5거래일 안이면 눈에 띄게 알린다
  const near = t => t.b.earnings && t.b.toEarnings[t.b.n - 1] > 0 && t.b.toEarnings[t.b.n - 1] <= E.RULES.quietDays;
  const blocked = t => near(t) && t.b.profile.cushion > 0;   // 실적 발표 전에는 새로 사지도, 더 사지도 않는 종목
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
    return (dates.length ? `<section class="chap"><h3 class="ttl"><b>다가오는 일정.</b></h3><div class="rows">${dates.map(([d, s]) => `<div><span>${esc(s)}</span><span>${d.slice(0, 4) > DATA.date.slice(0, 4) ? d.slice(0, 4) + "년 " : ""}${day(d)}</span></div>`).join("")}</div></section>` : "")
      + (x ? `<section class="chap"><h3 class="ttl"><b>알아둘 점.</b> <span>${x[0]}.</span></h3>${x[1].map(([a, b]) => `<p class="line"><b>${a}.</b> ${b}</p>`).join("")}</section>` : "");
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
      ${drop == null ? "" : `<p class="line"><b>크게 빠질 확률은 ${whole(drop)}%예요.</b> 산 지 한 달 안에 한 번이라도 10% 넘게 빠질 확률이에요. 이 종목이 지난 10년과 최근 석 달 동안 얼마나 크게 움직였는지를 반씩 섞어 계산했어요. 2005년부터 맞춰보니 평균 15%로 예상했을 때 실제로 15%, 38%로 예상했을 때 35%였어요.</p>
      <p class="line"><b>크게 오를 확률은 ${whole(jump)}%예요.</b> 산 지 한 달 안에 한 번이라도 20% 넘게 오를 확률이에요. 이 확률이 가장 높은 종목을 매달 골라보니, 평균 27%로 예상했고 실제로도 27%였어요.</p>`}
      <p class="line"><b>매일 거의 그대로인 게 정상이에요.</b> 평균 가격이나 공포지수를 넣어 한 달 뒤를 맞혀봤더니 오히려 조금 더 틀렸어요. 그래서 넣지 않았고, 확률도 매일 크게 바뀌지 않아요.</p>
      <p class="line"><b>맞춰본 결과.</b> 2004년부터 매달, 그때까지의 기록만으로 계산해봤어요. ${check}</p>${kind === "stock" ? `<p class="line"><b>처음 보는 종목에도 맞았어요.</b> 계산에 쓰지 않은 미국 대형주 486개의 2015~2018년 기록에 넣어보니, 오를 확률은 56%로 예상했고 실제로 55%였어요. 10% 넘게 빠질 확률은 12%로 예상했고 실제로 13%였어요. 다만 아주 얌전한 종목은 2%로 예상했는데 6%였으니, 낮은 숫자도 안심하지는 마세요.</p>` : ""}`;
  }

  // 이 가격에 산다면 몇 주까지, 어떻게 나눠서인가. 계좌 금액을 넣기 전에는 예시 계좌로 계산한다. 환율을 못 받으면 비율과 가격만
  function plan(t, p) {
    const mine = S.settings.account > 0, c = mine ? cfg() : SAMPLE, account = inUsd(c), b = t.b;
    if (t.type === "index") {
      const s = E.indexState(b), cap = E.indexWeight(c.risk, s.full), exact = account * cap / p, qty = exact >= 1 ? Math.floor(exact) : Math.floor(exact * 100) / 100;
      return { mine, c, account, s, cap, qty, steps: qty > 0 ? E.monthlyPlan(qty, nextDay()) : [], cost: qty * p, weight: qty * p / account, danger: qty * p * E.RULES.indexStress };
    }
    const e = E.entryState(b), z = E.buyPlan({ account: account || 1e9, risk: c.risk, price: p, atr: b.atr[b.n - 1], size: e.size });
    return { mine, c, account, e, ...(z || { qty: 0, steps: [] }), ...(account ? {} : { qty: 0 }) };
  }
  const nextDay = () => E.shiftSession(DATA.date, 1);   // 지금 화면을 보고 살 수 있는 가장 빠른 장
  // 사는 순서와 파는 가격을 한 칸에. 계좌 금액이 없으면 몇 주 대신 몫으로
  const trio = xs => `<div class="trio">${xs.map(([b, x]) => `<span><b>${b}</b>${x}</span>`).join("")}</div>`;
  const whyWays = `<button type="button" class="link inline" data-lesson="split">왜 나눠 사요?</button>`;
  function planCard(z, small) {
    const own = z.mine && z.account > 0, split = !own || z.split, fall = k => `${goalPrice(E.lineOf(z.pos.first, z.pos.atr, k))} 아래로 끝나면`;
    const stop = split && !own ? E.lineOf(z.pos.first, z.pos.atr, 3) : z.pos.stop;
    if (own && !(z.qty > 0)) return card("이만큼만 사세요", "0주", "계좌 금액으로는 살 수 있는 수량이 안 나와요", "wide");
    const head = !split ? ["이만큼만 사세요", `<span class="fig" style="--n:9">${shares(z.qty)}</span>`]
      : [own && z.steps.length < 3 ? "두 번에 나눠 사세요" : "세 번에 나눠 사세요", trio(own ? z.steps.map(x => [shares(x.qty), x.k > 1 ? fall(x.k - 1) : "오늘"]) : [["절반", "오늘"], ["1/4", fall(1)], ["1/4", fall(2)]])];
    const total = own ? `${split ? `모두 ${shares(z.qty)}, ` : ""}${money(z.cost)}. 계좌의 ${share(z.weight, 0)}예요.` : `모두 합쳐 계좌의 ${share(z.cap, 0)}까지만. ${z.mine ? "환율을 받지 못해 몇 주인지는 계산하지 못했어요." : `<button type="button" class="link inline" data-open="settings">계좌 금액</button>을 넣으면 몇 주인지 나와요.`}`;
    return `<div class="card wide plan"><span class="lab">${head[0]}</span>${head[1]}<p>${total}${split ? ` 때가 되면 앱이 알려드려요. ${whyWays}` : ""}</p>
      <div class="rows"><div><span>빠지면 여기서 파세요</span><span><b>${goalPrice(stop)}</b> 아래로 끝나면 전부</span></div></div>${small ? `<span class="sub">${small}</span>` : ""}</div>`;
  }

  const freshWin = () => share(E.freshOdds(true), 0);   // 갓 샀을 때

  // ── 추천 한 종목 ───────────────────────────────────────
  const nowPrice = t => t.live ? t.live.price : t.b.c[t.b.n - 1];
  // 관심종목의 개별주와 후보 전부. 확률과 살 수 있는지(ok)만 있으면 되니 후보는 시세를 받지 않고도 비교한다
  function candidates() {
    const mine = DATA.list.filter(t => t.b && t.type !== "index").map(t => ({ ticker: t.ticker, name: t.name, date: t.b.d[t.b.n - 1], odds: E.upOdds(t.b, t.type), drop: E.dropOdds(t.b), jump: E.jumpOdds(t.b), night: E.nightScore(t.b), next: t.b.earnings, aim: E.reach(t.b, t.type), aim3: E.reach(t.b, t.type, undefined, 60), ok: E.recommendable(t.b, t.type) }));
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
  // 10년 치 종가를 두 달(42거래일)에 하나씩. 3년은 18칸
  const longLine = v => Array.isArray(v) && v.length > 84 ? Array.from({ length: Math.min(60, Math.ceil(v.length / 42)) }, (_, k) => v[v.length - 1 - 42 * k]).reverse().filter(x => x > 0) : null;
  function renderCrisis() {
    const s = E.crisisState(DATA.market), on = !!(s && s.stage);
    $("#crisisDot").hidden = $("#crisisNote").hidden = !on;   // 위기일 때는 '오늘' 탭에서도 알 수 있게 한다
    if (on) $("#crisisNote").innerHTML = `<span><b>폭락이에요</b> <small>지금이 ${s.stage}차 매수예요</small></span><b>보기</b>`;
    if (!s) { put($("#crisis"), `<div class="tile"><h2 class="name" style="--n:5">위기 매수</h2><p class="cost">S&amp;P500 시세를 받지 못했어요. 다음 갱신 때 다시 시도해요.</p></div>`); return; }
    const next = s.levels[s.stage], names = ["1차", "2차", "3차"], W = 0.6;
    const hook = s.stage ? `폭락이에요. 지금이 ${names[s.stage - 1]} 매수예요.` : "다음 폭락이 오면, 크게 벌 기회.";
    const line = lines(s.stage ? [`위기용 현금의 ${s.stage === 3 ? "전부" : `${s.stage}/3`}까지 S&amp;P500 ETF로 사도 돼요.`, next ? "이미 샀으면 다음 단계까지 기다리세요." : "이미 샀으면 더 할 일은 없어요."] : ["지금은 아직 아니에요.", "미국 시장이 최고가보다 20% 빠지면 그때가 1차 매수예요."]);
    const down = `−${share(s.down)}`;
    if (!put($("#crisis"), glue(`<div class="tile" style="--c:${s.stage ? "#e0452f" : "#c9ccd1"}"><p class="tag"><span>지금 S&amp;P500, 최고가보다</span></p><h2 class="name" style="--n:${ems(down)}">${down}</h2>
        <p class="say">${hook}</p><p class="cost">${line}</p>${shotBox("S&P500 최근 10년")}</div>
      <div class="wrap bento">
        <div class="card wide"><span class="lab">${next ? `${names[s.stage]} 매수까지 얼마나 남았나` : "1차, 2차, 3차를 모두 지났어요"}</span>
          <div class="gauge" role="img" aria-label="최고가보다 ${share(s.down)} 낮음. 위기 단계는 20, 30, 40%"><i style="width:${Math.min(1, s.down / W) * 100}%"></i>${s.levels.map(x => `<span style="left:${x.p / W * 100}%">−${whole(x.p)}%</span>`).join("")}</div></div>
        <div class="card wide"><span class="lab">산 뒤 최고가를 되찾으면</span><div class="trio">${s.levels.map((x, i) => `<span><b class="up">${pct(1 / (1 - x.p) - 1, 0)}</b>${names[i]} ${goalPrice(x.price)}${x.hit ? " (지남)" : ""}</span>`).join("")}</div></div>
        <div class="card wide"><span class="lab">20% 빠졌을 때 산 사람의 5년 뒤</span><div class="trio"><span><b class="up">+133%</b>코로나</span><span><b class="up">+54%</b>리먼</span><span><b class="up">+19%</b>닷컴</span></div></div>
        <div class="card wide">${more("crisis", "언제, 얼마씩 사나요?", `<p>모아둔 위기용 현금을 셋으로 나눠서, 한 단계마다 1/3씩 사요.</p>
      <div class="rows">${s.levels.map((x, i) => `<div><span>${names[i]} <small>SPY ${usd(x.price)} 아래로 마감</small></span><span>${x.hit ? "<b>여기까지 빠졌어요</b>" : `지금보다 ${pct(x.price / s.price - 1, 0)}`}</span></div>`).join("")}</div>
      <p class="sub">SPY는 S&amp;P500을 그대로 따라가는 ETF예요. ${day(s.date)} 마감 가격은 ${usd(s.price)}, 최고가는 ${day(s.peakDate)} ${usd(s.peak)}. 위기용 현금은 3년 넘게 안 쓸 돈으로만 따로 모아두세요.</p>`)}</div>
      </div>`))) return;
    shot($("#crisis .shot"), { line: longLine(DATA.market.spy), color: s.stage ? "#e0452f" : "#c9ccd1" });
  }

  // ── 오늘: 한 달, 하루, 3년 넘게. 기간마다 딱 하나 ──────────
  // 고른 방식은 이 기기에 기억한다. 저장소가 막히면 기본값으로 이번에만
  const recall = k => { try { return localStorage.getItem(k); } catch { return null; } };
  const remember = (k, v) => { try { localStorage.setItem(k, v); } catch { /* 이번에만 적용 */ } };
  let big = recall("pickBig") === "1", bigYears = recall("yearsBig") === "1", dayKind = recall("dayKind") || "lever", etf = "";
  const opens = {};
  const choose = (id, v) => { const r = $(`#${id} [value="${v}"]`); if (r) r.checked = true; };
  $("#pickStyle").onchange = e => { big = e.target.value === "big"; remember("pickBig", big ? "1" : "0"); fresh.add("pick"); renderMonth(); };
  $("#yearStyle").onchange = e => { bigYears = e.target.value === "big"; remember("yearsBig", bigYears ? "1" : "0"); fresh.add("years"); renderYears(); };
  $("#dayKind").onchange = e => { dayKind = e.target.value; remember("dayKind", dayKind); fresh.add("day"); renderDay(); };
  const learn = (attr, more = "") => `<button type="button" class="primary" ${attr}>더 알아보기</button>${more}`;
  const soonReport = d => d && d <= E.shiftSession(DATA.date, E.RULES.quietDays);

  const OVER = ["계좌 위험이 한도를 넘어서 추천하지 않아요.", "새로 사기 전에 수량부터 줄이세요."];

  function renderMonth() {
    choose("pickStyle", big ? "big" : "safe");
    const xs = candidates(), x = (big ? E.pickBig : E.pick)(xs);
    if (!demo && riskNow().over) return blank("pick", "오늘은 쉬어가요.", OVER);
    if (!x && big && xs.some(c => c.ok)) return blank("pick", "오늘은 없어요.", ["크게 오를 만한 종목이 없는 날이에요.", "안전형을 보거나 쉬어도 돼요."]);
    if (!x) return blank("pick", "오늘은 쉬어가요.", [`개별주 ${xs.length}개 중 지금 사도 되는 종목이 없어요.`, "이런 날은 새로 사지 않아도 돼요."]);
    // 이름과 목표는 요약에 다 있어서 바로 보여주고, 살 수량만 시세를 받은 뒤에 채운다
    const t = DATA.map.get(x.ticker), b = t && t.b, c = copyOf(x), id = esc(x.ticker);
    if (!t) need([x.ticker]).then(more => more && renderMonth());
    const line = x.line || (b && E.shape(b)), last = b ? b.c[b.n - 1] : line && line[line.length - 1];
    const g = big ? { gain: 0.2, price: last * 1.2, p: x.jump } : x.aim, far = x.aim3;   // 예전 형식의 요약을 받은 폰에서는 비어 있다
    // 한 종목은 한 번만 고른다. 이미 갖고 있으면 다음 순위를 권하지 않고, 나눠 사는 중이면 다음 차례만 말한다
    const held = demo ? 0 : sum(views.filter(v => v.h.ticker === x.ticker), v => v.left), tight = !!b && tightFor(t), aim = g && !tight ? g : null;
    const next = held && views.find(v => v.h.ticker === x.ticker && v.adds && v.adds.length && !v.paused), n = next && next.adds[0], turn = n && next.todo && next.todo.kind === "add" ? next.todo : null;
    skin($("#pick").parentNode, c);
    if (put($("#pick"), glue(adTop({
      name: x.name, ticker: x.ticker, mark: badge(turn ? turn.rate : held ? KEEP : tight ? HOLD : BUY), say: c.say,
      line: turn ? ["이미 산 주식이에요.", `<b>${nth(turn.steps)}로 ${shares(turn.qty)} 더 살 차례예요.</b>`] : held ? ["이미 샀네요.", "<b>그대로 두세요.</b>"] : tight ? ["<b>오늘은 참으세요.</b>", "지금 가진 주식만으로도 위험이 꽉 찼어요."] : [last ? `지금 <b>${goalPrice(last)}</b>.` : "", g ? `한 달 안에 ${up10(g)} <b>${whole(g.p)}%</b>.` : ""],
      note: soonReport(x.next) ? `<p class="why">${lines([`${day(x.next)}에 실적 발표가 있어요.`, held ? "" : "보고 사도 늦지 않아요."])}</p>` : "",
      acts: learn(`data-find="${id}"`, held || tight ? "" : `<button type="button" class="link go" data-find="${id}" data-at="s-buy">사는 방법</button>`),
    }) + shotBox(shotLabel(x.name, aim))))) shot($("#pick .shot"), { line, color: c.color, ...(aim ? { goal: aim.price, ahead: 4, top: goalTop(goalPrice(aim.price), `${up10(aim)} ${whole(aim.p)}%`) } : {}) }, "pick");
    const z = b ? plan(t, nowPrice(t)) : null, fall = `10% 넘게 빠질 확률 ${whole(x.drop)}%`;
    put($("#pickMore"), glue([
      g ? big ? bestCard("20% 오르면", g.gain, g.p, "한 달 안에 그럴 확률", "살 수 있는 후보 중 이 확률이 가장 높아요") : aimCard(g) : "",
      card("한 달 뒤 오를 확률", `${whole(x.odds)}%`, `${track(x.odds)}내릴 확률 ${100 - whole(x.odds)}%`),
      far ? card(`석 달 안에 ${up10(far)}`, `${whole(far.p)}%`, `${goalPrice(far.price)}까지`) : "",
      held ? card("지금 가진 만큼", shares(held), turn ? `이번에 ${shares(turn.qty)}를 더 사세요` : n ? `${goalPrice(n.line)} 아래로 끝나면 ${shares(n.qty)} 더 살 차례예요` : "더 사지는 마세요") + card("10% 넘게 빠질 확률", `${whole(x.drop)}%`, "한 달 안에 한 번이라도")
        : tight ? card("오늘은", "0주", "더 사지 마세요") + card("10% 넘게 빠질 확률", `${whole(x.drop)}%`, "한 달 안에 한 번이라도")
        : z ? planCard(z, fall) : card("세 번에 나눠 사세요", "…", "계산하고 있어요", "wide"),
    ].join("")));
  }

  // 한국 시각. "12/24(목) 새벽 6시"
  function seoul(ms) {
    const iso = new Date(ms + 9 * 36e5).toISOString(), h = +iso.slice(11, 13), m = +iso.slice(14, 16);
    return `${day(iso.slice(0, 10))} ${h < 6 || (h === 6 && !m) ? "새벽" : h < 12 ? "아침" : h < 18 ? "낮" : "밤"} ${h % 12 || 12}시${m ? ` ${m}분` : ""}`;
  }
  const hour = ms => seoul(ms).replace(/^\S+ /, ""), seoulDay = ms => seoul(ms).split(" ")[0];
  const CHEAP = 0.07, FULL = 0.25;   // 사고팔 때 각각 떼는 수수료(%). 우대 계좌와 기본 계좌
  const won = v => `${v < 0 ? "−" : "+"}${commas(Math.abs(Math.round(v / 100) * 100), 0)}원`;
  const feeRows = gain => { const row = (name, fee) => `<div><span>${name} <small>사고팔 때 ${fee}%씩</small></span><span><b class="${gain - fee / 50 > 0 ? "up" : "down"}">${won((gain - fee / 50) * 1e6)}</b></span></div>`; return `<div class="rows">${row("수수료 싼 계좌", CHEAP)}${row("보통 계좌", FULL)}</div>`; };

  function renderDay() {
    const lever = DATA.lever.length > 0, kind = dayKind === "lever" && !lever ? "safe" : dayKind;
    $("#dayKind [value=lever]").closest("label").hidden = !lever;
    choose("dayKind", kind);
    if (!demo && riskNow().over) return blank("day", "오늘은 쉬어가요.", OVER);
    return kind === "lever" ? renderLever() : renderNight(kind === "big");
  }
  // 지금 고른 레버리지 ETF와 그날 쓸 숫자
  function leverNow() {
    const xs = DATA.lever.filter(x => x.date === DATA.date), x = xs.find(v => v.ticker === etf) || xs[0];
    if (!x) return null;
    const mine = S.settings.account > 0, c = mine ? cfg() : SAMPLE, net = x.avg - CHEAP / 50;
    return { xs, x, w: E.nightPlan(DATA.date), net, good: net > 0.0005, cap: Math.min(1, c.risk / x.worst), account: mine ? inUsd(c) : 0 };
  }
  function renderLever() {
    const now = leverNow();
    if (!now) return blank("day", "잠깐만요.", ["레버리지 시세를 아직 받지 못했어요.", "다음 갱신 때 다시 나와요."]);
    const { xs, x, w, net, good, cap, account } = now, c = copyOf(x), key = x.ticker + w.buyDay;
    if (Date.now() >= w.buy) return blank("day", "오늘 장은 끝났어요.", "새 가격이 들어오면 다음 매수 가격이 나와요.");
    const today = x.live && x.live.open > 0 && Date.parse(x.live.at) >= w.open ? x.live.open : 0;   // 장중에 갱신됐으면 시작가를 채워둔다
    skin($("#day").parentNode, { color: c.color, dark: true });
    const had = document.activeElement && document.activeElement.dataset.etf;
    if (put($("#day"), glue(`${adTop({
      name: x.name, ticker: x.ticker, mark: good ? "" : badge(HOLD), say: c.say,
      line: good ? [`시작가보다 <b>${usd(x.step)}</b> 오르면 사고,`, `<b>${hour(w.buy)}</b>에 파세요.`] : "<b>벌어도 수수료로 거의 다 나가요.</b>",
      acts: learn('data-more="lever"', good ? `<button type="button" class="link go" data-go="etfCard">매수 가격 계산</button>` : ""),
    })}${shotBox(`${x.name} 최근 반년 주가`)}
      <div class="swatches" role="group" aria-label="레버리지 ETF 고르기">${xs.map(v => `<button type="button" data-etf="${esc(v.ticker)}" aria-pressed="${v === x}" style="--c:${copyOf(v).color}"><i></i>${esc(v.name.replace(/ \d배$/, ""))}</button>`).join("")}</div>`))) {
      shot($("#day .shot"), { line: x.line, color: c.color }, "day");
      $("#day").querySelectorAll("[data-etf]").forEach(b => { b.onclick = () => { etf = b.dataset.etf; fresh.add("day"); renderDay(); }; if (had === b.dataset.etf) b.focus({ preventScroll: true }); });
    }
    if (put($("#dayMore"), glue([
      x.two == null ? "" : card("하루에 이만큼 넘게 번 날", `${whole(x.two)}%`, `${fill(x.two)}100만원으로 사서 <b class="up">2만원</b> 넘게 번 비율이에요. 수수료 빼고, ${x.since.slice(0, 4)}년부터 ${commas(x.n, 0)}번 기록`, "wide"),
      `<div class="card wide" id="etfCard"><label for="etfOpen">오늘 밤 시작가를 넣으면 매수 가격이 나와요<small>${seoul(w.open)}에 확인하세요</small></label><input id="etfOpen" type="number" inputmode="decimal" min="0" step="0.01" placeholder="예: ${x.close.toFixed(2)}"><div id="etfLine" aria-live="polite"></div></div>`,
      card("사기", `+${usd(x.step)}`, "시작가보다 이만큼 오르면 사요. 안 오르면 안 사요"),
      card("팔기", hour(w.buy), `${seoulDay(w.buy)} 마감 직전, 무조건`),
      card("이만큼만 사세요", `계좌의 ${share(cap, 0)}`, `가장 나빴던 날은 하루에 ${share(x.worst, 0)} 빠졌어요`),
      card("쉬는 날", `10번 중 ${10 - Math.round(x.often * 10)}번`, "그만큼 안 오른 날은 그냥 쉬어요"),
      net > 0 && x.avg <= FULL / 50 ? `<div class="card wide"><span class="lab">수수료 싼 계좌에서만 하세요</span><span class="sub">보통 계좌(${FULL}%)면 100만원으로 한 번 사고팔 때 평균 <b class="warn">${won((x.avg - FULL / 50) * 1e6)}</b>이에요</span></div>` : "",
    ].join("")))) $("#etfOpen").value = opens[key] || today || "";
    const box = $("#etfOpen"), show = () => {
      const o = +box.value; opens[key] = box.value;
      if (!(o > 0)) { $("#etfLine").innerHTML = ""; return; }
      if (Math.abs(o / x.close - 1) > 0.5) { $("#etfLine").innerHTML = `<p class="warn">어제 끝난 가격(${usd(x.close)})과 너무 달라요. 다시 확인해 주세요.</p>`; return; }
      const line = o + +x.step.toFixed(2), qty = account ? Math.floor(account * cap / line) : 0;
      $("#etfLine").innerHTML = glue(`<span class="fig" style="--n:4">${usd(line)}</span><p><b>이 가격까지 오르면 사세요${qty ? `. ${shares(qty)}까지` : ""}.</b> 이미 훌쩍 넘었으면 따라 사지 마세요.</p>${x.two == null ? "" : `<p class="sub">산 날의 ${whole(x.two)}%는 <b class="up">${usd(line * (1.02 + E.FEE))}</b> 위에서 끝났어요.</p>`}`);
    };
    box.oninput = show; show();
  }
  function leverSheet() {
    const { xs, x } = leverNow();
    const list = xs.map(v => { const g = v.avg - CHEAP / 50; return `<div><span>${esc(v.name)} <small>${esc(v.ticker)}</small></span><span><b class="${g > 0 ? "up" : "down"}">${won(g * 1e6)}</b></span></div>`; }).join("");
    openSheet(x.name, glue(`${chapter("s-why", "왜 이렇게 살까.", "힘이 붙은 날만 골라요.", `<p><b>시작하자마자 사면 손해였어요.</b> 장 시작에 사서 마감에 파는 방식은 SOXL, TQQQ, UPRO, TSLL, NVDL 모두 평균 손해였어요. 전날 움직인 폭의 절반을 넘게 오른 날만 사면 힘이 붙은 날을 고를 수 있어요. '변동성 돌파'라고 불러요.</p>
        ${oddsBar(x.win, "팔 때 올라 있을 확률", "내릴 확률")}
        <p>100만원으로 한 번 사고팔 때 평균이에요. ${x.since.slice(0, 4)}년부터 ${commas(x.n, 0)}번 샀을 때 기록이에요.</p>${feeRows(x.avg)}`)}
      ${chapter("s-etf", "뭐가 나을까.", "100만원으로 한 번에.", `<div class="rows">${list}</div>
        <p><b>반도체가 가장 나았어요.</b> 2001년부터 반도체 지수로 확인하니 다섯 기간 중 넷은 이익, 하나는 본전이었어요. 나스닥은 본전, S&amp;P500은 손해였어요.</p>`)}
      ${chapter("s-how", "새벽에 안 깨려면.", "주문을 미리 걸어두세요.", `<p>증권사 앱의 조건 주문(정한 가격이 되면 자동으로 사기)과 장 마감 주문을 미리 걸어두면 돼요. 사는 가격이 0.1%만 밀려도 이익이 절반 가까이 줄어요.</p>
        <p class="sub">2배·3배 상품은 오래 들고 있으면 원금이 깎이기 쉬우니 꼭 그날 파세요.</p>`)}`));
  }

  // 하룻밤: 새벽(미국 마감)에 사서 밤(다음 개장)에 판다
  function nightNow(wild) {
    const w = E.nightPlan(DATA.date), xs = candidates().map(c => ({ ...c, free: c.free && !(c.next && c.next >= w.buyDay && c.next <= w.sellDay) })), x = (wild ? E.pickNightBig : E.pickNight)(xs);
    if (!x) return { w };
    const N = wild ? E.NIGHT_BIG : E.NIGHT, mine = S.settings.account > 0, c = mine ? cfg() : SAMPLE, cap = Math.min(1, c.risk / N.worst), gain = wild ? N.gain : x.night.gain;
    const t = DATA.map.get(x.ticker), b = t && t.b, qty = mine && b ? Math.floor(inUsd(c) * cap / nowPrice(t)) : 0;
    return { w, x, N, cap, gain, qty, t, b, net: gain - CHEAP / 50, skip: gain <= CHEAP / 50, days: Math.round((Date.parse(w.sellDay) - Date.parse(w.buyDay)) / 864e5) };
  }
  function renderNight(wild) {
    const { w, x, cap, gain, qty, t, b, net, skip } = nightNow(wild);
    if (Date.now() >= w.buy) return blank("day", "오늘 장은 끝났어요.", "하룻밤 종목은 새 가격이 들어오면 다시 나와요.");
    if (!x) return blank("day", "오늘은 없어요.", ["하룻밤에 사고팔 만한 종목이 없어요.", "이런 날은 쉬어도 돼요."]);
    if (!t && !x.line) need([x.ticker]).then(more => more && renderDay());
    const c = copyOf(x);
    skin($("#day").parentNode, { color: c.color, dark: true });
    if (put($("#day"), glue(adTop({
      name: x.name, ticker: x.ticker, mark: skip ? badge(HOLD) : "", say: c.say,
      line: skip ? ["<b>오늘은 쉬는 게 돈 버는 거예요.</b>", "벌어도 수수료가 더 커요."] : [`<b>${hour(w.buy)}</b>에 사서`, `<b>${hour(w.sell)}</b>에 파세요.`],
      acts: learn(`data-more="${wild ? "nightBig" : "night"}"`),
    }) + shotBox(`${x.name} 최근 반년 주가`)))) shot($("#day .shot"), { line: x.line || (b && E.shape(b)), color: c.color }, "day");
    put($("#dayMore"), glue([
      wild ? card("하룻밤에 3% 넘게 오른 밤", `${whole(x.night.up)}%`, `${fill(x.night.up)}지난 1년 기록이에요. 3% 넘게 내린 밤은 ${whole(x.night.down)}%`, "wide")
        : x.night.one == null ? "" : card("하룻밤에 1만원 넘게 번 밤", `${whole(x.night.one)}%`, `${fill(x.night.one)}100만원으로 샀을 때, 수수료 빼고. 지난 1년 기록이에요`, "wide"),
      card("평균은", `<span class="${net > 0 ? "up" : "down"}">${won(net * 1e6)}</span>`, `100만원으로 한 번, 수수료 빼고${net > 0 && gain <= FULL / 50 ? `. <b class="warn">보통 계좌면 ${won((gain - FULL / 50) * 1e6)}</b>` : ""}`),
      card("재미로 소액만", qty ? shares(qty) : `계좌의 ${share(cap, 0)}`, "이보다 많이 사지 마세요"),
      skip ? "" : card("사기", hour(w.buy), `${seoulDay(w.buy)} 마감 직전`) + card("팔기", hour(w.sell), `${seoulDay(w.sell)} 시작하자마자`),
    ].join("")));
  }
  function nightSheet(wild) {
    const { w, x, N, cap, gain, qty, days } = nightNow(wild);
    openSheet(x.name, glue(`${chapter("s-when", "언제 사고팔까.", "새벽에 사서 밤에.", `<div class="rows"><div><span>사기</span><span><b>${seoul(w.buy)}</b> <small>마감 직전</small></span></div><div><span>팔기</span><span><b>${seoul(w.sell)}</b> <small>시작하자마자</small></span></div></div>
        <p>산다면 <b>${qty ? `${shares(qty)}까지</b> (계좌의 ${share(cap, 0)})` : `계좌의 ${share(cap, 0)}까지</b>`}. 가장 나빴던 날은 하룻밤에 ${share(N.worst, 0)} 빠졌어요.${days > 1 ? ` 이번에는 휴일이 끼어 ${days}일을 들고 있어야 해요.` : ""}</p>`)}
      ${chapter("s-avg", "얼마나 벌까.", "수수료가 관건이에요.", `${oddsBar(N.win, "팔 때 올라 있을 확률", "내릴 확률")}
        <p>100만원이면 평균 ${won(gain * 1e6)}인데, 수수료를 빼면 이래요.</p>${feeRows(gain)}`)}
      ${chapter("s-why", "왜 이 종목일까.", wild ? "밤에 가장 크게 튀어서." : "밤사이 꾸준해서.", `${wild ? `<p>하룻밤에 3% 넘게 오른 적 ${whole(x.night.up)}%, 내린 적 ${whole(x.night.down)}%. 지난 1년 동안 하룻밤에 3% 넘게 오른 밤이 가장 많았던 종목이에요.</p><p>2017년부터 매일 이렇게 골랐더니 3% 넘게 오른 밤이 ${whole(N.up)}%, 내린 밤이 ${whole(N.down)}%였어요. 평균 이익은 안전형과 비슷한데 훨씬 크게 출렁여요.</p>` : "<p>지난 1년 동안 밤사이 가장 꾸준히 좋았던 종목이에요. 2017년부터 매일 이 방식으로 골랐을 때의 기록이고, 최근 2년 반은 이보다 나빴어요.</p>"}
        <p class="sub">${x.next ? `그사이 실적 발표가 있는 종목은 빼고 골랐어요. (이 종목의 다음 발표일 ${day(x.next)})` : "그사이 실적 발표가 있으면 크게 움직이니 증권사 앱에서 발표일을 보고, 겹치면 쉬세요."} 한 달 두고 볼 때의 '매수·보류'와는 따로 봐야 해요.</p>`)}`));
  }

  // 3년 넘게: 지수 ETF 하나로 묻어둔다
  function renderYears() {
    choose("yearStyle", bigYears ? "big" : "safe");
    const Y = bigYears ? E.YEARS3_BIG : E.YEARS3, q = bigYears ? { ticker: "QQQ", name: "나스닥100", n: 100 } : { ticker: "SPY", name: "S&P500", n: 500 }, c = copyOf(q), m = DATA.market, line = m && longLine(bigYears ? m.qqq : m.spy);
    skin($("#years").parentNode, c);
    if (put($("#years"), glue(adTop({
      name: q.name, ticker: `${q.ticker} · ETF`, say: c.say,
      line: bigYears ? ["애플, 엔비디아 같은", "기술 기업 <b>100곳</b>을 한 번에 사요."] : ["미국 대표 기업 <b>500곳</b>을 한 번에 사요.", "하나가 망해도 괜찮아요."],
      acts: learn('data-more="years"'),
    }) + shotBox(`${q.name} 최근 10년과 3년 뒤`)))) shot($("#years .shot"), { line, color: c.color, goal: line && line[line.length - 1] * 1.5, ahead: 18, top: goalTop("+50%", `3년 뒤 이만큼 넘게 오를 확률 ${whole(Y.jump)}%`) }, "years");
    put($("#yearsMore"), glue([
      bestCard("50% 오르면", 0.5, Y.jump, "3년 뒤 이만큼 넘을 확률", "1999년부터 아무 날에나 샀을 때의 기록이에요"),
      card("3년 뒤 오를 확률", `${whole(Y.win)}%`, `${track(Y.win)}내릴 확률 ${100 - whole(Y.win)}%`),
      card("3년 뒤 평균", `<span class="up">${pct(Y.gain, 0)}</span>`, "아무 날에나 샀을 때"),
      card("30% 넘게 빠질 확률", `${whole(Y.drop)}%`, "3년 뒤에"),
      card("가장 나빴을 때", pct(-Y.worst, 0), bigYears ? "10년 넘게 버틸 돈으로만" : "3년 안에 안 쓸 돈으로만"),
      `<div class="card wide plan"><span class="lab">한 달에 한 번씩, 세 번에</span>${trio(E.monthlyPlan(3, nextDay()).map(x => ["1/3", x.k > 1 ? `${day(x.on)}쯤` : "오늘"]))}<p>확률은 한 번에 사도 같아요. 하필 제일 비싼 날 다 사는 일만 피해요.</p></div>`,
    ].join("")));
  }
  function yearsSheet() {
    const s = E.crisisState(DATA.market), Y = bigYears ? E.YEARS3_BIG : E.YEARS3, A = E.YEARS3, B = E.YEARS3_BIG, r = (name, f) => `<div><span>${name}</span><span>${bigYears ? `<b>${f(B)}</b> · ${f(A)}` : `${f(B)} · <b>${f(A)}</b>`}</span></div>`;
    openSheet(bigYears ? "나스닥100" : "S&P500", glue(`${chapter("s-how", "사는 방법.", "사고, 3년 넘게 두기.", `<p>증권사 앱에서 <b>${bigYears ? "QQQ" : "SPY"}</b>를 검색해서, 넣을 돈을 셋으로 나눠 한 달에 한 번씩 사세요. 그다음엔 사고팔지 않아요. <b>빚은 안 돼요.</b></p>
        <div class="rows">${E.monthlyPlan(3, nextDay()).map(x => `<div><span>${x.k}차 <small>${x.k > 1 ? day(x.on) + "쯤" : "오늘"}</small></span><span>넣을 돈의 <b>1/3</b></span></div>`).join("")}</div>
        <p class="sub">3년 뒤 이익일 확률은 한 번에 사도 똑같았어요(${whole(Y.win)}%). 나눠 사면 하필 꼭대기에 다 사는 일만 피해요.</p>
        <p class="sub">${!s ? "" : s.stage ? `지금은 위기 ${s.stage}차 매수 때예요. ` : `지금 S&amp;P500은 최고가보다 ${share(s.down)} 낮고, 위기는 아니에요. `}폭락 때 더 살 돈은 따로 모아두세요.</p>
        <div class="acts"><button type="button" class="primary" data-add="${bigYears ? "QQQ" : "SPY"}" data-price="" data-qty="">샀으면 내 주식에 추가</button><button type="button" data-tab="crisis">위기 매수 보기</button></div>`)}
      ${chapter("s-vs", "둘을 비교하면.", "3년 뒤 숫자예요.", `<div class="rows"><div><span></span><span>나스닥100 · S&amp;P500</span></div>${r("오를 확률", y => whole(y.win) + "%")}${r("평균", y => pct(y.gain, 0))}${r("50% 넘게 오를 확률", y => whole(y.jump) + "%")}${r("30% 넘게 빠질 확률", y => whole(y.drop) + "%")}${r("가장 나빴을 때", y => pct(-y.worst, 0))}</div>
        <p>${bigYears ? "가장 나빴던 건 2000년 닷컴 거품 꼭대기에서 산 경우예요. 본전까지 15년 걸렸어요." : `가장 나빴을 때는 3년 뒤에도 ${pct(-Y.worst, 0)}였어요.`}</p>
        <p class="sub">둘 다 1999년부터 아무 날에나 샀을 때고, 배당을 포함했어요. 개별주는 일부러 안 골랐어요. 망한 회사는 기록에서 빠져서, 3년 성적이 실제보다 좋아 보이거든요. '종목' 탭의 나스닥100 평가는 한 달 기준이라 여기와 다를 수 있어요.</p>`)}`));
  }
  const SHEETS = { lever: leverSheet, night: () => nightSheet(false), nightBig: () => nightSheet(true), years: yearsSheet };

  // ── 전략 교육 ─────────────────────────────────────────
  // 숫자와 계산은 study.js에 있다. 강의는 모두 같은 차례다: 그림과 한마디 → 직접 해보기 → 기록 → 이렇게 하세요 → 내 주식은? → 한 문제. 재는 방법은 맨 아래에 접어 둔다
  let T = L.clean(null);   // { 들은 강의, 격언 답, 연습 기록 }. 이 기기에만 저장한다
  function readStudy() { try { T = L.clean(JSON.parse(localStorage.getItem("study"))); } catch { T = L.clean(null); } }
  function keepStudy() { try { localStorage.setItem("study", JSON.stringify(T)); } catch { /* 저장이 막힌 브라우저. 이번에만 기억한다 */ } renderStudy(); }
  const lessonOf = key => L.LESSONS.find(l => l.key === key), noOf = key => L.LESSONS.indexOf(lessonOf(key)) + 1;
  const WHY = {
    sell: v => `${josa(v.name, "이가")} 팔 차례라서 골랐어요.`, lever: v => `${v.h.ticker}를 갖고 있어서 골랐어요.`, goal: v => `${josa(v.name, "이가")} 첫 목표에 가까워서 골랐어요.`,
    big: v => `${josa(v.name, "이가")} 계좌에 비해 많아서 골랐어요.`, adds: v => `${josa(v.name, "을를")} 나눠 사는 중이라 골랐어요.`, weak: v => `${v.name} 차트가 약해 보여서 골랐어요.`,
    next: (v, n) => n ? "이제 들을 차례예요." : "처음이면 이것부터 보세요.",
  };
  const nextLesson = () => L.suggest(demo ? [] : views, riskNow().lim, T.done);
  function renderStudy() {
    renderPlans();
    const all = L.LESSONS, n = all.filter(l => T.done[l.key]).length, now = nextLesson(), l = now && lessonOf(now.key), t = L.tally(T.plays);
    skin($("#lesson").parentNode, { color: l ? l.color : "#8e8e93" });
    put($("#lesson"), glue(l ? adTop({ name: l.name, ticker: `${noOf(l.key)}강`, say: l.hook, line: WHY[now.why](now.v, n), acts: `<button type="button" class="primary" data-lesson="${l.key}">강의 보기</button>` }) + ART[l.key]()
      : adTop({ name: "7강을 다 들었어요", ticker: "심화 과정", say: "이제 연습할 차례예요.", line: "아래에서 다시 볼 수 있어요.", acts: `<button type="button" class="primary" data-practice>차트 연습하기</button>` })));
    put($("#practice"), glue(adTop({ name: "어디로 갈까?", ticker: "진짜 지난 차트", say: "살지 말지 정하면, 석 달 뒤가 나와요.", line: t.n ? [`지금까지 <b>${t.n}판</b>.`, t.bought ? `산 ${t.bought}판 중 <b>${t.win}판</b>을 이겼어요.` : "아직 산 적이 없어요."] : "회사 이름도 날짜도 가렸어요.",
      acts: `<button type="button" class="primary" data-practice>${t.n ? "이어서 하기" : "시작하기"}</button>` }) + hiddenArt()));
    put($("#course"), glue(`<div class="card wide"><span class="lab">${n ? `${all.length}강 중 ${n}강을 들었어요` : "어디서부터 들어도 돼요"}</span><div class="prog" role="img" aria-label="${all.length}강 중 ${n}강을 들었어요">${all.map(x => `<i${T.done[x.key] ? ' class="on"' : ""}></i>`).join("")}</div></div>`
      + all.map((x, k) => card(`${k + 1}강 ${x.name}${T.done[x.key] ? ' <i class="ok">✓</i><span class="sr">들었어요</span>' : ""}`, x.fig, x.small, k ? "" : "wide", `data-lesson="${x.key}"`)).join("")));
  }

  // ── 강의 그림. 숫자는 study.js의 기록 그대로다 ──
  const word = (x, y, text, at = "middle", cls = "") => `<text x="${x}" y="${y}" text-anchor="${at}"${cls ? ` class="${cls}"` : ""}>${text}</text>`;
  const smooth = pts => pts.map(([x, y], i) => { if (!i) return `M${x} ${y}`; const [a, u] = pts[i - 1], m = (a + x) / 2; return `C${m} ${u} ${m} ${y} ${x} ${y}`; }).join("");   // 꼭짓점 사이를 부드럽게 잇는다
  const figure = (h, label, inner) => `<figure class="art"><svg viewBox="0 0 360 ${h}" role="img" aria-label="${label}">${inner}</svg></figure>`;
  // 위로 번 것, 아래로 잃은 것을 나란히 세운 막대. xs = [이름, 위 값, 아래 값], k = 1%의 높이
  const upDown = (xs, k, top, label) => { const base = top + 22, w = 74, h = base + Math.max(...xs.map(x => -x[2])) * 100 * k + 48;
    return figure(h, label, xs.map(([name, up, down], i) => { const x = xs.length > 2 ? 60 + i * 120 : 105 + i * 150, a = up * 100 * k, d = -down * 100 * k;
      return `<rect class="a-up" x="${x - w / 2}" y="${base - a}" width="${w}" height="${a}" rx="4"/><rect class="a-down" x="${x - w / 2}" y="${base + 2}" width="${w}" height="${d}" rx="4"/>${word(x, base - a - 9, pct(up, 0), "middle", "v")}${word(x, base + d + 20, pct(down, 0), "middle", "v")}${word(x, h - 4, name)}`; }).join("")); };
  const ART = {
    // 가격은 예시지만 칸 사이 간격, 평균 가격, 목표, 파는 가격은 실제 규칙의 비율 그대로다 (세로 26 = ATR 하나). 점의 넓이는 산 수량이다
    split() {
      const Y = v => 92 - v * 26, avg = E.SPLIT_LOSS - E.SPLIT_STOP, goal = avg + E.SPLIT_LOSS * E.RULES.targetR, buys = [[58, 0], [128, -E.SPLIT.gap], [200, -2 * E.SPLIT.gap]];
      const pts = [[0, -.2], [24, .6], buys[0], [90, .8], buys[1], [152, -.8], buys[2], [238, -.9], [258, -1.3], [338, goal]].map(([x, v]) => [x, Y(v)]);
      return figure(232, "먼저 절반을 사고, 떨어질 때마다 4분의 1씩 두 번 더 사서 평균 가격을 낮춘 다음 이익을 보는 그림", `<line class="ref stop" x1="0" x2="360" y1="${Y(-E.SPLIT_STOP)}" y2="${Y(-E.SPLIT_STOP)}"/><line class="ref" x1="${buys[2][0]}" x2="360" y1="${Y(avg)}" y2="${Y(avg)}"/>
        <path d="${smooth(pts)}"/>${buys.map(([x, v], k) => `<circle cx="${x}" cy="${Y(v)}" r="${(12 * Math.sqrt(E.SPLIT.parts[k])).toFixed(1)}"/>${word(x, Y(v) + 25, `<tspan class="v">${k + 1}차</tspan> ${k ? "1/4" : "절반"}`)}`).join("")}
        <circle class="goal" cx="338" cy="${Y(goal)}" r="6"/>${word(356, Y(goal) - 14, "이익", "end", "v")}${word(358, Y(avg) + 17, "평균 가격", "end")}${word(0, Y(-E.SPLIT_STOP) + 18, "여기 아래로 끝나면 전부 팔아요", "start")}`);
    },
    stop() {
      return figure(214, "산 뒤 잠깐 빠졌다가 다시 오르는 주가. 가까운 가격에서는 팔려서 되돌아온 걸 놓치고, 먼 가격에서는 팔리지 않는다", `<line class="ref" x1="0" x2="360" y1="112" y2="112"/><line class="ref stop" x1="0" x2="360" y1="186" y2="186"/>
        <path d="${smooth([[0, 84], [30, 66], [62, 76], [92, 58], [150, 134], [184, 118], [212, 138], [262, 72], [290, 84], [338, 26]])}"/><circle cx="62" cy="76" r="8"/><circle class="bad" cx="134" cy="112" r="8"/><circle class="goal" cx="338" cy="26" r="6"/>
        ${word(56, 50, "산 가격")}${word(110, 104, "여기서 팔리고", "end", "v")}${word(350, 12, "되돌아와요", "end", "v")}${word(358, 106, "가까운 가격", "end")}${word(0, 206, "앱의 파는 가격. 움직이는 폭에 맞춰 멀리", "start")}`);
    },
    take() {
      const k = 4.6, win = L.TRAP.goal * 100 * k, loss = -L.TRAP.loss * 100 * k;
      return figure(204, "작은 이익 아홉 번과 큰 손해 한 번의 크기가 같은 그림", `${Array.from({ length: 9 }, (_, i) => `<rect class="a-up" x="${4 + i * 26}" y="${52 - win}" width="22" height="${win}" rx="3"/>`).join("")}<rect class="a-down" x="262" y="54" width="62" height="${loss}" rx="4"/>
        <line class="base" x1="0" x2="360" y1="53" y2="53"/>${word(4, 26, "아홉 번 이기고", "start", "v")}${word(4, 76, `${pct(L.TRAP.goal, 0)}씩`, "start")}${word(250, 54 + loss / 2, "한 번 지면", "end", "v")}${word(250, 54 + loss / 2 + 20, pct(L.TRAP.loss, 0), "end")}`);
    },
    size: () => upDown([[0, "하나에 다"], [2, "넷으로 나눔"]].map(([i, name]) => [name, L.SIZES[i].year, L.SIZES[i].deep]), 3.6, 36, "한 종목에 다 넣으면 1년에 9퍼센트 벌고 가장 깊이 32퍼센트 빠졌고, 넷으로 나누면 8퍼센트 벌고 23퍼센트 빠졌다"),
    chart() {
      const bar = (y, name, v, cls) => `${word(0, y, name, "start")}<rect class="${cls}" x="0" y="${y + 9}" width="${v * 400}" height="16" rx="4"/>${word(v * 400 + 10, y + 22, whole(v) + "%", "start", "v")}`;
      return figure(136, "신호가 다 좋을 때 산 주식은 한 달 뒤 53퍼센트, 다 나쁠 때 산 주식은 58퍼센트가 올랐다", bar(16, "신호가 다 좋을 때", L.BOTH.up[0], "a-up") + bar(74, "신호가 다 나쁠 때", L.BOTH.up[1], "a-mute") + `<line class="ref" x1="200" x2="200" y1="22" y2="118"/>${word(0, 134, "한 달 뒤 오른 비율", "start")}${word(200, 134, "반반")}`);
    },
    triple() {   // 원래 주식이 10% 내렸다가 돌아오기를 16번 한 그림. 1년 기록의 가운데 값과 비슷하다
      const n = 16, X = i => 4 + i * 300 / (2 * n), Y = v => 148 - v * 1.3, zig = f => Array.from({ length: 2 * n + 1 }, (_, i) => `${i ? "L" : "M"}${X(i).toFixed(1)} ${Y(f(i)).toFixed(1)}`).join("");
      return figure(134, "원래 주식은 오르내리다 제자리로 돌아왔는데 3배 상품은 3분의 1로 줄어든 그림", `<path class="p-mute" d="${zig(i => i % 2 ? 90 : 100)}"/><path class="p-down" d="${zig(i => L.bounce(Math.floor(i / 2)) * (i % 2 ? 0.7 : 1))}"/>
        ${word(312, Y(100) + 5, "제자리", "start")}${word(312, Y(L.bounce(n)) - 4, "3배는", "start")}${word(312, Y(L.bounce(n)) + 15, pct(L.TRIPLES[4].same, 0), "start", "v")}`);
    },
    saying: () => figure(150, "O와 X", `<circle class="o" cx="106" cy="76" r="48"/><path class="x" d="M210 32L298 120M298 32L210 120"/>`),
  };
  // 오른쪽 절반을 가린 차트
  const hiddenArt = () => figure(176, "오른쪽 절반을 가린 주가 그래프", `<rect class="veil" x="190" y="6" width="170" height="160" rx="18"/><path d="${smooth([[0, 128], [22, 116], [44, 134], [70, 96], [92, 108], [118, 70], [140, 88], [164, 62], [190, 80]])}"/><circle cx="190" cy="80" r="7"/><text class="q" x="275" y="112" text-anchor="middle">?</text>`);

  // ── 강의에서 되풀이해 쓰는 조각 ──
  const radios = (name, label, xs, on, cls = "") => `<fieldset class="choice ${cls}" data-pick="${name}"><legend class="sr">${label}</legend>${xs.map(([v, text]) => `<label><input type="radio" name="${name}" value="${esc(v)}"${String(v) === String(on) ? " checked" : ""}>${text}</label>`).join("")}</fieldset>`;
  const out = `<div data-out aria-live="polite"></div>`;
  const bars = xs => xs.map(([name, v, cls = "b-old"]) => `<div class="pair"><p>${name}</p><div><i class="${cls}" style="width:${(v * 86).toFixed(1)}%"></i>${whole(v)}%</div></div>`).join("");
  const steps = xs => `<ol class="steps">${xs.map(([a, b]) => `<li><b>${a}</b><p>${b}</p></li>`).join("")}</ol>`;
  const rowOf = (a, b, s = "") => `<div><span>${a}${s ? ` <small>${s}</small>` : ""}</span><span>${b}</span></div>`, duo = (a, b) => `<span class="duo"><span>${a}</span><span>${b}</span></span>`;
  // 100만원으로 쳤을 때의 돈. 천원 단위까지만
  const hundred = v => { const k = Math.round(Math.abs(v) * 1000), m = Math.floor(k / 10), c = k % 10; return k ? `${sign(v)}${m ? `${commas(m, 0)}만${c ? " " : ""}` : ""}${c ? `${c}천` : ""}원` : "0원"; };
  // 보기로 쓰는 주식: 갖고 있는 것(3배 상품이면 원래 주식) 먼저, 모자라면 누구나 아는 것으로 채운다
  const KNOWN = ["TSLA", "KO", "NVDA", "AAPL"];
  const examples = () => [...new Set([...(demo ? [] : views).filter(v => v.m || v.x).map(v => (v.u || v.t).ticker), ...KNOWN])].map(t => DATA.map.get(t)).filter(t => t && t.b && t.b.n >= 60).slice(0, 4);

  // 강의 = { line: 그림 위 한마디, body: 본문, wire(sheet): 직접 해보기를 움직이는 일, mine(v): 내 주식 한 줄 [값, 설명], how: 어떻게 쟀는지 }
  const BOTH_SETS = "유명한 종목 39개(2018년부터)와 미국 대형주 489개(2013~2017년)를 약 22만 번 산 기록의 평균이에요. 규칙을 정할 때 안 쓴 기록이고 수수료도 뺐어요. 지금까지 살아남은 회사들이라 실제보다 조금 좋게 나와요.";
  const LESSON = {
    split: {
      line: ["먼저 절반만 사고,", "떨어지면 <b>조금씩 두 번</b> 더."],
      body: () => chapter("s-try", "직접 해보기.", "100만원어치를 산다면?", radios("fall", "산 다음 어떻게 됐나", [["up", "10%<br>오르면"], ["two", "4.5%<br>빠지면"], ["three", "9%<br>빠지면"]], "three") + out)
        + chapter("s-rec", "기록.", "이익으로 끝난 적이 가장 많았어요.", `${bars([["떨어지면 나눠 사기", E.WAYS.split, "b-new"], ["한 번에 다 사기", E.WAYS.once], ["날짜를 정해 나눠 사기", E.WAYS.dates], ["오를 때 더 사기", E.WAYS.rising]])}<p><b>대신 바로 크게 오르는 주식에서는 덜 벌어요.</b> 안 떨어지면 절반만 산 채로 끝나거든요. 유명한 종목의 평균 수익은 한 번에 살 때 3.9%, 나눠 살 때 2.9%였어요.</p>
          ${more("was", "예전 앱 방식과 비교하면?", `<div class="rows">${rowOf("유명한 종목 39개", E.WAYS.known.map(p => whole(p) + "%").join(" → "), "2018년부터")}${rowOf("미국 대형주 489개", E.WAYS.unseen.map(p => whole(p) + "%").join(" → "), "2013~2017년")}${rowOf("평균", `<b>${whole(E.WAYS.was)}% → ${whole(E.WAYS.split)}%</b>`)}${rowOf("크게 잃을 때", "<b>5분의 1 덜</b>", "가장 나빴던 5%")}</div>
          <p class="sub">예전에는 한 번에 사고, 더 가까운 가격에서 팔라고 했어요. 늘어난 만큼의 절반 남짓은 파는 가격을 멀리 둔 덕(대신 적게 사요), 나머지는 나눠 산 덕이에요.</p>`)}`)
        + chapter("s-do", "이렇게 하세요.", "순서만 지키면 돼요.", steps([["먼저 절반만 사세요", "어디까지 떨어지면 더 살지, 어디서 팔지도 이때 정해져요."], ["떨어지면 1/4을 더 사세요", "정해둔 가격 아래로 끝난 다음 장이에요. 앱이 알려드려요."], ["더 떨어지면 마지막 1/4을 사세요", "평균 가격이 내려가서, 처음 산 가격까지 안 올라와도 이익이에요."]])
          + `<p>한 달 안에 안 떨어지면 절반만 들고 가요. <b>물타기와는 달라요.</b> 몇 번 살지와 파는 가격을 처음부터 정해두고, 더 사도 안 바꿔요.</p>
          ${more("kinds", "지수나 3배 상품도 나눠 사요?", `<div class="rows">${rowOf("개별주", "<b>떨어지면 나눠 사기</b>")}${rowOf("지수 ETF", "<b>한 달에 한 번씩 세 번</b>", "꼭대기만 피해요")}${rowOf("3배 상품", "<b>처음부터 적게</b>", "나눠도 소용없어요")}${rowOf("하루 매매", "<b>나누지 않기</b>", "그날 다 팔아요")}</div>`)}`),
      wire(s) {
        const gap = E.SPLIT.gap * 0.03, at = { up: [1.1, 1], two: [1 - gap, 2], three: [1 - 2 * gap, 3] };   // 하루 평균 3% 움직이는 주식
        live(s, ({ fall }) => {
          const [px, k] = at[fall], ps = E.SPLIT.parts.slice(0, k), qty = sum(ps, x => x), paid = ps.reduce((a, q, j) => a + q * (1 - gap * j), 0), pl = [px - 1, qty * px - paid], need = [1 / px - 1, paid / qty / px - 1];
          const one = (name, j) => card(name, `<span class="${tone(pl[j])}">${hundred(pl[j])}</span>`, fall === "up" ? j ? "50만원어치만 샀어요" : "100만원어치를 샀어요" : `본전까지 ${share(need[j])} 올라야 해요`);
          return `<div class="bento">${one("한 번에 샀다면", 0)}${one("나눠 샀다면", 1)}</div><p>${fall === "up" ? "바로 오르면 덜 벌어요. 나눠 사기의 단점이에요." : "덜 잃고, 본전도 더 가까워요."}</p><p class="sub">하루에 3%쯤 움직이는 주식으로 계산했어요.</p>`;
        });
      },
      mine: v => v.x ? ["나누지 않아요", "3배 상품은 처음부터 적게 사요"] : v.s && v.adds.length ? [`${day(v.adds[0].on)}에 ${shares(v.adds[0].qty)}`, `${v.adds[0].k}차. 지수는 한 달에 한 번씩 사요`] : v.m && v.adds.length ? [`${shares(v.adds[0].qty)} 더`, `${usd(v.adds[0].line)} 아래로 끝나면. ${v.adds[0].k}차예요`]
        : v.h.plan.some(q => q > 0) ? ["더 안 사도 돼요", v.m && v.m.targetHit ? "첫 목표에 닿았어요" : "산 지 한 달이 지났어요"] : v.h.first > 0 || v.h.plan.length ? ["다 샀어요", "이제 파는 가격만 보세요"] : ["한 번에 샀어요", "다음에 살 때부터 나눠 사 보세요"],
      how: `${BOTH_SETS} 파는 가격까지의 거리와 틀렸을 때 잃는 돈은 네 방법 모두 똑같이 맞췄어요.`,
    },
    stop: {
      line: ["3% 빠졌다고 팔면,", `<b>${whole(L.STOPS[0].back)}%</b>는 한 달 안에 산 가격으로 돌아왔어요.`],
      body: () => chapter("s-try", "직접 해보기.", "어디에 두면 덜 후회할까?", `<div data-stocks><p class="sub">시세를 받는 중…</p></div><label class="slide"><span>산 가격보다 <b data-x>8%</b> 빠지면 팔기</span><input type="range" name="x" min="3" max="25" step="1" value="8"></label>${out}`)
        + chapter("s-rec", "기록.", "가까울수록 되돌아왔어요.", `<p class="sub">팔고 나서 한 달 안에 산 가격으로 돌아온 비율이에요.</p>${bars([...L.STOPS.map(s => [`${whole(s.x)}% 빠지면 팔기`, s.back]), [`앱 규칙 <small>평균 ${share(L.OURS.gap, 0)} 아래</small>`, L.OURS.back, "b-new"]])}
          <p><b>이익으로 끝난 비율도 달라요.</b> 3% 빠지면 팔 때 ${whole(L.STOPS[0].win)}%, 앱 규칙은 ${whole(L.OURS.win)}%였어요.</p>
          <p><b>대신 멀리 두면 크게 질 때 더 아파요.</b> 가장 나빴던 5%는 평균 ${whole(-L.STOPS[0].bad)}% 대신 ${whole(-L.OURS.bad)}%를 잃었어요. 그래서 수량을 줄여야 해요.</p>`)
        + chapter("s-do", "이렇게 하세요.", "가격은 멀리, 수량은 적게.", steps([["움직이는 폭에 맞추세요", "많이 움직이는 주식은 멀리, 얌전한 주식은 가깝게. 하루 평균 움직임의 4.5배 아래예요. 하루에 3%쯤 움직이면 13.5% 아래예요. 앱이 계산해요."], ["끝난 가격으로만 보세요", "밤에 잠깐 내려간 건 넘겨요. 그 아래로 끝났을 때만 다음 장에 팔아요."], ["무서우면 수량을 줄이세요", "가격을 가깝게 옮기면 평소 흔들림에도 팔려요. 적게 사면 같은 만큼 빠져도 덜 잃어요."]])),
      wire(s) {
        const stocks = pickStocks(s, "stock", () => show());
        const show = live(s, ({ stock, x }) => {
          s.querySelector("[data-x]").textContent = `${x}%`;
          const t = stocks().find(t => t.ticker === stock);
          if (!t) return "";
          const b = t.b, r = L.touch(b, x / 100), ours = E.SPLIT_STOP * b.atr[b.n - 1] / b.c[b.n - 1], name = esc(t.name);
          return (r ? `${bars([["산 뒤 한 달 안에 여기까지 빠져 팔린 적", r.hit, "b-bad"], ...(r.back == null || r.hit < 0.01 ? [] : [["그중 한 달 안에 산 가격으로 돌아온 비율", r.back]])])}` : `<p>${josa(name, "은는")} 상장한 지 얼마 안 돼서 아직 잴 기록이 없어요.</p>`)
            + `<p><b>앱은 지금 ${josa(name, "을를")} 산다면 ${share(ours, 0)} 아래에 둬요.</b> ${x / 100 < ours * 0.6 ? "지금 고른 가격은 많이 가까워요. 평소 흔들림에도 팔려요." : x / 100 > ours * 1.4 ? "지금 고른 가격은 많이 멀어요. 틀렸을 때 크게 잃어요." : "지금 고른 가격과 비슷해요."}</p>`;
        });
      },
      mine: v => { const px = v.t && v.t.b.c[v.t.b.n - 1]; return v.x ? [`${esc(v.u.name)} ${usd(v.x.stop)}`, `3배 상품은 원래 주식이 가장 높았던 가격보다 ${share(v.x.drop, 0)} 아래예요`] : v.s ? ["떨어져도 팔지 않아요", "지수는 월말에 한 번만 봐요"] : v.m.signal ? ["팔 차례예요", "'오늘' 탭의 안내를 보세요"]
        : [usd(v.m.stop), `${share(1 - v.m.stop / px)} 아래. 하루 평균 움직임의 ${+((px - v.m.stop) / v.t.b.atr[v.t.b.n - 1]).toFixed(1)}배예요${v.h.stop > 0 ? ". 직접 정한 가격이에요" : ""}`]; },
      how: `${BOTH_SETS} 가격을 정해 파는 방법은 그 아래로 끝나면 다음 날 팔고, 안 걸리면 석 달 뒤에 팔았어요. 앱 규칙은 나눠 사기와 첫 목표에서 3분의 1 팔기까지 다 넣은 거예요.`,
    },
    take: {
      line: [`3% 오르면 팔고, 손해면 버티기. <b>${whole(L.TRAP.win)}%가 이겼어요.</b>`, "그런데 한 번 지면 아홉 번 이긴 돈이 날아가요."],
      body: () => chapter("s-try", "직접 해보기.", "첫 목표에 닿으면 얼마나 팔까?", radios("part", "얼마나 팔까", [["all", "전부"], ["third", "3분의 1"], ["none", "안 팔기"]], "third") + out)
        + chapter("s-rec", "기록.", "몇 번 이겼나보다 얼마를 벌었나.", `<div class="rows">${rowOf("", duo("<small>3% 먹고 버티기</small>", "<small>앱 규칙</small>"))}${rowOf("이익으로 끝남", duo(whole(L.TRAP.win) + "%", whole(L.OURS.win) + "%"))}${rowOf("이겼을 때", duo(`<b class="up">${pct(L.TRAP.gain, 0)}</b>`, `<b class="up">${pct(L.OURS.gain, 0)}</b>`))}${rowOf("졌을 때", duo(`<b class="down">${pct(L.TRAP.loss, 0)}</b>`, `<b class="down">${pct(L.OURS.loss, 0)}</b>`))}${rowOf("평균", duo(pct(L.TRAP.mean), pct(L.TAKES[1].mean)))}</div>
          <p>자주 이기는 방법은 기분이 좋아요. 그런데 한 번 물리면 1년을 묶이거나 크게 잃어요.</p>`)
        + chapter("s-do", "이렇게 하세요.", "조금 챙기고, 나머지는 따라가기.", steps([["첫 목표에 닿으면 3분의 1만 파세요", "목표는 산 가격에서 파는 가격까지의 거리만큼 위예요. 앱이 계산해요."], ["파는 가격을 산 가격으로 올리세요", "여기부터는 져도 본전 근처예요."], ["나머지는 최고가를 따라가세요", "오르면 파는 가격도 따라 올라가요. 내려오지는 않아요."]])
          + more("take3", "3배 상품도 3분의 1만 팔아요?", `<p><b>아니요, 절반이에요.</b> ${share(E.X3.take, 0)} 올랐을 때 팔아요. 테슬라 3배는 그냥 두면 ${whole(L.TRIPLE.own.rise.back[0])}%가 벌다가 손해로 끝났는데, 절반을 팔면 ${whole(L.TRIPLE.own.rise.back[1])}%였어요.</p>`)),
      wire: s => live(s, ({ part }) => { const t = L.TAKES.find(x => x.key === part);
        return `${trio([[whole(t.win) + "%", "이익으로 끝남"], [`<span class="up">${pct(t.mean)}</span>`, "평균"], [`<span class="up">${pct(t.best, 0)}</span>`, "크게 벌 때"]])}<p>${{ all: "자주 이기지만 크게 오를 때 못 벌어요.", third: "<b>앱의 방법이에요.</b> 자주 이기면서 크게 벌 기회도 남겨요.", none: "가장 크게 벌지만, 벌었던 걸 도로 잃는 일이 잦아요." }[part]}</p>`; }),
      mine: v => v.x ? v.x.signal ? ["팔 차례예요", "'오늘' 탭의 안내를 보세요"] : v.took ? ["절반을 챙겼어요", "나머지는 떨어질 때까지 그대로 두세요"] : !halfNow(v) ? ["목표 없이 가요", "1주라서 나눠 팔 수 없어요"]
        : [`${usd(v.goal)}에 닿으면`, `절반 파세요. ${v.goal > v.px ? `${share(v.goal / v.px - 1)} 남았어요` : "이미 닿았어요"}`] : v.s ? ["목표 없이 가요", "지수는 오래 들고 갈수록 좋았어요"] : v.m.signal ? ["팔 차례예요", "'오늘' 탭의 안내를 보세요"] : v.m.targetHit ? ["첫 목표에 닿았어요", `파는 가격이 ${usd(v.m.stop)}까지 올라왔어요`]
        : [`${usd(v.m.target)}에 닿으면`, `${thirdNow(v) ? `${shares(thirdNow(v))} 파세요` : "1주라 안 팔고 파는 가격만 올려요"}. ${v.m.target > v.px ? `${share(v.m.target / v.px - 1)} 남았어요` : "거의 닿았어요"}`],
      how: `${BOTH_SETS} '크게 벌 때'는 가장 잘 풀린 5%의 평균이에요. 가장 나빴던 5%는 셋 다 평균 16%를 잃었어요. '3% 먹고 버티기'는 1년까지 버틴 걸로 쳤고, 평균 38일 들고 있었어요(앱 규칙은 62일).`,
    },
    size: {
      line: ["버는 돈은 비슷한데,", `<b>가장 깊이 빠진 폭</b>은 ${pct(L.SIZES[0].deep, 0)}에서 ${pct(L.SIZES[2].deep, 0)}로 줄었어요.`],
      body: () => chapter("s-try", "직접 해보기.", "몇 종목으로 나눌까?", radios("w", "몇 종목으로 나눌까", [["1", "하나"], ["0.5", "둘"], ["0.25", "넷"], ["0.1", "열"]], "0.25", "four") + out)
        + chapter("s-luck", "연달아 져도 정상이에요.", "20번 사고팔아 보세요.", `<p>${whole(E.WAYS.split)}% 이기는 방법으로 20번 사고팔아도, 중간에 <b>세 번 연달아 질 확률이 ${whole(L.ROW3)}%</b>예요. 방법이 틀린 게 아니에요.</p><div class="tries" data-tries role="img" aria-label="아직 안 해봤어요">${"<i></i>".repeat(20)}</div><p data-said aria-live="polite" class="sub">단추를 누르면 20번의 결과가 나와요.</p><div class="acts"><button type="button" class="primary" data-flip>20번 사고팔기</button></div>`)
        + chapter("s-do", "이렇게 하세요.", "틀려도 괜찮을 만큼만.", steps([[`한 번 틀려도 계좌의 ${riskText(cfg().risk)}만 잃게 사세요`, `계좌가 1,000만원이면 ${commas(1000 * cfg().risk, 0)}만원이에요. 몇 주인지는 앱이 계산해요.`], ["네 종목 이상으로 나누세요", "많을수록 위기에 잘 버텨요. 같이 움직이는 주식은 하나로 쳐요. 테슬라와 테슬라 3배는 한 종목이에요."], ["연달아 져도 똑같이 사세요", "만회하려고 두 배로 사면, 다음에 질 때 두 배로 아파요."]])),
      wire(s) {
        live(s, ({ w }) => { const x = L.SIZES.find(z => z.w === w); return `${trio([[`<span class="up">${pct(x.year, 0)}</span>`, "1년에 번 돈"], [`<span class="down">${pct(x.deep, 0)}</span>`, "가장 깊이 빠진 폭"], [whole(x.red) + "%", "1년 뒤 손해"]])}<div class="rows">${rowOf("닷컴, 리먼 위기를 지나며<br>반토막 난 적이 있는 계좌", `<b>${whole(x.half)}%</b>`)}</div><p>${{ 1: "둘로 나눈 것과 똑같이 버는데 훨씬 많이 빠져요.", 0.5: "하나에 다 넣을 때와 똑같이 벌고 훨씬 덜 빠져요.", 0.25: "1년에 1% 덜 벌지만 위기에 더 잘 버텨요.", 0.1: "가장 덜 흔들려요. 많을수록 안전하지만, 챙길 수 있는 만큼만 하세요." }[w]}</p>`; });
        s.querySelector("[data-flip]").onclick = () => {
          const xs = L.flips(20, E.WAYS.split), win = xs.filter(Boolean).length, row = L.longestLoss(xs), box = s.querySelector("[data-tries]");
          let run = 0, end = xs.findIndex((w, i) => (run = w ? 0 : run + 1) === row && row > 0) + 1;   // 가장 길게 진 구간에 테를 두른다
          box.innerHTML = xs.map((w, i) => `<i class="${w ? "w" : "l"}${row > 1 && i >= end - row && i < end ? " run" : ""}" style="--i:${i}"></i>`).join("");
          box.setAttribute("aria-label", `20번 중 ${win}번 이김`);
          s.querySelector("[data-said]").innerHTML = `${win}번 이기고 ${20 - win}번 졌어요. ${row > 1 ? `가장 길게는 <b>${row}번</b> 연달아 졌어요.` : "연달아 진 적은 없어요. 운이 좋았네요."}`;
          s.querySelector("[data-flip]").textContent = "한 번 더";
        };
      },
      mine(v) {
        const { c, account, lim } = riskNow();
        if (!account) return null;
        const cost = v.left * v.px, w = cost / account;
        if (v.x) return [`계좌의 ${share(w, 0)}`, `${esc(v.u.name)} ${share(w * E.X3.times, 0)}어치처럼 움직여요`];
        if (v.s) return [`계좌의 ${share(w, 0)}`, `${share(E.indexWeight(c.risk, true), 0)}까지가 적당해요`];
        if (v.m.signal) return ["팔 차례예요", "'오늘' 탭의 안내를 보세요"];
        const lose = v.m.stage > 1 ? 0 : E.stakeOf(v);
        return [`계좌의 ${share(w, 0)}`, !lose ? "첫 목표를 넘겨서 져도 본전 근처예요" : `틀리면 계좌의 ${share(lose / account)}를 잃어요. ${lose > lim.one ? "너무 많아요" : "괜찮아요"}`];
      },
      how: "실제 날짜 순서대로, 그날 살 수 있는 종목을 무작위로 골라 앱 규칙으로 쉬지 않고 사고판 계좌를 나누는 수마다 1,600개씩 만들어 봤어요. 유명한 종목(2018년부터)과 미국 대형주(2013~2017년) 기록의 평균이고, 나온 값은 그 가운데 값이에요. 위기 때 반토막은 유명한 종목의 1999~2017년 기록으로 1,000개씩 만든 계좌예요.",
    },
    chart: {
      line: ["아니요. <b>오를 확률은 비슷했어요.</b>", "크게 빠지는 일만 조금 적었어요."],
      body: () => chapter("s-try", "직접 해보기.", "신호를 하나 골라보세요.", `${radios("sig", "차트 신호", L.CHARTS.map(x => [x.key, x.name]), "cloud", "pills")}<div data-stocks><p class="sub">시세를 받는 중…</p></div>${out}`)
        + chapter("s-rec", "그래서.", "살까 말까가 아니라, 얼마나 살까.", `<p>신호는 오를지 말지를 못 맞혔어요. 대신 <b>크게 빠질 위험</b>은 조금 알려줘요.</p>
          <div class="rows">${rowOf("", duo("<small>다 좋을 때</small>", "<small>다 나쁠 때</small>"))}${rowOf("한 달 뒤 오른 비율", duo(...L.BOTH.up.map(v => `<b>${whole(v)}%</b>`)))}${rowOf("한 달 안에 15% 넘게 빠진 비율", duo(...L.BOTH.drop.map(v => `<b>${whole(v)}%</b>`)))}</div>
          <p>흐름이 약할 때 앱처럼 쉬거나 절반만 사면 1년에 ${share(L.REST.year[1] - L.REST.year[0])} 덜 버는 대신, 가장 깊이 빠진 폭이 ${pct(L.REST.deep[1], 0)}에서 ${pct(L.REST.deep[0], 0)}로 줄었어요.</p>
          ${more("signals", "골든크로스 같은 다른 신호는요?", `<p>앞의 상태와 뒤의 상태에서 한 달 뒤 오른 비율이에요.</p><div class="rows">${L.OTHERS.map(x => rowOf(x.name, duo(`${whole(x.up[0])}%<small>${x.sides[0]}</small>`, `${whole(x.up[1])}%<small>${x.sides[1]}</small>`))).join("")}</div>
          <p>신호가 나온 다음 날 사 보기도 했어요. 아무 날에나 산 것보다 100번 중 몇 번 더 이익이었는지예요.</p><div class="rows">${rowOf("", duo("<small>유명한 종목</small>", "<small>대형주</small>"))}${E.SIGNALS.map(([name, a, b]) => rowOf(name, duo(...[a, b].map(v => `<b class="${v > 0 ? "up" : v < 0 ? "down" : ""}">${v ? sign(v) + Math.abs(v) : 0}번</b>`)))).join("")}</div>`)}`)
        + chapter("s-do", "이렇게 하세요.", "신호보다 수량이에요.", steps([["신호가 뜨기를 기다리지 마세요", "골든크로스도 MACD도 오를 확률을 거의 못 바꿨어요."], ["흐름이 약하면 적게 사세요", "200일 평균 아래면 앱은 절반만, 50일 평균 아래면 잠시 쉬어요. 못 오른다는 뜻이 아니라 덜 빠지려는 거예요."], ["많이 움직이면 더 적게 사세요", "하루 움직이는 폭이 두 배면 수량은 절반이에요. 앱이 계산해요."]])),
      wire(s) {
        const stocks = pickStocks(s, "stock", () => show());
        const show = live(s, ({ sig, stock }) => {
          const t = stocks().find(t => t.ticker === stock), x = L.CHARTS.find(z => z.key === sig);
          if (!t) return "";
          const v = L.signals(t.b), side = L.sideOf(sig, t.b, v), i = t.b.n - 1, value = { rsi: ` <small>RSI ${v.rsi[i].toFixed(0)}</small>`, adx: ` <small>ADX ${v.adx[i].toFixed(0)}</small>` }[sig] || "";
          return { html: `<p>${READ[sig]}</p><div data-chart></div><p class="hook">${josa(esc(t.name), "은는")} 지금 ${side == null ? "아직 몰라요" : side < 0 ? { cloud: "구름 속", adx: "힘이 약함", rsi: "가운데", band: "띠 안쪽" }[sig] : x.sides[side]}${value}</p>
            <div class="rows">${rowOf("", duo(...x.sides.map(n => `<small>${n}</small>`)))}${rowOf("한 달 뒤 오른 비율", duo(...x.up.map(p => `<b>${whole(p)}%</b>`)))}${rowOf("한 달 안에 15% 넘게 빠진 비율", duo(...x.drop.map(p => `<b>${whole(p)}%</b>`)))}</div>`,
            after: el => signalChart(el.querySelector("[data-chart]"), t, sig, v) };
        });
      },
      mine(v) {
        const t = v.u || v.t, xs = E.chartView(t.b), good = xs.filter(x => x.on), r = rateBuy(t);
        return [`좋은 점 ${xs.length}개 중 ${good.length}개`, v.x ? `${esc(t.name)} 차트예요. 3배 상품은 원래 주식으로 봐요` : `${r[0] === BUY ? "더 산다면 계산된 수량까지" : r[0] === HALF ? "더 산다면 절반까지만" : "더 사는 건 잠시 쉬기"}`];
      },
      how: `같은 종목 안에서 신호가 좋은 날과 나쁜 날을 비교했어요. 다음 날 시작할 때 사서 한 달 뒤를 봤고, 유명한 종목 39개(2018년부터)와 미국 대형주 489개(2013~2017년)의 평균이에요. '다 좋을 때'는 50일 평균, 200일 평균, 일목 구름, ADX 네 가지가 모두 좋은 날이에요.`,
    },
    triple: {
      line: ["매일 3배로 다시 맞추는 상품이라,", "오르내릴 때마다 <b>조금씩 깎여요.</b>"],
      body: () => chapter("s-try", "직접 해보기.", "10% 내렸다가 제자리로.", `<div data-bounce></div><div class="acts"><button type="button" class="primary" data-again>내렸다 오르기</button></div>`)
        + chapter("s-rec", "기록.", "얼마나 들고 있었나요?", `${radios("days", "들고 있던 기간", L.TRIPLES.map(x => [x.days, x.name]), 21, "five")}${out}<p>2021년 3월부터 2026년 12월까지 테슬라는 67% 올랐는데, TSL3는 <b>99.6% 빠졌어요.</b></p>`)
        + chapter("s-do", "이렇게 하세요.", "적게, 짧게.", steps([["며칠에서 몇 주만 들고 가세요", "길게 믿는다면 3배 상품 말고 테슬라를 사세요."], [`계좌의 ${share(E.X3.cap, 0)}까지만 넣으세요`, "3배로 움직이니까 그만큼이면 충분해요. 나눠 사도 도움이 안 됐어요."], [`${share(E.X3.take, 0)} 오르면 절반을 파세요`, `벌다가 손해로 끝나는 일이 ${whole(L.TRIPLE.own.rise.back[0])}%에서 ${whole(L.TRIPLE.own.rise.back[1])}%로 줄었어요.`], ["전부 파는 건 원래 주식을 보고", "테슬라가 산 뒤 가장 높았던 가격보다 10% 내려오면 전부 팔아요."]])),
      wire(s) {
        let k = 0;
        const box = s.querySelector("[data-bounce]"), draw = () => { const v = L.bounce(k), man = Math.round(v);
          box.innerHTML = glue(`${[["테슬라", 100, "b-old"], ["테슬라 3배", v, "b-bad"]].map(([name, x, cls]) => `<div class="pair"><p>${name}</p><div><i class="${cls}" style="width:${(x * 0.72).toFixed(1)}%"></i>${Math.round(x)}만원</div></div>`).join("")}<p aria-live="polite">${!k ? "둘 다 100만원씩 샀어요. 단추를 눌러보세요." : `${k > 1 ? `${k}번 오르내리니 ` : "테슬라는 제자리인데 "}3배 상품은 <b>${100 - man}% 손해</b>예요.`}</p>`); };
        s.querySelector("[data-again]").onclick = () => { k++; draw(); s.querySelector("[data-again]").textContent = "한 번 더"; };
        draw();
        live(s, ({ days }) => { const x = L.TRIPLES.find(z => z.days === days); return `<div class="bento">${card("테슬라가 산 값 그대로면", `<span class="down">${pct(x.same, 0)}</span>`, `${x.name} 뒤 TSL3`)}${card("테슬라는 올랐는데", whole(x.lost) + "%", "이만큼은 TSL3가 손해였어요")}</div>`; });
      },
      mine(v) {
        if (!v.x) return null;
        const b = v.t.b, u = v.u.b, was = E.closeOn(u, v.h.date), n = esc(v.u.name), p = L.samePrice(u, b);
        if (was && v.h.date <= b.d[Math.max(0, b.n - 21)]) return [`${n} ${pct(u.c[u.n - 1] / was - 1)}`, `산 뒤 이 상품은 <b>${pct(v.px / v.h.entry - 1)}</b>`];
        return p ? [`${usd(p.from[1])} → ${usd(p.to[1])}`, `${josa(n, "이가")} 지금과 같은 값이던 ${day(p.d)}과 견주면 <b>${pct(p.r, 0)}</b>`] : [`${n} ${usd(v.x.stop)}`, "이 아래로 끝나면 전부 파세요"];
      },
      how: "런던에 상장된 진짜 TSL3의 2021년 3월부터 2026년 12월까지 기록이에요. '산 값 그대로'는 위아래 3% 안이고, 그런 날들의 가운데 값이에요. 1년은 73번뿐이라 대략으로 보세요.",
    },
    saying: {
      line: ["맞으면 O, 틀리면 X.", "30년 넘는 기록으로 재봤어요."],
      body: () => `<section class="chap" id="s-ox"></section>`,
      wire: s => oxGame(s.querySelector("#s-ox")),
      how: "S&P500은 1993년, 나스닥100은 1999년부터 2026년 12월까지의 ETF 기록이고 배당을 넣었어요. 따로 말하지 않으면 S&P500이에요. 아무 날에나 사서 그만큼 지난 뒤 이익이었던 비율이에요.",
    },
  };
  const READ = {
    ma: "<b>지난 200일의 평균 가격</b>이에요. 위에 있으면 길게 봐서 오르는 흐름이에요. 주황 선은 50일 평균이에요.", cloud: "<b>지난 가격의 가운데를 모아 만든 띠</b>예요. 위에 있으면 오르는 흐름, 속에 있으면 방향을 못 정한 거예요.",
    adx: "<b>한쪽으로 쏠린 힘의 세기</b>예요. 25를 넘으면 힘이 실린 거고, 방향은 따로 봐요.", rsi: "<b>최근 2주 동안 오른 힘의 비율</b>이에요. 70을 넘으면 많이 올랐다, 30 아래면 많이 빠졌다고 봐요.",
    macd: "<b>12일 평균과 26일 평균의 차이</b>예요. 회색 신호선 위에 있으면 요즘 힘이 붙은 거예요.", band: "<b>보통 움직이는 폭만큼 위아래로 그은 띠</b>예요. 밖으로 나가면 평소보다 많이 움직인 거예요.",
  };

  // 고른 값이 바뀔 때마다 결과 칸을 다시 그린다. f(값들)은 html이나 { html, after }를 준다. 돌려주는 함수를 부르면 바로 다시 그린다
  function live(s, f) {
    const box = s.querySelector("[data-out]"), part = box.closest(".chap");
    const draw = () => { const v = Object.fromEntries([...part.querySelectorAll("input:checked, input[type=range]")].map(x => [x.name, x.value !== "" && isFinite(x.value) ? +x.value : x.value])), r = f(v), o = typeof r === "string" ? { html: r } : r; box.innerHTML = glue(o.html); if (o.after) o.after(box); };
    part.oninput = draw; draw();
    return draw;
  }
  // 보기 주식을 받아서 고르는 단추를 만든다. 시트를 닫았거나 다른 강의로 넘어갔으면 아무 일도 하지 않는다
  function pickStocks(s, name, ready) {
    let xs = [];
    const el = s.querySelector("[data-stocks]");
    need(KNOWN).then(() => { if (!el.isConnected) return; xs = examples(); el.innerHTML = xs.length ? radios(name, "보기 주식", xs.map(t => [t.ticker, esc(t.name)]), xs[0].ticker, "pills") : `<p class="sub">시세를 받지 못했어요.</p>`; ready(); });
    return () => xs;
  }
  // 최근 여섯 달 주가 위에 신호를 겹친다. ADX, RSI, MACD는 아래에 칸을 하나 더 둔다
  function signalChart(el, t, key, v) {
    const b = t.b, a = Math.max(0, b.n - 120), n = b.n - a, closes = b.c.slice(a), cut = x => x.slice(a, b.n), last = x => x[x.length - 1];
    const over = { ma: [["50일", cut(b.maEntry), "l-ma"], ["200일", cut(b.maTrend), "l-mute"]], band: [["위쪽", cut(v.high), "l-mute"], ["아래쪽", cut(v.low), "l-mute"]] }[key] || [];
    const band = key === "cloud" ? cut(v.cloud).map((x, i) => x && [i, ...x]).filter(Boolean) : [], ticks = [{ i: 0, text: month(b.d[a]) }, { i: n - 1, text: day(b.d[b.n - 1]) }];
    const under = { rsi: { lines: [["RSI", cut(v.rsi), "l-price"]], refs: [70, 30], span: [0, 100] }, adx: { lines: [["ADX", cut(v.adx), "l-price"]], refs: [25], span: [0, Math.max(50, ...cut(v.adx))] }, macd: { lines: [["MACD", cut(v.macd), "l-price"], ["신호선", cut(v.signal), "l-mute"]], refs: [0] } }[key];
    const path = (xs, cls, x, y) => `<path class="${cls}" d="${line(xs.map((z, i) => [i, z]).filter(p => p[1] != null), x, y)}"/>`;
    el.innerHTML = "<div></div>" + (under ? "<div></div>" : "");
    chart(el.firstChild, {
      n, slots: n, height: under ? 160 : 210, gutter: 96, ...range([...closes, ...over.flatMap(l => l[1]), ...band.flatMap(x => [x[1], x[2]])]), ticks: under ? [] : ticks,
      aria: `${t.name} 최근 여섯 달 주가와 ${L.CHARTS.find(x => x.key === key).name}`,
      labels: [{ v: last(closes), name: "마감", text: price(last(closes)), cls: "l-price" }, ...over.filter(l => last(l[1]) != null).map(([name, xs, cls]) => ({ v: last(xs), name, text: price(last(xs)), cls }))],
      marks: (x, y) => (band.length ? `<path class="cloud" d="${band.map(([i, , hi], k) => `${k ? "L" : "M"}${x(i).toFixed(1)} ${y(hi).toFixed(1)}`).join("")}${band.slice().reverse().map(([i, lo]) => `L${x(i).toFixed(1)} ${y(lo).toFixed(1)}`).join("")}Z"/>` : "") + over.map(l => path(l[1], l[2], x, y)).join("") + path(closes, "l-price", x, y),
      dots: i => [{ v: closes[i], cls: "f-price" }], tip: i => `<b>${day(b.d[a + i])}</b><br>마감 ${usd(closes[i])}`,
    });
    if (!under) return;
    const f = x => key === "macd" ? x.toFixed(2) : x.toFixed(0), [lo, hi] = under.span || [];
    chart(el.lastChild, {
      n, slots: n, height: 120, gutter: 96, ...(under.span ? { lo, hi } : range([0, ...under.lines.flatMap(l => l[1])])), ticks, aria: `${t.name} ${under.lines[0][0]} ${f(last(under.lines[0][1]))}`,
      labels: under.lines.map(([name, xs, cls]) => ({ v: last(xs), name, text: f(last(xs)), cls })),
      marks: (x, y, R) => under.refs.map(r => `<line class="ref" x1="0" x2="${R}" y1="${y(r)}" y2="${y(r)}"/>${r ? `<text x="2" y="${y(r) - 5}">${r}</text>` : ""}`).join("") + under.lines.slice().reverse().map(l => path(l[1], l[2], x, y)).join(""),
      dots: i => under.lines.map(l => ({ v: l[1][i], cls: l[2].replace("l-", "f-") })), tip: i => `<b>${day(b.d[a + i])}</b>${under.lines.map(l => `<br>${l[0]} ${f(l[1][i])}`).join("")}`,
    });
  }

  // ── 강의 한 편 ──
  function lesson(key) {
    const l = lessonOf(key), x = LESSON[key], q = L.QUIZ[key], mine = !x.mine ? [] : views.filter(v => v.t && v.t.b && (v.m || v.s || v.x)).map(v => [v, x.mine(v)]).filter(r => r[1]);
    openSheet(`${noOf(key)}강 ${l.name}`, glue(`<div class="tile" style="--c:${l.color}">${adTop({ name: l.name, ticker: `${noOf(key)}강`, say: l.hook, line: x.line })}${ART[key]()}</div>
      ${x.body()}
      ${mine.length ? chapter("s-mine", "내 주식은?", demo ? "지금은 예시 주식이에요." : "지금 이래요.", `<div class="rows mine">${mine.map(([v, [a, s]]) => `<div><span>${esc(v.name)}</span><b>${a}</b><small>${s}</small></div>`).join("")}</div>${demo ? `<div class="acts"><button type="button" data-open="add">내 주식 추가하기</button></div>` : ""}`)
        : key === "size" && !riskNow().account ? chapter("s-mine", "내 주식은?", "계좌 금액이 필요해요.", `<p>계좌 금액을 넣으면 종목마다 너무 많은지 바로 보여드려요.</p><div class="acts"><button type="button" data-open="settings">계좌 금액 넣기</button></div>`) : ""}
      ${q ? chapter("s-quiz", "한 문제만.", "풀면 이 강의는 끝이에요.", `<div class="box" id="quiz"><p class="hook">${q.q}</p><div class="acts">${q.a.map((a, k) => `<button type="button" data-answer="${k}">${a}</button>`).join("")}</div><div data-said role="status"></div></div>`) : ""}
      ${more("how-" + key, "어떻게 쟀어요?", `<p class="sub">${x.how}</p><p class="sub">지난 기록이라 앞으로도 똑같다는 보장은 없어요.</p>`)}`));
    if (x.wire) x.wire(sheet);
    if (q) sheet.querySelector("#quiz").onclick = e => {
      const b = e.target.closest("[data-answer]"), box = e.currentTarget;
      if (!b || b.disabled) return;
      const right = +b.dataset.answer === q.ok;
      box.querySelectorAll("[data-answer]").forEach((y, k) => { y.disabled = true; y.classList.toggle("primary", k === q.ok); });
      finish(key);
      box.querySelector("[data-said]").innerHTML = glue(`<p><b>${right ? "맞아요." : `아니에요. 정답은 '${q.a[q.ok]}'.`}</b> ${q.why}</p>${onward()}`);
    };
  }
  const finish = key => { T.done[key] = todayKst(); keepStudy(); };
  // 다 풀었을 때 이어서 갈 곳
  const onward = (more = "") => { const now = nextLesson(); return `<div class="acts">${now ? `<button type="button" class="primary" data-lesson="${now.key}">다음은 ${noOf(now.key)}강 ${lessonOf(now.key).name}</button>` : `<button type="button" class="primary" data-practice>차트 연습하기</button>`}${more}</div>`; };

  // 7강: 격언을 하나씩 묻는다. 답한 것은 기억해 두고 이어서 한다
  function oxGame(el) {
    const xs = L.SAYINGS, mark = yes => `<b class="mark ${yes ? "o" : "x"}">${yes ? "O" : "X"}</b>`;
    const head = (a, b) => `<h3 class="ttl"><b>${a}</b> <span>${b}</span></h3>`;
    const ask = () => {
      const k = xs.findIndex(s => !(s.key in T.ox)), s = xs[k];
      if (!s) return end();
      el.innerHTML = glue(`${head("맞을까, 틀릴까.", `${xs.length}개 중 ${k + 1}번째`)}<div class="box ox"><p class="big">“${s.q}”</p><div class="acts"><button type="button" data-ox="1">O 맞다</button><button type="button" data-ox="0">X 틀리다</button></div><div data-said role="status"></div></div>`);
      el.onclick = e => {
        const b = e.target.closest("[data-ox]");
        if (e.target.closest("[data-go-on]")) return ask();
        if (!b || b.disabled) return;
        const right = !!+b.dataset.ox === s.yes, now = s.key === "santa" && L.santa(market().date);
        T.ox[s.key] = right;
        el.querySelectorAll("[data-ox]").forEach(y => { y.disabled = true; y.classList.toggle("primary", !!+y.dataset.ox === s.yes); });
        if (k === xs.length - 1) finish("saying"); else keepStudy();
        el.querySelector("[data-said]").innerHTML = glue(`<p><b>${right ? "맞혔어요." : `아니에요. 답은 ${s.yes ? "O" : "X"}예요.`}</b> ${s.fact}</p><p>${s.so}${now ? ` <b>지금이 바로 그때예요.</b> ${day(now[0])}부터 ${day(now[1])}까지예요.` : ""}</p><div class="acts">${k < xs.length - 1 ? `<button type="button" class="primary" data-go-on>다음 격언</button>` : `<button type="button" class="primary" data-go-on>점수 보기</button>`}${s.key === "debt" ? `<button type="button" data-tab="crisis">위기 매수 보기</button>` : ""}</div>`);
      };
    };
    const end = () => {
      const n = xs.filter(s => T.ox[s.key]).length;
      el.innerHTML = glue(`${head(`${xs.length}개 중 ${n}개를 맞혔어요.`, n > 6 ? "소문에 안 속겠어요." : n > 3 ? "절반은 속기 쉬운 말이에요." : "다들 많이 속는 말이에요.")}
        <div class="rows says">${xs.map(s => `<div><span><b>${s.q}</b><small>${s.fact} ${s.so}</small></span><span>${mark(s.yes)}${T.ox[s.key] ? "" : `<small class="warn">속았어요</small>`}</span></div>`).join("")}</div>${onward(`<button type="button" data-redo>다시 풀기</button>`)}`);
      el.onclick = e => { if (e.target.closest("[data-redo]")) { T.ox = {}; keepStudy(); ask(); } };
    };
    ask();
  }

  // ── 차트 연습: 이름과 날짜를 가린 진짜 차트를 보고 살지 말지 정하면, 가렸던 석 달이 나온다 ──
  let game = null, waiting = null;   // 지금 판 { t: 종목, i: 고른 날, r: 결과, me: 내 선택(아직이면 "") }, 미리 받아 두는 다음 판
  async function dealOne() {
    const pool = DATA.search.filter(s => s.type === "stock");
    for (let k = 0; k < 6 && pool.length; k++) {   // 상장한 지 얼마 안 된 종목이 걸리면 다시 고른다
      const { ticker, name, type } = pool[Math.floor(Math.random() * pool.length)], t = DATA.map.get(ticker) || await read({ ticker, name, type }, DATA.market), i = t.b ? L.deal(t.b) : -1, r = i < 0 ? null : L.play(t.b, i);
      if (r) return { t, i, r, me: "" };
    }
    return null;
  }
  async function practice() {
    openSheet("차트 연습", `<div id="game"><p class="sub">차트를 고르는 중…</p></div>`);
    // 보고 닫은 차트는 그대로 다시 나온다. 마음에 드는 차트가 나올 때까지 넘기면 연습이 안 된다. 받는 동안 닫았다 다시 열어도 같은 판을 기다린다
    if (!game || game.me) { const next = await (waiting ??= dealOne().catch(() => null)); waiting = null; game = next; }
    const el = $("#game");
    if (!el) return;
    if (!game) { el.innerHTML = `<p>시세를 받지 못했어요. 인터넷 연결을 확인하고 다시 눌러주세요.</p>`; return; }
    el.onclick = e => {
      const b = e.target.closest("[data-me],[data-next],[data-forget]"), d = b && b.dataset;
      if (!b) return;
      if ("next" in d) return practice();
      if ("forget" in d) { if (!d.forget) { d.forget = 1; b.textContent = "한 번 더 누르면 지워져요"; return; } T.plays = []; keepStudy(); return practice(); }
      if (game.me) return;
      const { t, i, r } = game;
      game.me = d.me;
      T.plays = [...T.plays, { t: t.ticker, d: t.b.d[i], me: d.me, once: +r.once.ret.toFixed(7), split: +r.split.ret.toFixed(7) }].slice(-L.KEEP);
      keepStudy(); drawGame(el); sheet.scrollTop = 0;
      const said = el.querySelector(".hook"); said.tabIndex = -1; said.focus({ preventScroll: true });   // 화면을 읽어 주는 기능이 결과부터 읽게
    };
    drawGame(el);
    waiting ??= dealOne().catch(() => null);
  }
  const PICKS = { once: "한 번에 산다", split: "나눠 산다", skip: "안 산다" };
  function drawGame(el) {
    const { t, i, r, me } = game, b = t.b, s = L.tally(T.plays), h = L.habit(T.plays), count = DATA.search.filter(x => x.type === "stock").length;
    const row = (key, name, v) => `<div${key === me ? ' class="me"' : ""}><span>${name}${key === me ? ` <span class="badge b-hold">내 선택</span>` : ""}</span><span><b class="${tone(v)}">${v ? pct(v) : "0%"}</b></span></div>`;
    const habits = { once: h && `산 ${h.n}판 중 ${h.k}판을 한 번에 샀어요. 나눠 사면 이익으로 끝난 비율이 ${whole(E.WAYS.once)}%에서 ${whole(E.WAYS.split)}%로 올랐어요. <button type="button" class="link inline" data-lesson="split">1강 보기</button>`,
      shy: h && `${h.n}판 중 ${h.k}판을 안 샀어요. 안 사면 안 잃지만 벌 수도 없어요. 무서우면 적게 사 보세요. <button type="button" class="link inline" data-lesson="size">4강 보기</button>`, good: "나눠 사는 습관이 잡혔어요. 그대로 하면 돼요." };
    el.innerHTML = glue(`<div data-chart></div><p class="legend"><span><i class="ln k-price"></i>주가</span><span><i class="ln k-ma"></i>50일 평균</span><span><i class="ln k-mute"></i>200일 평균</span></p>` + (!me
      ? `${chartGood({ b: L.upTo(b, i) }) || `<p class="sub">차트에서 좋은 점이 하나도 없는 날이에요.</p>`}
        <p class="hook">여기서 어떻게 할까요?</p><div class="acts grow">${Object.entries(PICKS).map(([k, name]) => `<button type="button" data-me="${k}">${name}</button>`).join("")}</div>
        <p class="sub">미국 주식 ${count}개의 최근 10년 중 아무 날이에요. 이 날 가격을 100으로 바꿨어요. 산 다음 파는 건 앱 규칙대로 해요.</p>`
      : `<div class="late"><p class="hook">${esc(t.name)}, ${+b.d[i].slice(0, 4)}년 ${+b.d[i].slice(5, 7)}월 ${+b.d[i].slice(8)}일이었어요</p><p>${L.say(me, r)}</p>
        <div class="rows">${row("once", "한 번에 샀다면", r.once.ret)}${row("split", "나눠 샀다면", r.split.ret)}${row("skip", "안 샀다면", 0)}${row("", "안 팔고 석 달 들고 있었다면", r.hold)}</div>
        <div class="acts"><button type="button" class="primary" data-next>다음 차트</button></div>
        <div class="box score"><p class="sub">내 성적, ${s.n}판</p>${trio([[s.bought ? `${s.win}/${s.bought}` : "-", "산 판 중 이김"], [`<span class="${tone(s.me)}">${pct(s.me)}</span>`, "내 평균"], [`<span class="${tone(s.always)}">${pct(s.always)}</span>`, "매번 나눠 샀다면"]])}
        <p>${h ? habits[h.key] : `${L.PRACTICE.enough}판을 하면 내 습관을 알려드려요.`}</p><p class="sub">${s.n < 20 ? "20판은 넘어야 실력인지 운인지 보여요. " : ""}<button type="button" class="link inline" data-forget>성적 지우기</button></p></div>
        <p class="sub">준비한 돈 전체에 견준 수익이에요. 지금까지 살아남은 회사들이라 실제보다 조금 좋게 나와요.</p></div>`));
    practiceChart(el.querySelector("[data-chart]"), game);
  }
  function practiceChart(el, { t, i, r, me }) {
    const b = t.b, P = L.PRACTICE, a = i - P.past + 1, n = P.past + (me ? P.next : 0), k = 100 / b.c[i], cut = (xs, m) => xs.slice(a, a + m).map(x => x == null ? null : x * k);
    const closes = cut(b.c, n), mas = [[cut(b.maEntry, P.past), "l-ma"], [cut(b.maTrend, P.past), "l-mute"]], now = P.past - 1, my = me && me !== "skip" ? r[me] : null;
    chart(el, {   // 가격 범위는 보이는 값으로만 정한다. 아직 안 골랐으면 앞날이 눈금으로도 새지 않게
      n, slots: P.past + P.next, height: 250, gutter: 1, ...range([...closes, ...mas.flatMap(m => m[0])], 0.08), labels: [],
      aria: me ? `${t.name} 주가. 고른 날부터 석 달 뒤까지 ${pct(closes[n - 1] / 100 - 1)}` : `이름을 가린 주가. 여섯 달 동안 ${pct(100 / closes[0] - 1)} 움직였고, 앞으로 석 달은 가려져 있어요`,
      ticks: [{ i: 0, text: me ? month(b.d[a]) : "여섯 달 전" }, { i: now, text: me ? day(b.d[i]) : "오늘", keep: true }, { i: P.past + P.next - 1, text: me ? month(b.d[a + n - 1]) : "석 달 뒤" }],
      marks: (x, y, R) => (me ? `<line class="ref" x1="${x(now)}" x2="${x(now)}" y1="8" y2="226"/>` : `<rect class="veil" x="${x(now)}" y="8" width="${R - x(now)}" height="218" rx="16"/><text class="q" x="${(x(now) + R) / 2}" y="134" text-anchor="middle">?</text>`)
        + mas.map(([xs, cls]) => `<path class="${cls}" d="${line(xs.map((v, j) => [j, v]).filter(p => p[1] != null), x, y)}"/>`).join("")
        + `<path class="l-price" d="${line(closes.slice(0, P.past).map((v, j) => [j, v]), x, y)}"/>` + (me ? `<path class="l-price future" pathLength="1" d="${line(closes.slice(now).map((v, j) => [now + j, v]), x, y)}"/>` : "")
        + `<circle class="f-price" cx="${x(now)}" cy="${y(100)}" r="5"/>` + (my ? my.buys.map(z => `<circle class="f-safe late" cx="${x(z.i - a)}" cy="${y(z.px * k)}" r="6"/>`).join("") + (my.end ? `<circle class="f-risk late" cx="${x(my.end - a)}" cy="${y(b.o[my.end] * k)}" r="6"/>` : "") : ""),
      dots: j => [{ v: closes[j], cls: "f-price" }],
      tip: j => me ? `<b>${b.d[a + j].replaceAll("-", ".")}</b><br>마감 ${usd(b.c[a + j])}` : `<b>${j === now ? "오늘" : `장 열린 날로 ${now - j}일 전`}</b><br>${closes[j].toFixed(1)}`,
    });
    if (my) el.nextElementSibling.insertAdjacentHTML("afterbegin", `<span><i class="b-new"></i>산 날</span><span>${my.end ? `<i class="b-bad"></i>${my.left < 1e-9 ? "다 판 날" : "판 날"}` : "석 달 뒤에도 갖고 있어요"}</span>`);
  }

  function calc(t, p) {
    const b = t.b, i = b.n - 1, { mine, c, account, ...z } = plan(t, p);
    if (!account) return `<p class="sub">환율을 받지 못해 계산할 수 없어요. 계좌 설정에서 단위를 달러로 바꿔주세요.</p>`;
    if (!(p > 0)) return `<p class="sub">살 가격을 넣어주세요.</p>`;
    const base = `<p class="sub">${mine ? "내 계좌" : "예시 계좌"} ${accountName(c)}, 한 번에 ${riskText(c.risk)}까지 잃는 설정 기준. <button type="button" class="link inline" data-open="settings">${mine ? "바꾸기" : "내 금액 넣기"}</button></p>`;
    const [one, ...rest] = z.steps, add = `<div class="acts"><button type="button" class="primary" data-add="${esc(t.ticker)}" data-price="${p}" data-qty="${one ? one.qty : ""}" data-rest="${+sum(rest, x => x.qty).toFixed(2)}">${rest.length ? "1차 샀으면" : "샀으면"} 내 주식에 추가</button></div>`;
    // 이미 가진 주식까지 합쳐 한도를 넘는지
    const heat = risk => {
      const after = ((mine && !demo ? sum(views, v => v.risk || 0) : 0) + risk) / account, limit = mine && !demo ? riskNow().limit : c.risk * E.RULES.indexRiskMultiple;
      return after > limit ? `<p class="warn">이만큼 사면 계좌 전체 위험이 ${share(after)}로 한도 ${share(limit, 0)}를 넘어요. 수량을 줄이거나 다음 기회를 기다리세요.</p>` : "";
    };
    const r = (a, z, s = "") => `<div><span>${a}</span><span>${z}${s ? ` <small>${s}</small>` : ""}</span></div>`;
    const turns = f => rest.length ? z.steps.map(x => r(`${x.k}차 <small>${x.k > 1 ? f(x) : "지금"}</small>`, `<b>${shares(x.qty)}</b>`)).join("") : "";
    if (t.type === "index") {
      const s = z.s, q = z.qty;
      return `<div class="box"><p class="big">${shares(q)}까지 <small>${money(q * p)}, 계좌의 ${share(q * p / account, 0)}</small></p>
        <div class="rows">${turns(x => day(x.on) + "쯤")}${r("이 수량은", s.full ? "평소 수량" : "이미 절반으로 줄인 수량", s.decidedOn ? `${day(s.decidedOn)} 기준` : "")}${r("다음 점검", day(s.nextCheck) + " 마감 뒤")}${t.b.profile.fear ? r("공포지수", commas(b.vix[i] || 0, 1), `${t.b.profile.fear} 넘으면 전부 들고 가요`) : ""}${r("하락장(−30%)이 오면", money(-q * p * E.RULES.indexStress), `계좌의 ${share(q * p * E.RULES.indexStress / account)}`)}</div>
        ${heat(z.danger)}${add}</div>${rest.length ? `<p class="sub">한 달에 한 번씩, 세 번에 나눠 사요. 확률은 한 번에 사도 같아요. 하필 제일 비싼 날 다 사는 일만 피해요.</p>` : ""}${base}`;
    }
    const { e, pos } = z;
    if (!(z.qty > 0)) return `<p class="sub">이 가격으로는 계산할 수 없어요.</p>`;
    const why = e.quiet ? `${day(b.earnings || b.d[i])} 실적 발표가 코앞이라 지금은 <b>기다릴 때</b>예요. 발표를 보고 나서 사세요.` : !e.ok ? `지금은 <b>기다릴 때</b>예요. ${e.ma ? `50일 평균(${usd(e.ma)})보다 높게 마감한 다음 사세요.` : "상장한 지 얼마 안 돼 흐름을 볼 수 없어요."}`
      : e.short ? `상장한 지 얼마 안 돼 가격 기록이 ${b.n}일치뿐이에요. 더 쌓일 때까지 <b>평소의 절반</b>만 사요.`
      : e.below ? `가격이 200일 평균(${usd(e.trend)})보다 낮아서 <b>평소의 절반</b>만 사요.`
      : e.market ? "이 종목은 흐름이 좋지만, 나스닥100이 200일 평균보다 낮아서 <b>평소의 절반</b>만 사요." : "가격이 50일 평균과 200일 평균보다 높아서 <b>평소 수량</b>대로 살 수 있어요.";
    return `<p>${why}</p><div class="box"><p class="big">${shares(z.qty)}까지${e.ok ? "" : " <small>(살 수 있을 때 기준)</small>"} <small>${money(z.cost)}, 계좌의 ${share(z.weight)}</small></p>
      <div class="rows">${turns(x => usd(x.price) + " 아래로 끝나면")}${r("전부 팔기 <small>이 아래로 끝나면</small>", usd(pos.stop), pct(pos.stop / p - 1))}${r("비상 주문 <small>여기까지 빠지면</small>", usd(E.emergencyOf(pos)), pct(E.emergencyOf(pos) / p - 1))}${r("첫 목표", usd(pos.target), pct(pos.target / p - 1))}${r("이익으로 끝날 확률", share(E.freshOdds(z.split), 0), "규칙대로 팔 때")}${r("틀렸을 때 손실", money(-z.loss), `계좌의 ${share(z.lossPct)}`)}${e.size < 1 ? r("이 수량은", "이미 절반으로 줄인 수량") : ""}</div>
      ${heat(z.danger)}${add}</div>
      <p class="sub">${rest.length ? `한 달 안에 안 내려오면 1차만 들고 가면 돼요. ${whyWays} ` : ""}하루 평균 ${share(e.atrPct)}씩 움직이는 종목이라, 파는 가격을 하루 움직임의 ${z.split ? E.SPLIT_STOP : E.RULES.stopATR}배 아래에 둬요.</p>${base}`;
  }

  function proof(t, years) {
    const b = t.b, box = $("#proof"), risk = cfg().risk;
    if (b.n < 300) {
      box.innerHTML = glue(`<p>상장한 지 얼마 안 돼(${b.n}일치) 이 종목 기록만으로는 확인할 수 없어요. 대신 신규 상장주 26개의 첫 2년에 같은 규칙을 넣어봤어요.</p>
        <p class="line">예전 규칙(8% 빠지면 팔기)보다 이익으로 끝난 비율은 <b>45%에서 60%</b>로 올랐고, 손해 보고 판 뒤 한 달 안에 산 가격으로 돌아온 비율은 46%에서 ${share(E.FRESH_BACK_SPLIT, 0)}로 줄었어요. 평균 수익은 +3.0%와 +3.2%로 비슷했고, 종목별로는 −11%에서 +24%까지 갈려서 이 평균을 기대하면 안 돼요.</p>`);
      return;
    }
    const tabs = `<fieldset class="choice years"><legend class="sr">기간</legend>${[1, 3, 5].map(y => `<label><input type="radio" name="years" value="${y}"${y === years ? " checked" : ""}>${y}년</label>`).join("")}</fieldset>`;
    const isIndex = t.type === "index", a = isIndex ? E.indexAccount(b, years) : E.account(b, years, risk), hold = E.hold(b, years, a.d[0]);
    const table = `<div class="legend"><span><i class="ln b-new"></i>규칙대로${isIndex ? "" : ` (한 번에 ${riskText(risk)} 위험)`}</span><span><i class="ln b-old"></i>그냥 보유</span></div><div data-chart></div>
      <div class="rows"><div><span>수익 <small>배당 제외</small></span><span>규칙 ${pct(a.total)} · 보유 ${pct(hold.total)}</span></div><div><span>가장 크게 빠졌을 때</span><span>규칙 ${pct(a.mdd)} · 보유 ${pct(hold.mdd)}</span></div></div>`;
    if (isIndex) {
      box.innerHTML = `${tabs}${table}<p class="line">${years}년 동안 ${a.switches}번 줄이거나 다시 늘렸어요. 기대할 건 수익이 아니라 <b>덜 빠지는 것</b>이에요. QQQ를 2010년부터 통째로 보면 그냥 들고 있는 쪽이 조금 더 벌었어요.</p>`;
    } else {
      const now = E.replay(b, years), was = E.replay(b, years, E.legacyTradeFrom);
      const pair = (label, k) => `<div class="pair"><p>${label}</p>${[["b-old", was[k]], ["b-new", now[k]]].map(([c, v]) => `<div><i class="${c}" style="width:${(v || 0) * 80}%"></i>${v == null ? "없음" : share(v, 0)}</div>`).join("")}</div>`;
      box.innerHTML = `${tabs}<p class="line">최근 ${years}년, 매일 샀다고 치고(${commas(now.n, 0)}번) 규칙만 바꿔 비교했어요.</p>
        <div class="legend"><span><i class="b-old"></i>예전 규칙 (8% 빠지면 팔기)</span><span><i class="b-new"></i>지금 규칙 (나눠 사기)</span></div>
        ${pair("손해 보고 팔았는데 한 달 안에 산 가격으로 되돌아온 비율", "regret")}${pair("한때 +5% 넘게 벌다가 손실로 끝난 비율", "flip")}${pair("이익으로 끝난 비율", "win")}
        <p class="sub">새로 살 때 보여주는 '이익으로 끝날 확률 ${freshWin()}'는 미국 주식 528개의 지난 기록으로 낸 값이에요. 이 종목의 최근 ${years}년은 ${share(now.win, 0)}였어요.</p>
        <div class="rows"><div><span>평균 수익</span><span>예전 ${pct(was.avg)} · 지금 규칙 ${pct(now.avg)}</span></div><div><span>가장 나빴던 거래</span><span>예전 ${pct(was.worst, 0)} · 지금 규칙 ${pct(now.worst, 0)}</span></div></div>
        <p class="line">${now.worst < was.worst ? "파는 가격이 먼 만큼 한 번에 더 크게 빠질 수 있어요. 그래서 <b>수량을 줄여서</b> 잃는 돈을 맞춰요. " : ""}실제 계좌로 굴리면 이렇게 돼요.</p>
        ${table}<p class="line">${years}년 동안 ${a.trades.length}번 거래했어요. ${a.total < hold.total ? `이 규칙이 돈을 더 벌어주진 않았어요. 대신 가장 크게 빠진 폭이 ${pct(hold.mdd, 0)}에서 ${pct(a.mdd, 0)}로 줄었고, 대부분은 적게 산 덕분이에요.` : `수익도 지키고 빠진 폭도 ${pct(hold.mdd, 0)}에서 ${pct(a.mdd, 0)}로 줄었어요.`}</p>`;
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
  async function copy(s, box) {
    try { await navigator.clipboard.writeText(s); toast("복사했어요"); return true; }
    catch { box.hidden = false; box.value = s; box.select(); toast("아래 칸의 내용을 길게 눌러 복사하세요"); }   // 클립보드가 막힌 브라우저
  }
  function moveSheet() {
    const canLink = /github\.io$|^localhost$|^127\./.test(location.hostname), text = JSON.stringify(S);
    openSheet("다른 기기로 옮기기", `<p>보유 내역은 이 기기에만 있어요. 복사해서 카카오톡 '나와의 채팅'으로 보낸 다음, 받는 기기에서 이 화면을 열어 아래 '가져오기' 칸에 붙여넣으세요.</p>
      <p class="sub">${canLink ? "PC에서는 링크를 바로 눌러도 돼요. " : ""}보유 내역이 그대로 들어 있으니 남에게는 보내지 마세요.</p>
      <div class="acts">${canLink ? `<button type="button" class="primary" id="copyLink">링크 복사</button>` : ""}<button type="button" id="copyText">내용 복사</button></div>
      <h3>가져오기</h3><form><label class="full" for="f-paste">복사한 내용 붙여넣기<textarea id="f-paste" rows="4"></textarea></label><p class="warn" role="alert" hidden>내용을 읽지 못했어요. 처음부터 끝까지 복사했는지 확인해 주세요.</p><button class="full">가져오기</button></form>`);
    const box = $("#f-paste");
    if (canLink) $("#copyLink").onclick = () => copy(`${location.origin}${location.pathname}#p=${pack(S)}`, box);
    $("#copyText").onclick = () => copy(text, box);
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
  // ── 실전 계획 ─────────────────────────────────────────
  // 갖고 있는 주식마다 '이럴 땐 이렇게'를 미리 정한다. 질문에 답하면 이유와 지난 기록이 나오고, 계획표가 한 줄씩 채워진다.
  // 표의 가격과 날짜는 저장하지 않고 늘 지금 상태로 계산한다. 저장하는 건 정한 날(planned)과 가장 많이 가질 수량(keep)뿐이다
  const PART = { size: "얼마나", rise: "오르면", add: "더 살 때", fall: "떨어지면", report: "실적 날", check: "월말에" };
  const rootOf = v => v.u || DATA.map.get(v.t.of) || v.t;   // 3배 상품이면 원래 주식
  const nextReport = ({ b, events }) => b.earnings > b.d[b.n - 1] ? { d: b.earnings, guess: !!(events && events.guess) } : null;
  const dated = (d, guess) => day(d) + (guess ? "쯤" : "");   // 발표일이 아직 예상이면 '쯤'
  const SELL_ALL = "<b>전부&nbsp;팔기</b>", SELL_HALF = "<b>절반&nbsp;팔기</b>", LEAVE = "<b>그대로&nbsp;두기</b>";
  const halfText = v => `<b>절반\u2060(${shares(halfNow(v))})&nbsp;팔기</b>`;   // \u2060 = 여기서 줄을 바꾸지 않는다
  // 계획표 한 줄: [무엇을, 덧붙이는 말]. 할 말이 없으면 null
  const PLAN = {
    size(v, keep = v.h.keep) {
      const over = keep ? +(v.left - keep).toFixed(4) : 0;
      return v.s ? null : over > 0.005 ? [`<b>${shares(keep)}만</b> 갖기`, `지금 ${shares(v.left)}예요. ${shares(over)}를 파세요`]
        : [`지금 <b>${shares(v.left)}</b> 그대로`, v.x ? `3배 상품은 계좌의 ${share(E.X3.cap, 0)}까지가 알맞아요` : "더 사면 한 번 틀렸을 때 잃는 돈도 커져요"];
    },
    add(v) {
      const n = !v.paused && (v.adds || []).find(x => !x.rest);
      return !n ? null : v.s ? [`<b>${day(n.on)}</b>에 <b>${shares(n.qty)}</b> 더 사기`, "한 달에 한 번씩, 세 번에 나눠 사요"] : [`<b>${usd(n.line)}</b> 아래로 끝나면 <b>${shares(n.qty)}</b> 더 사기`, `${n.k}차예요. ${day(n.until)}까지만 봐요`];
    },
    fall(v) {
      const z = v.x || v.m;
      return v.s ? [`떨어져도 ${LEAVE}`, "지수는 월말에 한 번만 보면 돼요"] : z.signal ? ["<b>지금이에요. 전부 팔기</b>", "'오늘' 탭의 안내를 보세요"]
        : [`${v.x ? esc(v.u.name) + " " : ""}<b>${usd(z.stop)}</b> 아래로 끝나면 ${SELL_ALL}`, v.x ? `다음 ${place(v.t)}에서 팔아요. 그때 ${esc(v.h.ticker)} 가격은 약 ${usd(v.at(z.stop))}. ${josa(esc(v.u.name), "이가")} 더 오르면 파는 가격도 올라가요`
          : `다음에 장이 열리면 팔아요. ${z.stage > 1 ? "주가가 더 오르면 파는 가격도 올라가요" : "밤에 잠깐 내려간 건 넘겨요"}`];
    },
    rise(v) {
      if (v.s) return null;
      if (v.m) return v.m.targetHit ? ["첫 목표를 <b>넘겼어요</b>", `파는 가격이 ${usd(v.m.stop)}까지 따라 올라왔어요`] : [`<b>${usd(v.m.target)}</b>까지 오르면 <b>${thirdNow(v) ? `1/3\u2060(${shares(thirdNow(v))})&nbsp;팔기` : "파는 가격 올리기"}</b>`, `${thirdNow(v) ? "미리 주문(지정가)을 걸어두세요. " : ""}그다음부터 파는 가격은 ${usd(v.m.entry)}까지 올라가요`];
      return v.took ? ["절반은 <b>이미 챙겼어요</b>", "나머지는 떨어질 때까지 그대로 두세요"] : !halfNow(v) ? [LEAVE, "1주라서 나눠 팔 수 없어요"]
        : [`${esc(v.h.ticker)} <b>${usd(v.goal)}</b>까지 오르면 ${halfText(v)}`, v.px >= v.goal ? "이미 올라왔어요" : `지금 ${usd(v.px)}. ${share(v.goal / v.px - 1, 0)} 더 오르면 돼요. 미리 주문(지정가)을 걸어둬도 좋아요`];
    },
    report(v) {
      const u = rootOf(v), x = nextReport(u), c = u.b.profile.cushion, on = x ? `<b>${dated(x.d, x.guess)}</b> ` : "";
      if (v.s || !x && !c) return null;
      if (!c) return [on + LEAVE, "실적이 나오면 크게 튈 수 있어요. 파는 가격만 지키면 돼요"];
      if (!halfNow(v)) return [on + LEAVE, "1주라서 나눠 팔 수 없어요"];
      if (v.m) return [`${on}수익이 ${share(c, 0)} 안 되면 ${SELL_HALF}`, "그날 장이 끝난 뒤 실적이 나와요. 끝나기 전에 파세요"];
      return [`${x ? `<b>${dated(E.lastChance(x.d, v.t.us).day, x.guess)}</b>` : "발표 직전"} ${place(v.t)}에서 ${halfText(v)}`, `그날 미국장이 끝나면 ${esc(u.name)} 실적이 나와요. ${v.took ? "이미 절반을 챙겼으면" : "그 전에 올라서 절반을 팔았으면"} 그대로 두세요`];
    },
    check(v) {
      if (!v.s) return null;
      const { full, line, nextCheck } = v.s, on = `<b>${day(nextCheck)}</b> 200일 평균보다 `, now = `지금 평균은 ${usd(line)}예요`;
      if (v.todo && v.todo.kind === "half") return ["<b>지금이에요. 절반 팔기</b>", "'오늘' 탭의 안내를 보세요"];
      if (full) return halfOf(v.left) ? [`${on}낮게 끝나면 ${SELL_HALF}`, `${now}. 매달 마지막 날 한 번만 봐요`] : [LEAVE, "1주라서 나눠 팔 수 없어요"];
      return v.h.sold.length ? [`${on}높게 끝나면 <b>줄인 만큼 다시 사기</b>`, `${now}. 낮게 끝나면 그대로 두세요`] : [LEAVE, `${now}. 지금은 그보다 낮지만, 줄이지 않기로 했어요`];
    },
  };
  const planRows = (v, keys = Object.keys(PART)) => keys.map(k => [PART[k], PLAN[k](v)]).filter(r => r[1]).map(([k, [a, b]]) => row(k, a, b)).join("");

  const percent = p => whole(p) + "%", pct0 = v => pct(v, 0);
  // 선택마다의 지난 기록을 나란히. on = 앱이 하는 쪽
  const versus = (names, on, rows) => `<div class="rows versus" style="--k:${names.length}">${[["", names], ...rows].map(([label, xs]) => `<div><span>${label}</span>${xs.map((x, k) => `<span${k === on ? ' class="on"' : ""}>${x}</span>`).join("")}</div>`).join("")}</div>`;
  const howX3 = (u, all) => more("howx3", "어떻게 쟀어요?", `<p class="sub">${{ own: "테슬라의 2010~2026년 시세로 3배 상품을 만들었어요.", chip: "반도체 ETF의 2001~2026년 시세로 3배 상품을 만들었어요.", fresh: `${josa(esc(u.name), "은는")} 상장한 지 얼마 안 돼서, 신규 상장주 20개의 첫 2년 시세로 3배 상품을 만들었어요.` }[L.kind3(u.b)]}
    ${all ? "계좌에서 그만큼만 넣고 나머지는 현금으로 뒀어요. 이 앱의 규칙대로 팔고, 흐름이 좋아지면 다시 샀어요." : "아무 날에나 사서 1년까지 들고 간 결과예요."} 1년에 12%씩 드는 비용과 수수료를 뺐어요. 실제 상품과는 조금 다르고, 앞으로도 똑같다는 보장은 없어요.</p>`);

  // 질문 하나 = { head 상황, text 묻는 말, xs 보기(덜 파는 것부터), ok 앱이 하는 답, why 이유, pick 수량 고르기 }
  const DRILL = {
    size(v) {
      const { c, account } = riskNow(), z = L.sizing(v, account, c.risk), now = v.left * v.px, sell = q => shares(+(v.left - q).toFixed(4)), fine = text => z.fit ? "" : `<p class="hook">지금 수량은 괜찮아요</p><p>${text}</p>`;
      if (v.x) {
        const b = v.u.b, un = esc(v.u.name), kind = L.kind3(b), r = kind === "chip" ? 0.05 : 0.1, { times, cap } = E.X3, move = money(now * r * times), [up, down] = L.bigDays(b, r), rows = L.TRIPLE[kind].size;
        const ws = [...rows.map(x => x[0]).filter(w => w < z.w * 0.9 && w < 1), 1], qty = w => w === cap ? z.fit : w < 1 ? Math.floor(account * w / v.px) : v.left;
        return {
          head: `${josa(un, "이가")} 하루에 ${share(r, 0)} 움직이면?`, text: `${esc(v.name)}가 지금 ${money(now)}어치예요. 이 돈은 얼마나 움직일까요?`, xs: [1, times, 2 * times].map(k => money(now * r * k)), ok: 1,
          why: `<p><b>3배 상품이라 ${share(r * times, 0)} 움직여요.</b> 오를 때도, 내릴 때도요.</p><div class="rows">${rowOf(`${un} ${pct0(r)}`, `<b class="up">+${move}</b>`)}${rowOf(`${un} ${pct0(-r)}`, `<b class="down">−${move}</b>`)}</div>
            <p class="sub">${b.n < 500 ? `상장한 뒤 ${b.n}일 동안` : `최근 ${Math.round(b.n / 252)}년 동안`} 이렇게 오른 날이 ${up}번, 내린 날이 ${down}번 있었어요.</p>${fine(`계좌의 ${share(z.w, 0)}예요. 3배 상품은 하나에 ${share(cap, 0)}${z.w > cap ? " 안팎이면" : "까지가"} 알맞아요.`)}`,
          pick: z.fit ? {
            title: "그럼 얼마나 가질까요?", xs: ws.map(w => [w, w < 1 ? percent(w) : `지금 ${share(z.w, 0)}`]), on: cap, qty,
            html: w => { const [, year, deep, half] = L.sizeAt(rows, w < 1 ? w : Math.min(1, z.w)), q = qty(w);
              return `${trio([[`<span class="${tone(year)}">${pct0(year)}</span>`, "보통 1년 뒤"], [`<span class="down">${pct0(deep)}</span>`, "가장 빠졌을 때"], [percent(half), "반토막 날 확률"]])}<p class="sub">규칙대로 팔고 다시 사기를 1년 했을 때, 계좌 전체 이야기예요.</p><p>${w === cap ? "<b>앱이 권하는 만큼이에요.</b> " : ""}${q < v.left ? `${sell(q)}를 팔고 ${shares(q)}만 남겨요. 판 돈(약 ${money((v.left - q) * v.px)})은 현금으로 두세요.` : "그대로 두면 이만큼 흔들려요."}</p>`; },
            more: more("x3more", "많이 넣으면 더 벌지 않아요?", kind === "chip" ? `<p>반도체는 많이 넣을수록 보통은 더 벌었어요. 대신 반토막 난 계좌도 ${percent(rows[2][3])}에서 ${percent(rows[4][3])}까지 늘었어요.</p>` : `<p>크게 오른 몇 번 덕에 평균은 많이 넣은 쪽이 높아요. 그런데 <b>계좌의 절반을 넣으면 1년 뒤 손해인 계좌가 더 많았어요.</b></p>`) + howX3(v.u, true),
          } : null,
        };
      }
      const lose = E.stakeOf(v, z.adds), all = v.size + sum(z.adds, x => x.qty);
      return {
        head: `${usd(v.m.stop)} 아래로 끝나서 다 팔면?`, text: `${esc(v.name)} ${shares(v.left)}, 지금 ${money(now)}어치예요. ${z.adds.length ? "앞으로 더 살 몫까지 다 샀다면 " : v.base === v.h ? "" : "지금부터 "}얼마나 잃을까요?`, xs: [0.5, 1, 2].map(k => money(lose * k)), ok: 1,
        why: `<p><b>계좌의 ${share(z.lose)}예요.</b> 한 번 틀릴 때 ${riskText(c.risk)}쯤만 잃게 사면, 연달아 틀려도 버틸 수 있어요.</p><p class="sub">이길 확률이 ${percent(E.WAYS.split)}여도, 20번 사고팔다 보면 세 번 연달아 질 확률이 ${percent(L.ROW3)}예요.</p>${fine("이만큼 잃어도 계좌가 버틸 수 있어요.")}`,
        pick: z.fit ? {
          title: "그럼 몇 주를 가질까요?", xs: [[z.fit, shares(z.fit)], [v.left, `지금 ${shares(v.left)}`]], on: z.fit, qty: q => q,
          html: q => `<div class="rows">${rowOf("한 번 틀리면", `<b class="down">${money(-lose * q / all)}</b>`)}${rowOf("계좌에서", `<b>${share(z.lose * q / all)}</b>`)}</div><p>${q < v.left ? `<b>앱이 권하는 만큼이에요.</b> ${sell(q)}를 팔아요.` : `정해둔 ${riskText(c.risk)}보다 많이 잃어요. 그래도 괜찮을 때만 그대로 두세요.`}</p>`, more: "",
        } : null,
      };
    },
    fall(v) {
      if (v.s) { const M = E.MOOD; return {
        head: `${josa(esc(v.name), "이가")} 하루에 ${share(M.move, 0)} 넘게 빠졌어요.`, text: "뉴스마다 폭락이라고 해요. 어떻게 할까요?", xs: ["그대로 두기", "절반 팔기", "전부 팔기"], ok: 0,
        why: `<p><b>빠진 날 팔아서 좋을 게 없었어요.</b> 한 달 뒤 올라 있던 비율이에요.</p>${bars([["크게 빠진 날부터", M.fall.month, "b-new"], ["아무 날부터", M.any.month]])}<p class="sub">S&amp;P500의 1999년부터 기록이에요.</p>` }; }
      if (v.m) return {
        head: `${esc(v.name)}, ${usd(v.m.stop)} 아래로 끝났어요.`, text: `${v.base === v.h ? "산" : "새로 보기 시작한"} 가격보다 ${share(1 - v.m.stop / v.m.entry, 0)} 낮아요. 어떻게 할까요?`, xs: ["본전까지 버티기", "절반 팔기", "전부 팔기"], ok: 2,
        why: `<p><b>여기까지 빠지면 잘 안 돌아와요.</b> 팔고 나서 한 달 안에 산 가격으로 돌아온 비율이에요.</p>${bars([["3% 빠졌다고 팔았을 때", L.STOPS[0].back], ["앱이 정한 가격에서 팔았을 때", L.OURS.back, "b-new"]])}<p>그래서 파는 가격을 멀리 두고, 거기 닿으면 안 기다려요.</p>` };
      const { x, u, h } = v, un = esc(u.name), R = L.TRIPLE[L.kind3(u.b)], F = R.fall, ma = u.b.maEntry[u.b.n - 1];
      return {
        head: `${josa(un, "이가")} ${usd(x.stop)} 아래로 끝났어요.`, text: `${h.restart ? "새로 보기 시작한" : "산"} 뒤 가장 높았던 ${usd(x.top)}보다 ${share(x.drop, 0)} 내려온 거예요. ${josa(esc(v.name), "을를")} 어떻게 할까요?`, xs: ["버티기", "절반 팔기", "전부 팔기"], ok: 2,
        why: `<p><b>반토막 나는 걸 막으려고 다 팔아요.</b> 1년 안에 이렇게 끝났어요.</p>${versus(["버티기", "절반", "전부"], 2, [["반토막 넘게 잃음", F.half.map(percent)], ["이익으로 끝남", F.win.map(percent)], ["가장 잘된 20%는", F.best.map(pct0)]])}
          <p>${F.win[0] > F.win[2] + 0.1 ? `버틴 쪽이 더 자주 벌었어요. 그래도 반토막을 막으려고 팔아요. 30% 올랐을 때 절반을 파는 규칙까지 같이 쓰면 이익으로 끝난 비율이 ${percent(R.rise.win[1])}로 올라가요.` : "더 벌려고 파는 게 아니에요. 크게 오를 때 덜 버는 대신, 크게 잃지 않으려고 팔아요."}</p>
          ${more("after3", "팔고 나서 오르면요?", `<p>판 지 한 달 뒤, 더 내려가 있던 적이 ${percent(R.after)}, 올라 있던 적이 ${100 - whole(R.after)}%였어요. ${R.after < 0.55 ? "거의 반반이라, 팔고 나서 올라도 잘못 판 게 아니에요." : "더 내려간 적이 많았어요."}</p>${ma ? `<p>다시 사고 싶으면 ${josa(un, "이가")} 50일 평균(지금 ${usd(ma)})보다 높게 끝난 다음에 사세요.</p>` : ""}`)}${howX3(u)}` };
    },
    rise(v) {
      if (v.m) { const t = [...L.TAKES].reverse(); return {
        head: `${esc(v.name)}, ${usd(v.m.target)}까지 올랐어요.`, text: `첫 목표예요. ${share(v.m.target / v.m.entry - 1, 0)} 벌었어요. 어떻게 할까요?`, xs: ["그냥 두기", "1/3만 팔기", "전부 팔기"], ok: 1,
        why: `<p><b>조금 챙기고, 나머지는 따라가요.</b></p>${versus(["그냥", "1/3", "전부"], 1, [["이익으로 끝남", t.map(x => percent(x.win))], ["평균", t.map(x => pct(x.mean))], ["크게 벌 때", t.map(x => pct0(x.best))]])}<p>다 팔면 크게 오를 때 못 벌고, 그냥 두면 벌었던 걸 도로 잃는 일이 늘어요.</p>` }; }
      const u = v.u, un = esc(u.name), R = L.TRIPLE[L.kind3(u.b)].rise, px = u.b.c[u.b.n - 1], need = v.goal > v.px ? E.x3Need(u.b, v.goal / v.px, MONTH) : 0;
      return {
        head: `${esc(v.name)}, ${usd(v.goal)}까지 올랐어요.`, text: `${v.h.restart ? "새로 보기 시작한" : "산"} 가격보다 ${share(E.X3.take, 0)} 올랐어요. 어떻게 할까요?`, xs: ["그냥 두기", "절반 팔기", "전부 팔기"], ok: 1,
        why: `<p><b>벌던 돈을 도로 잃는 일이 ${R.back[1] < R.back[0] * 0.4 ? "3분의 1로" : "절반으로"} 줄어요.</b></p>${versus(["그냥", "절반", "전부"], 1, [["벌다가 손해로 끝남", R.back.map(percent)], ["이익으로 끝남", R.win.map(percent)], ["평균", R.mean.map(pct0)]])}
          <p>대신 평균은 그냥 둘 때보다 낮아요. 아주 크게 오르는 몇 번을 절반만 누리거든요.</p>${need ? `<p class="sub">지금은 ${usd(v.px)}예요. ${josa(un, "이가")} 한 달 안에 약 ${usd(px * need)}(${pct0(need - 1)})\u2060까지 오르면 닿아요.</p>` : ""}${howX3(u)}` };
    },
    report(v) {
      const u = rootOf(v), b = u.b, x = nextReport(u), xs = L.reports(b), n = xs.length, up = xs.filter(r => r > 0).length, c = b.profile.cushion;
      const facts = [...(n < 8 ? [] : [["보통 움직인 폭", sum(xs, Math.abs) / n, r => share(r, 0)]]), ["가장 많이 오른 날", Math.max(...xs), r => `<b class="up">${pct0(r)}</b>`], ["가장 많이 내린 날", Math.min(...xs), r => `<b class="down">${pct0(r)}</b>`]];
      return {
        head: `${x ? `${dated(x.d, x.guess)} 미국장이 끝나면` : "곧"} ${esc(u.name)} 실적이 나와요.`, text: v.x ? "그 전에 어떻게 할까요?" : `그런데 수익이 아직 ${share(c, 0)}가 안 돼요. 어떻게 할까요?`, xs: ["다 들고 넘기기", "절반 팔기", "전부 팔기"], ok: 1,
        why: `<p><b>어느 쪽일지는 아무도 몰라요.</b>${n ? ` 지난 ${n}번 중 ${up}번 오르고 ${n - up}번 내렸어요.` : ""}</p>${!n ? "" : v.x ? versus(["주식", "3배면"], 1, facts.map(([name, r, f]) => [name, [f(r), f(Math.max(-1, r * E.X3.times))]])) : `<div class="rows">${facts.map(([name, r, f]) => rowOf(name, f(r))).join("")}</div>`}
          <p>${v.x ? "절반을 판다고 더 자주 이기지는 않았어요. 하룻밤에 잃을 수 있는 돈이 절반으로 줄어요." : `수익이 ${share(c, 0)}를 넘으면 웬만큼 빠져도 본전이라 다 들고 넘어가요.`}</p>` };
    },
    check(v) {
      const b = v.t.b, a = E.indexAccount(b, 5), fear = b.profile.fear;
      return {
        head: "월말 가격이 200일 평균보다 낮아요.", text: `${josa(esc(v.name), "을를")} 어떻게 할까요?`, xs: ["그대로 두기", "절반 팔기", "전부 팔기"], ok: 1,
        why: `<p><b>평균보다 낮을 때는 크게 빠지는 일이 잦아요.</b> 최근 5년, 가장 크게 빠졌을 때예요.</p><div class="rows">${rowOf("절반으로 줄이면", `<b>${pct0(a.mdd)}</b>`)}${rowOf("그대로 두면", `<b>${pct0(E.hold(b, 5, a.d[0]).mdd)}</b>`)}</div><p>더 버는 방법이 아니라 덜 빠지는 방법이에요.${fear ? ` 공포지수가 ${fear}을 넘으면 줄이지 않아요.` : ""}</p>` };
    },
  };

  // 산 날을 모르거나 파는 날이 이미 지난 주식은 어디서부터 볼지부터 정한다: 마지막 마감 가격에 산 셈 친다
  function startFresh(i) { const v = views[i], b = rootOf(v).b; S.holdings[i] = { ...v.h, restart: b.d[b.n - 1], stop: 0, target: 0, kept: false, first: 0, last: "", plan: [] }; }
  function drillStart(v) {
    const late = v.todo.kind === "late", blank = late ? [v] : views.filter(w => w.todo && w.todo.kind === "date");
    openSheet(`${v.name} 실전 계획`, glue(`<div id="ask"><p class="big">${late ? "파는 날이 이미 지났어요." : "산 날을 몰라도 돼요."}</p><p>${late ? esc(v.todo.why) : "지금 가격부터 새로 보면 돼요. 지금까지의 손익은 그대로 남아요."}</p>
      <div class="acts answers"><button type="button" class="primary" data-fresh>${blank.length > 1 ? `${blank.length}개 모두 오늘부터 보기` : "오늘부터 새로 보기"}</button><button type="button" data-know>${late ? "이미 팔았어요" : `산 날을 알아요 (${esc(v.h.ticker)})`}</button></div></div>`));
    $("#ask").onclick = e => {
      if (e.target.closest("[data-know]")) return late ? sellForm(v.i, v.todo) : editForm(v.i, {}, () => drill(v.i));
      if (!e.target.closest("[data-fresh]")) return;
      blank.forEach(w => startFresh(w.i)); save(); drill(v.i);
    };
  }
  // 몇 주가 알맞은지는 계좌 금액이 있어야 나온다. 현금까지 넣어야 주식을 팔아 현금이 돼도 몫이 그대로다
  const worth = () => sum(views, v => v.px ? v.left * v.px : 0);
  function drillAccount(i) {
    const won = cfg().currency === "KRW" && DATA.usdkrw > 0, own = Math.ceil(worth() * (won ? DATA.usdkrw / 1e4 : 1)), unit = won ? "만원" : "달러";
    openForm(`${views[i].name} 실전 계획`, `<div class="full" id="ask"><p class="big">계좌에 모두 얼마 있어요?</p><p>몇 주가 알맞은지 계산할 때 써요. 이 기기에만 저장돼요.</p></div>${field("account", `주식과 현금을 더한 금액 (${unit})`, commas(own, 0), `지금 가진 주식만 ${commas(own, 0)}${unit}이에요. 현금이 있으면 더해주세요`, "full")}`, "다음", v => {
      const account = num(v.account);
      if (!(account > 0)) return "계좌 금액을 숫자로 넣어주세요.";
      if (account < own * 0.95) return `가진 주식만 ${commas(own, 0)}${unit}이에요. 현금까지 더한 금액을 넣어주세요.`;
      S.settings = { account, currency: won ? "KRW" : "USD", risk: cfg().risk };
      save(); drill(i);
    });
  }
  function drill(i, k = 0) {
    const v = views[i];
    if (L.stuck(v)) return drillStart(v);
    const keys = L.asks(v), key = keys[k], n = keys.length;
    if (key === "size" && !demo && worth() > riskNow().account * 1.1) return drillAccount(i);   // 금액이 없거나, 가진 주식보다도 적게 적혀 있다
    if (!key) return planSheet(i, true);
    const q = DRILL[key](v), p = q.pick, top = on => `<div class="prog" role="img" aria-label="질문 ${n}개 중 ${on}개를 풀었어요">${keys.map((_, j) => `<i${j < on ? ' class="on"' : ""}></i>`).join("")}</div><p class="sub">질문 ${k + 1}/${n} · ${PART[key]}</p>`;
    openSheet(`${v.name} 실전 계획`, `<div id="ask">${glue(`${top(k)}<p class="big">${q.head}</p><p>${q.text}</p><div class="acts answers">${q.xs.map((x, j) => `<button type="button" data-me="${j}">${x}</button>`).join("")}</div>`)}</div>`);
    const box = $("#ask");
    let keep = v.h.keep;
    box.onclick = e => {
      const b = e.target.closest("[data-me],[data-next]");
      if (!b) return;
      if ("next" in b.dataset) {
        if (!demo && keep !== v.h.keep) { S.holdings[i] = { ...v.h, keep, ...(keep && v.h.plan.length ? { plan: [0, 0] } : {}) }; save(); }   // 줄이기로 했으면 나눠 살 몫도 없앤다
        return drill(i, k + 1);
      }
      const line = () => { const [a, s] = PLAN[key](v, keep); box.querySelector("[data-line]").innerHTML = glue(`<span class="lab">내 계획표 · ${PART[key]}</span><p>${a}</p><p class="sub">${s}</p>`); };
      box.innerHTML = glue(`${top(k + 1)}<p class="big" tabindex="-1">${+b.dataset.me === q.ok ? "맞아요." : `정답은 '${q.xs[q.ok]}'.`}</p>${q.why}
        ${p ? chapter("s-pick", p.title, "눌러서 비교해 보세요.", `${radios("w", p.title, p.xs, p.on, { 2: "two", 4: "four", 5: "five" }[p.xs.length])}${out}${p.more}`) : ""}
        <div class="box" data-line></div><div class="acts answers"><button type="button" class="primary" data-next>${k === n - 1 ? "계획표 보기" : "다음 질문"}</button></div>`);
      if (p) live(box, ({ w }) => { const m = p.qty(w); keep = m < v.left ? m : 0; line(); return p.html(w); }); else line();
      sheet.scrollTop = 0;
      box.querySelector(".big").focus({ preventScroll: true });   // 화면을 읽어 주는 기능이 답부터 읽게
    };
  }
  function planSheet(i, done) {
    if (done && !demo) { S.holdings[i] = { ...S.holdings[i], planned: todayKst() }; save(); }
    const v = views[i], next = !demo && done && L.queue(views)[0];
    openSheet(`${v.name} 계획표`, glue(`<div id="ask"><p class="big">${done ? "계획표가 완성됐어요." : "이대로만 하면 돼요."}</p><p>${done ? "그날이 오면 고민하지 말고 이대로 하세요." : `${day(v.h.planned)}에 정했어요. 가격은 날마다 새로 계산해요.`}</p><dl class="next">${planRows(v)}</dl>
      <p class="sub">${demo ? "예시 주식이라 저장하지 않아요. 내 주식을 넣으면 내 가격으로 계획표가 나와요." : "할 일이 생기면 '오늘' 탭 맨 위에 나와요. 저녁에 장이 열리기 전 한 번만 보세요."}</p>${demo ? "" : ringRow(["off", "half", "bad", "lost"])}
      <div class="acts answers">${demo ? `<button type="button" class="primary" data-open="add">내 주식 추가하기</button>` : next ? `<button type="button" class="primary" data-plan="${next.i}">다음은 ${esc(next.name)}</button>` : done ? `<button type="button" class="primary" data-go="ch-plan">다가올 날 보기</button>` : ""}<button type="button" data-plan="${i}" data-redo>질문 다시 풀기</button></div></div>`));
  }
  const planButton = v => { const at = L.stuck(v); return !at && ((v.x || v.m || {}).signal || !(v.m || v.s || v.x)) ? "" : `<button type="button" data-plan="${v.i}">${v.h.planned && !at ? "계획표" : "계획 세우기"}</button>`; };

  // 계획을 세운 주식의 다음 할 일을 빠른 순서로: [날짜(""는 이번 차례), 날짜로 보여줄 말, 할 일, 덧붙이는 말]
  function agenda(done) {
    const xs = [], add = (d, guess, what, how) => xs.push([d, dated(d, guess), what, how]);
    for (const v of done) {
      const name = esc(v.name), u = rootOf(v), c = u.b.profile.cushion, x = nextReport(u), todo = v.todo;
      if (todo) { const on = todo.head.includes(todo.at) ? todo.at : "지금"; xs.push(["", on, esc(todo.head.replace(on + " ", "")), "'오늘' 탭에 안내가 있어요"]); }
      if (v.s && (v.s.full ? halfOf(v.left) : v.h.sold.length)) add(v.s.nextCheck, false, `${name}, 200일 평균 확인`, `${usd(v.s.line)}보다 ${v.s.full ? "낮으면 절반 팔기" : "높으면 줄인 만큼 다시 사기"}`);
      if (v.s || !x || (v.m || v.x).signal || todo && todo.kind === "eve") continue;
      if (v.x && c && !v.took && halfNow(v)) add(E.lastChance(x.d, v.t.us).day, x.guess, `${name}, 절반 팔기`, `그날 미국장이 끝나면 ${esc(u.name)} 실적이 나와요`);
      else add(x.d, x.guess, `${name}, 실적 발표`, v.m && c ? `수익이 ${share(c, 0)} 안 되면 그 전에 절반 팔기` : "그대로 두기. 파는 가격만 지키면 돼요");
    }
    return xs.sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
  }
  function renderPlans() {
    const todo = L.queue(views), v = demo && todo.find(w => !w.s) || todo[0], done = demo ? [] : views.filter(w => w.h.planned && !L.stuck(w) && (w.x || w.m || w.s)), tile = $("#drill").parentNode, dates = agenda(done);
    $("#ch-plan").hidden = !v && !done.length;
    $("#h-plan span").textContent = !v ? "이대로만 하세요." : demo ? "예시로 먼저 해보세요." : "내 주식으로 배워요.";
    tile.hidden = !v;
    if (v) {
      const u = rootOf(v), type = v.t.type, keys = L.asks(v, u.b), n = keys.length, lines = type === "index" ? [["떨어지면", 88], ["월말에", 74]] : [["얼마나", 62], ["오르면", 74], ["떨어지면", 88], ["실적 날", 52]].slice(0, Math.max(3, n));
      skin(tile, { color: copyOf(v.t).color });
      put($("#drill"), glue(adTop({ name: v.name, ticker: demo ? "예시 주식" : `${v.h.ticker} · ${done.length + todo.length}개 중 ${done.length + 1}번째`, say: type === "lever" ? `${josa(u.name, "이가")} ${L.kind3(u.b) === "chip" ? 5 : 10}% 움직이면, 내\u00a0돈은?` : type === "index" ? "떨어지면, 팔아야 할까?" : keys.includes("rise") ? "얼마까지 오르면 팔까?" : "떨어지면, 언제 팔까?",
        line: `질문 ${n}개에 답하면 계획표가 나와요.`, acts: `<button type="button" class="primary" data-plan="${v.i}">시작하기</button>` }) + `<div class="draft" aria-hidden="true">${lines.map(([a, w]) => `<div><span>${a}</span><i style="width:${w}%"></i></div>`).join("")}</div>`));
    }
    put($("#plans"), glue((dates.length ? `<div class="card wide"><span class="lab">다가올 날</span><dl class="next">${dates.map(([, on, a, b]) => row(on, `<b>${a}</b>`, b)).join("")}</dl></div>` : "")
      + (done.length ? `<div class="card wide"><span class="lab">내 계획표</span>${done.map(w => `<button type="button" class="tick" data-plan="${w.i}"><b>${esc(w.name)}</b><span class="r">보기 ›</span><small>${["rise", "fall"].map(k => PLAN[k](w)).filter(Boolean).map(x => x[0].replace(/<[^>]*>/g, "")).join("<br>")}</small></button>`).join("")}</div>` : "")));
  }

  // ── 탭 ────────────────────────────────────────────────
  const TABS = ["today", "stocks", "mine", "study", "crisis"], scrolled = {};
  let tab = "today";
  function showTab(name, y) {
    const same = name === tab;
    scrolled[tab] = scrollY; tab = name;
    for (const t of TABS) {
      const on = t === name, b = $(`#t-${t}`);
      $(`#p-${t}`).hidden = !on; b.setAttribute("aria-selected", on); b.tabIndex = on ? 0 : -1;
    }
    document.body.classList.toggle("night", name === "crisis");   // 위기 매수는 늘 검은 화면
    paintBar();
    scrollTo(0, y ?? (same ? 0 : scrolled[name] || 0));   // 보고 있던 탭을 다시 누르면 맨 위로
  }
  const glide = el => el.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  // 다른 탭에 있는 곳이면 탭부터 바꾸고 간다
  function go(id) {
    const el = document.getElementById(id), p = el && el.closest("[role=tabpanel]");
    if (!el) return;
    if (sheet.open && !sheet.contains(el)) sheet.close();
    if (!p || !p.hidden) return glide(el);
    showTab(p.id.slice(2), 0); el.scrollIntoView();
  }
  $(".tabs").onkeydown = e => {
    const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (d) { showTab(TABS[(TABS.indexOf(tab) + d + TABS.length) % TABS.length]); $(`#t-${tab}`).focus(); }
  };
  document.addEventListener("click", e => {
    const to = e.target.closest("[data-tab]");
    if (to) { if (sheet.open) sheet.close(); return showTab(to.dataset.tab); }
    if (e.target === sheet || e.target.closest("[data-close]")) return sheet.close();
    const b = e.target.closest("[data-open],[data-act],[data-detail],[data-add],[data-find],[data-go],[data-jump],[data-more],[data-ring],[data-lesson],[data-practice],[data-plan]");
    if (!b || !DATA.list.length) return;
    const d = b.dataset, i = +d.i;
    if (d.go) return go(d.go);
    if (d.jump) return glide(document.getElementById(d.jump));
    if (d.more) return SHEETS[d.more]();
    if (d.lesson) return lesson(d.lesson);
    if ("practice" in d) return practice();
    if (d.plan) { const v = views[+d.plan]; return v.h.planned && !L.stuck(v) && !("redo" in d) ? planSheet(v.i) : drill(v.i); }
    if (d.ring) return RINGS[d.ring]();
    if (d.find) return find(d.find, d.at);
    if (d.detail) return detail(d.detail, d.at);
    if (d.add) return editForm(-1, { ticker: d.add, entry: +d.price, qty: +d.qty, rest: +d.rest || 0, price: +d.price });
    if (d.open) return { add: () => editForm(), settings: settingsForm, move: moveSheet }[d.open]();
    const todo = "todo" in d ? views[i].todo : null;
    if (d.act === "sell") sellForm(i, todo);
    else if (d.act === "buy") buyForm(i, todo);
    else if (d.act === "edit") editForm(i);
    else if (d.act === "closed") closedSheet(i);
    else if (d.act === "restart") { startFresh(i); save("지금 마감 가격 기준으로 파는 가격을 새로 정했어요"); }
    else if (d.act === "keep") { S.holdings[i] = { ...views[i].h, keep: 0 }; save("알겠어요. 지금 수량 그대로 갈게요"); }
    else if (d.act === "eve") { const v = views[i]; S.holdings[i] = { ...v.h, eve: rootOf(v).b.earnings }; save("알겠어요. 이번 실적은 그대로 들고 갈게요"); }
    else if (d.act === "stop") { const v = views[i]; S.holdings[i] = { ...v.h, plan: [0, 0], ...(v.s ? { done: v.s.since } : {}) }; save("알겠어요. 더 사지 않을게요"); }
    else if (d.act === "skip") { const v = views[i]; S.holdings[i] = { ...v.h, ...(v.s ? { done: v.s.since } : { kept: true }) }; save("알겠어요. 다시 묻지 않을게요"); }
  });

  async function start() {
    try { await load(); render(); }
    catch (err) {
      console.error(err);
      if (!DATA.list.length) { $("#headline").textContent = "데이터를 불러오지 못했어요"; $("#todo").innerHTML = "<p>인터넷 연결을 확인하고 새로고침해 주세요.</p>"; }
    }
  }
  // 폰에서 앱을 다시 열었을 때 어제 화면이 그대로 있지 않게
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) return;
    if (Date.now() - loadedAt > 6e5 && !sheet.open) start();
    readRing();   // 그사이 온 알림, 폰 설정에서 바꾼 것
  });
  addEventListener("storage", () => { readStore(); readStudy(); render(); need(S.holdings.map(h => h.ticker)).then(more => more && render()); });

  readStore(); readStudy();
  if (RING.ok) navigator.serviceWorker.addEventListener("message", readRing);   // 화면을 열어둔 사이에 알림이 왔다
  start().then(importFromLink).then(readRing);
})();
