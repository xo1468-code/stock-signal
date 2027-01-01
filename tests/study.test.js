// 실행: node --test tests/study.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const E = require("../static/engine.js"), S = require("../static/study.js");
const near = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) < tol, `${a} ≈ ${b}`);
const pct = v => Math.round(v * 100) + "%";

function bars(closes, from = "2020-01-01") {
  const b = { d: [], o: [], h: [], l: [], c: [] };
  let d = from;
  closes.forEach((c, i) => { d = E.shiftSession(d, 1); const o = i ? closes[i - 1] : c; b.d.push(d); b.o.push(o); b.c.push(c); b.h.push(Math.max(o, c) * 1.005); b.l.push(Math.min(o, c) * 0.995); });
  return E.prepare(b);
}
function randomBars(seed, n = 900) {   // 재현 가능한 가짜 시세
  let s = seed, p = 100; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  return bars(Array.from({ length: n }, () => p *= 1 + (rnd() - 0.485) * 0.06));
}

test("강의 카드의 큰 숫자는 자료의 숫자와 같다", () => {
  const fig = Object.fromEntries(S.LESSONS.map(l => [l.key, l.fig]));
  assert.equal(fig.split, pct(E.WAYS.split));
  assert.equal(fig.stop, pct(S.STOPS[0].back));
  assert.equal(fig.take, pct(S.TRAP.win));
  assert.equal(fig.size, `${pct(S.SIZES[0].year)}와 ${pct(S.SIZES[2].year)}`);
  for (const k of ["red", "half"]) assert.ok(S.SIZES.every((x, i) => !i || x[k] < S.SIZES[i - 1][k]), "많이 나눌수록 줄어든다: " + k);
  assert.equal(fig.chart, pct(S.BOTH.up[0]));
  assert.equal(fig.triple, pct(S.TRIPLES.at(-1).same).replace("-", "−"));
  assert.ok(S.LESSONS[0].small.includes(pct(E.WAYS.once)) && S.LESSONS[4].small.includes(pct(S.BOTH.up[1])));
  assert.equal(S.OURS.win, E.WAYS.split);
  assert.equal(S.TAKES.find(t => t.key === "third").win, E.WAYS.split);   // 앱 규칙은 강의마다 같은 숫자로 말한다
});

test("격언을 뺀 모든 강의에 문제가 하나씩 있고, 답은 보기 안에 있다", () => {
  assert.deepEqual(Object.keys(S.QUIZ), S.LESSONS.map(l => l.key).filter(k => k !== "saying"));
  for (const q of Object.values(S.QUIZ)) assert.ok(q.a[q.ok] && q.why);
  assert.equal(new Set(Object.values(S.QUIZ).map(q => q.ok)).size, 2, "맞는 답이 늘 같은 자리에 있으면 안 읽고도 맞힌다");
  assert.equal(new Set(S.SAYINGS.map(s => s.key)).size, S.SAYINGS.length);
});

test("세 번 연달아 질 확률은 실제로 계산한 값과 같다", () => {
  const run = (p, n, k) => { let s = [1, ...Array(k - 1).fill(0)], hit = 0; for (let i = 0; i < n; i++) { const t = Array(k).fill(0); s.forEach((v, j) => { t[0] += v * p; if (j + 1 >= k) hit += v * (1 - p); else t[j + 1] += v * (1 - p); }); s = t; } return hit; };
  near(S.ROW3, run(E.WAYS.split, 20, 3), 0.005);
  assert.equal(S.longestLoss([true, false, false, true, false, false, false, true]), 3);
  assert.equal(S.longestLoss([true, true]), 0);
  assert.equal(S.flips(20, 0.63, () => 0.5).filter(Boolean).length, 20);
});

test("파는 가격에 닿은 비율은 산 뒤 한 달 안의 종가로만 센다", () => {
  assert.equal(S.touch(bars(Array(200).fill(100)), 0.03), null);         // 기록이 짧다
  assert.deepEqual(S.touch(bars(Array(600).fill(100)), 0.03).hit, 0);
  const dip = Array(600).fill(100); dip[300] = 95;                       // 하루 빠졌다가 다음 날 돌아온다
  const r = S.touch(bars(dip), 0.03), half = S.touch(bars(dip), 0.06);
  near(r.hit * r.n, 21);                                                 // 그날을 한 달 안에 둔 21번. 빠진 다음 날 시가(95)에 산 날은 세지 않는다
  assert.equal(r.back, 1);
  assert.equal(half.hit, 0); assert.equal(half.back, null);
});

test("차트 신호의 마지막 값은 앱이 쓰는 값과 같다", () => {
  for (const seed of [7, 21, 99]) {
    const b = randomBars(seed), x = S.signals(b), a = E.adx(b), i = b.n - 1;
    near(x.adx[i], a.value); assert.equal(x.up[i], a.up);
    for (const k of ["rsi", "adx", "up", "macd", "signal", "mid", "high", "low"]) assert.equal(x[k].length, b.n, k);
    assert.ok(x.rsi.slice(1).every(v => v >= 0 && v <= 100));
    near(x.mid[i], b.c.slice(-20).reduce((s, v) => s + v, 0) / 20, 1e-6);
    near(x.high[i] - x.mid[i], x.mid[i] - x.low[i], 1e-6);
    assert.equal(S.sideOf("ma", b, x), b.c[i] > b.maTrend[i] ? 0 : 1);
    for (const { key } of S.CHARTS) assert.ok([0, 1, -1].includes(S.sideOf(key, b, x)), key);
    const on = E.chartView(b).find(v => v.name === "일목 구름 위").on;
    assert.equal(S.sideOf("cloud", b, x) === 0, on);
  }
  const up = bars(Array.from({ length: 300 }, (_, i) => 100 * 1.004 ** i)), x = S.signals(up);
  near(x.rsi[299], 100, 1e-6);
  assert.equal(S.sideOf("rsi", up, x), 0); assert.equal(S.sideOf("adx", up, x), 0); assert.equal(S.sideOf("macd", up, x), 0);
  assert.equal(S.sideOf("ma", bars(Array(40).fill(100)), S.signals(bars(Array(40).fill(100)))), null);   // 갓 상장
});

test("3배 상품은 내렸다 제자리로 와도 덜 돌아온다", () => {
  assert.equal(S.bounce(0), 100);
  near(S.bounce(1), 93.3333, 1e-3);
  near(S.bounce(5), 100 * 0.933333 ** 5, 1e-3);
});

test("원래 주식이 같은 가격이던 가장 오래된 날을 찾는다", () => {
  const n = 400, u = bars(Array.from({ length: n }, (_, i) => i < 200 ? 100 : i < 300 ? 130 : i < n - 1 ? 90 : 100)), b = bars(Array.from({ length: n }, (_, i) => 50 - i * 0.1));
  const r = S.samePrice(u, b);
  assert.equal(r.d, u.d[n - 1 - 252]);                                  // 1년 안에서 가장 오래된 날
  near(r.from[0], 100); near(r.to[0], 100);
  near(r.r, b.c[n - 1] / b.c[n - 1 - 252] - 1);
  assert.equal(S.samePrice(bars(Array.from({ length: n }, (_, i) => 100 + i)), b), null);
});

test("들을 강의는 내 주식의 급한 것부터 고르고, 들은 강의는 건너뛴다", () => {
  const lim = E.limitsOf(40000, 0.01), weak = bars(Array.from({ length: 400 }, (_, i) => 200 - i * 0.3)), calm = bars(Array.from({ length: 400 }, (_, i) => 100 + i * 0.2));
  const m = { r: 10, stop: 90, entry: 100, target: 110, targetHit: false, stage: 1, signal: null };
  const stock = more => ({ t: { b: calm }, m, px: 101, left: 1, size: 1, adds: [], todo: null, ...more });
  const pick = (views, done = {}) => { const r = S.suggest(views, lim, done); return r && [r.key, r.why]; };
  assert.deepEqual(pick([]), ["split", "next"]);
  assert.deepEqual(pick([], { split: "2026-12-24" }), ["stop", "next"]);
  const lever = { x: { signal: null }, u: { b: calm }, t: { b: calm }, m: null, adds: [], left: 1, px: 5 }, selling = stock({ todo: { kind: "sell" } });
  assert.deepEqual(pick([stock(), lever]), ["triple", "lever"]);
  assert.deepEqual(pick([lever, selling]), ["stop", "sell"]);
  assert.deepEqual(pick([stock({ todo: { kind: "late" } })]), ["stop", "sell"]);   // 파는 날이 지났는데 아직 들고 있다
  assert.deepEqual(pick([lever, selling], { stop: "2026-12-24" }), ["triple", "lever"]);
  assert.deepEqual(pick([stock({ px: 108 })]), ["take", "goal"]);
  assert.deepEqual(pick([stock({ left: 500, size: 500 })]), ["size", "big"]);
  assert.deepEqual(pick([stock({ adds: [{ qty: 1, line: 95 }] })]), ["split", "adds"]);
  assert.deepEqual(pick([stock({ t: { b: weak } })]), ["chart", "weak"]);
  assert.deepEqual(pick([stock()]), ["split", "next"]);
  assert.deepEqual(pick([{ t: undefined, adds: undefined }]), ["split", "next"]);   // 시세를 못 받은 주식
  assert.equal(pick([], Object.fromEntries(S.LESSONS.map(l => [l.key, "2026-12-24"]))), null);
});

test("연습할 날은 앞으로 1년, 뒤로 석 달이 있는 날만 고른다", () => {
  assert.equal(S.deal(randomBars(3, 312)), -1);
  assert.equal(S.deal(randomBars(3, 313), () => 0.7), 252);
  const b = randomBars(3, 900);
  assert.equal(S.deal(b, () => 0), 252);
  assert.equal(S.deal(b, () => 0.999999), 900 - 1 - S.PRACTICE.next);
  assert.equal(S.deal(b, () => 1), 900 - 1 - S.PRACTICE.next);
});

test("연습 결과는 가린 석 달 안의 시세로만 정해지고, 그 안에 끝난 거래는 앱의 기록과 같다", () => {
  let ended = 0, open = 0;
  for (const seed of [5, 11, 23]) {
    const b = randomBars(seed);
    for (let i = 260; i < b.n - 61; i += 17) {
      const r = S.play(b, i), last = i + S.PRACTICE.next, changed = { ...b, o: b.o.slice(), h: b.h.slice(), l: b.l.slice(), c: b.c.slice() };
      for (let j = last + 1; j < b.n; j++) for (const k of ["o", "h", "l", "c"]) changed[k][j] *= 3;
      const again = S.play(changed, i);
      near(again.once.ret, r.once.ret); near(again.split.ret, r.split.ret); near(r.hold, b.c[last] / b.o[i + 1] - 1);
      for (const [mode, parts] of [["once", [1]], ["split", E.SPLIT.parts]]) if (r[mode].end) { near(r[mode].ret, E.tradeFrom(b, i, parts).ret); ended++; } else { assert.ok(r[mode].left > 0); open++; }
    }
  }
  assert.ok(ended > 20 && open > 20, `${ended} ${open}`);
});

test("연습 결과의 한마디는 그 판에서 정말 있었던 일이고, 옆에 나오는 숫자와 어긋나지 않는다", () => {
  const seen = new Set();
  for (const seed of [3, 5, 8, 11, 23, 42]) {
    const b = randomBars(seed);
    for (let i = 252; i < b.n - 61; i += 3) {
      const r = S.play(b, i), { once, split, hold } = r, dip = split.buys.length > 1, top = Math.max(once.ret, split.ret), low = Math.min(once.ret, split.ret);
      for (const me of ["once", "split", "skip"]) {
        const t = S.say(me, r), my = r[me] || { ret: 0 }, other = me === "once" ? split : once;
        const only = (words, fact) => { if (words.test(t)) assert.ok(fact, `${me}: ${t} ${JSON.stringify(r)}`); };
        seen.add(t.replace(/\d+/, ""));
        only(/^이겼어요|^본전/, my.ret > -0.0005); only(/^졌|는 졌어요|손해예요|손해지만/, my.ret < 0);
        only(/여기서 멈췄어요/, my.end && hold < my.ret); only(/팔고 나서 다시 올랐어요/, my.end && hold > 0); only(/계속 갖고 있어요/, !my.end && my.left > 0);
        only(/바로 올라서/, !dip); only(/잠깐 떨어졌다가|떨어질 때 더 산/, dip); only(/일부를 팔았어요/, my.left < 1 && split.ret < 0);
        only(/한 번에 산 게 더|덕을 봤어요/, my.ret > other.ret); only(/덜 벌었어요|나눠 샀으면 더/, my.ret < other.ret);
        only(/한 번에 산 쪽이 나았어요/, once.ret > split.ret && once.left < 1 && (!split.end || !once.end || once.end <= split.end)); only(/나눠 산 덕에 덜 빠졌어요/, hold < my.ret && once.ret < my.ret + 0.021);
        only(/나눠 샀으면 이겼어요/, split.ret > 0); only(/버텼거든요/, !split.end || split.end > once.end); only(/평균 가격이 낮거든요/, dip); only(/벌써 이익이에요/, split.ret > 0 && dip && !once.end);
        only(/손해를 피했어요/, low < 0 && top <= 0.01); only(/놓쳤지만/, top > 0 && low >= -0.01); only(/갈렸을 판/, top > 0 && low < 0);
      }
    }
  }
  assert.ok(seen.size > 17, "나온 말 " + seen.size);
});

test("가린 차트에는 뒤의 값이 새어 나오지 않는다", () => {
  const b = randomBars(8), i = 500, cut = S.upTo(b, i), later = bars([...b.c.slice(0, i + 1), ...Array(200).fill(b.c[i] * 5)]);   // 그 뒤에 다섯 배로 뛴 주식
  assert.equal(cut.n, i + 1);
  for (const k of ["d", "o", "h", "l", "c", "atr", "maEntry", "maTrend"]) assert.equal(cut[k].length, i + 1, k);
  assert.deepEqual(E.chartView(cut), E.chartView(S.upTo(later, i)));
  assert.deepEqual(E.entryState(cut), E.entryAt(b, i));
  assert.equal(b.c.length, b.n);   // 원래 시세는 그대로
});

test("전적은 안 산 판을 0%로 치고, 이긴 판은 산 판에서만 센다", () => {
  const p = (me, once, split) => ({ t: "AAPL", d: "2024-01-02", me, once, split });
  const r = S.tally([p("once", 0.1, 0.05), p("skip", 0.2, 0.1), p("split", -0.2, -0.08)]);
  assert.deepEqual([r.n, r.bought, r.win], [3, 2, 1]);
  near(r.me, 0.02 / 3); near(r.always, 0.07 / 3); near(r.worst, -0.08);
  assert.deepEqual(S.tally([]), { n: 0, bought: 0, win: 0, me: 0, always: 0, worst: 0 });
  const of = (...xs) => S.habit(xs.flatMap(([me, k]) => Array(k).fill(p(me, 0, 0))));
  assert.equal(of(["once", 4]), null);                                   // 네 판으로는 말하지 않는다
  assert.deepEqual(of(["once", 5]), { key: "once", k: 5, n: 5 });
  assert.deepEqual(of(["skip", 4], ["once", 2]), { key: "shy", k: 4, n: 6 });
  assert.equal(of(["split", 4], ["once", 2]).key, "good");
  assert.equal(of(["skip", 3], ["split", 3]).key, "good");
});

test("저장된 진도는 아는 항목만 받는다", () => {
  assert.deepEqual(S.clean(null), { done: {}, ox: {}, plays: [] });
  assert.deepEqual(S.clean({ done: "x", ox: 3, plays: {} }), { done: {}, ox: {}, plays: [] });
  const ok = { t: "KO", d: "2024-01-02", me: "split", once: 0.1, split: 0.05 };
  const c = S.clean({ done: { stop: "2026-12-24", hack: "2026-12-24", take: "<b>" }, ox: { may: false, x: true, santa: "yes" }, plays: [ok, { ...ok, me: "all" }, { ...ok, once: "1" }, null, { ...ok, extra: 1 }] });
  assert.deepEqual(c, { done: { stop: "2026-12-24" }, ox: { may: false }, plays: [ok, ok] });
  assert.equal(S.clean({ plays: Array(150).fill(ok) }).plays.length, S.KEEP);
});

test("산타 랠리는 마지막 5거래일과 새해 첫 2거래일이다", () => {
  for (const d of ["2026-12-24", "2026-12-31", "2027-01-05"]) assert.deepEqual(S.santa(d), ["2026-12-24", "2027-01-05"], d);
  for (const d of ["2026-12-23", "2027-01-06", "2026-07-01"]) assert.equal(S.santa(d), null, d);
});

// ── 실전 계획 ──
test("3배 상품을 계좌에 많이 넣을수록 깊이 빠지고, 표에 없는 몫은 두 줄 사이를 잇는다", () => {
  for (const { size } of Object.values(S.TRIPLE)) {
    const same = (w, r) => S.sizeAt(size, w).forEach((v, i) => near(v, r[i]));
    size.forEach(r => same(r[0], r)); same(0.01, size[0]); same(3, size.at(-1));
    same(0.6, size[2].map((v, i) => v + (size[3][i] - v) * 0.4));
    size.forEach((r, i) => assert.ok(!i || r[2] < size[i - 1][2] && r[3] >= size[i - 1][3]));
  }
});

test("3배 상품의 기록은 원래 주식에 맞는 것을 쓴다", () => {
  const raw = ({ d, o, h, l, c }) => ({ d, o, h, l, c }), long = randomBars(3), young = randomBars(3, 140);
  assert.deepEqual([long, E.prepare(raw(long), { ticker: "SOXX" }), young].map(S.kind3), ["own", "chip", "fresh"]);
  for (const k of ["own", "chip", "fresh"]) { const { fall, rise } = S.TRIPLE[k], r = k === "own" ? E.X3 : E.X3[k]; assert.deepEqual([r.hold.win, r.hold.half, r.rule.win], [fall.win[0], fall.half[0], k === "own" ? S.EVE.win[1] : rise.win[1]]); }   // 카드와 질문이 같은 숫자를 말한다
});

test("크게 움직인 날과 실적 다음 날의 폭을 센다", () => {
  const b = bars([100, 111, 100, 104, 93, 93]);
  assert.deepEqual([S.bigDays(b, 0.1), S.bigDays(b, 0.03)], [[1, 1], [2, 2]]);
  const r = S.reports({ ...b, toEarnings: [2, 1, 0, 2, 1, 0] }); assert.equal(r.length, 1); near(r[0], 0.04);   // 오늘 밤 나올 실적은 아직 모른다
});

test("얼마나 가질까: 3배 상품은 계좌의 10%까지, 개별주는 잃을 돈이 정한 비율까지", () => {
  const x = left => S.sizing({ x: {}, left, px: 10 }, 10000, 0.01).fit;
  assert.deepEqual([x(90), x(119), x(121), x(500)], [0, 0, 100, 100]);   // 조금 넘은 건 그대로 둔다
  assert.equal(S.sizing({ x: {}, left: 1, px: 500 }, 1000, 0.01).fit, 0.2);   // 1주도 많으면 소수로
  const m = { stage: 1, r: 10, stop: 90, entry: 100 }, own = (size, more = {}) => S.sizing({ m, size, left: size, px: 100, adds: [], ...more }, 10000, 0.01);
  assert.deepEqual([own(15).fit, own(16).fit, own(50).fit], [0, 10, 10]); near(own(50).lose, 0.05);
  const adds = [{ qty: 50, line: 95 }]; assert.deepEqual([own(50, { adds }).fit, own(50, { adds, paused: "one" }).fit], [13, 10]);   // 앞으로 더 살 몫까지. 안 사기로 한 몫은 뺀다
  assert.deepEqual([own(50, { m: { ...m, stage: 2 } }).fit, S.sizing({ s: {}, left: 50, px: 100, adds: [] }, 10000, 0.01).fit], [0, 0]);   // 파는 가격이 본전이면 잃을 돈이 없다. 지수는 월말 규칙만 본다
});

test("실전 계획: 주식마다 필요한 것만 묻고, 많이 움직이는 것부터 세운다", () => {
  const b = (cushion = 0) => ({ profile: { cushion } }), t = (type, c) => ({ type, b: b(c) }), m = { stage: 1 };
  assert.deepEqual(S.asks({ t: t("index") }), ["fall", "check"]);
  assert.deepEqual(S.asks({ t: t("stock"), m }), ["size", "rise", "fall"]);
  assert.deepEqual(S.asks({ t: t("stock", 0.08), m }), ["size", "rise", "fall", "report"]);
  assert.deepEqual(S.asks({ t: t("stock"), m: { stage: 2, targetHit: true }, took: false }), ["fall"]);
  assert.deepEqual(S.asks({ t: t("lever"), u: { b: b(0.11) }, x: {}, took: true }), ["size", "fall", "report"]);
  assert.deepEqual(S.asks({ t: t("lever") }, b(0.08)), ["size", "rise", "fall", "report"]);   // 산 날을 모르는 3배 상품
  const own = (name, more) => ({ name, left: 10, px: 10, h: {}, t: t("stock"), m, ...more }), lever = { t: t("lever"), m: null, x: {} };
  const xs = [own("작음"), own("3배", lever), own("큼", { left: 40 }), own("세움", { h: { planned: "2026-12-24" } }), own("팔 차례", { todo: { kind: "sell" } }), own("날짜 모름", { m: null, todo: { kind: "date" } }), own("시세 없음", { m: null }), own("세웠는데 지남", { h: { planned: "2026-12-24" }, todo: { kind: "late" } })];
  assert.deepEqual(S.queue(xs).map(v => v.name), ["큼", "3배", "작음", "날짜 모름", "세웠는데 지남"]);
  assert.deepEqual(xs.filter(S.stuck).map(v => v.name), ["날짜 모름", "세웠는데 지남"]);
});
