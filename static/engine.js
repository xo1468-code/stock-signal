/* 매매 규칙 엔진.
 *
 * 규칙은 전부 이 파일에만 있다. 화면의 안내(manage)와 과거 검증(replay, account)이
 * 같은 step()과 stepDue()를 쓰므로 "검증한 규칙"과 "안내하는 규칙"이 어긋날 수 없다.
 * 브라우저에서는 window.Engine, 테스트(Node)에서는 require 로 쓴다.
 *
 * bars = {d:[날짜], o:[시가], h:[고가], l:[저가], c:[종가]}  — 마감이 확정된 일봉만 넣는다.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.Engine = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const RULES = {
    atrDays: 14,          // ATR: 하루 평균 흔들림 폭을 재는 기간
    stopATR: 3,           // 첫 손절선 = 매수가 − ATR×3. 이 거리가 "1R"(틀렸을 때 잃는 단위)
    emergencyATR: 1.5,    // 비상 주문 = 손절선 − ATR×1.5. 증권사에 미리 걸어두는 용도
    targetR: 1,           // +1R에 닿으면 일부 익절하고 손절선을 본전으로 올린다
    targetPart: 1 / 3,
    trailATR: 3,          // 그 뒤로는 최고 종가 − ATR×3을 따라 올라간다 (내려가지 않음)
    entryMA: 50,          // 종가가 50일선 위일 때만 새로 산다
    trendMA: 200,
    weakSize: 0.5,        // 200일선 아래이거나 상장 200일 미만이면 수량 절반
    fee: 0.001,           // 편도 수수료
    indexStress: 0.3,     // 지수형 비중 계산용 하락장 가정 (−30%)
    indexRiskMultiple: 10, // 하락장 한 번에 감수할 계좌 손실 = 1회 위험 × 10
    earningsCut: 0.5,     // 실적 발표를 앞두고 수익 쿠션이 모자라면 남은 수량의 절반을 판다
    quietDays: 5          // 실적 발표 전 5거래일 동안은 새로 사지 않는다
  };
  // 나눠 사기 (개별주): 절반 먼저. 종가가 한 칸(ATR×1.5) 내려올 때마다 4분의 1씩 두 번 더 산다. 손절선은 같은 간격으로 세 칸 아래(ATR×4.5)
  // 첫 매수일부터 20거래일 안에, 첫 목표에 닿기 전에만 산다. 다 산 뒤 손절선에서 끝났을 때 잃는 돈이 계좌의 risk가 되게 총 수량을 정한다.
  // 숫자와 다른 기법과의 비교는 WAYS에 있다. 대신 크게 오르는 종목에서는 다 못 사서 덜 번다
  const SPLIT = { parts: [0.5, 0.25, 0.25], gap: 1.5, days: 20 };
  const SPLIT_STOP = SPLIT.gap * SPLIT.parts.length;
  const SPLIT_LOSS = SPLIT.parts.reduce((s, w, k) => s + w * (SPLIT_STOP - k * SPLIT.gap), 0);   // 다 산 뒤 평균 가격에서 손절선까지(ATR 배수)
  // 지수는 어떻게 나눠도 3년 뒤 이익일 확률이 같았다. 하필 꼭대기에 다 사는 일만 피하려고 한 달(21거래일)에 한 번씩 세 번 산다
  const MONTHLY = 21;
  // 사는 방법 비교: 이익으로 끝난 비율. 간격과 몫을 고를 때 안 쓴 두 기록(유명 39종목 2018년 이후 26,307번, 처음 보는 미국 대형주 489개 2013~2017년 192,510번)의 평균.
  // 모두 50일선과 200일선 위에서 시작했고, 손절선 거리(ATR×4.5)와 다 샀을 때 잃는 돈을 똑같이 맞췄다. was = 예전 앱 규칙(한 번에, 손절선 ATR×3)
  // 예전 규칙보다 크게 잃은 5%의 평균은 유명 −24.4→−19.2%, 처음 보는 종목 −12.6→−9.9%(둘 다 5분의 1쯤). 평균 수익은 유명 3.8→2.9%, 처음 보는 종목 0.2→0.4%
  const WAYS = { split: 0.63, once: 0.60, dates: 0.58, rising: 0.56, was: 0.57, known: [0.60, 0.66], unseen: [0.54, 0.59] };
  // 차트 신호 다음 날 같은 방법으로 샀을 때, 그 종목을 아무 날이나 산 것보다 100번 중 몇 번 더 이익으로 끝났나 [유명 40종목 1999년 이후, 처음 보는 489개]
  const SIGNALS = [["거래량 2배로 크게 오른 날", 1, 2], ["골든크로스 5·20일", 0, 0], ["골든크로스 50·200일", -1, 2], ["볼린저밴드 하단 반등", 0, 3], ["RSI 30에서 반등", 0, 8], ["MACD 상향 돌파", 0, 0], ["ADX 25 돌파", 2, -4], ["일목 구름 돌파", -3, 0], ["52주 신고가 돌파", -1, -6], ["200일선 위 눌림목", -3, -2]];

  // 종목마다 다른 부분. 여기에 없는 종목은 BASIC을 그대로 쓴다
  //   gate     종가가 50일선 위일 때만 새로 사는가
  //   market   나스닥100이 200일선 아래면 새로 사는 수량을 절반으로 줄이는가
  //   cushion  실적 발표를 온전히 들고 갈 수 있는 최소 수익 (그 종목의 실적 다음 날 평균 변동폭). 0이면 실적 규칙 없음
  //   fear     (지수형) 월말 VIX가 이 값을 넘으면 200일선 아래라도 줄이지 않는다. 0이면 쓰지 않음
  const BASIC = { gate: true, market: false, cushion: 0, fear: 0 };
  const PROFILES = {
    TSLA: { market: true, cushion: 0.08 },
    SPCX: { gate: false, cushion: 0.11 },
    QQQ: { fear: 30 },
  };
  const BREAKEVEN = 1 + 2 * RULES.fee; // 왕복 수수료까지 건지는 가격

  // 뉴욕증시 휴장일. 목록이 끝난 뒤에는 평일을 모두 개장일로 보므로 해마다 이어 적으면 된다.
  const HOLIDAYS = new Set([
    "2026-01-01", "2026-01-19", "2026-02-16", "2026-04-03", "2026-05-25", "2026-06-19", "2026-07-03", "2026-09-07", "2026-11-26", "2026-12-25",
    "2027-01-01", "2027-01-18", "2027-02-15", "2027-03-26", "2027-05-31", "2027-06-18", "2027-07-05", "2027-09-06", "2027-11-25", "2027-12-24",
    "2028-01-17", "2028-02-21", "2028-04-14", "2028-05-29", "2028-06-19", "2028-07-04", "2028-09-04", "2028-11-23", "2028-12-25",
  ]);

  // ── 지표 ──────────────────────────────────────────────
  function sma(x, n) {
    const out = new Array(x.length).fill(null);
    let sum = 0;
    for (let i = 0; i < x.length; i++) {
      sum += x[i];
      if (i >= n) sum -= x[i - n];
      if (i >= n - 1) out[i] = sum / n;
    }
    return out;
  }

  function atr(b, n = RULES.atrDays) {
    const out = new Array(b.c.length).fill(null);
    let a = 0;
    for (let i = 0; i < b.c.length; i++) {
      const tr = i
        ? Math.max(b.h[i] - b.l[i], Math.abs(b.h[i] - b.c[i - 1]), Math.abs(b.l[i] - b.c[i - 1]))
        : b.h[i] - b.l[i];
      if (i < n) { a += tr / n; if (i === n - 1) out[i] = a; }
      else { a = (a * (n - 1) + tr) / n; out[i] = a; }
    }
    return out;
  }

  // extra = {ticker, market: {d, qqq, vix}, events: {past: [실적 발표일], next}} — 없으면 가격만으로 판단한다
  function prepare(bars, { ticker, market, events } = {}) {
    const b = Object.assign({}, bars, {
      n: bars.c.length, ticker,
      profile: { ...BASIC, ...(Object.hasOwn(PROFILES, ticker || "") ? PROFILES[ticker] : null) },
      atr: atr(bars),
      maEntry: sma(bars.c, RULES.entryMA),
      maTrend: sma(bars.c, RULES.trendMA),
    });
    const m = market || { d: [], qqq: [], vix: [] }, ma = sma(m.qqq, RULES.trendMA);
    b.vix = align(b.d, m.d, m.vix);
    b.marketUp = align(b.d, m.d, m.qqq.map((c, i) => ma[i] == null ? null : c > ma[i]));
    b.earnings = events && events.next || null;
    // toEarnings[i] = i일에서 다음 실적 발표일까지 남은 거래일. 0이면 그날 장 마감 뒤에 발표한다
    b.toEarnings = new Array(b.n).fill(Infinity);
    const days = new Set(events ? events.past : []);
    let left = Infinity;
    if (b.earnings && b.n) { left = 0; for (let d = b.d[b.n - 1]; d < b.earnings && left < 60; d = shiftSession(d, 1)) left++; }
    for (let i = b.n - 1; i >= 0; i--, left++) { if (days.has(b.d[i])) left = 0; b.toEarnings[i] = left; }
    return b;
  }
  // 날짜가 다른 두 자료를 맞춘다. 그날 값이 없으면 바로 앞 값
  function align(days, d, v) {
    let k = -1;
    return days.map(x => { while (k + 1 < d.length && d[k + 1] <= x) k++; return k < 0 ? null : v[k] ?? null; });
  }

  // ── 단계형 (개별주) ───────────────────────────────────
  // 새 포지션. atrAtEntry는 매수 직전 확정 종가까지의 ATR. own = {stop, target} 직접 정한 가격, {split} 나눠 사기
  function open(entry, atrAtEntry, own = {}) {
    const stop = own.stop > 0 && own.stop < entry ? own.stop : entry - (own.split ? SPLIT_STOP : RULES.stopATR) * atrAtEntry;
    const r = entry - stop;
    return {
      entry, first: entry, r, stop, atr: atrAtEntry, initialStop: stop,
      target: own.target > entry ? own.target : entry + RULES.targetR * r,
      top: entry,          // 보유 중 최고 종가
      targetHit: false,
    };
  }
  const emergencyOf = p => p.stop - RULES.emergencyATR * p.atr;
  // 1 방어(원금 위험) → 2 본전 확보 → 3 수익 추적
  const stageOf = p => p.stop > p.entry * BREAKEVEN + 1e-9 ? 3 : p.targetHit ? 2 : 1;

  // 하루치 봉을 반영한다. p를 갱신하고 그날 생긴 일을 돌려준다.
  //  emergency: 장중 비상 주문 체결가 / target: 1차 익절 체결가 / exit: 종가 이탈 → 다음 시가 매도
  function step(p, o, h, l, c, atrNow) {
    const ev = { emergency: null, target: null, exit: false };
    const em = emergencyOf(p);
    if (l <= em) { ev.emergency = Math.min(o, em); return ev; }
    if (!p.targetHit && h >= p.target) {
      p.targetHit = true;
      ev.target = Math.max(o, p.target);
      p.stop = Math.max(p.stop, p.entry * BREAKEVEN);
    }
    if (c < p.stop) { ev.exit = true; return ev; }
    p.top = Math.max(p.top, c);
    if (p.top - p.entry >= RULES.targetR * p.r) p.stop = Math.max(p.stop, p.top - RULES.trailATR * (atrNow || p.atr));
    return ev;
  }

  // 나눠 사기의 k번째 칸(2차 = 1, 3차 = 2) 가격
  const lineOf = (first, atrAtEntry, k) => first - k * SPLIT.gap * atrAtEntry;
  // i일 종가가 그 칸까지 내려와서 다음 장에 더 살 차례인가. from = 첫 매수일
  const stepDue = (b, i, from, p, k) => i >= from && i - from < SPLIT.days && !p.targetHit && b.c[i] <= lineOf(p.first, p.atr, k) && !quietAt(b, i);
  // 더 사서 평균 가격이 바뀌면 목표도 다시 잡는다. 손절선은 그대로 둔다. 최고 종가도 새로 센다: 그 전에 많이 올랐던 주식을 더 사자마자 "고점에서 내려왔으니 팔라"고 하지 않게
  function rebase(p, avg) { p.entry = p.top = avg; p.r = avg - p.stop; p.target = avg + RULES.targetR * p.r; }
  // 살 수량을 차례대로 나눈다. 1주면 나누지 않고, 소수점이면 0.01주 단위
  function splitQty(q, type) {
    const unit = Number.isInteger(q) ? 1 : 100, n = Math.round(q * unit), a = type === "index" ? Math.ceil(n / 3) : Math.max(1, Math.floor(n / 2)), c = Math.ceil((n - a) / 2);
    return [a, c, n - a - c].map(x => x / unit);
  }

  // 앞으로 더 살 수량을 2차와 3차로 나눈다
  function restOf(q) { const unit = Number.isInteger(q) ? 1 : 100, a = Math.ceil(Math.round(q * unit) / 2) / unit; return [a, +(q - a).toFixed(2)]; }

  // 실적 발표를 앞둔 날(i = 직전 확정 종가) 절반을 줄여야 하나. 발표 뒤의 갭은 손절선으로 못 막는다
  const thinCushion = (b, i, entry) => b.profile.cushion > 0 && b.c[i] / entry - 1 < b.profile.cushion;

  // 보유 중인 포지션을 매수일부터 마지막 확정 종가까지 굴려 지금 상태를 구한다.
  // 나눠 산 주식: entry = 평균 가격, first = 1차 가격(손절선과 2차·3차 가격의 기준), last = 마지막으로 더 산 날, plan = [2차, 3차] 남은 수량
  function manage(b, h) {
    const entry = +h.entry, split = +h.first > 0;
    let i0 = h.date ? b.d.findIndex(d => d >= h.date) : b.n;
    if (i0 < 0) i0 = b.n;                       // 아직 확정 종가가 없는 오늘 매수
    const a = b.atr[Math.max(0, i0 - 1)] ?? b.atr.find(v => v != null);
    if (!(entry > 0) || !(a > 0)) return null;
    const p = split ? open(+h.first, a, { split }) : open(entry, a, { stop: +h.stop, target: +h.target });
    const path = [];
    let signal = null, targetDate = null, merged = !split;
    for (let i = i0; i < b.n; i++) {
      if (!merged && b.d[i] >= (h.last || "")) { rebase(p, entry); merged = true; }
      const before = p.stop, em = emergencyOf(p), st = stageOf(p);
      const ev = step(p, b.o[i], b.h[i], b.l[i], b.c[i], b.atr[i]);
      if (ev.target != null) targetDate = b.d[i];
      path.push({ d: b.d[i], stop: ev.exit ? p.stop : before });
      if (ev.emergency != null) { signal = { type: "emergency", date: b.d[i], line: em, close: b.c[i], stage: st }; break; }
      if (ev.exit) { signal = { type: "exit", date: b.d[i], line: p.stop, close: b.c[i], stage: stageOf(p) }; break; }
    }
    if (!merged) rebase(p, entry);              // 마지막으로 산 날의 종가가 아직 없다
    const raised = !split && +h.stop >= entry ? +h.stop : 0;
    if (!signal && raised > p.stop) {
      p.stop = raised;
      const last = b.n - 1;
      if (i0 <= last && b.c[last] < raised) signal = { type: "exit", date: b.d[last], line: raised, close: b.c[last], stage: stageOf(p) };
    }
    return {
      entry, r: p.r, stop: p.stop, initialStop: p.initialStop, emergency: emergencyOf(p),
      target: p.target, targetHit: p.targetHit, targetDate, top: p.top,
      stage: stageOf(p), signal, path, days: b.n - i0, from: i0, adds: split && !signal ? addsOf(b, i0, p, h) : [],
    };
  }
  // 아직 안 산 몫: [{ k: 몇 차, qty, line: 이 가격 아래로 마감하면, due: 지금이 살 차례, isNew: 오늘 처음, until: 이날 종가까지만 }]. 기한이 지나거나 목표에 닿으면 없어진다
  function addsOf(b, from, p, h) {
    const last = b.n - 1, seen = b.n - from, open = !p.targetHit && seen < SPLIT.days, until = ahead(seen > 0 ? b.d[last] : h.date, SPLIT.days - Math.max(1, seen));
    return (h.plan || []).map((qty, x) => ({ k: x + 2, qty, line: lineOf(p.first, p.atr, x + 1), until, due: stepDue(b, last, from, p, x + 1), isNew: !stepDue(b, last - 1, from, p, x + 1) }))
      .filter(x => x.qty > 0 && (x.due || open));
  }

  // ── 지수형 (ETF): 월말 종가가 200일선 아래면 절반, 위면 전량. 공포가 극심한 월말에는 줄이지 않는다 ──
  const scared = (b, i) => b.profile.fear > 0 && b.vix[i] > b.profile.fear;
  const indexFull = (b, i) => b.c[i] > b.maTrend[i] || scared(b, i);
  const isMonthEnd = (b, i) =>
    (i + 1 < b.n ? b.d[i + 1] : shiftSession(b.d[i], 1)).slice(0, 7) !== b.d[i].slice(0, 7);

  const isSession = d => new Date(d + "T00:00:00Z").getUTCDay() % 6 !== 0 && !HOLIDAYS.has(d);
  // 다음(+1) 또는 이전(-1) 개장일
  function shiftSession(d, dir) {
    const t = new Date(d + "T00:00:00Z");
    let out;
    do { t.setUTCDate(t.getUTCDate() + dir); out = t.toISOString().slice(0, 10); } while (!isSession(out));
    return out;
  }

  const ahead = (d, n) => { for (; n > 0; n--) d = shiftSession(d, 1); return d; };   // n거래일 뒤

  function indexState(b) {
    const last = b.n - 1, ends = [];
    for (let i = 0; i <= last; i++) if (b.maTrend[i] != null && isMonthEnd(b, i)) ends.push(i);
    const full = i => indexFull(b, i);
    let k = ends.length - 1;
    const now = k < 0 ? true : full(ends[k]);
    while (k > 0 && full(ends[k - 1]) === now) k--;
    let next = b.d[last];
    if (isMonthEnd(b, last)) next = shiftSession(next, 1);
    while (shiftSession(next, 1).slice(0, 7) === next.slice(0, 7)) next = shiftSession(next, 1);
    return {
      full: now,
      decidedOn: ends.length ? b.d[ends[ends.length - 1]] : null,
      fear: k >= 0 && now && b.c[ends[ends.length - 1]] <= b.maTrend[ends[ends.length - 1]],   // 200일선 아래인데 공포 때문에 전부 보유
      since: k < 0 ? null : b.d[ends[k]],   // 지금 상태가 시작된 월말
      nextCheck: next,
      line: b.maTrend[last],
      gap: b.maTrend[last] ? b.c[last] / b.maTrend[last] - 1 : null,
    };
  }

  // ── 지금 사도 되는 구간인지, 정상 수량인지 ──
  const entryState = b => entryAt(b, b.n - 1);
  const quietAt = (b, i) => b.profile.cushion > 0 && b.toEarnings[i] > 0 && b.toEarnings[i] <= RULES.quietDays;   // 실적 발표 직전. 0이면 다음 개장 전에 이미 발표된다
  function entryAt(b, i) {
    const p = b.profile, ma = b.maEntry[i], trend = b.maTrend[i];
    const short = trend == null, below = !short && b.c[i] < trend, market = p.market && b.marketUp[i] === false;
    const under = p.gate && !(ma != null && b.c[i] > ma), quiet = quietAt(b, i);
    return {
      ok: b.atr[i] != null && !under && !quiet,
      size: short || below || market ? RULES.weakSize : 1,
      under, quiet, short, below, market, ma, trend,
      atrPct: b.atr[i] / b.c[i],
    };
  }

  // ── 확률: 예측이 아니라 "지난 기록에서 그랬던 비율" ──
  // 산 뒤 n거래일이 지났을 때 올라 있던 비율. 지수 4개와 개별주 34개의 1999년 이후 기록, 대형 신규 상장주 24개의 첫 500거래일
  const UP = {
    index: { 5: 0.56, 21: 0.61, 63: 0.66, 252: 0.74 },
    stock: { 5: 0.53, 21: 0.56, 63: 0.59, 252: 0.67 },
    fresh: { 5: 0.51, 21: 0.50, 63: 0.50, 252: 0.58 },
  };
  const FRESH_DAYS = 500, MONTH = 21;
  const MIX = 200;       // 종목 자신의 기록에 위 기준값을 몇 번치 섞나. 겹치는 날을 빼면 10년이라도 한 달짜리 기록은 120번뿐이라 그것만 믿으면 들쭉날쭉하다
  const kindOf = (b, type) => type === "index" ? "index" : b.n < FRESH_DAYS ? "fresh" : "stock";
  // 지금 사서 days거래일 뒤에 올라 있을 확률.
  // 이동평균선이나 공포지수로 상황을 나누면 2004년부터의 예측이 오히려 조금 더 틀렸기 때문에, 일부러 상황을 보지 않는다
  function upOdds(b, type, days = MONTH) {
    let up = 0, n = 0;
    for (let i = 0; i + days < b.n; i++, n++) if (b.c[i + days] > b.o[i + 1]) up++;
    return (up / days + MIX * UP[kindOf(b, type)][days]) / (n / days + MIX);
  }

  // 첫 목표까지 up, 손절선까지 down(ATR 배수) 남았을 때 이익으로 끝날 확률.
  // 가까운 쪽에 먼저 닿기 쉽다. 목표는 장중에 스치기만 해도 되고 손절은 종가로 보니, 손절선이 ATR 1.2배 더 먼 셈이다
  const SLACK = 1.2;
  const winOdds = (up, down) => (Math.max(0, down) + SLACK) / (Math.max(0, up) + Math.max(0, down) + SLACK);
  const LOCKED = 0.97;   // 첫 목표에 닿은 뒤(손절선이 본전 위) 이익으로 끝난 비율. 나머지는 밤사이 급락
  const positionOdds = (m, px, atrNow, held = 1) => m.signal ? null : m.stage > 1 ? LOCKED : Math.min(LOCKED, stepOdds(m, px, atrNow, held, m.adds || []));
  // 나눠 사는 중이면 '다음 칸에서 더 사서 평균 가격이 내려가는 경우'와 '이대로 가는 경우'를 반씩 섞는다.
  // 들고 있는 동안의 확률을 모두 맞춰보니 처음 보는 489개는 평균 62%로 계산했고 실제 63%, 유명 종목은 61%, 65%, 신규 상장주는 54%, 59%였다. 갓 산 날은 63%, 실제는 WAYS
  function stepOdds({ entry, stop, target }, px, a, held, adds) {
    const alone = winOdds((target - px) / a, (px - stop) / a);
    if (!adds.length) return alone;
    const [{ qty, line }, ...rest] = adds, avg = (entry * held + line * qty) / (held + qty), up = winOdds((target - px) / a, (px - line) / a);
    return (alone + up + (1 - up) * stepOdds({ entry: avg, stop, target: avg + RULES.targetR * (avg - stop) }, Math.min(px, line), a, held + qty, rest)) / 2;
  }
  // 지금 새로 살 때 이익으로 끝날 확률
  const freshOdds = split => split ? stepOdds({ entry: 0, stop: -SPLIT_STOP, target: SPLIT_STOP * RULES.targetR }, 0, 1, SPLIT.parts[0], SPLIT.parts.slice(1).map((qty, x) => ({ qty, line: lineOf(0, 1, x + 1) })))
    : winOdds(RULES.stopATR * RULES.targetR, RULES.stopATR);

  // 첫 손절선에서 판 뒤 한 달(20거래일) 안에 매수가(나눠 샀으면 평균 가격)를 회복한 비율. 기록이 짧은 종목은 신규 상장주 26개의 첫 500거래일 값(예전 규칙은 46%)
  const FRESH_BACK = 0.17, FRESH_BACK_SPLIT = 0.10;
  const backOdds = (b, split) => b.n < FRESH_DAYS ? split ? FRESH_BACK_SPLIT : FRESH_BACK : replay(b, 10, split ? splitFrom : tradeFrom).regret;

  // 다음날 시가에 산 뒤 한 달 안에 한 번이라도 10% 넘게 빠질(dropOdds), 20% 넘게 오를(jumpOdds) 확률.
  // 자기 최근 10년에서 그랬던 비율과 최근 60거래일 흔들림으로 계산한 값의 평균. 둘 중 하나만 쓸 때보다 2005년부터의 예측이 덜 틀렸다
  const DROP = 0.10, JUMP = 0.20;
  const JUMP_CUT = 0.85;   // 그대로 쓰면 크게 오를 확률은 늘 부풀려진다. 이만큼 깎으면 매달 고른 종목이 예측 27%, 실제 27%
  const dropOdds = b => touchOdds(b, i => Math.min(...b.l.slice(i + 1, i + 1 + MONTH)) <= b.o[i + 1] * (1 - DROP), Math.log(1 - DROP));
  const jumpOdds = b => { const x = touchOdds(b, i => Math.max(...b.h.slice(i + 1, i + 1 + MONTH)) >= b.o[i + 1] * (1 + JUMP), -Math.log(1 + JUMP)); return x == null ? null : x * JUMP_CUT; };
  function touchOdds(b, touched, gap) {
    if (b.n < 252 + MONTH) return null;
    let hit = 0, n = 0;
    for (let i = Math.max(0, b.n - MONTH - 2520); i + MONTH < b.n; i++, n++) if (touched(i)) hit++;
    const r = Array.from({ length: 60 }, (_, k) => b.c[b.n - 1 - k] / b.c[b.n - 2 - k] - 1), mean = r.reduce((s, x) => s + x, 0) / 60;
    const sd = Math.sqrt(r.reduce((s, x) => s + (x - mean) ** 2, 0) / 59);
    return (hit / n + (sd > 0 ? Math.min(1, 2 * below(gap / (sd * Math.sqrt(MONTH)))) : 0)) / 2;
  }
  // 표준정규분포에서 z(음수) 아래의 비율 (Abramowitz-Stegun 26.2.17)
  function below(z) {
    const t = 1 / (1 - 0.2316419 * z);
    return Math.exp(-z * z / 2) / Math.sqrt(2 * Math.PI) * t * (0.319381530 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  }

  // ── 정해둔 만큼 오를 확률: 지금 가격에서 gain만큼 위를 days 거래일 안에 한 번이라도 넘을 확률 ──
  // 자기 최근 10년에서 그랬던 비율(own)과 최근 60거래일 흔들림으로 계산한 값(now)의 평균.
  // 정할 때 안 쓴 미국 대형주 492개(2013~2018년)에서 '한 달 안에 10%'를 14%로 예상하면 실제 12%, 24%는 23%, 34%는 34%, 44%는 43%였다.
  // 석 달은 조금 높게 나온다(평균 예상 43%, 실제 39%). 유명 종목은 2022년 이후 예상 40%, 실제 42%. 지수(1999년~)는 한 달 5%가 예상 32%, 실제 27%
  const REACH = { stock: { p: 0.75, 20: [1.96, 1], 60: [1.52, 1] }, index: { p: 1, 20: [1.04, 1.2], 60: [0.882, 1.31] } };
  const AIM = { stock: [0.05, 0.10, 0.20], index: [0.03, 0.05, 0.10] };   // 화면에 보여주는 폭. 가운데가 대표
  const aims = type => AIM[type === "index" ? "index" : "stock"];
  function reach(b, type, gain = aims(type)[1], days = 20) {
    if (b.n < 61) return null;
    const r = Array.from({ length: 60 }, (_, i) => Math.log(b.c[b.n - 1 - i] / b.c[b.n - 2 - i])), mean = r.reduce((s, x) => s + x, 0) / 60;
    const sd = Math.sqrt(r.reduce((s, x) => s + (x - mean) ** 2, 0) / 59 * days), m = REACH[type === "index" ? "index" : "stock"], [k, w] = m[days];
    if (!(sd > 0)) return null;
    const now = Math.min(1, 2 * below(-k * (Math.log(1 + gain) / sd ** m.p) ** w)), from = Math.max(0, b.n - days - 2520), n = b.n - days - from;
    let own = null;
    if (b.n >= 252 + days) { own = 0; for (let i = from; i < b.n - days; i++) for (let j = i + 1; j <= i + days; j++) if (b.h[j] >= b.c[i] * (1 + gain)) { own++; break; } own /= n; }
    const jump = type !== "index" && gain === JUMP && days === 20 ? jumpOdds(b) : null;   // 고위험 고수익형을 고르는 확률과 같은 숫자를 쓴다
    return { gain, price: b.c[b.n - 1] * (1 + gain), p: jump ?? (own == null ? now : (own + now) / 2), own, now, years: Math.round(n / 252) };
  }
  // 일목균형표 구름. 26일 앞까지 나오므로 길이가 n + 26이다
  function cloud(b) {
    const mid = (i, n) => i < n - 1 ? null : (Math.max(...b.h.slice(i - n + 1, i + 1)) + Math.min(...b.l.slice(i - n + 1, i + 1))) / 2;
    const out = new Array(b.n + 26).fill(null);
    for (let i = 51; i < b.n; i++) { const x = (mid(i, 9) + mid(i, 26)) / 2, y = mid(i, 52); out[i + 26] = [Math.min(x, y), Math.max(x, y)]; }
    return out;
  }
  // ADX(14): 추세의 세기. up = 오르는 힘이 내리는 힘보다 센가
  function adx(b) {
    if (b.n < 60) return null;
    let tr = 0, pd = 0, md = 0, dx = null;
    for (let i = 1; i < b.n; i++) {
      const u = b.h[i] - b.h[i - 1], d = b.l[i - 1] - b.l[i], mix = (a, v) => a + (v - a) / 14;
      tr = mix(tr, Math.max(b.h[i] - b.l[i], Math.abs(b.h[i] - b.c[i - 1]), Math.abs(b.l[i] - b.c[i - 1]))); pd = mix(pd, u > d && u > 0 ? u : 0); md = mix(md, d > u && d > 0 ? d : 0);
      const x = pd + md > 0 ? Math.abs(pd - md) / (pd + md) * 100 : 0; dx = dx == null ? x : mix(dx, x);
    }
    return { value: dx, up: pd > md };
  }
  // 지금 차트에서 좋은 점과 아직인 점. 설명용이다: 이 신호들로 종목을 고르는 방식은 39개에서는 통했지만 낯선 492개에서는 효과가 없어서 추천 순서에는 쓰지 않는다
  function chartView(b) {
    const i = b.n - 1, c = b.c[i], k = cloud(b)[i], a = adx(b), top = Math.max(...b.h.slice(-252));
    return [["50일 평균 위", b.maEntry[i] == null ? null : c > b.maEntry[i]], ["200일 평균 위", b.maTrend[i] == null ? null : c > b.maTrend[i]], ["일목 구름 위", k ? c > k[1] : null],
      ["오르는 힘이 강함", a ? a.up && a.value > 25 : null], ["1년 최고가 근처", b.n < 252 ? null : c >= top * 0.95]].filter(x => x[1] != null).map(([name, on]) => ({ name, on }));
  }

  // 추천 후보: 조심할 이유가 하나도 없는(정상 수량) 개별주만. 시장만 약할 때 산 테슬라는 2019년 앞뒤 모두 평균 손실이었다
  const recommendable = (b, type) => { if (type === "index") return false; const e = entryState(b); return e.ok && e.size === 1; };
  // 추천은 딱 하나: 오를 확률이 가장 높은 종목. 반반을 못 넘으면 추천하지 않는다.
  // 확률이 비슷할 때 덜 빠질 종목을 고르는 방식도 2005년부터 넣어봤지만 크게 빠진 횟수가 줄지 않아서 쓰지 않는다
  const pick = xs => xs.filter(x => x.ok && Math.round(x.odds * 100) > 50).sort((a, b) => b.odds - a.odds)[0] || null;
  // 고위험 고수익형도 딱 하나: 한 달 안에 20% 넘게 오를 확률이 가장 높은 종목. 기준보다 낮으면 크게 오를 만한 종목이 없는 날이다
  const JUMP_MIN = 0.15;
  const pickBig = xs => xs.filter(x => x.ok && x.jump >= JUMP_MIN).sort((a, b) => b.jump - a.jump)[0] || null;

  // ── 하루: 미국 마감 직전에 사서 다음 개장 때 판다 (한국은 새벽에 사서 그날 밤에 팔기) ──
  // 시작에 사서 마감에 파는 방식은 고르는 기준 20여 가지 모두 앞뒤 기간에서 함께 통하지 않아 쓰지 않는다.
  // 점수 = 최근 250번의 밤사이 등락 평균 ÷ 흔들림. 2017년부터 매일 고르면 평균 +0.20%, 오른 날 57%, 가장 나빴던 날 −15.5%.
  // 최근 2년 반(2024-07부터)은 평균 +0.09%라 수수료를 빼면 남지 않는다. 수수료를 뺀 점수로 골라도 나아지지 않고 최악의 날만 −26%로 커졌다.
  // 고른 종목의 밤사이 평균이 0.3%를 넘던 날은 실제 +0.33%, 그보다 얌전한 날은 +0.12%였다
  const NIGHT = { days: 250, win: 0.57, lively: 0.003, gain: [0.0012, 0.0033], worst: 0.155 };
  // 고위험 고수익형: 최근 250밤 중 3% 넘게 오른 밤이 가장 많았던 종목. 2017년부터 2,260밤 동안 평균 +0.19%, 오른 날 53%,
  // 3% 넘게 오른 밤 10%, 3% 넘게 내린 밤 9%, 가장 나빴던 날 −21.4%. 최근 2년 반은 평균 +0.17%였다
  const NIGHT_BIG = { move: 0.03, min: 0.05, win: 0.53, gain: 0.0019, worst: 0.214, up: 0.10, down: 0.09 };
  const FEE = 0.0014;   // 수수료 싼 계좌로 한 번 사고팔 때
  function nightScore(b) {
    if (b.n < NIGHT.days + 1) return null;
    const r = Array.from({ length: NIGHT.days }, (_, k) => b.o[b.n - 1 - k] / b.c[b.n - 2 - k] - 1), mean = r.reduce((s, x) => s + x, 0) / r.length;
    const sd = Math.sqrt(r.reduce((s, x) => s + (x - mean) ** 2, 0) / (r.length - 1));
    return sd > 0 ? { score: mean / sd, gain: NIGHT.gain[mean > NIGHT.lively ? 1 : 0], one: r.filter(x => x > 0.01 + FEE).length / r.length, up: r.filter(x => x >= NIGHT_BIG.move).length / r.length, down: r.filter(x => x <= -NIGHT_BIG.move).length / r.length } : null;
  }
  const pickNight = xs => xs.filter(x => x.free && x.night && x.night.score > 0).sort((a, b) => b.night.score - a.night.score)[0] || null;
  const pickNightBig = xs => xs.filter(x => x.free && x.night && x.night.up >= NIGHT_BIG.min).sort((a, b) => b.night.up - a.night.up)[0] || null;
  // 레버리지 ETF 하루 매매(변동성 돌파): 그날 시가 + 전날 폭(고가-저가)의 절반에 닿으면 사서 그날 종가에 판다.
  // 수수료 0.14%를 뺀 한 번 평균: SOXL 2010년~ +0.22%(1,729번), 반도체 지수 3배로 계산한 2001년~ +0.29%(2,662번).
  // 5년 안팎으로 나눈 다섯 기간 중 넷은 이익, 2016~20년은 본전. 나스닥 3배는 본전, S&P500 3배는 거의 늘 손해.
  // 시가에 그냥 사서 종가에 파는 방식은 SOXL, TQQQ, UPRO, TSLL, NVDL 모두 평균 손해였다
  const LEVER = { k: 0.5, min: 200 };
  function lever(b) {
    const r = [];
    for (let i = 1; i < b.n; i++) {
      const line = b.o[i] + LEVER.k * (b.h[i - 1] - b.l[i - 1]);
      if (b.h[i] >= line) r.push(b.c[i] / line - 1);
    }
    if (r.length < LEVER.min) return null;
    return { n: r.length, often: r.length / (b.n - 1), since: b.d[0], avg: r.reduce((a, x) => a + x, 0) / r.length, win: r.filter(x => x > 0).length / r.length, two: r.filter(x => x > 0.02 + FEE).length / r.length, worst: -r.reduce((a, x) => Math.min(a, x), 1), step: LEVER.k * (b.h[b.n - 1] - b.l[b.n - 1]), close: b.c[b.n - 1], date: b.d[b.n - 1] };
  }
  // 13시에 일찍 닫는 날
  const EARLY = new Set(["2026-11-27", "2026-12-24", "2027-11-26", "2028-07-03", "2028-11-24"]);
  // 뉴욕 시각을 실제 시점(ms)으로. 서머타임은 날짜에 맞춰 바뀐다
  function nyTime(d, h, m = 0) {
    const t = Date.parse(`${d}T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00Z`) + 5 * 36e5;
    const got = +new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "2-digit", hourCycle: "h23" }).format(t);
    return got === h ? t : t - 36e5;
  }
  // 확정된 마지막 종가 날짜 → 다음 장 마감에 사고, 그다음 장 시작에 판다
  function nightPlan(d) {
    const buyDay = shiftSession(d, 1), sellDay = shiftSession(buyDay, 1);
    return { buyDay, sellDay, open: nyTime(buyDay, 9, 30), buy: nyTime(buyDay, EARLY.has(buyDay) ? 13 : 16), sell: nyTime(sellDay, 9, 30) };
  }

  // 아무 날에나 사서 3년 둔 결과. 비교할 수 있게 둘 다 1999년 3월부터 잰다 (배당 포함). jump = 50% 넘게 오른 비율, drop = 30% 넘게 빠진 비율
  // 개별주는 지금까지 살아남은 회사만 남아 있어 3년 성적이 부풀려지므로 고르지 않는다
  const YEARS3 = { win: 0.81, gain: 0.32, worst: 0.43, jump: 0.28, drop: 0.04 };          // 안전형: S&P500(SPY)
  const YEARS3_BIG = { win: 0.84, gain: 0.44, worst: 0.79, jump: 0.53, drop: 0.08 };      // 고위험 고수익형: 나스닥100(QQQ)

  // ── 오늘의 시장: 지금 상황에서 가장 중요한 한 가지 ──
  // 숫자는 S&P500을 1993년부터(공포, 급락, 급등, 최고가), 나스닥100을 1999년부터(200일 평균) 매일 그다음 날 산 결과.
  // 상황별 '한 달 뒤 오를 확률'은 평소와 거의 같다. 그래서 예측이 아니라 '놀라서 움직이지 않을 이유'로만 쓴다
  // 200일 평균 바로 아래(2% 안)는 15%, 바로 위는 12%라 선을 넘는다고 갑자기 안전해지지 않는다. deep = 2% 넘게 내려갔을 때
  const MOOD = { any: { month: 0.65, year: 0.82 }, fear: { year: 0.88 }, fall: { month: 0.67 }, rise: { month: 0.63 }, top: { year: 0.85 }, move: 0.02, edge: 0.02, vix: 30 };
  // 시장 위치: 나스닥100이 200일 평균에서 떨어진 정도로 나눈 세 구간(1,475일, 637일, 4,659일). 1999년 12월부터 매일 그다음 날 샀을 때
  // rise, drop = 한 달 안에 한 번이라도 10% 넘게 오른, 빠진 비율. up = 한 달 뒤 올라 있던 비율. late = 2010년부터만 잰 [rise, drop]
  // '위험'은 내린다는 뜻이 아니라 양쪽으로 크게 움직인다는 뜻이다. 그래서 규칙도 '팔기'가 아니라 '적게 사기'다
  const ZONES = [{ key: "risk", rise: 0.26, drop: 0.33, up: 0.52, late: [0.26, 0.20] }, { key: "edge", rise: 0.10, drop: 0.13, up: 0.65, late: [0.09, 0.11] }, { key: "calm", rise: 0.05, drop: 0.07, up: 0.65, late: [0.03, 0.06] }];
  function mood(market) {
    if (!market) return null;
    const last = k => { const xs = (market[k] || []).filter(v => v > 0); return { xs, now: xs[xs.length - 1], day: xs.length > 1 ? xs[xs.length - 1] / xs[xs.length - 2] - 1 : null }; };
    const spy = last("spy"), qqq = last("qqq"), vix = last("vix").now || 0;
    if (qqq.xs.length < 200) return null;
    const line = qqq.xs.slice(-200).reduce((s, v) => s + v, 0) / 200, gap = qqq.now / line - 1, main = spy.now ? spy : qqq, down = 1 - main.now / Math.max(...main.xs);
    const key = vix >= MOOD.vix ? "fear" : main.day <= -MOOD.move ? "fall" : main.day >= MOOD.move ? "rise" : Math.abs(gap) < MOOD.edge ? "edge" : gap < 0 ? "below" : down <= 0.01 ? "top" : "above";
    // toRisk, toCalm = 평균이 그대로라고 볼 때 옆 구간까지 남은 등락
    const to = edge => (1 + edge) / (1 + gap) - 1;
    return { key, vix, gap, day: main.day, down, line, now: qqq.now, zone: ZONES[gap <= -MOOD.edge ? 0 : gap < MOOD.edge ? 1 : 2].key, toRisk: to(-MOOD.edge), toCalm: to(MOOD.edge) };
  }

  // ── 위기: S&P500이 고점에서 얼마나 빠졌나 ──
  // 위기용 현금을 셋으로 나눠 −20, −30, −40%에서 한 번씩 산다. 1993년 이후 네 번의 위기에서 한 번에 산 것보다 도중에 덜 빠졌다.
  // 나스닥100은 닷컴 때 5년 뒤에도 반토막이라 쓰지 않는다
  const CRISIS = [0.2, 0.3, 0.4];
  function crisisState(market) {
    const xs = ((market && market.spy) || []).map((c, i) => ({ d: market.d[i], c })).filter(x => x.c > 0);
    if (!xs.length) return null;
    const top = xs.reduce((a, x) => x.c >= a.c ? x : a), now = xs[xs.length - 1];
    const down = 1 - now.c / top.c, levels = CRISIS.map(p => ({ p, price: top.c * (1 - p), hit: now.c <= top.c * (1 - p) }));
    return { date: now.d, price: now.c, peak: top.c, peakDate: top.d, down, levels, stage: levels.filter(x => x.hit).length };
  }

  // ── 수량: "틀렸을 때 계좌의 risk만큼만 잃는" 주수 ──
  function sizeFor({ account, risk, price, stop, size = 1 }) {
    const perShare = price - stop;
    if (!(account > 0) || !(perShare > 0)) return null;
    const cash = Math.min(account * risk * size / perShare * price, account);
    const exact = Math.floor(cash / price * 100) / 100;   // 소수점 거래 0.01주 단위
    const qty = exact >= 1 ? Math.floor(exact) : exact;
    return { qty, exact, cost: qty * price, weight: qty * price / account, loss: qty * perShare, lossPct: qty * perShare / account };
  }
  // 살 계획: 다 샀는데 손절선에서 끝나도 계좌의 risk만큼만 잃는 가장 큰 수량을 셋으로 나눈다. 2주도 안 되면 1주를 한 번에 산다(손절선 ATR×3)
  // steps = [{ k: 몇 차, qty, price: 1차는 지금 가격, 2차부터는 이 아래로 마감하면 }]. cap = 계좌에서 차지하는 몫 (주식 수로 자르기 전)
  function buyPlan({ account, risk, price, atr, size = 1 }) {
    const one = sizeFor({ account, risk, size, price, stop: price - RULES.stopATR * atr });
    if (!one) return null;
    const line = k => lineOf(price, atr, k), low = line(SPLIT.parts.length), sum = (qs, less) => qs.reduce((s, q, k) => s + q * (line(k) - less), 0);
    const avg = price - (SPLIT_STOP - SPLIT_LOSS) * atr, most = Math.min(account * risk * size / (SPLIT_LOSS * atr), account / avg);
    const unit = one.exact < 1 ? 100 : 1, over = qs => sum(qs, low) > account * risk * size || sum(qs, 0) > account;   // 1주를 못 사는 계좌면 0.01주 단위
    let n = Math.floor(most * unit) + 1;
    while (n > 1 && over(splitQty(n / unit))) n--;
    const split = n > 1 && low > 0, qs = split ? splitQty(n / unit) : [low > 0 && unit === 1 ? 1 : one.qty], pos = open(price, atr, { split }), cost = sum(qs, 0), loss = sum(qs, pos.stop);
    return { split, pos, steps: qs.map((qty, k) => ({ k: k + 1, qty, price: line(k) })).filter(x => x.qty > 0), qty: split ? n / unit : qs[0],
      cost, weight: cost / account, loss, lossPct: loss / account, danger: sum(qs, emergencyOf(pos)), cap: low > 0 ? most * avg / account : one.weight };
  }
  // 지수: 똑같이 셋으로 나눠 한 달에 한 번씩. from = 처음 살 날, steps = [{ k, qty, on: 살 날 }]
  const monthlyPlan = (qty, from) => splitQty(qty, "index").map((q, k) => ({ k: k + 1, qty: q, on: ahead(from, MONTHLY * k) })).filter(x => x.qty > 0);
  function indexWeight(risk, full) {
    return Math.min(1, risk * RULES.indexRiskMultiple / RULES.indexStress) * (full ? 1 : 0.5);
  }

  // ── 과거 검증 ─────────────────────────────────────────
  // i일 종가에 결정해 다음날 시가부터 규칙대로 사고판 기록. parts = 차례대로 살 몫, [1]이면 한 번에. end = 다 판 날(아직이면 0)
  function walk(b, i, parts = [1]) {
    const first = b.o[i + 1], from = i + 1;
    if (!(b.atr[i] > 0) || !(first > 0)) return null;
    const p = open(first, b.atr[i], { split: parts.length > 1 }), w = { p, buys: [], left: 0, paid: 0, got: 0, peak: 0, end: 0 };
    const buy = j => { const part = parts[w.buys.length]; w.buys.push({ i: j, px: b.o[j], part }); w.left += part; w.paid += part * b.o[j]; if (w.buys.length > 1) rebase(p, w.paid / add(w.buys, x => x.part)); };
    const sell = (px, part = 1) => { const q = w.left * part; w.got += q * px; w.left -= q; };
    buy(from);
    for (let j = from; j < b.n; j++) {
      while (w.buys.length < parts.length && stepDue(b, j - 1, from, p, w.buys.length)) buy(j);
      if (j > from && b.toEarnings[j] === 0 && thinCushion(b, j - 1, p.entry)) sell(b.o[j], RULES.earningsCut);
      const ev = step(p, b.o[j], b.h[j], b.l[j], b.c[j], b.atr[j]);
      if (ev.emergency != null) { sell(ev.emergency); w.end = j; break; }
      if (ev.target != null) sell(ev.target, RULES.targetPart);
      w.peak = Math.max(w.peak, b.h[j] / p.entry - 1);
      if (ev.exit) { if (j + 1 < b.n) { sell(b.o[j + 1]); w.end = j + 1; } break; }
    }
    return w;
  }
  // 거래 하나의 결과. 아직 끝나지 않았으면 null. ret은 준비한 돈(다 살 계획이던 돈) 대비라서, 나눠 사다 만 돈은 0%로 친다
  function tradeFrom(b, i, parts) {
    const w = walk(b, i, parts);
    return w && w.end ? finish(b, { ...w, first: w.p.first, avg: w.p.entry, i, j: w.end, risk: (w.buys[0].part < 1 ? SPLIT_LOSS : RULES.stopATR) * w.p.atr / w.p.first }) : null;
  }
  const splitFrom = (b, i) => tradeFrom(b, i, SPLIT.parts);

  // 비교용: 예전 화면이 안내하던 규칙 (−8% 손절, +15% 절반 익절, 고점 −10%)
  function legacyTradeFrom(b, i) {
    const entry = b.o[i + 1];
    if (!(entry > 0)) return null;
    let left = 1, got = 0, hi = entry;
    for (let j = i + 1; j + 1 < b.n; j++) {
      hi = Math.max(hi, b.h[j]);
      const c = b.c[j], trail = hi * 0.9;
      if (c <= entry * 0.92 || (trail > entry && c <= trail)) return finish(b, { first: entry, avg: entry, paid: entry, got: got + left * b.o[j + 1], peak: hi / entry - 1, i, j: j + 1 });
      if (left === 1 && c >= entry * 1.15) { left = 0.5; got = 0.5 * b.o[j + 1]; }
    }
    return null;
  }

  function finish(b, { first, avg, paid, got, peak, i, j, risk = null }) {
    const ret = (got * (1 - RULES.fee) - paid * (1 + RULES.fee)) / first;
    const after = b.c.slice(j, j + 20);
    return {
      buy: b.d[i + 1], sell: b.d[j], days: j - i, ret, risk, peak,   // risk = 틀렸을 때 잃기로 한 폭, peak = 가장 많이 벌었던 순간 (둘 다 매수가 대비)
      // 손실로 판 뒤 20거래일 안에 매수가를 회복했나 (기간이 모자라면 판단 보류)
      regret: ret < 0 && after.length === 20 ? Math.max(...after) >= avg : null,
    };
  }

  // 최근 years년, 매일 샀다고 치고 규칙끼리 비교
  function replay(b, years, trade = splitFrom) {
    const i0 = startIndex(b, years), t = [];
    for (let i = i0; i < b.n - 1; i++) { const x = trade(b, i); if (x) t.push(x); }
    const share = (xs, f) => xs.length ? xs.filter(f).length / xs.length : null;
    const up = t.filter(x => x.peak >= 0.05);
    return {
      n: t.length,
      avg: t.length ? t.reduce((s, x) => s + x.ret, 0) / t.length : null,
      win: share(t, x => x.ret > 0),
      regret: share(t.filter(x => x.regret !== null), x => x.regret),
      flip: share(up, x => x.ret <= 0),    // 한때 +5% 이상이었다가 손실로 끝난 비율
      worst: t.length ? Math.min(...t.map(x => x.ret)) : null,
      worstR: t.length && t[0].risk ? Math.min(...t.map(x => x.ret / x.risk)) : null,
    };
  }

  function startIndex(b, years) {
    const t = new Date(b.d[b.n - 1] + "T00:00:00Z");
    t.setUTCFullYear(t.getUTCFullYear() - years);
    const from = t.toISOString().slice(0, 10);
    return Math.max(RULES.atrDays, b.d.findIndex(d => d >= from));
  }

  // 계좌 하나를 규칙대로 굴린 일별 자산(시작 = 1)과 지금 열려 있는 거래
  function account(b, years, risk) {
    const i0 = startIndex(b, years);
    let cash = 1, sh = 0, p = null, order = null, cur = null, buys = [], all = 0;   // all = 다 샀을 때의 주식 수
    const eq = [], trades = [];
    const buy = i => {
      const part = SPLIT.parts[buys.length], cost = all * part * b.o[i];
      sh += cost * (1 - RULES.fee) / b.o[i]; cash -= cost; buys.push({ part, px: b.o[i], i });
      if (buys.length > 1) rebase(p, add(buys, x => x.part * x.px) / add(buys, x => x.part));
    };
    const close = (px, i, why) => {
      cash += sh * px * (1 - RULES.fee); sh = 0; p = null;
      trades.push(Object.assign(cur, { sell: b.d[i], why, pnl: cash / cur.equity - 1 })); cur = null;
    };
    for (let i = i0; i < b.n; i++) {
      if (order === "sell") close(b.o[i], i, "stop");
      else if (order) {
        const e = b.o[i];
        p = open(e, order.atr, { split: true }); buys = []; all = Math.min(cash / e, cash * order.risk / (SPLIT_LOSS * order.atr));
        cur = { buy: b.d[i], entry: e, equity: cash };
        buy(i);
      } else if (p) {
        while (buys.length < SPLIT.parts.length && stepDue(b, i - 1, buys[0].i, p, buys.length)) buy(i);
        if (b.toEarnings[i] === 0 && thinCushion(b, i - 1, p.entry)) { const q = sh * RULES.earningsCut; cash += q * b.o[i] * (1 - RULES.fee); sh -= q; }
      }
      order = null;
      if (p) {
        const ev = step(p, b.o[i], b.h[i], b.l[i], b.c[i], b.atr[i]);
        if (ev.emergency != null) close(ev.emergency, i, "emergency");
        else {
          if (ev.target != null) { const q = sh * RULES.targetPart; cash += q * ev.target * (1 - RULES.fee); sh -= q; }
          if (ev.exit) order = "sell";
        }
      } else {
        const e = entryAt(b, i);
        if (e.ok) order = { atr: b.atr[i], risk: risk * e.size };
      }
      eq.push(cash + sh * b.c[i]);
    }
    return Object.assign(summary(eq), { d: b.d.slice(i0), eq, trades, open: cur });
  }

  // 지수형을 규칙대로 굴린 결과 (전액 투입 기준)
  function indexAccount(b, years) {
    const i0 = Math.max(startIndex(b, years), RULES.trendMA - 1);
    let cash = 1, sh = 0, order = indexFull(b, i0) ? 1 : 0.5;
    const eq = [];
    let switches = -1;   // 첫 매수는 비중 변경 횟수에서 뺀다
    for (let i = i0 + 1; i < b.n; i++) {
      if (order != null) {
        const px = b.o[i], total = cash + sh * px;
        const net = total - Math.abs(total * order - sh * px) * RULES.fee;
        sh = net * order / px; cash = net * (1 - order);
        order = null; switches++;
      }
      eq.push(cash + sh * b.c[i]);
      if (isMonthEnd(b, i) && i + 1 < b.n) {
        const want = indexFull(b, i) ? 1 : 0.5, now = sh * b.c[i] / eq[eq.length - 1];
        if ((want === 1) !== (now > 0.9)) order = want;
      }
    }
    return Object.assign(summary(eq), { d: b.d.slice(i0 + 1), eq, switches });
  }

  function hold(b, years, from) {
    const i0 = from == null ? startIndex(b, years) : b.d.indexOf(from);
    const eq = b.c.slice(i0).map(c => c / b.c[i0]);
    return Object.assign(summary(eq), { d: b.d.slice(i0), eq });
  }

  // 광고 사진용 주가 모양: 마지막 날부터 5거래일마다 하나씩 거슬러 잡은 종가. 상장한 지 얼마 안 됐으면 있는 만큼만
  const shape = (b, weeks = 24) => Array.from({ length: Math.min(weeks, Math.ceil(b.n / 5)) }, (_, k) => +b.c[b.n - 1 - 5 * k].toFixed(2)).reverse();

  // 두 종목이 최근 n거래일 동안 얼마나 같이 움직였나 (상관계수, 1이면 완전히 같이)
  function together(a, b, n = 90) {
    const at = new Map(b.d.map((d, i) => [d, i])), x = [], y = [];
    for (let i = Math.max(1, a.n - n); i < a.n; i++) {
      const j = at.get(a.d[i]);
      if (j > 0) { x.push(a.c[i] / a.c[i - 1] - 1); y.push(b.c[j] / b.c[j - 1] - 1); }
    }
    const mean = v => v.reduce((s, z) => s + z, 0) / v.length, mx = mean(x), my = mean(y);
    const dot = (u, mu, v, mv) => u.reduce((s, z, k) => s + (z - mu) * (v[k] - mv), 0);
    return x.length < 30 ? null : dot(x, mx, y, my) / Math.sqrt(dot(x, mx, x, mx) * dot(y, my, y, my));
  }

  // ── 3배 상품(TSL3): 살지 팔지는 원래 주식으로 본다 ──────────────
  // 1) 산 뒤 원래 주식의 최고 종가에서 10% 내려와 마감하면 전부 판다. 2) 산 가격보다 30% 오르면 절반을 판다. 3) 실적 발표 전 마지막 장에서, 아직 2)를 안 했으면 절반을 판다. 4) 한 상품에 계좌의 10%까지만.
  // 테슬라 2010~2026년 일봉으로 만든 3배 상품(비용 연 12% 가정)에 아무 날이나 사서 1년(사고파는 건 다음 날 시가, 수수료 0.1%):
  //   버티면 이익 38%, 반토막 40%, 잘 풀리면(상위 20%) +161%. 1)만 하면 37%, 1%, +52%, 평균 +39%. 2)까지 하면 48%, 1%, +48%, 평균 +22%. 3)까지 하면 49%, 1%, +43%, 평균 +21%
  // 1)은 이길 확률을 못 올리고 큰 손실만 막는다. 20% 넘게 벌다가 손해로 끝나는 일이 1)만 하면 35%, 2)까지 하면 17%라서 2)를 넣었다. 대신 평균 수익이 준다.
  // 30%에 전부 팔면 이기는 비율은 같고 평균이 +6%로 떨어진다. 50%로 늦추거나 본전으로 파는 가격을 올리는 방법은 나아지지 않았다. 규칙을 정할 때 안 본 유명한 종목 39개(1999~2026년)에서도 방향이 같았다
  // 3)은 이길 확률보다 흔들림을 줄인다. 65번의 실적 중 33번은 3배 상품이 하룻밤에 20% 넘게 움직였다
  // 고점 기준을 8~15%나 ATR 1~3배로 바꿔도, 2019년 이후만 봐도 결론은 같았다. 기한을 한 달로 끊으면 크게 오를 때를 놓쳐서 평균이 나빴다
  // 상장한 지 얼마 안 된 주식(스페이스X)은 신규 상장주 20개를 첫 500거래일 안에 사서 같은 계산을 했다. 버티면 이익 28%, 반토막 63%, 2)까지 하면 45%, 2%. 한 달 뒤 오른 비율은 42%
  const X3 = { times: 3, drop: 0.10, take: 0.30, cap: 0.10, cost: 0.12 / 252, hold: { win: 0.38, half: 0.40, best: 1.61 }, rule: { win: 0.49, half: 0.01, best: 0.43 },
    chip: { drop: 0.15, hold: { win: 0.56, half: 0.20, best: 1.11 }, rule: { win: 0.61, half: 0.01, best: 0.50 } },
    fresh: { up: 0.42, hold: { win: 0.28, half: 0.63, best: 0.93 }, rule: { win: 0.45, half: 0.02, best: 0.35 } } };
  // 반도체(SOXL)는 15%. 2001~2026년 반도체 ETF(SOXX)로 같은 계산을 하니 10%는 너무 일찍 팔려 평균 +8%, 15%는 +18%였고 세 기간(2001~, 2010~, 2019~) 모두 15%가 나았다. 20%는 반토막이 17%로 늘었다.
  // 30%에서 절반을 팔면 이익으로 끝나는 비율이 40%에서 61%로 는다(평균 +13%)
  const x3Rule = b => b.ticker === "SOXX" ? X3.chip : b.n < FRESH_DAYS ? { ...X3.fresh, drop: X3.drop } : X3;
  function x3Hold(b, date) {   // b = 원래 주식
    const k = b.d.findIndex(d => d >= date), from = k < 0 ? b.n : k, path = [];
    const { drop } = x3Rule(b);
    let top = b.c[Math.min(from, b.n - 1)], signal = null;
    const entry = top;
    for (let i = from; i < b.n && !signal; i++) {
      const line = top * (1 - drop);
      path.push({ stop: line });
      if (i > from && b.c[i] < line) signal = { date: b.d[i], close: b.c[i], line };
      else top = Math.max(top, b.c[i]);
    }
    return { from, entry, top, drop, stop: signal ? signal.line : top * (1 - drop), path, signal, days: Math.max(0, b.n - 1 - from) };
  }
  // 매일 3배로 다시 맞추기 때문에, 원래 주식이 오르내리는 만큼 조금씩 깎인다 (days일 동안의 비율)
  function x3Drag(b, days) {
    const r = Array.from({ length: Math.min(60, b.n - 1) }, (_, i) => Math.log(b.c[b.n - 1 - i] / b.c[b.n - 2 - i]));
    return Math.exp(-(X3.times * (X3.times - 1) / 2 * r.reduce((s, x) => s + x * x, 0) / r.length + X3.cost) * days);
  }
  const x3Move = (b, ratio, days) => ratio ** X3.times * x3Drag(b, days);              // 원래 주식이 ratio배가 되면 3배 상품은 몇 배
  const x3Need = (b, ratio, days) => (ratio / x3Drag(b, days)) ** (1 / X3.times);      // 3배 상품이 ratio배가 되려면 원래 주식은 몇 배
  function x3Odds(b, days = MONTH) {   // 아무 날이나 사서 days일 뒤 올라 있던 비율
    let up = 0, n = 0;
    for (let i = 0; i + days < b.n; i++, n++) {
      let v = 1;
      for (let j = i + 1; j <= i + days; j++) v *= Math.max(0, 1 + X3.times * (b.c[j] / b.c[j - 1] - 1) - X3.cost);
      if (v > 1) up++;
    }
    // 기록이 짧으면 몇 달의 흐름이 전부라, 신규 상장주의 값을 섞는다
    return b.n < FRESH_DAYS ? (up / days + MIX * X3.fresh.up) / (n / days + MIX) : up / n;
  }
  // 하루에 가장 크게 빠진 날
  const worstDay = b => b.c.reduce((w, c, i) => i && c / b.c[i - 1] - 1 < w.r ? { r: c / b.c[i - 1] - 1, d: b.d[i] } : w, { r: 0, d: "" });

  // ── 분할·병합: 1주가 몇 주가 됐나 ─────────────────────────────
  // x = 저장할 때 적어둔 그날 종가 ÷ 지금 받은 같은 날 종가. 주식이 나뉘면 야후가 지난 시세까지 고쳐서 두 값이 달라진다.
  // 그대로면 1, 10주로 나뉘면 10, 20주가 1주로 합쳐지면 0.05. 딱 떨어지지 않으면(회사가 갈라지는 분사 등) 0 = 알 수 없음
  function splitOf(x) {
    if (!(x > 0) || Math.abs(Math.log(x)) < 0.2) return 1;   // 가장 작은 분할이 5대 4(1.25배)다
    const big = Math.max(x, 1 / x), r = [1, 2, 3, 4].map(k => Math.round(big * k) / k).find(v => Math.abs(v / big - 1) < 0.004);
    return !r ? 0 : x > 1 ? r : 1 / r;
  }

  // ── 내 주식 하나: 지금 상태와 오늘 할 일 ──────────────────────
  // 화면(app.js)과 아침 알림(sw.js)이 같은 계산을 쓴다. 여기서는 할 일의 종류와 수량만 정하고, 문장은 app.js와 note.js가 붙인다
  const add = (xs, f) => xs.reduce((s, x) => s + f(x), 0);
  // 산 날(휴장일이면 그 앞 거래일)의 종가. 아직 그날 종가가 없으면 0
  const closeOn = (b, d) => d >= b.d[0] && d <= b.d[b.n - 1] ? b.c[b.d.filter(x => x <= d).length - 1] : 0;
  // 산 뒤 1주가 몇 주가 됐나. 그대로거나 산 가격을 이미 새 단위로 고쳤으면 1, 알 수 없으면 0
  function splitSince(h, b) {
    const c = closeOn(b, h.date), gap = x => Math.abs(Math.log(h.entry / x));
    return h.ref && c && gap(h.ref) < gap(c) ? splitOf(h.ref / c) : 1;
  }
  // 나눠 팔 수량. 1주면 나누지 않고, 소수점 보유면 0.01주 단위
  const partOf = (q, part) => !Number.isInteger(q) ? Math.floor(q * part * 100) / 100 : q > 1 ? Math.max(1, Math.round(q * part)) : 0;
  const thirdOf = q => partOf(q, RULES.targetPart);
  const halfOf = q => Number.isInteger(q) ? Math.floor(q / 2) : partOf(q, 0.5);

  // 목표에서 이익을 챙긴 매도만 고른다. 실적 전에 줄였거나 계획대로 덜어낸 건 빼야 목표에 닿았을 때 다시 알려준다. 화면의 가격은 반올림돼 있어서 0.5%는 봐준다
  const tookAt = (h, line, from) => h.sold.filter(s => s.date > h.restart && (s.price >= line * 0.995 || from && s.date >= from));

  // h = 보유 내역, t = {type, b, live}, u = 3배 상품의 원래 주식. far = 파는 가격까지 남은 비율
  // todo.kind: fix 수량 고치기 / date 매수일 넣기 / sell 전부 팔기 / late 지난 매도 신호 / touch 비상 주문 확인 / eve 실적 전 절반 / add 2차·3차 사기 / third 1/3 익절 / half 지수 절반 / refill 지수 다시 채우기
  //   gain 3배 상품이 30% 올라서 절반 / trim 실전 계획에서 정한 수량(h.keep)까지 줄이기
  function check(h, t, u, now = new Date()) {
    const v = { h, t, left: +(h.qty - add(h.sold, s => s.qty)).toFixed(4) };
    if (!t || !t.b) return v;
    const b = t.b, last = b.n - 1, todo = x => Object.assign(v, { todo: x });
    if (splitSince(h, b) !== 1) return todo({ kind: "fix" });
    // 오늘 산 종목은 어제 종가와 비교하면 안 되니 장중 참고가(없으면 매수가)로 본다
    v.px = h.date > b.d[last] ? (t.live ? t.live.price : h.entry) : b.c[last];
    v.cost = h.qty * h.entry;
    v.got = add(h.sold, s => s.qty * s.price);
    v.pl = v.got + v.left * v.px - v.cost;
    if (t.type === "lever") {
      const k = u && u.b, since = h.restart || h.date;
      if (!k) return v;
      if (!since) return todo({ kind: "date" });
      const c = k.c[k.n - 1], x = x3Hold(k, since), s = x.signal;
      const goal = (h.restart ? closeOn(b, h.restart) || b.c[last] : h.entry) * (1 + X3.take), hit = b.d.find((d, i) => d >= since && b.c[i] >= goal);   // 절반을 팔 가격과, 처음 닿은 날
      Object.assign(v, { u, x, goal, took: tookAt(h, goal, hit).length > 0,
        at: p => v.px * x3Move(k, p / c, 1),   // 원래 주식이 하루 만에 p가 되면 이 상품은 약 얼마
        risk: s ? 0 : v.left * v.px * Math.min(1, X3.times * Math.max(0, 1 - (x.stop - RULES.emergencyATR * k.atr[k.n - 1]) / c)), far: s ? null : Math.max(0, 1 - x.stop / c) });
      return todo(leverTodo(v, now) || trimTodo(v));
    }
    if (t.type === "index") {
      v.s = indexState(b);
      v.adds = monthlyOf(b, h, v.s);
      v.extra = add(v.adds, x => x.rest ? 0 : x.qty) * v.px * RULES.indexStress;   // 다음 달에 살 몫
      v.risk = v.left * v.px * RULES.indexStress + v.extra;
      return todo(indexTodo(v));
    }
    // '오늘부터 새로 관리'를 고른 주식은 그날 종가에 다시 산 것으로 보고 손절선을 잡는다. 손익은 실제 매수가 그대로
    const k = b.d.indexOf(h.restart);
    v.base = k < 0 ? h : { ...h, entry: b.c[k], date: shiftSession(h.restart, 1), first: 0 };
    v.m = v.base.date ? manage(b, v.base) : null;
    if (!v.m) return todo({ kind: "date" });
    const gains = tookAt(h, v.m.target, v.m.targetDate);
    v.took = gains.length > 0;
    v.size = v.left + add(gains, s => s.qty);          // 이익을 챙기기 전의 수량
    v.adds = v.m.adds;
    v.end = v.got + v.left * v.m.stop - v.cost;        // 손절선에서 끝났을 때 손익
    v.extra = add(v.adds, x => x.qty * Math.max(0, Math.min(v.px, x.line) - v.m.emergency));   // 빠지는 길에 살 2차, 3차
    v.risk = v.m.signal ? 0 : v.left * Math.max(0, v.px - v.m.emergency) + v.extra;
    v.far = v.m.signal ? null : Math.max(0, 1 - v.m.stop / v.px);
    return todo(stockTodo(v, now) || trimTodo(v));
  }
  function leverTodo({ h, t, u, x, px, left, goal, took }, now) {
    const b = t.b, last = b.n - 1, k = u.b, seen = k.d[k.n - 1], s = x.signal, D = k.earnings, e = D > seen && lastChance(D, t.us), cut = halfOf(left);
    if (s) return { kind: seen < (t.us ? shiftSession(s.date, 1) : londonAfter(s.date)) ? "sell" : "late", qty: left };   // 신호 뒤로 파는 장(런던, SOXL은 미국)이 한 번도 안 열렸으면 아직 '오늘 팔 것'이다
    if (cut && e && !took && shiftSession(seen, 1) >= e.day && +now < e.close && h.eve !== D && h.date < e.day && h.restart < e.day && !h.sold.some(y => y.date === e.day)) return { kind: "eve", qty: cut, date: e.day };
    if (cut && px >= goal && !took && !h.kept) return { kind: "gain", qty: cut, price: goal, isNew: b.c[last - 1] < goal && seen <= b.d[last] };
    return null;
  }
  const trimTodo = ({ h, left }) => h.keep > 0 && left - h.keep > 0.005 ? { kind: "trim", qty: +(left - h.keep).toFixed(4) } : null;
  function stockTodo({ h, t, m, left, took, size }, now) {
    const b = t.b, last = b.n - 1, s = m.signal, D = b.earnings, cut = halfOf(left), part = thirdOf(size);
    if (s) return { kind: s.date < b.d[last] ? "late" : "sell", qty: left };   // 하루 이상 지난 신호는 이미 팔았을 수도 있다
    if (t.live && t.live.price <= m.emergency) return { kind: "touch", qty: left, price: m.emergency };
    // 다음 거래일 마감 뒤에 실적이 나온다. 쿠션이 얇으면 발표 전에 절반을 줄인다
    if (cut && b.toEarnings[last] === 1 && +now < lastChance(D, true).close && h.eve !== D && h.date < D && h.restart < D && !h.sold.some(x => x.date === D) && thinCushion(b, last, m.entry)) return { kind: "eve", qty: cut, date: D };
    return addTodo(m.adds) || (m.targetHit && part && !took && !h.kept ? { kind: "third", qty: part, price: m.target, date: m.targetDate } : null);
  }
  // 두 칸을 한꺼번에 내려왔으면 같이 산다. isNew = 오늘 처음 알리는 것
  function addTodo(adds) {
    const due = adds.filter(x => x.due);
    return due.length ? { kind: "add", qty: +add(due, x => x.qty).toFixed(4), steps: due.map(x => x.k), line: due[due.length - 1].line, isNew: due.some(x => x.isNew) } : null;
  }
  // 계좌에 맞는 한도(달러): one 한 종목이 틀렸을 때 잃는 돈, index 지수 하나에 넣는 돈, all 모든 주식이 한꺼번에 최악일 때 잃는 돈.
  // 3배 상품은 계좌의 10%만 넣어도 최악이면 4%쯤 잃는다. 하나를 세 종목치로 쳐서 갖고 있는 수(levers, 셋까지)만큼 all을 넓힌다
  const limitsOf = (account, risk, levers = 0) => ({ one: account * risk * 1.5, index: account * indexWeight(risk, true) * 1.2, all: account * risk * (RULES.indexRiskMultiple + X3.times * Math.min(3, levers)) });
  // 한 종목을 (앞으로 살 몫까지 다 산 다음) 손절선에서 팔았을 때 잃는 돈
  const stakeOf = (v, adds = v.adds) => v.m.r * v.size + add(adds, x => x.qty * (x.line - v.m.stop));
  // 더 사면 한도를 넘는 나눠 사기는 쉰다. paused = "one" 그 종목만 너무 많아진다(더 안 살 테니 위험에서도 뺀다), "all" 계좌 전체가 한도를 넘었다
  function hush(xs, lim) {
    if (!lim || !(lim.all > 0)) return xs;
    const adding = xs.filter(v => v.adds && v.adds.some(x => !x.rest)), rest = (v, why) => { v.paused = why; if (v.todo && v.todo.kind === "add") v.todo = null; };
    for (const v of adding) if (v.s ? (v.left + add(v.adds, x => x.qty)) * v.px > lim.index : stakeOf(v) > lim.one) { rest(v, "one"); v.risk -= v.extra; }
    if (add(xs, v => v.risk || 0) > lim.all) for (const v of adding) if (!v.paused) rest(v, "all");
    return xs;
  }
  // 지수: 마지막으로 산 날부터 21거래일마다 한 번씩. 산 뒤에 월말 판정이 '절반만'으로 바뀌면 다시 좋아질 때까지 쉰다. on = 살 날
  function monthlyOf(b, h, s) {
    const since = h.last || h.date, last = b.d[b.n - 1], from = b.d.findIndex(d => d >= since), seen = !since || from < 0 ? 0 : b.n - from, rest = !s.full && s.since > h.date;
    return (h.plan || []).map((qty, x) => ({ k: x + 2, qty })).filter(x => x.qty > 0).map((x, j) => {
      const wait = MONTHLY * (j + 1) - seen;   // 앞으로 더 지나야 할 종가 수
      return { ...x, on: ahead(seen ? last : since, Math.max(0, wait) + (seen ? 1 : 0)), rest, due: wait <= 0 && !rest, isNew: wait === 0 || s.since === last };
    });
  }
  // 나눠 사는 중이면 다음 차례만, 아니면 월말 판정이 바뀌었는데 아직 처리하지 않은 경우만
  function indexTodo({ h, s, left, adds }) {
    if (adds.length) return addTodo(adds.slice(0, 1));
    if (!s.since || h.date > s.since || (h.done || "") >= s.since) return null;
    const sold = add(h.sold, x => x.qty), half = halfOf(left);
    if (!s.full && half && !h.sold.some(x => x.date > s.since)) return { kind: "half", qty: half };
    return s.full && sold ? { kind: "refill", qty: sold } : null;
  }

  // ── 왜 움직였나: 그날 등락 = 시장 몫 + 종목 몫 ─────────────────────
  // 시장 몫 = 시장 등락 × 그전 1년 동안 시장이 1% 움직일 때 이 종목이 움직인 폭. 시장은 S&P500과 나스닥100 중 이 종목과 더 비슷하게 움직인 쪽이다.
  // z = 종목 몫이 평소 종목 몫의 몇 배인가. 2를 넘으면 뉴스를 찾아볼 만한 날이다
  const FORCE = { days: 250, min: 60, big: 2 };
  function force(b, market, i = b.n - 1) {
    if (!market || i < FORCE.min + 1) return null;
    const own = k => b.c[k] / b.c[k - 1] - 1, from = Math.max(1, i - FORCE.days);
    let best = null;
    for (const key of ["spy", "qqq"]) {
      const m = b[key] ??= align(b.d, market.d, market[key] || []), mv = k => m[k] > 0 && m[k - 1] > 0 ? m[k] / m[k - 1] - 1 : null;
      const xs = [], ys = [];
      for (let k = from; k < i; k++) { const x = mv(k); if (x != null) { xs.push(x); ys.push(own(k)); } }
      const now = mv(i), n = xs.length;
      if (now == null || n < FORCE.min) continue;
      const mx = add(xs, x => x) / n, my = add(ys, y => y) / n;
      let xx = 0, xy = 0, yy = 0;
      for (let k = 0; k < n; k++) { xx += (xs[k] - mx) ** 2; yy += (ys[k] - my) ** 2; xy += (xs[k] - mx) * (ys[k] - my); }
      const fit = xx > 0 && yy > 0 ? xy / Math.sqrt(xx * yy) : 0, beta = xx > 0 ? xy / xx : 0;
      if (!best || fit > best.fit) best = { fit, beta, mk: beta * now, sd: Math.sqrt(Math.max(0, yy - beta * xy) / (n - 2)) };
    }
    if (!best) return null;
    const r = own(i);
    return { d: b.d[i], r, mk: best.mk, own: r - best.mk, z: best.sd > 0 ? (r - best.mk) / best.sd : 0, beta: best.beta };
  }

  // 런던증시 휴장일 (평일만). 해마다 이어 적으면 된다
  const LONDON_OFF = new Set(["2026-12-25", "2026-12-28", "2027-01-01", "2027-03-26", "2027-03-29", "2027-05-03", "2027-05-31", "2027-08-30", "2027-12-27", "2027-12-28",
    "2028-01-03", "2028-04-14", "2028-04-17", "2028-05-01", "2028-05-29", "2028-08-28", "2028-12-25", "2028-12-26"]);
  const isLondon = d => new Date(d + "T00:00:00Z").getUTCDay() % 6 !== 0 && !LONDON_OFF.has(d);
  const londonAfter = d => { do d = new Date(Date.parse(d) + 864e5).toISOString().slice(0, 10); while (!isLondon(d)); return d; };   // d 다음으로 런던장이 열리는 날
  const londonBy = d => { while (!isLondon(d)) d = new Date(Date.parse(d) - 864e5).toISOString().slice(0, 10); return d; };            // d까지 마지막으로 런던장이 열리는 날
  const LONDON_HOUR = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "2-digit", hourCycle: "h23" });
  const londonAt = (d, hm) => { const t = Date.parse(`${d}T${hm}:00Z`); return +LONDON_HOUR.format(t) === +hm.slice(0, 2) ? t : t - 36e5; };   // 런던 시각을 실제 시점(ms)으로
  const isHalf = d => /-12-(24|31)$/.test(d);   // 12시 30분에 일찍 닫는 날
  // D일 미국장이 끝난 뒤 실적이 나올 때, 그 전에 팔 수 있는 마지막 장. us = 미국 상품, 아니면 런던 상품
  const lastChance = (D, us) => us ? { day: D, open: nyTime(D, 9, 30), close: nyTime(D, EARLY.has(D) ? 13 : 16) } : (d => ({ day: d, open: londonAt(d, "08:00"), close: londonAt(d, isHalf(d) ? "12:30" : "16:30") }))(londonBy(D));
  // 런던장(현지 8시~16시 30분)이 열려 있는지, 아니면 다음에 언제 열리는지
  function london(now) {
    const f = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
    const at = t => { const p = Object.fromEntries(f.formatToParts(t).map(x => [x.type, x.value])); return { date: `${p.year}-${p.month}-${p.day}`, min: p.hour * 60 + +p.minute }; };
    const n = at(now), open = isLondon(n.date) && n.min >= 480 && n.min < (isHalf(n.date) ? 750 : 990);
    return { open, nextOpen: new Date(londonAt(isLondon(n.date) && n.min < 480 ? n.date : londonAfter(n.date), "08:00")) };
  }

  function summary(eq) {
    let peak = -Infinity, mdd = 0;
    for (const x of eq) { peak = Math.max(peak, x); mdd = Math.min(mdd, x / peak - 1); }
    return { total: eq[eq.length - 1] / eq[0] - 1, mdd };
  }

  return {
    RULES, SPLIT, SPLIT_STOP, SPLIT_LOSS, MONTHLY, WAYS, SIGNALS, PROFILES, lineOf, splitQty, restOf, buyPlan, monthlyPlan, freshOdds, walk, splitFrom, splitOf, closeOn, splitSince, thirdOf, halfOf, check, limitsOf, stakeOf, hush, FORCE, force, worstDay, prepare, shape, sma, atr, open, step, stageOf, emergencyOf, manage, thinCushion, indexState, entryState, entryAt, together,
    upOdds, winOdds, positionOdds, backOdds, FRESH_BACK, FRESH_BACK_SPLIT, dropOdds, jumpOdds, recommendable, pick, pickBig, NIGHT, nightScore, pickNight, NIGHT_BIG, pickNightBig, YEARS3_BIG, FEE, LEVER, lever, reach, aims, cloud, adx, chartView, MOOD, ZONES, mood, nightPlan, YEARS3, crisisState, kindOf, X3, x3Rule, x3Hold, x3Move, x3Need, x3Odds, isLondon, london, lastChance, sizeFor, indexWeight, tradeFrom, legacyTradeFrom, replay, account, indexAccount, hold, isSession, shiftSession,
  };
});
