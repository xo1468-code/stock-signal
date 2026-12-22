/* 매매 규칙 엔진.
 *
 * 규칙은 전부 이 파일에만 있다. 화면의 안내(manage)와 과거 검증(replay, account)이
 * 같은 step()을 쓰므로 "검증한 규칙"과 "안내하는 규칙"이 어긋날 수 없다.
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
    indexRiskMultiple: 10 // 하락장 한 번에 감수할 계좌 손실 = 1회 위험 × 10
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

  function prepare(bars) {
    return Object.assign({}, bars, {
      n: bars.c.length,
      atr: atr(bars),
      maEntry: sma(bars.c, RULES.entryMA),
      maTrend: sma(bars.c, RULES.trendMA),
    });
  }

  // ── 단계형 (개별주) ───────────────────────────────────
  // 새 포지션. atrAtEntry는 매수 직전 확정 종가까지의 ATR.
  function open(entry, atrAtEntry, own = {}) {
    const stop = own.stop > 0 && own.stop < entry ? own.stop : entry - RULES.stopATR * atrAtEntry;
    const r = entry - stop;
    return {
      entry, r, stop, atr: atrAtEntry, initialStop: stop,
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

  // 보유 중인 포지션을 매수일부터 마지막 확정 종가까지 굴려 지금 상태를 구한다.
  function manage(b, h) {
    const entry = +h.entry;
    let i0 = h.date ? b.d.findIndex(d => d >= h.date) : b.n;
    if (i0 < 0) i0 = b.n;                       // 아직 확정 종가가 없는 오늘 매수
    const a = b.atr[Math.max(0, i0 - 1)] ?? b.atr.find(v => v != null);
    if (!(entry > 0) || !(a > 0)) return null;
    const p = open(entry, a, { stop: +h.stop, target: +h.target });
    const path = [];
    let signal = null, targetDate = null;
    for (let i = i0; i < b.n; i++) {
      const before = p.stop, em = emergencyOf(p), st = stageOf(p);
      const ev = step(p, b.o[i], b.h[i], b.l[i], b.c[i], b.atr[i]);
      if (ev.target != null) targetDate = b.d[i];
      path.push({ d: b.d[i], stop: ev.exit ? p.stop : before });
      if (ev.emergency != null) { signal = { type: "emergency", date: b.d[i], line: em, close: b.c[i], stage: st }; break; }
      if (ev.exit) { signal = { type: "exit", date: b.d[i], line: p.stop, close: b.c[i], stage: stageOf(p) }; break; }
    }
    const raised = +h.stop >= entry ? +h.stop : 0;
    if (!signal && raised > p.stop) {
      p.stop = raised;
      const last = b.n - 1;
      if (i0 <= last && b.c[last] < raised) signal = { type: "exit", date: b.d[last], line: raised, close: b.c[last], stage: stageOf(p) };
    }
    return {
      entry, r: p.r, stop: p.stop, initialStop: p.initialStop, emergency: emergencyOf(p),
      target: p.target, targetHit: p.targetHit, targetDate, top: p.top,
      stage: stageOf(p), signal, path, days: b.n - i0, from: i0,
    };
  }

  // ── 지수형 (ETF): 월말 종가가 200일선 아래면 절반, 위면 전량 ──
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

  function indexState(b) {
    const last = b.n - 1, ends = [];
    for (let i = 0; i <= last; i++) if (b.maTrend[i] != null && isMonthEnd(b, i)) ends.push(i);
    const full = i => b.c[i] > b.maTrend[i];
    let k = ends.length - 1;
    const now = k < 0 ? true : full(ends[k]);
    while (k > 0 && full(ends[k - 1]) === now) k--;
    let next = b.d[last];
    if (isMonthEnd(b, last)) next = shiftSession(next, 1);
    while (shiftSession(next, 1).slice(0, 7) === next.slice(0, 7)) next = shiftSession(next, 1);
    return {
      full: now,
      decidedOn: ends.length ? b.d[ends[ends.length - 1]] : null,
      since: k < 0 ? null : b.d[ends[k]],   // 지금 상태가 시작된 월말
      nextCheck: next,
      line: b.maTrend[last],
      gap: b.maTrend[last] ? b.c[last] / b.maTrend[last] - 1 : null,
    };
  }

  // ── 지금 사도 되는 구간인지, 정상 수량인지 ──
  function entryState(b) {
    const i = b.n - 1, short = b.maTrend[i] == null;
    const weak = short || b.c[i] < b.maTrend[i];
    return {
      ok: b.maEntry[i] != null && b.c[i] > b.maEntry[i],
      size: weak ? RULES.weakSize : 1,
      short, weak, ma: b.maEntry[i], trend: b.maTrend[i],
      atrPct: b.atr[i] / b.c[i],
    };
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
  function indexWeight(risk, full) {
    return Math.min(1, risk * RULES.indexRiskMultiple / RULES.indexStress) * (full ? 1 : 0.5);
  }

  // ── 과거 검증 ─────────────────────────────────────────
  // i일 종가에 결정해 다음날 시가에 샀을 때 거래 하나의 결과
  function tradeFrom(b, i) {
    const entry = b.o[i + 1];
    if (!(b.atr[i] > 0) || !(entry > 0)) return null;
    const p = open(entry, b.atr[i]);
    let left = 1, got = 0, hi = entry;
    const done = (px, j) => finish(b, entry, got + left * px, hi, i, j, p.r / entry);
    for (let j = i + 1; j < b.n; j++) {
      const ev = step(p, b.o[j], b.h[j], b.l[j], b.c[j], b.atr[j]);
      if (ev.emergency != null) return done(ev.emergency, j);
      if (ev.target != null) { got += RULES.targetPart * ev.target; left -= RULES.targetPart; }
      hi = Math.max(hi, b.h[j]);
      if (ev.exit) return j + 1 < b.n ? done(b.o[j + 1], j + 1) : null;
    }
    return null; // 아직 끝나지 않은 거래
  }

  // 비교용: 예전 화면이 안내하던 규칙 (−8% 손절, +15% 절반 익절, 고점 −10%)
  function legacyTradeFrom(b, i) {
    const entry = b.o[i + 1];
    if (!(entry > 0)) return null;
    let left = 1, got = 0, hi = entry;
    for (let j = i + 1; j + 1 < b.n; j++) {
      hi = Math.max(hi, b.h[j]);
      const c = b.c[j], trail = hi * 0.9;
      if (c <= entry * 0.92 || (trail > entry && c <= trail)) return finish(b, entry, got + left * b.o[j + 1], hi, i, j + 1);
      if (left === 1 && c >= entry * 1.15) { left = 0.5; got = 0.5 * b.o[j + 1]; }
    }
    return null;
  }

  function finish(b, entry, proceeds, hi, i, j, risk = null) {
    const ret = (proceeds * (1 - RULES.fee) - entry * (1 + RULES.fee)) / entry;
    const after = b.c.slice(j, j + 20);
    return {
      buy: b.d[i + 1], sell: b.d[j], days: j - i, ret, risk,   // risk = 첫 손절폭(매수가 대비)
      peak: hi / entry - 1,
      // 손실로 판 뒤 20거래일 안에 매수가를 회복했나 (기간이 모자라면 판단 보류)
      regret: ret < 0 && after.length === 20 ? Math.max(...after) >= entry : null,
    };
  }

  // 최근 years년, 매일 샀다고 치고 파는 규칙만 비교
  function replay(b, years, trade = tradeFrom) {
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
    let cash = 1, sh = 0, p = null, order = null, cur = null;
    const eq = [], trades = [];
    const close = (px, i, why) => {
      cash += sh * px * (1 - RULES.fee); sh = 0; p = null;
      trades.push(Object.assign(cur, { sell: b.d[i], why, pnl: cash / cur.equity - 1 })); cur = null;
    };
    for (let i = i0; i < b.n; i++) {
      if (order === "sell") close(b.o[i], i, "stop");
      else if (order) {
        const e = b.o[i], w = Math.min(1, order.risk / (RULES.stopATR * order.atr / e));
        p = open(e, order.atr);
        cur = { buy: b.d[i], entry: e, equity: cash };
        sh = cash * w * (1 - RULES.fee) / e; cash -= cash * w;
      }
      order = null;
      if (p) {
        const ev = step(p, b.o[i], b.h[i], b.l[i], b.c[i], b.atr[i]);
        if (ev.emergency != null) close(ev.emergency, i, "emergency");
        else {
          if (ev.target != null) { const q = sh * RULES.targetPart; cash += q * ev.target * (1 - RULES.fee); sh -= q; }
          if (ev.exit) order = "sell";
        }
      } else if (b.maEntry[i] != null && b.c[i] > b.maEntry[i]) {
        const weak = b.maTrend[i] == null || b.c[i] < b.maTrend[i];
        order = { atr: b.atr[i], risk: risk * (weak ? RULES.weakSize : 1) };
      }
      eq.push(cash + sh * b.c[i]);
    }
    return Object.assign(summary(eq), { d: b.d.slice(i0), eq, trades, open: cur });
  }

  // 지수형을 규칙대로 굴린 결과 (전액 투입 기준)
  function indexAccount(b, years) {
    const i0 = Math.max(startIndex(b, years), RULES.trendMA - 1);
    let cash = 1, sh = 0, order = b.c[i0] > b.maTrend[i0] ? 1 : 0.5;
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
        const want = b.c[i] > b.maTrend[i] ? 1 : 0.5, now = sh * b.c[i] / eq[eq.length - 1];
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

  function summary(eq) {
    let peak = -Infinity, mdd = 0;
    for (const x of eq) { peak = Math.max(peak, x); mdd = Math.min(mdd, x / peak - 1); }
    return { total: eq[eq.length - 1] / eq[0] - 1, mdd };
  }

  return {
    RULES, prepare, sma, atr, open, step, stageOf, emergencyOf, manage, indexState, entryState,
    sizeFor, indexWeight, tradeFrom, legacyTradeFrom, replay, account, indexAccount, hold, isSession, shiftSession,
  };
});
