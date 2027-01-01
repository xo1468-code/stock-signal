// 실행: node --test tests/engine.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const E = require("../static/engine.js");

// 하루 흔들림(ATR)이 정확히 1인 평평한 100달러짜리 종목. 뒤에 원하는 봉을 붙여 쓴다.
// 100에 샀을 때의 손절선, 비상 주문, 1차 목표 — RULES의 숫자를 고쳐도 검사가 그대로 통하게 여기서 계산한다
const R = E.RULES;
const STOP = 100 - R.stopATR, EMERGENCY = STOP - R.emergencyATR, TARGET = 100 + R.targetR * R.stopATR, DIP = (STOP + EMERGENCY) / 2;
const net = sell => (sell * (1 - R.fee) - 100 * (1 + R.fee)) / 100;
function flat(days, extra = []) {
  const b = { d: [], o: [], h: [], l: [], c: [] };
  let d = "2025-01-01";
  const add = ([o, h, l, c]) => { d = E.shiftSession(d, 1); b.d.push(d); b.o.push(o); b.h.push(h); b.l.push(l); b.c.push(c); };
  for (let i = 0; i < days; i++) add([100, 100.5, 99.5, 100]);
  extra.forEach(add);
  return E.prepare(b);
}
const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) < tol, `${a} ≈ ${b}`);

// 재현 가능한 가짜 시세
function randomBars(seed, n = 900) {
  let s = seed; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const b = { d: [], o: [], h: [], l: [], c: [] }; let p = 100, d = "2020-01-01";
  for (let i = 0; i < n; i++) {
    const o = p * (1 + (rnd() - 0.5) * 0.03), c = o * (1 + (rnd() - 0.488) * 0.07);
    d = E.shiftSession(d, 1); b.d.push(d); b.o.push(o); b.c.push(c);
    b.h.push(Math.max(o, c) * (1 + rnd() * 0.02)); b.l.push(Math.min(o, c) * (1 - rnd() * 0.02)); p = c;
  }
  return E.prepare(b);
}

test("장중에 손절선을 깨도 종가가 회복하면 팔라고 하지 않는다", () => {
  const b = flat(30, [[100, 100.2, DIP, STOP + 0.1]]);
  const m = E.manage(b, { entry: 100, date: b.d[30] });
  near(m.stop, STOP);
  assert.equal(m.signal, null);
});

test("종가가 손절선 아래면 매도 신호가 뜨고 그날에 멈춘다", () => {
  const b = flat(30, [[100, 100.2, DIP, STOP - 0.1], [STOP, 101, STOP, 101]]);
  const m = E.manage(b, { entry: 100, date: b.d[30] });
  assert.equal(m.signal.type, "exit");
  assert.equal(m.signal.date, b.d[30]);
  assert.equal(m.stage, 1);
});

test("1차 목표에 닿으면 손절선이 본전으로 올라가 손실로 끝나지 않는다", () => {
  const b = flat(30, [[100, TARGET + 0.2, 99.8, 100.8], [100.8, 101, 99.7, 99.9], [100.5, 100.6, 99.5, 100]]);
  const m = E.manage(b, { entry: 100, date: b.d[30] });
  assert.equal(m.targetHit, true);
  assert.equal(m.targetDate, b.d[30]);
  near(m.stop, 100 * (1 + 2 * R.fee));     // 본전 + 왕복 수수료
  assert.equal(m.signal.date, b.d[31]);    // 99.9로 마감 → 본전선 이탈
  const t = E.tradeFrom(b, 29);            // 같은 거래를 검증 쪽에서: 일부는 목표가, 나머지는 다음날 시가 100.5에 매도
  near(t.ret, net(R.targetPart * TARGET + (1 - R.targetPart) * 100.5));
  assert.ok(t.ret > 0);
});

test("추적 손절선은 올라가기만 한다", () => {
  for (let seed = 1; seed <= 20; seed++) {
    const b = randomBars(seed);
    for (let i = 60; i < 800; i += 97) {
      const { path } = E.manage(b, { entry: b.o[i], date: b.d[i] });
      for (let k = 1; k < path.length; k++) assert.ok(path[k].stop >= path[k - 1].stop - 1e-9);
    }
  }
});

test("장중 폭락은 비상 주문 가격에, 갭 하락이면 더 나쁜 시가에 팔린다", () => {
  near(E.tradeFrom(flat(30, [[100, 100, 100, 100], [99, 99, EMERGENCY - 1, 98]]), 29).ret, net(EMERGENCY));
  const gap = EMERGENCY - 5;
  near(E.tradeFrom(flat(30, [[100, 100, 100, 100], [gap, gap + 1, gap - 1, gap]]), 29).ret, net(gap));
});

test("화면 안내의 매도일과 과거 검증의 매도일은 항상 같다", () => {
  let checked = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const b = randomBars(seed);
    for (let i = 20; i < b.n - 1; i += 13) {
      const t = E.tradeFrom(b, i), m = E.manage(b, { entry: b.o[i + 1], date: b.d[i + 1] });
      const sell = !m.signal ? null : m.signal.type === "emergency" ? m.signal.date : b.d[b.d.indexOf(m.signal.date) + 1] ?? null;
      assert.equal(t ? t.sell : null, sell);
      checked++;
    }
  }
  assert.ok(checked > 2000);
});

test("수량: 손절선까지 가도 정한 비율만 잃는다", () => {
  const s = E.sizeFor({ account: 100000, risk: 0.01, price: 400, stop: 352 });
  assert.equal(s.qty, 20);
  assert.ok(s.lossPct <= 0.01);
  assert.equal(E.sizeFor({ account: 100000, risk: 0.01, price: 400, stop: 352, size: 0.5 }).qty, 10);
  assert.ok(E.sizeFor({ account: 100000, risk: 0.02, price: 100, stop: 99.9 }).weight <= 1);  // 계좌보다 많이 사지 않는다
  assert.equal(E.sizeFor({ account: 5000, risk: 0.01, price: 400, stop: 352 }).qty, 1);
  assert.equal(E.sizeFor({ account: 2000, risk: 0.01, price: 400, stop: 352 }).qty, 0.41);      // 1주가 안 되면 소수점
  assert.equal(E.sizeFor({ account: 0, risk: 0.01, price: 400, stop: 352 }), null);
});

test("지수형은 월말에만 판단하고 월중에는 바뀌지 않는다", () => {
  const b = flat(250);   // 마지막 날이 2025-12-17, 월중이다
  const state = drop => {   // 마지막 날 하루만 크게 떨어뜨려 본다
    const x = { d: b.d.slice(), o: b.o.slice(), h: b.h.slice(), l: b.l.slice(), c: b.c.slice() };
    for (let i = 201; i < 250; i++) x.c[i] = 101;
    x.c[drop] = 80;
    return E.indexState(E.prepare(x));
  };
  const last = 249, end = b.d.findLastIndex((d, i) => i < last && d.slice(0, 7) !== b.d[i + 1].slice(0, 7));
  assert.equal(state(last).full, true);      // 월중 급락 → 그대로
  assert.equal(state(end).full, false);      // 월말 급락 → 절반
  assert.equal(state(end).decidedOn, b.d[end]);
  assert.equal(state(end).since, b.d[end]);
});

test("개장일 계산은 주말과 휴장일을 건너뛴다", () => {
  assert.equal(E.shiftSession("2026-12-24", 1), "2026-12-28");   // 크리스마스(금) + 주말
  assert.equal(E.shiftSession("2026-12-28", -1), "2026-12-24");
  assert.equal(E.isSession("2026-11-26"), false);
});

test("다음 월말 확인일은 그 달의 마지막 개장일", () => {
  const until = day => {
    const b = { d: [], o: [], h: [], l: [], c: [] };
    for (let d = "2025-11-03"; d <= day; d = E.shiftSession(d, 1)) { b.d.push(d); b.o.push(1); b.h.push(1); b.l.push(1); b.c.push(1); }
    return E.indexState(E.prepare(b)).nextCheck;
  };
  assert.equal(until("2026-12-21"), "2026-12-31");
  assert.equal(until("2026-12-31"), "2027-01-29");   // 월말 당일이 지나면 다음 달
});

test("상장 직후·매수일 없음·오늘 매수도 숫자가 깨지지 않는다", () => {
  const b = flat(20, [[100, 104, 100, 103.8], [103, 104, 102, 103]]);
  for (const h of [{ entry: 100, date: b.d[0] }, { entry: 100, date: "" }, { entry: 100, date: "2030-01-01" }]) {
    const m = E.manage(b, h);
    for (const k of ["stop", "emergency", "target", "top", "r"]) assert.ok(Number.isFinite(m[k]), k);
    assert.ok(m.stop < 104);
  }
  assert.equal(E.manage(b, { entry: 100, date: "2030-01-01" }).signal, null);
  assert.equal(E.entryState(b).short, true);
  assert.equal(E.entryState(b).size, R.weakSize);
});

test("직접 정한 손절가: 매수가 아래면 첫 손절선, 위로 올려뒀으면 하한으로 쓴다", () => {
  const b = flat(30, [[100, 101, 100, 101]]);
  near(E.manage(b, { entry: 100, date: b.d[30], stop: "98" }).stop, 98);
  const own = stop => E.manage(b, { entry: 80, date: b.d[29], stop: String(stop) }), auto = own("").stop;
  near(auto, 101 - R.trailATR);                          // 규칙상 추적선 = 최고 종가 101 − ATR×3
  near(own(auto - 3).stop, auto);                        // 규칙보다 느슨하면 규칙을 따른다
  near(own(auto + 1).stop, auto + 1);                    // 더 바짝 올려뒀으면 그걸 존중한다
  assert.equal(own(auto + 1).signal, null);
  assert.equal(own(102).signal.type, "exit");
});

test("계좌 검증: 1% 위험이면 한 번에 잃는 돈도 그 근처에 머문다", () => {
  const b = randomBars(7, 1500), a = E.account(b, 5, 0.01);
  assert.ok(a.trades.length > 10);
  assert.equal(a.eq.length, a.d.length);
  assert.ok(Math.min(...a.trades.map(t => t.pnl)) > -0.025);
});

// ── 종목마다 다른 규칙 ──
const raw = b => ({ d: b.d, o: b.o, h: b.h, l: b.l, c: b.c });
const market = (b, qqq, vix) => ({ d: b.d, qqq: b.d.map((_, i) => qqq(i)), vix: b.d.map((_, i) => vix(i)) });

test("실적 발표 전: 수익 쿠션이 모자라면 절반을 팔고, 충분하면 들고 간다", () => {
  const need = E.PROFILES.TSLA.cushion * 100;
  const run = gain => {   // 발표일(32) 시가에 줄이고, 다음 날 폭락해 비상 주문에 걸린다
    const p = 100 + gain, b = flat(30, [[100, 100.2, 99.8, 100], [p, p, p, p], [p, p, p, p], [50, 50, 50, 50]]);
    const x = E.prepare(raw(b), { ticker: "TSLA", events: { past: [b.d[32]], next: null } });
    return [E.tradeFrom(x, 29).ret, E.tradeFrom(b, 29).ret, p];
  };
  const [thin, thinPlain, p] = run(1);
  near(thinPlain, net(50)); near(thin, net(0.5 * p + 0.5 * 50));
  const [thick, thickPlain] = run(need + 1);
  near(thick, thickPlain);
});

test("실적 발표 전 5거래일은 새로 사지 않고, 규칙이 없는 종목은 그대로다", () => {
  const b = flat(260, [[100, 102, 100, 101]]), at = (n, ticker) => {
    let d = b.d[b.n - 1]; for (let i = 0; i < n; i++) d = E.shiftSession(d, 1);
    return E.prepare(raw(b), { ticker, events: { past: [], next: d } });
  };
  assert.equal(at(7, "TSLA").toEarnings[b.n - 1], 7);
  assert.equal(at(7, "TSLA").toEarnings[b.n - 3], 9);
  assert.equal(E.entryState(at(R.quietDays + 1, "TSLA")).ok, true);
  assert.equal(E.entryState(at(R.quietDays, "TSLA")).ok, false);
  assert.equal(E.entryState(at(1, "TSLA")).ok, false);
  assert.equal(E.entryState(at(0, "TSLA")).ok, true);      // 오늘 마감 뒤 발표 → 내일 개장 때는 이미 나온 뒤
  assert.equal(E.entryState(at(1, "NVDA")).ok, true);
});

test("테슬라는 나스닥100이 200일선 아래면 절반만, 스페이스X는 50일선 아래서도 살 수 있다", () => {
  const b = flat(260, [[100, 102, 100, 101]]), size = (ticker, q) => E.entryState(E.prepare(raw(b), { ticker, market: market(b, i => i === b.n - 1 ? q : 100, () => 15) })).size;
  assert.deepEqual([size("TSLA", 90), size("TSLA", 110), size("NVDA", 90)], [R.weakSize, 1, 1]);
  const low = flat(100, [[100, 100, 98, 98]]), ok = ticker => E.entryState(E.prepare(raw(low), { ticker })).ok;
  assert.deepEqual([ok("TSLA"), ok("SPCX")], [false, true]);
});

test("QQQ는 월말 공포지수가 기준을 넘으면 200일선 아래라도 전부 보유한다", () => {
  const b = flat(250), c = b.c.map((_, i) => i > 200 ? 80 : 100), x = { ...raw(b), c };
  const state = (ticker, v) => E.indexState(E.prepare(x, { ticker, market: market(b, () => 100, () => v) }));
  assert.deepEqual([state("QQQ", 20).full, state("QQQ", 31).full, state("SPY", 31).full], [false, true, false]);
  assert.equal(state("QQQ", 31).fear, true);
  assert.equal(E.indexState(E.prepare(x, { ticker: "QQQ" })).full, false);   // 시장 자료가 없으면 가격만으로
  const hold = E.indexAccount(E.prepare(x, { ticker: "QQQ", market: market(b, () => 100, () => 31) }), 5);
  assert.equal(hold.switches, 0);
});

test("날짜가 비는 시장 자료는 바로 앞 값으로 채우고, 미래 값을 쓰지 않는다", () => {
  const b = flat(30), m = { d: [b.d[5], b.d[20]], qqq: [1, 2], vix: [10, 40] }, v = E.prepare(raw(b), { ticker: "QQQ", market: m }).vix;
  assert.deepEqual([v[4], v[5], v[19], v[20], v[29]], [null, 10, 10, 40, 40]);
});

test("같이 움직이는 정도", () => {
  const a = randomBars(3, 200), b = randomBars(11, 200);
  near(E.together(a, a), 1); assert.ok(Math.abs(E.together(a, b)) < 0.4);
});

// ── 확률과 추천 ──
test("오를 확률: 지수가 개별주보다, 개별주가 신규 상장주보다 높고, 기록이 짧으면 기준값에 가깝다", () => {
  const b = randomBars(7, 900), young = randomBars(7, 130), at = (x, type, d) => E.upOdds(x, type, d);
  assert.ok(at(b, "index") > at(b, "stock"));
  assert.deepEqual([E.kindOf(b, "index"), E.kindOf(b, "stock"), E.kindOf(young, "stock"), E.kindOf(young, "index")], ["index", "stock", "fresh", "index"]);
  near(at(young, "stock"), 0.5, 0.02);
  for (const type of ["index", "stock"]) assert.ok(at(b, type, 252) > at(b, type, 21) - 0.05, "오래 들수록 기준값이 높다");
});

test("오를 확률: 한동안 오르기만 했거나 내리기만 한 종목도 100%나 0%가 되지 않는다", () => {
  const line = k => { const c = Array.from({ length: 2500 }, (_, i) => 100 * k ** i); let d = "2016-01-01"; return E.prepare({ d: c.map(() => d = E.shiftSession(d, 1)), o: c, h: c, l: c, c }); };
  const up = E.upOdds(line(1.001), "stock"), down = E.upOdds(line(0.999), "stock");
  assert.ok(up > 0.6 && up < 0.8, `${up}`); assert.ok(down > 0.25 && down < 0.45, `${down}`);
});

test("오를 확률: 그날 종가가 아니라 다음날 시가에 산 것으로 친다", () => {
  // 종가는 매일 조금씩 오르지만 늘 5달러 높게 시작해서, 시가에 사면 한 달 뒤에도 손해인 종목
  const c = Array.from({ length: 800 }, (_, i) => 100 + i * 0.01), x = flat(800), b = E.prepare({ d: x.d, c, o: c.map(v => v + 5), h: c.map(v => v + 6), l: c.map(v => v - 1) });
  near(E.upOdds(b, "stock"), 200 * 0.56 / ((800 - 21) / 21 + 200), 1e-9);
});

test("오를 확률: 아직 결과가 안 나온 최근 날은 세지 않는다", () => {
  // 1000일 동안 평평하다가 마지막 10일에 뛴 종목: 한 달 뒤 결과가 나온 날 가운데 오른 날은 그 10일을 '한 달 뒤'로 둔 10일뿐
  const b = flat(1000, Array.from({ length: 10 }, () => [120, 121, 119, 120])), n = (1010 - 21) / 21;
  near(E.upOdds(b, "stock"), (10 / 21 + 200 * 0.56) / (n + 200), 1e-9);
});

test("이익으로 끝날 확률은 목표에 가까울수록 높고 손절선에 가까울수록 낮다", () => {
  const p = down => E.winOdds(6 - down, down), xs = [0, 0.5, 1, 2, 3, 4, 5, 5.5, 6].map(p);
  xs.forEach((x, i) => { assert.ok(x > 0 && x <= 1); if (i) assert.ok(x > xs[i - 1]); });
  near(p(3), 0.583, 0.001);                       // 갓 샀을 때: 테슬라 58%, 대형주 62%, 신규 상장주 55%가 이익으로 끝났다
  assert.equal(E.winOdds(3, -1), E.winOdds(3, 0));  // 손절선 아래로 내려가도 음수가 되지 않는다
});

test("포지션 확률: 손절 신호가 나오면 없고, 1차 목표에 닿은 뒤에는 97%에서 멈춘다", () => {
  const odds = extra => { const b = flat(30, extra), m = E.manage(b, { entry: 100, date: b.d[30] }); return E.positionOdds(m, b.c[b.n - 1], b.atr[b.n - 1]); };
  assert.equal(odds([[100, 100.2, DIP, STOP - 0.1]]), null);
  assert.equal(odds([[100, TARGET + 0.2, 100, TARGET]]), 0.97);
  assert.equal(odds([[100, TARGET + 0.2, 100, 100.8]]), 0.97);   // 목표에 닿았다가 내려와도 손절선이 본전 위라 그대로
  const mid = odds([[100, 100.5, 99.5, 100]]), high = odds([[100, TARGET - 0.1, 100, TARGET - 0.2]]), low = odds([[100, 100, STOP + 0.1, STOP + 0.2]]);
  assert.ok(low < mid && mid < high && high <= 0.97, `${low} ${mid} ${high}`);
});

test("손절한 뒤 본전으로 돌아올 확률: 기록이 짧으면 신규 상장주 값, 길면 그 종목의 기록", () => {
  const b = randomBars(5, 900);
  assert.equal(E.backOdds(randomBars(5, 300)), E.FRESH_BACK);
  assert.equal(E.backOdds(b), E.replay(b, 10, E.tradeFrom).regret); assert.equal(E.backOdds(b, true), E.replay(b, 10).regret);   // 한 번에 산 것과 나눠 산 것은 기록이 다르다
  assert.ok(E.backOdds(b) > 0 && E.backOdds(b) < 1);
});

// ── 나눠 사기 ──
const S = E.SPLIT, L2 = 100 - S.gap, L3 = 100 - 2 * S.gap, SSTOP = 100 - E.SPLIT_STOP;   // ATR이 1인 종목을 100에 샀을 때 2차 선, 3차 선, 손절선
const plan = (b, h = {}) => ({ entry: 100, first: 100, date: b.d[30], last: "", qty: 10, plan: [5, 5], sold: [], ...h });
const cut = (b, n) => ({ ...b, n, ...Object.fromEntries(["d", "o", "h", "l", "c"].map(k => [k, b[k].slice(0, n)])) });
const quiet = [100, 100.4, 99.6, 100];

test("나눠 사기: 앱이 시키는 대로 산 날과 판 날은 과거 검증과 항상 같다", () => {
  let checked = 0, twice = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const b = randomBars(seed);
    for (let i = 40; i < b.n - 80; i += 37) {
      const w = E.walk(b, i, S.parts), h = { entry: b.o[i + 1], first: b.o[i + 1], date: b.d[i + 1], last: "", plan: S.parts.slice(1) }, buys = [i + 1];
      let paid = S.parts[0] * h.entry, got = S.parts[0], sold = null;
      for (let j = i + 1; j < b.n && !sold; j++) {
        const m = E.manage(cut(b, j + 1), h), due = m.adds.filter(x => x.due);
        if (m.signal) sold = m.signal.type === "emergency" ? j : j + 1;
        else if (due.length && j + 1 < b.n) {
          due.forEach(x => { paid += x.qty * b.o[j + 1]; got += x.qty; h.plan = h.plan.map((q, k) => k === x.k - 2 ? 0 : q); buys.push(j + 1); });
          Object.assign(h, { entry: paid / got, last: b.d[j + 1] });
        }
      }
      assert.deepEqual([buys, sold], [w.buys.map(x => x.i), w.end || (sold === b.n ? b.n : null)], `${seed} ${i}`);
      checked++; if (buys.length > 1) twice++;
    }
  }
  assert.ok(checked > 200 && twice > 50, `${checked} ${twice}`);
});

test("나눠 사기: 종가가 선 아래면 다음 장에 사고, 장중에만 스치면 사지 않는다", () => {
  const at = (extra, h) => { const b = flat(30, extra), m = E.manage(b, plan(b, h)); return m.adds.map(x => [x.k, x.qty, x.due, x.isNew]); };
  assert.deepEqual(at([[100, 100, L2 - 0.3, L2 + 0.1]]), [[2, 5, false, true], [3, 5, false, true]]);
  assert.deepEqual(at([[100, 100, L2 - 0.3, L2]]), [[2, 5, true, true], [3, 5, false, true]]);
  assert.deepEqual(at([[100, 100, L2 - 0.3, L2], [L2, 99, L2 - 0.3, L2 - 0.1]])[0], [2, 5, true, false]);          // 둘째 날부터는 새 일이 아니다
  assert.deepEqual(at([[100, 100, L2 - 0.3, L2], [L2, 99, L2 - 0.3, L2 + 0.3]])[0].slice(0, 3), [2, 5, false]);   // 아직 안 샀는데 다시 올라왔으면 기다린다
  assert.deepEqual(at([[100, 100, L3 - 0.2, L3 - 0.1]]).map(x => x[2]), [true, true]);                            // 한 번에 두 칸을 내려왔으면 둘 다
  assert.deepEqual(at([[100, 100, L3 - 0.2, L3 - 0.1]], { plan: [0, 5] }).map(x => x[0]), [3]);
  assert.deepEqual(at([[100, 100, L2 - 0.3, L2]], { plan: [0, 0] }), []);                                         // 안 사기로 했다
  assert.deepEqual(at([[100, 100, SSTOP - 0.3, SSTOP - 0.1]]), []);                                               // 손절선 아래면 더 사지 않고 판다
});

test("나눠 사기: 20거래일이 지나거나 1차 목표에 닿으면 남은 몫은 취소된다", () => {
  const after = (n, last) => { const b = flat(30, [...Array(n - 1).fill(quiet), last]); return E.manage(b, plan(b)).adds.filter(x => x.due).length; };
  assert.deepEqual([after(19, [100, 100, L2 - 0.2, L2 - 0.1]), after(S.days, [100, 100, L2 - 0.2, L2 - 0.1]), after(S.days + 1, [100, 100, L2 - 0.2, L2 - 0.1])], [1, 1, 0]);
  const b = flat(30, [quiet, quiet]), [x] = E.manage(b, plan(b)).adds; let d = b.d[30]; for (let k = 1; k < S.days; k++) d = E.shiftSession(d, 1); assert.equal(x.until, d);   // 이날 종가까지만
  const long = flat(30, Array(S.days).fill(quiet)); assert.deepEqual(E.manage(long, plan(long)).adds, []);
  const up = 100 + E.SPLIT_STOP, hit = flat(30, [[100, up + 0.1, 100, 103], [103, 103, L2 - 0.2, L2 - 0.1]]), m = E.manage(hit, plan(hit)); assert.deepEqual([m.targetHit, m.adds.length], [true, 0]);
});

test("나눠 사기: 더 사면 평균 가격으로 목표를 다시 잡고, 손절선은 처음 그대로다", () => {
  // 104까지 올랐다가 2차 선까지 내려온 주식. 더 산 다음 날 '고점에서 내려왔으니 팔라'고 하면 안 된다
  const b = flat(30, [[100, 104.2, 100, 104], [104, 104, L2 - 0.2, L2 - 0.1], [98, 98.6, 97.8, 98.5]]), one = E.manage(cut(b, 32), plan(b));
  assert.deepEqual([one.signal, one.adds.map(x => x.due)], [null, [true, false]]); near(one.stop, SSTOP);
  const m = E.manage(b, plan(b, { entry: 99, last: b.d[32], qty: 15, plan: [0, 5] }));
  assert.equal(m.signal, null); near(m.stop, SSTOP); near(m.initialStop, SSTOP); near(m.target, 99 + (99 - SSTOP)); near(m.top, 99); assert.deepEqual(m.adds.map(x => x.k), [3]); near(m.adds[0].line, L3);
  const fresh = E.manage(b, plan(b, { entry: 99, last: E.shiftSession(b.d[32], 1), plan: [0, 5] })); near(fresh.entry, 99); near(fresh.target, 99 + (99 - SSTOP));   // 오늘 더 사서 아직 종가가 없다
  const own = E.manage(b, { entry: 100, date: b.d[30], stop: 0, target: 0 }); near(own.initialStop, STOP); assert.deepEqual(own.adds, []);   // 예전처럼 한 번에 산 주식은 그대로
});

test("나눠 사기: 실적 발표 직전에는 더 사지 않는다", () => {
  const b = flat(30, [[100, 100, L2 - 0.2, L2 - 0.1]]), at = k => { const x = E.prepare(raw(b), { ticker: "TSLA", events: { past: [], next: Array.from({ length: k }).reduce(d => E.shiftSession(d, 1), b.d[30]) } }); return E.manage(x, plan(x)).adds.filter(x => x.due).length; };
  assert.deepEqual([at(3), at(R.quietDays), at(R.quietDays + 1)], [0, 0, 1]);
});

test("살 계획: 다 사고 손절선에서 끝나도 정한 만큼만 잃고, 1주면 나누지 않는다", () => {
  for (const type of ["stock", "index"]) for (let q = 1; q <= 60; q++) { const a = E.splitQty(q, type); assert.equal(a.reduce((s, x) => s + x, 0), q); assert.ok(a[0] >= a[1] && a[1] >= a[2] && a.every(Number.isInteger), `${q}: ${a}`); }
  assert.deepEqual([1, 2, 3, 4, 5, 10, 0.37].map(q => E.splitQty(q)), [[1, 0, 0], [1, 1, 0], [1, 1, 1], [2, 1, 1], [2, 2, 1], [5, 3, 2], [0.18, 0.1, 0.09]]); assert.deepEqual([4, 10].map(q => E.splitQty(q, "index")), [[2, 1, 1], [4, 3, 3]]);
  for (const account of [900, 3400, 6800, 15000, 34000, 200000]) for (const price of [12, 90, 400, 1300]) for (const vol of [0.004, 0.02, 0.05, 0.12]) for (const size of [1, 0.5]) {
    const z = E.buyPlan({ account, risk: 0.01, price, atr: price * vol, size }), key = [account, price, vol, size].join(); if (!(z.qty > 0)) continue;
    assert.ok(z.lossPct <= 0.01 * size * 1.001, `${key} ${z.lossPct}`); assert.ok(z.cost <= account * 1.001, key); near(z.steps.reduce((s, x) => s + x.qty, 0), z.qty);
    near(z.pos.stop, price * (1 - (z.split ? E.SPLIT_STOP : R.stopATR) * vol)); assert.equal(z.split, z.steps.length > 1);
    z.steps.forEach((x, k) => near(x.price, price * (1 - k * S.gap * vol)));
  }
  const one = E.buyPlan({ account: 6800, risk: 0.01, price: 400, atr: 14 }); assert.deepEqual([one.split, one.qty, one.steps.length], [false, 1, 1]);
  assert.equal(E.buyPlan({ account: 0, risk: 0.01, price: 400, atr: 14 }), null); assert.ok(E.buyPlan({ account: 34000, risk: 0.01, price: 10, atr: 4 }).qty > 0);   // 너무 크게 흔들려 손절선이 0 아래인 종목도 깨지지 않는다
});

test("나눠 살 때 이익으로 끝날 확률: 갓 샀을 때 63%, 한 번에 사면 58%", () => {
  near(E.freshOdds(true), 0.627, 0.002); near(E.freshOdds(false), 0.583, 0.001);
  assert.equal(Math.round(E.freshOdds(true) * 100), Math.round(E.WAYS.split * 100));   // 화면의 '지금 사면' 확률과 기법 비교의 막대가 같은 숫자다
  const b = flat(30, [quiet]), odds = h => { const m = E.manage(b, plan(b, h)); return E.positionOdds(m, 100, 1, 10); };
  near(odds({}), E.freshOdds(true), 0.01); assert.ok(odds({}) > odds({ plan: [0, 0] }));   // 더 살 몫이 남아 있으면 평균 가격을 낮출 수 있어서 조금 더 높다
});

test("지수 나눠 사기: 한 달에 한 번씩, 월말 판정이 나빠지면 쉬고, 좋아지면 다시 산다", () => {
  // 200일선 위에서 천천히 오르는 지수를 260일째에 사서 n일이 지났다. 마지막 below일은 200일선 아래
  const rows = (n, below) => Array.from({ length: n }, (_, k) => { const c = k < n - below ? 100 + k / 100 : 80; return [c, c, c, c]; });
  const at = (n, h = {}, below = 0) => { const b = flat(0, rows(260 + n, below)); return E.check({ entry: 100, qty: 4, date: b.d[260], last: "", plan: [3, 3], sold: [], done: "", ...h }, { type: "index", b }, null, new Date(b.d[b.n - 1] + "T23:00:00Z")); };
  const v = at(1); assert.deepEqual(v.adds.map(x => [x.k, x.qty, x.due]), [[2, 3, false], [3, 3, false]]); assert.equal(v.todo, null);
  assert.deepEqual([at(E.MONTHLY - 1).todo, at(E.MONTHLY).todo.kind, at(E.MONTHLY).todo.steps, at(E.MONTHLY).todo.isNew, at(E.MONTHLY + 1).todo.isNew], [null, "add", [2], true, false]);
  assert.deepEqual(at(E.MONTHLY * 2 + 3).todo.steps, [2]);   // 두 번을 밀렸어도 한 번에 하나씩
  const w = at(E.MONTHLY), days = E.monthlyPlan(10, w.h.date).map(x => x.on); assert.equal(w.adds[0].on, days[1]); assert.equal(at(1).adds[1].on, days[2]);   // 사기 전에 본 날짜와 산 뒤에 알려주는 날짜가 같다
  const late = at(E.MONTHLY + 5, { last: at(E.MONTHLY + 5).t.b.d[260 + E.MONTHLY + 4], plan: [0, 3] }); assert.deepEqual([late.todo, late.adds.map(x => x.k)], [null, [3]]);   // 늦게 샀으면 산 날부터 다시 한 달
  const down = at(E.MONTHLY + 25, {}, 30); assert.equal(down.s.full, false); assert.deepEqual([down.todo, down.adds[0].rest], [null, true]);
});

test("추천은 하나뿐이고, 살 수 없거나 반반인 종목은 고르지 않는다", () => {
  const x = (name, odds, ok = true) => ({ name, odds, ok });
  assert.equal(E.pick([x("a", 0.55), x("b", 0.63), x("c", 0.6)]).name, "b");
  assert.equal(E.pick([x("a", 0.55), x("b", 0.63, false)]).name, "a");
  assert.equal(E.pick([x("a", 0.504), x("b", 0.63, false)]), null);   // 화면에 50%로 보이는 종목
  assert.equal(E.pick([]), null);
});

test("개별주는 조심할 이유가 없을 때만 추천 후보가 되고, 지수는 후보가 아니다", () => {
  const up = flat(260, [[100, 102, 100, 101]]), can = (b, ticker, q = 110) => E.recommendable(E.prepare(raw(b), { ticker, market: market(b, i => i === b.n - 1 ? q : 100, () => 15) }), "stock");
  assert.deepEqual([can(up, "TSLA"), can(up, "TSLA", 90), can(up, "NVDA", 90)], [true, false, true]);
  assert.equal(can(flat(100, [[100, 102, 100, 101]]), "SPCX"), false);          // 상장 200일 미만
  assert.equal(can(flat(260, [[100, 100, 98, 98]]), "NVDA"), false);            // 이동평균선 아래
  const dip = flat(200, [...Array.from({ length: 60 }, () => [110, 110.5, 109.5, 110]), [110, 110, 104, 105]]);
  assert.deepEqual([E.entryState(dip).size, E.entryState(dip).ok, can(dip, "NVDA")], [1, false, false]);   // 200일선 위라도 50일선 아래면 보류
  assert.equal(E.recommendable(up, "index"), false);
});

test("크게 빠질 확률: 지난 기록 비율과 최근 흔들림의 평균", () => {
  assert.equal(E.dropOdds(flat(272)), null);                                    // 1년치 기록이 안 되면 말하지 않는다
  const bars = (n, low) => { const c = Array.from({ length: n }, (_, i) => i % 2 ? 100 : 102); return E.prepare({ d: flat(n).d, o: c.map(() => 100), h: c.map(() => 103), l: c.map((_, i) => low(i)), c }); };
  // 하루 ±2% 가까이 흔들리는 종목: 한 달 표준편차 약 9.1%라 정규분포로 2 × P(Z < -1.15) ≈ 0.25
  const calm = E.dropOdds(bars(400, () => 99)), rough = E.dropOdds(bars(400, () => 90)), near10 = E.dropOdds(bars(400, () => 90.1));
  near(calm, 0.125, 0.01); near(rough - calm, 0.5, 1e-9); near(near10, calm, 1e-9);
  // 산 날부터 21거래일까지만 센다
  const once = E.dropOdds(bars(400, i => i === 200 ? 80 : 99)); near(once - calm, 21 / 379 / 2, 1e-9);
});

test("크게 오를 확률: 20% 넘게 오른 비율과 최근 흔들림의 평균을 깎아서 쓴다", () => {
  assert.equal(E.jumpOdds(flat(272)), null);
  const bars = high => { const c = Array.from({ length: 400 }, (_, i) => i % 2 ? 100 : 102); return E.prepare({ d: flat(400).d, o: c.map(() => 100), h: c.map((_, i) => high(i)), l: c.map(() => 99), c }); };
  // 한 달 표준편차 약 9.1%라 2 × P(Z < -2.0) ≈ 0.045
  const calm = E.jumpOdds(bars(() => 103)); near(calm, 0.045 / 2 * 0.85, 0.003);
  near(E.jumpOdds(bars(() => 119.9)), calm, 1e-9); near(E.jumpOdds(bars(() => 120)) - calm, 0.425, 1e-9);
  near(E.jumpOdds(bars(i => i === 200 ? 130 : 103)) - calm, 21 / 379 / 2 * 0.85, 1e-9);
});

test("고위험 고수익형 추천: 살 수 있는 종목 중 크게 오를 확률 1등, 15%가 안 되면 없음", () => {
  const x = (name, jump, ok = true) => ({ name, odds: 0.55, jump, ok });
  assert.equal(E.pickBig([x("a", 0.2), x("b", 0.35), x("c", 0.5, false), x("d", null)]).name, "b");
  assert.equal(E.pickBig([x("a", 0.15)]).name, "a");
  assert.equal(E.pickBig([x("a", 0.149), x("d", null)]), null);
});

test("위기 단계: 마지막 고점에서 20, 30, 40% 아래로 마감했을 때마다 한 단계", () => {
  const at = (...c) => E.crisisState({ d: c.map((_, i) => `2026-01-${String(i + 1).padStart(2, "0")}`), spy: c });
  assert.deepEqual([at(100, 81), at(100, 80), at(100, 71), at(100, 70), at(100, 60), at(100, 30)].map(s => s.stage), [0, 1, 1, 2, 3, 3]);
  const s = at(100, 200, null, 100, 150, null);     // 고점은 200, 빈 날은 건너뛴다. 60까지 갔다가 회복하면 단계도 내려온다
  assert.deepEqual([s.peak, s.peakDate, s.price, s.date, s.stage], [200, "2026-01-02", 150, "2026-01-05", 1]); near(s.down, 0.25, 1e-9);
  assert.deepEqual(s.levels.map(x => [Math.round(x.price), x.hit]), [[160, true], [140, false], [120, false]]);
  assert.deepEqual([E.crisisState(null), E.crisisState({ d: ["2026-01-01"] }), E.crisisState({ d: ["2026-01-01"], spy: [null] })], [null, null, null]);
});

test("하루짜리는 밤사이 평균을 흔들림으로 나눈 값이 가장 높은 하나", () => {
  const bars = f => { const n = 251, d = Array.from({ length: n }, (_, i) => new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10)), c = Array(n).fill(100), o = c.map((x, i) => 100 * (1 + f(i))); return { n, d, o, h: o, l: o, c }; };
  const calm = E.nightScore(bars(i => i % 2 ? 0.003 : 0)), wild = E.nightScore(bars(i => i % 2 ? 0.03 : -0.02));
  assert.ok(Math.abs(calm.score - 0.0015 / (0.0015 * Math.sqrt(250 / 249))) < 1e-9);
  assert.deepEqual([calm.gain, wild.gain], [E.NIGHT.gain[0], E.NIGHT.gain[1]]); assert.ok(calm.score > wild.score);
  assert.equal(E.nightScore({ ...bars(() => 0.01), n: 250 }), null);
  const x = (name, score, free = true) => ({ name, free, night: score == null ? null : { score } });
  assert.equal(E.pickNight([x("a", 0.1), x("b", 0.2), x("c", 0.9, false), x("d", null)]).name, "b");
  assert.equal(E.pickNight([x("a", -0.1), x("b", 0)]), null); assert.equal(E.pickNight([{ name: "옛 요약", free: true }]), null);
});

test("하루짜리 고위험 고수익형은 3% 넘게 오른 밤이 가장 많은 하나", () => {
  const n = 251, d = Array.from({ length: n }, (_, i) => new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10)), c = Array(n).fill(100), o = c.map((_, i) => i % 10 === 0 ? 104 : i % 10 === 1 ? 96 : 100);
  const s = E.nightScore({ n, d, o, h: o, l: o, c }); assert.deepEqual([s.up, s.down], [0.1, 0.1]);
  const x = (name, up, free = true) => ({ name, free, night: up == null ? null : { up, score: -1 } });
  assert.equal(E.pickNightBig([x("a", 0.1), x("b", 0.2), x("c", 0.9, false), x("d", null)]).name, "b");
  assert.equal(E.pickNightBig([x("a", 0.04)]), null); assert.equal(E.pickNightBig([{ name: "옛 요약", free: true, night: { score: 1 } }]), null);
});

test("오늘의 시장: 가장 중요한 한 가지만", () => {
  const flat = Array(199).fill(100), m = (q, spy, vix = 15) => E.mood({ qqq: [...flat, q], spy, vix: [vix] });
  const calm = [100, 120, 110, 110];
  assert.equal(m(130, calm, 31).key, "fear"); assert.equal(m(130, [120, 100, 97]).key, "fall"); assert.equal(m(90, [120, 100, 103]).key, "rise");
  assert.deepEqual([101, 99, 90, 130].map(q => m(q, calm).key), ["edge", "edge", "below", "above"]); assert.equal(m(130, [100, 100.5, null]).key, "top");
  const x = m(99, calm), line = (199 * 100 + 99) / 200; near(x.gap, 99 / line - 1, 1e-12);
  near(99 * (1 + x.toRisk), line * 0.98, 1e-9); near(99 * (1 + x.toCalm), line * 1.02, 1e-9);
  assert.deepEqual([90, 99, 130].map(q => m(q, calm).zone), ["risk", "edge", "calm"]); assert.equal(m(130, calm, 31).zone, "calm");   // 공포가 커도 위치는 따로 나온다
  assert.equal(E.mood(null), null); assert.equal(E.mood({ qqq: [1], vix: [] }), null); assert.equal(E.mood({ qqq: [...flat, 130], vix: [15] }).key, "rise");   // S&P500이 없으면 나스닥100의 등락으로
});

test("정해둔 만큼 오를 확률: 많이 흔들릴수록 높고, 폭이 크면 낮고, 기간이 길면 높다", () => {
  const mk = (s, n = 80) => { const c = [100]; for (let i = 1; i < n; i++) c.push(c[i - 1] * (i % 2 ? 1 + s : 1 / (1 + s))); return { n, d: c.map(() => "2026-01-02"), c, o: c, h: c, l: c }; };
  const calm = E.reach(mk(0.01), "stock"), wild = E.reach(mk(0.04), "stock"), last = mk(0.01).c[79];
  assert.equal(calm.own, null); assert.equal(calm.p, calm.now); near(calm.price, last * 1.1, 1e-9); assert.ok(wild.p > calm.p * 2);
  for (const type of ["stock", "index"]) { const ps = E.aims(type).map(x => E.reach(mk(0.03), type, x).p); assert.ok(ps[0] > ps[1] && ps[1] > ps[2]); assert.ok(E.reach(mk(0.03), type, undefined, 60).p > ps[1]); }
  // 기록이 1년을 넘으면 실제로 그랬던 비율과 반씩: 2%씩 오르내리기만 한 종목은 10% 오른 적이 없다
  const old = E.reach(mk(0.02, 400), "stock"); assert.equal(old.own, 0); near(old.p, old.now / 2, 1e-9);
  const up = mk(0.02, 400); up.h = up.c.map(x => x * 1.2); assert.equal(E.reach(up, "stock").own, 1);
  near(E.reach(mk(0.03, 400), "stock", 0.2).p, E.jumpOdds(mk(0.03, 400)), 1e-12);
  assert.equal(E.reach({ n: 60, c: Array(60).fill(1) }, "stock"), null); assert.equal(E.reach({ n: 80, c: Array(80).fill(1) }, "stock"), null);
});

test("차트 보기: 꾸준히 오르면 모두 좋고, 꾸준히 내리면 하나도 없다", () => {
  const mk = f => { const n = 300, d = Array.from({ length: n }, (_, i) => new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10)), c = d.map((_, i) => 100 * f ** i); return E.prepare({ d, o: c, h: c.map(v => v * 1.005), l: c.map(v => v * 0.995), c }); };
  const up = E.chartView(mk(1.004)), down = E.chartView(mk(0.996)); assert.equal(up.length, 5); assert.ok(up.every(x => x.on)); assert.ok(down.every(x => !x.on));
  const k = E.cloud(mk(1.004)); assert.equal(k.length, 326); assert.equal(k[76], null); assert.ok(k[77][0] <= k[77][1]);
});

test("하루짜리 시간표: 서머타임, 일찍 닫는 날, 연휴", () => {
  const kst = d => { const p = E.nightPlan(d); return [p.buy, p.sell].map(x => new Date(x + 9 * 36e5).toISOString().slice(0, 16)); };
  assert.deepEqual(kst("2026-12-22"), ["2026-12-24T06:00", "2026-12-24T23:30"]);
  assert.deepEqual(kst("2026-12-23"), ["2026-12-25T03:00", "2026-12-28T23:30"]);
  assert.deepEqual(kst("2027-03-11"), ["2027-03-13T06:00", "2027-03-15T22:30"]);
  assert.deepEqual(kst("2027-07-01"), ["2027-07-03T05:00", "2027-07-06T22:30"]);
});

test("하룻밤에 수수료를 빼고 1% 넘게 번 밤의 비율을 센다", () => {
  const b = flat(300, Array.from({ length: 80 }, (_, i) => [100 + i % 3, 104, 98, 101 + i % 4]));
  const r = Array.from({ length: 250 }, (_, k) => b.o[b.n - 1 - k] / b.c[b.n - 2 - k] - 1);
  near(E.nightScore(b).one, r.filter(x => x > 0.01 + E.FEE).length / 250, 1e-12);
});

test("레버리지 하루 매매: 시가 + 전날 폭의 절반에 닿은 날만 사고 그날 종가에 판다", () => {
  // 폭이 10인 날 다음에 시가 100: 매수선 105. 하루는 닿아서 108에 끝나고, 하루는 104까지만 간다
  const b = flat(0, Array.from({ length: 500 }, (_, i) => i % 2 ? [100, 110, 100, 108] : [100, 104, 94, 100])), x = E.lever(b);
  assert.equal(x.n, 250); assert.equal(x.win, 1); assert.ok(Math.abs(x.avg - (108 / 105 - 1)) < 1e-3);
  assert.equal(x.step, 5); assert.equal(x.close, 108); assert.equal(E.lever(flat(50, [])), null);
  const { levers } = require("../rank.js"); assert.deepEqual(levers([{ ticker: "SOXL", name: "반도체 3배", live: null, bars: raw(b) }]).map(v => [v.ticker, v.n, v.live, v.line.length]), [["SOXL", 250, null, 24]]);
  const w = E.nightPlan("2026-12-23"); assert.equal(new Date(w.open).toISOString(), "2026-12-24T14:30:00.000Z"); assert.equal(new Date(w.buy).toISOString(), "2026-12-24T18:00:00.000Z");
});

test("추천 후보 요약은 화면과 같은 엔진으로 계산하고 지수는 뺀다", () => {
  const { rank } = require("../rank.js"), up = flat(300, [[100, 102, 100, 101]]);
  const got = rank([{ ticker: "NVDA", name: "엔비디아", type: "stock", bars: raw(up) }, { ticker: "QQQ", name: "나스닥100", type: "index", bars: raw(up) }], null);
  assert.deepEqual(got, [{ ticker: "NVDA", name: "엔비디아", type: "stock", date: up.d[up.n - 1], odds: E.upOdds(up, "stock"), drop: E.dropOdds(up), jump: E.jumpOdds(up), night: E.nightScore(up), next: null, aim: E.reach(up, "stock"), aim3: E.reach(up, "stock", undefined, 60), line: E.shape(up), ok: true }]);
});

test("광고 사진용 주가 모양: 마지막 종가부터 5거래일씩 거슬러 올라가고, 새내기는 있는 만큼만 그린다", () => {
  const b = flat(0, Array.from({ length: 200 }, (_, i) => [i + 1, i + 1, i + 1, i + 1])), s = E.shape(b);
  assert.equal(s.length, 24); assert.deepEqual(s.slice(-3), [190, 195, 200]); assert.equal(s[0], 200 - 23 * 5);
  assert.deepEqual(E.shape(flat(0, Array(11).fill([7, 7, 7, 7]))), [7, 7, 7]);
});

// ── 3배 상품 ──
test("3배 상품은 원래 주식이 산 뒤 최고 종가에서 10% 내려와 마감하면 판다", () => {
  const b = flat(30, [[100, 121, 99, 120], [120, 121, 105, 109], [109, 110, 100, 107], [107, 200, 107, 200]]), x = E.x3Hold(b, b.d[25]);
  assert.equal(x.signal.date, b.d[32]); near(x.signal.line, 108); assert.equal(x.signal.close, 107);   // 109는 버티고 107에서 판다
  const late = E.x3Hold(b, b.d[32]);           // 다시 관리하면 그날 종가가 새 고점
  assert.equal(late.signal, null); near(late.stop, 180);
  const today = E.x3Hold(b, "2099-01-01"); near(today.stop, 180); assert.equal(today.days, 0); assert.deepEqual(today.path, []);
});
test("반도체 3배(SOXL)는 15%에서, 신호 다음 미국장에 판다", () => {
  const raw15 = flat(30, [[100, 101, 99, 100], [100, 101, 86, 87], [87, 88, 83, 84]]), chip = { ...raw15, ticker: "SOXX" };
  const x = E.x3Hold(chip, chip.d[25]); near(x.drop, 0.15); near(x.signal.line, 85); assert.equal(x.signal.date, chip.d[chip.n - 1]);   // 87은 버티고 84에서 판다
  assert.equal(E.x3Hold(raw15, raw15.d[25]).signal.close, 87);   // 다른 3배 상품은 10%
  const h = { ticker: "SOXL", entry: 10, qty: 5, sold: [], date: chip.d[25] }, t = { type: "lever", us: true, b: chip };
  assert.equal(E.check(h, t, { b: chip }).todo.kind, "sell");
  const next = { ...chip, n: chip.n + 1, d: [...chip.d, E.shiftSession(chip.d[chip.n - 1], 1)], c: [...chip.c, 84], h: [...chip.h, 85], l: [...chip.l, 83], o: [...chip.o, 84], atr: [...chip.atr, 1] };
  assert.equal(E.check(h, { ...t, b: next }, { b: next }).todo.kind, "late");
});
test("3배 환산: 제자리면 깎이고, 되돌려 계산하면 같은 값이 나온다", () => {
  const b = randomBars(7);
  assert.ok(E.x3Move(b, 1, 20) < 1 && E.x3Move(b, 1.1, 1) > 1.29 && E.x3Move(b, 1.1, 1) < 1.331);
  near(E.x3Move(b, E.x3Need(b, 1.5, 20), 20), 1.5);
  const p = E.x3Odds(b); assert.ok(p > 0 && p < 1);
  const y = flat(100, []); near(E.x3Odds(y, 20), 200 * 0.42 / ((y.n - 20) / 20 + 200));   // 갓 상장한 주식은 신규 상장주의 값에 가깝게
});
test("분할·병합: 산 날의 종가가 몇 배로 바뀌었는지로 1주가 몇 주가 됐는지 알아낸다", () => {
  for (const x of [1, 0.97, 1.12, 0, NaN]) assert.equal(E.splitOf(x), 1);         // 시세가 조금 고쳐진 정도는 그대로
  assert.equal(E.splitOf(391.54 / 39.15), 10); assert.equal(E.splitOf(900.12 / 300.04), 3); assert.equal(E.splitOf(1.5), 1.5);
  near(E.splitOf(0.05), 1 / 20); near(E.splitOf(1 / 1.5), 1 / 1.5);
  assert.equal(E.splitOf(1.281), 0); assert.equal(E.splitOf(0.78), 0);             // 회사가 갈라지는 분사처럼 딱 떨어지지 않는 값
});
test("가장 나빴던 하루: 종가 기준으로 가장 많이 빠진 날", () => {
  const b = flat(3, [[100, 100, 70, 90], [90, 90, 60, 72], [72, 80, 72, 80]]), w = E.worstDay(b);
  near(w.r, -0.2); assert.equal(w.d, b.d[4]);
  assert.deepEqual(E.worstDay(flat(3, [])), { r: 0, d: "" });
});
test("런던장 시간: 서머타임, 휴장일, 단축 거래일", () => {
  const at = s => E.london(new Date(s)), next = s => at(s).nextOpen.toISOString().slice(0, 16);
  assert.equal(at("2026-12-23T09:00:00Z").open, true);
  assert.equal(at("2026-12-23T16:30:00Z").open, false);
  assert.equal(at("2026-12-24T13:00:00Z").open, false);
  assert.equal(next("2026-12-24T13:00:00Z"), "2026-12-29T08:00");
  assert.equal(next("2026-12-23T07:00:00Z"), "2026-12-23T08:00");
  assert.equal(next("2027-07-01T03:00:00Z"), "2027-07-01T07:00");
  assert.equal(next("2027-03-26T12:00:00Z"), "2027-03-30T07:00");
  const last = (d, us) => { const x = E.lastChance(d, us); return [x.day, ...[x.open, x.close].map(t => new Date(t).toISOString().slice(0, 16))]; };   // 그날 밤 실적이 나오기 전에 팔 수 있는 마지막 장
  assert.deepEqual(last("2027-01-27"), ["2027-01-27", "2027-01-27T08:00", "2027-01-27T16:30"]); assert.deepEqual(last("2027-04-21"), ["2027-04-21", "2027-04-21T07:00", "2027-04-21T15:30"]);
  assert.deepEqual(last("2026-12-28"), ["2026-12-24", "2026-12-24T08:00", "2026-12-24T12:30"]); assert.deepEqual(last("2027-01-27", true), ["2027-01-27", "2027-01-27T14:30", "2027-01-27T21:00"]);
});

test("계좌 위험의 한도는 갖고 있는 3배 상품마다 넓어지고, 셋에서 멈춘다", () => {
  const all = k => E.limitsOf(10000, 0.01, k).all / 100, one = R.indexRiskMultiple;
  assert.deepEqual([undefined, 0, 1, 3, 4].map(all).map(Math.round), [one, one, one + 3, one + 9, one + 9]);
});
