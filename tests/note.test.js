// 내 주식 할 일(E.check), 왜 움직였나(E.force), 아침 알림 문구(note.js) 검사: node --test tests/note.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const E = require("../static/engine.js");
const N = require("../static/note.js");
const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) < tol, `${a} ≈ ${b}`);

// 날짜마다 정해진 작은 흔들림 (-1 ~ 1). 어느 날까지 자르든 같은 날은 같은 값이다
const wave = (d, k) => { let x = Date.parse(d) / 864e5 * 7919 + k * 104729; x = Math.imul(x ^ (x >>> 15), 2246822507); x = Math.imul(x ^ (x >>> 13), 3266489909); return ((x ^ (x >>> 16)) >>> 0) / 2 ** 31 - 1; };
// 마지막 날이 end이고 마지막 며칠의 종가가 tail인 시세. 그 앞은 100 근처에서 잔잔하거나, up이면 100까지 천천히 올라온다
function bars(end, tail = [], { n = 300, up = 0 } = {}) {
  const d = [end]; while (d.length < n) d.unshift(E.shiftSession(d[0], -1));
  const c = d.map((x, i) => tail[i - n + tail.length] ?? (100 - up * (n - i) / n) * (1 + 0.004 * wave(x, 1)));
  return { d, o: c, h: c.map(x => x * 1.005), l: c.map(x => x * 0.995), c };
}
const flat = end => { const { d } = bars(end), v = (x, k) => d.map(y => x * (1 + 0.001 * wave(y, k))); return { d, spy: v(500, 2), qqq: v(600, 3), vix: d.map(() => 15) }; };
const stock = (name, type, end, tail, more = {}) => { const { events = null, live = null, ticker = name, market = flat(end), raw = bars(end, tail) } = more; return { ticker, name, type, live, events, b: E.prepare(raw, { ticker, market, events }) }; };
const hold = h => ({ stop: 0, target: 0, sold: [], done: "", kept: false, restart: "", eve: "", ref: 0, entry: 100, qty: 10, ...h });
const back = (end, k) => E.shiftSession(end, -k);
const view = (h, t, u, now) => ({ ...E.check(hold(h), t, u, now), name: t.name });
const morning = end => new Date(+N.nyTime(end, "16", "00") + 3 * 36e5);   // 장이 끝나고 세 시간 뒤, 한국 아침
const say = (xs, now, market) => N.make([].concat(xs), { now, market });

test("3배 상품: 원래 주식이 10% 내려와 마감한 다음 런던장에서 판다", () => {
  const end = "2026-12-21", now = morning(end), u = stock("테슬라", "stock", end, [120, 107]), t = stock("테슬라 3배", "lever", end, [6, 4]);
  const v = view({ date: back(end, 5) }, t, u, now), n = say(v, now);
  assert.deepEqual([v.todo.kind, v.todo.qty, v.far], ["sell", 10, null]);
  assert.deepEqual(n, { title: "테슬라 3배, 오늘 전부 파세요", body: "오늘 오후 5시 런던장이 열리면 파세요. 테슬라가 산 뒤 가장 높았던 가격보다 11% 내려왔어요.", todo: 1, loud: true });
  const e2 = E.shiftSession(end, 1), late = view({ date: back(end, 5) }, stock("테슬라 3배", "lever", e2, [6, 4, 4]), stock("테슬라", "stock", e2, [120, 107, 109]), morning(e2));
  assert.equal(late.todo.kind, "late"); assert.deepEqual([say(late, morning(e2)).title, say(late, morning(e2)).loud], ["테슬라 3배, 파셨나요?", false]);   // 기록을 미뤘다고 매일 울리지 않는다
  assert.equal(E.check(hold({ date: end }), t, undefined, now).todo, undefined);   // 원래 주식 시세가 없으면 판단하지 않는다
});

test("3배 상품: 런던장이 쉬어서 아직 못 판 신호는 '지난 신호'가 아니다", () => {
  const at = end => { const k = { "2026-12-28": [120, 107, 109], "2026-12-29": [120, 107, 109, 109] }[end], now = morning(end), v = view({ date: "2026-12-16" }, stock("테슬라 3배", "lever", end, [6, 4]), stock("테슬라", "stock", end, k), now); return [v.todo.kind, v.x.signal.date, say(v, now).title]; };
  assert.deepEqual(at("2026-12-28"), ["sell", "2026-12-24", "테슬라 3배, 오늘 전부 파세요"]);   // 12/25, 12/28 런던 휴장
  assert.deepEqual(at("2026-12-29"), ["late", "2026-12-24", "테슬라 3배, 파셨나요?"]);
});

test("3배 상품: 30% 오르면 절반, 실적 전 마지막 런던장에서 절반, 정한 수량까지 줄이기", () => {
  const end = "2026-12-21", now = morning(end), low = (...tail) => [...Array(20).fill(4), ...tail], tsla = (e = end, next = null, tail = [110, 112]) => stock("테슬라", "stock", e, tail, { events: { past: [], next, other: [] } });
  const own = (tail, h = {}, u = tsla(), at = now, e = end) => view({ date: back(end, 10), entry: 4, ...h }, stock("테슬라 3배", "lever", e, tail), u, at);
  let v = own(low(5.1, 5.3)); near(v.goal, 5.2); assert.deepEqual([v.todo, v.took], [{ kind: "gain", qty: 5, price: v.goal, isNew: true }, false]);
  assert.deepEqual(say(v, now), { title: "테슬라 3배, 오늘 절반만 파세요", body: "오늘 오후 5시 런던장이 열리면 파세요. 산 가격보다 30% 넘게 올랐어요. 나머지는 그대로 두세요.", todo: 1, loud: true });
  assert.deepEqual([own(low(5.3, 5.3)).todo.kind, say(own(low(5.3, 5.3)), now).loud], ["gain", false]);   // 둘째 날부터는 조용히
  const sale = (k, price) => ({ sold: [{ date: back(end, k), qty: 5, price }] });
  for (const h of [{ kept: true }, { qty: 1 }, sale(0, 5), sale(3, 5.25), sale(3, 5.196)]) assert.equal(own(low(5.1, 5.3), h).todo, null, JSON.stringify(h));   // 안 팔기로 했거나, 1주뿐이거나, 이미 챙겼으면 묻지 않는다
  assert.deepEqual([own(low(5.1, 5.3), sale(3, 4.1)).todo.qty, own(low(5.3, 5.1)).todo], [2, null]);   // 오르기 전에 판 건 챙긴 게 아니다. 다시 내려왔으면 기다린다
  // '오늘부터 새로 보기'를 골랐으면 비싸게 산 가격이 아니라 그날 가격에서 30%
  v = own(low(5.1, 5.3), { entry: 8, restart: back(end, 5) }); near(v.goal, 5.2); assert.equal(v.todo.kind, "gain"); assert.match(say(v, now).body, /새로 보기 시작한 날보다 30% 넘게 올랐어요/);
  // 실전 계획에서 계좌의 10%까지만 갖기로 했으면, 그 수량이 될 때까지 알려준다. 급한 일이 먼저다
  v = own(low(4.1), { keep: 4 }); assert.deepEqual([v.todo, say(v, now).title, say(v, now).loud], [{ kind: "trim", qty: 6 }, "테슬라 3배, 정한 만큼 줄이세요", false]);
  assert.deepEqual([own(low(4.1), { keep: 10 }).todo, own(low(5.1, 5.3), { keep: 4 }).todo.kind, own(low(4.1), { keep: 4 }, tsla(end, null, [120, 107])).todo.kind], [null, "gain", "sell"]);
  // 실적은 12/22 미국장이 끝난 뒤. 런던장은 그보다 네 시간 반 먼저 닫는다
  const eve = (h, at) => own(low(4.1), h, tsla(end, "2026-12-22"), at); v = eve(); assert.deepEqual([v.todo, say(v, now).loud], [{ kind: "eve", qty: 5, date: "2026-12-22" }, true]);
  assert.match(say(v, now).body, /^이번 장이 끝난 뒤 테슬라 실적이 나와요\. 3배 상품은/); assert.equal(eve({}, new Date("2026-12-22T16:29:00Z")).todo.kind, "eve"); assert.equal(eve({}, new Date("2026-12-22T16:30:00Z")).todo, null);
  for (const h of [{ eve: "2026-12-22" }, { qty: 1 }, { sold: [{ date: "2026-12-22", qty: 5, price: 4 }] }, { date: "2026-12-22" }, sale(3, 5.3)]) assert.equal(eve(h).todo, null, JSON.stringify(h));
  assert.equal(own(low(4.1), {}, tsla(end, "2026-12-23")).todo, null);
  // 런던이 쉬는 날(12/25, 12/28)에 실적이 나오면 그 앞에 열리는 12/24에 줄인다
  const off = e => own(low(4.1), {}, tsla(e, "2026-12-28"), morning(e), e).todo; assert.deepEqual([off("2026-12-22"), (off("2026-12-23") || {}).kind, off("2026-12-24")], [null, "eve", null]);
});

test("개별주: 손절, 비상, 실적 전날, 익절", () => {
  const end = "2026-12-21", now = morning(end), h = { date: back(end, 10) }, one = (tail, more, hh) => view({ ...h, ...hh }, stock("애플", "stock", end, tail, more), null, now);
  let v = one([96.5]); assert.equal(v.todo.kind, "sell"); assert.match(say(v, now).title, /^애플, 오늘 밤 전부 파세요$/); assert.match(say(v, now).body, /^오늘 밤 11시 30분 장이 열리면 파세요\. 파는 가격 \$9\d\.\d\d 아래인 \$96\.50로 마감했어요\.$/);
  const r = bars(end, [99.8]); r.l[299] = 60; v = one([], { raw: r }); assert.deepEqual([v.todo.kind, v.m.signal.type], ["sell", "emergency"]); assert.match(say(v, now).body, /비상 주문 가격 .*까지 떨어졌어요\. 걸어둔 주문이 안 팔렸으면 오늘 밤/);
  v = one([], { live: { price: 60 } }); assert.equal(v.todo.kind, "touch"); assert.equal(say(v, now).loud, true);
  // 테슬라는 실적 다음 날 크게 움직여서, 수익이 얇으면 발표 전에 절반을 줄인다
  const ev = { past: [], next: "2026-12-22", other: [] }; v = one([], { ticker: "TSLA", events: ev });
  assert.deepEqual([v.todo.kind, v.todo.qty], ["eve", 5]); assert.deepEqual([say(v, now).title, say(v, now).loud], ["애플, 오늘 밤 절반만 파세요", true]);
  assert.equal(one([], { ticker: "TSLA", events: ev }, { eve: "2026-12-22" }).todo, null); assert.equal(one([], { ticker: "TSLA", events: ev }, { qty: 1 }).todo, null);
  v = one([110]); assert.deepEqual([v.todo.kind, v.todo.qty], ["third", 3]); assert.deepEqual([say(v, now).title, say(v, now).loud], ["애플, 1/3만 팔아 수익 챙기세요", true]);
  v = one([110, 110]); assert.deepEqual([v.todo.kind, say(v, now).loud], ["third", false]);   // 둘째 날부터는 조용히
  assert.equal(one([110], {}, { kept: true }).todo, null);
  // 실적 전에 줄였거나 계획대로 덜어낸 건 이익을 챙긴 게 아니라서, 남은 수량의 1/3을 다시 알려준다. 화면에 보이는 반올림한 가격에 팔았으면 챙긴 것이다
  const sold = (k, price, qty = 4) => ({ sold: [{ date: back(end, k), qty, price }] }), goal = one([110]).m.target;
  assert.deepEqual(one([110], {}, sold(2, 100)).todo, { ...one([110]).todo, qty: 2 });
  for (const x of [sold(0, 104), sold(2, goal - 0.004)]) assert.equal(one([110], {}, x).todo, null);
  assert.deepEqual([one([], {}, { keep: 4 }), one([], {}, { keep: 10 }), one([], {}, { keep: 4, ...sold(0, 100, 6) }), one([96.5], {}, { keep: 4 })].map(v => v.todo && [v.todo.kind, v.todo.qty]), [["trim", 6], null, null, ["sell", 10]]);
});

test("지수: 월말 판정이 바뀐 날에만 소리를 낸다", () => {
  const end = "2026-11-30", at = (e, k) => { const now = morning(e), v = view({ date: "2026-10-01", qty: 10 }, stock("나스닥100", "index", e, null, { raw: bars(e, Array(k).fill(90), { up: 15 }) }), null, now); return [v.todo && v.todo.kind, say(v, now)]; };
  let [kind, n] = at(end, 5); assert.equal(kind, "half"); assert.deepEqual([n.title, n.loud, n.todo], ["나스닥100, 절반만 파세요", true, 1]); assert.match(n.body, /급하진 않아요\. 12\/31\(목\) 전까지만/);
  [kind, n] = at("2026-12-01", 6); assert.deepEqual([kind, n.loud], ["half", false]);
});

test("고칠 것: 산 날짜가 없거나 주식이 나뉜 경우", () => {
  const end = "2026-12-21", now = morning(end), t = stock("애플", "stock", end), c = E.closeOn(t.b, "2026-12-14");
  assert.deepEqual([say(view({ date: "" }, t, null, now), now).title, view({ date: "" }, t, null, now).todo.kind], ["애플, 산 날짜를 넣어주세요", "date"]);
  assert.equal(E.splitSince(hold({ date: "2026-12-14", entry: 1000, ref: c * 10 }), t.b), 10); assert.equal(E.splitSince(hold({ date: "2026-12-14", ref: c }), t.b), 1);
  const v = view({ date: "2026-12-14", entry: 10, ref: c / 10 }, t, null, now); assert.equal(v.todo.kind, "fix"); assert.equal(say(v, now).loud, false);
});

test("할 일이 여럿이면 급한 것부터 한 통에", () => {
  const end = "2026-12-21", now = morning(end), xs = [view({ date: "" }, stock("애플", "stock", end), null, now), view({ date: back(end, 5) }, stock("테슬라 3배", "lever", end, [6, 4]), stock("테슬라", "stock", end, [120, 107]), now), view({ date: back(end, 5) }, stock("구글", "stock", end), null, now)];
  assert.deepEqual(say(xs, now), { title: "오늘 할 일 2가지", body: "· 테슬라 3배, 오늘 전부 팔기\n· 애플, 산 날짜 넣기", todo: 2, loud: true });
});

test("할 일이 없는 날: 소리 없이 한 줄. 무엇이 어떻게 움직였고 얼마나 남았는지", () => {
  const end = "2026-12-21", now = morning(end), M = flat(end), own = (name, tail, more, at = now) => view({ date: back(end, 5) }, stock(name, "stock", end, tail, more), null, at);
  let n = say(own("테슬라", [102]), now, M); assert.deepEqual([n.title, n.loud, n.todo], ["테슬라, 그대로 두세요", false, 0]); assert.match(n.body, /^지난밤 테슬라 \+\d\.\d%, 시장은 조용했는데 혼자 올랐어요\. 파는 가격까지 \d\.\d% 남았어요\.$/);
  n = say([own("테슬라", [102]), own("애플")], now, M); assert.equal(n.title, "내 주식 2개, 그대로 두세요"); assert.match(n.body, /^지난밤 테슬라 \+\d\.\d%, .* 파는 가격에 가장 가까운 건 애플, \d\.\d% 남았어요\.$/);
  n = say(own("테슬라", [102], { events: { past: [], next: "2026-12-24", other: [] } }), now, M); assert.match(n.body, /테슬라는 12\/24\(목\)에 실적이 나와요\.$/);
  n = say(own("테슬라", [98.6, 98.2]), now, M); assert.equal(n.title, "테슬라, 파는 가격이 가까워요"); assert.match(n.body, /^테슬라가 \$\d+\.\d\d 아래로 마감하면 파는 날이에요\. \d\.\d% 남았어요\.$/); assert.equal(n.loud, false);
  const q = view({ date: "2026-12-10" }, stock("나스닥100", "index", end), null, now); assert.match(say(q, now, M).body, /^지난밤 나스닥100은 .*였어요\. 다음 확인은 12\/31\(목\)이에요\.$/);
  // 주말을 넘긴 월요일에는 지난 얘기를 되풀이하지 않고, 이번 주에 볼 가격을 말한다
  const fri = "2026-12-18", mon = new Date("2026-12-21T02:00:00Z"), w = view({ date: back(fri, 5) }, stock("테슬라 3배", "lever", fri), stock("테슬라", "stock", fri), mon);
  assert.match(say(w, mon, flat(fri)).body, /^테슬라가 \$\d+\.\d\d 아래로 마감하면 파는 날이에요\. 10\.0% 남았어요\.$/);
  // 가격이 밀렸으면 소리로 알린다. 하나만 밀려도 마찬가지고, 오래 멈춘 주식이면 매일 울리지는 않는다
  const late = new Date("2026-12-23T00:00:00Z"), lag = (xs, at = late) => { const { title, loud } = say(xs, at, flat(fri)); return [title, loud]; }, fresh = view({ date: back(fri, 5) }, stock("애플", "stock", "2026-12-22"), null, late);
  assert.deepEqual(lag(w), ["새 안내가 늦어지고 있어요", true]); assert.deepEqual(lag([fresh, w]), ["새 안내가 늦어지고 있어요", true]); assert.equal(lag(fresh)[0], "애플, 그대로 두세요"); assert.deepEqual(lag(w, new Date("2026-12-31T00:00:00Z")), ["새 안내가 늦어지고 있어요", false]);
  assert.equal(say([], now).body, "내 주식을 넣어두면 파는 날을 알려드려요."); assert.match(say({ ...E.check(hold({}), null, null, now), name: "COST" }, now).body, /시세를 받지 못한/);
});

test("위기 매수: 고점 뒤로 처음 −20, −30, −40%에 닿은 아침에만 소리를 낸다", () => {
  const end = "2026-12-21", now = morning(end), M = (...tail) => { const m = flat(end), n = m.spy.length; return { ...m, spy: m.spy.map((v, i) => i < n - tail.length ? 500 : tail[i - n + tail.length]) }; }, at = (...tail) => say([], now, M(...tail));
  assert.deepEqual(at(395), { title: "폭락이에요. 지금이 1차 매수예요", body: "S&P500이 최고가보다 21% 내려왔어요. 위기용 현금의 1/3까지 S&P500 ETF로 사도 돼요. 빚은 내지 마세요.", todo: 1, loud: true });
  assert.equal(at(395, 405, 398).loud, false);   // 선 근처를 오르내린다고 또 울리지 않는다
  assert.match(at(395, 340).title, /2차 매수/); assert.match(at(395, 340, 295).body, /위기용 현금의 전부까지/); assert.match(at(480).body, /^S&P500은 최고가보다 4\.0% 아래예요\. 내 주식을 넣어두면/);
  const v = view({ date: back(end, 5) }, stock("테슬라 3배", "lever", end, [6, 4]), stock("테슬라", "stock", end, [120, 107]), now);
  assert.deepEqual(say(v, now, M(395)), { title: "오늘 할 일 2가지", body: "· 테슬라 3배, 오늘 전부 팔기\n· S&P500, 1차 위기 매수", todo: 2, loud: true });
  assert.equal(say([], now, null).body, "내 주식을 넣어두면 파는 날을 알려드려요.");   // 시장 시세를 못 받았을 때
});

test("나눠 사기: 다음 차례가 된 첫날에만 소리를 내고, 위험 한도를 넘으면 쉰다", () => {
  const end = "2026-12-21", now = morning(end), own = (tail, h, name = "애플") => view({ date: back(end, 5), qty: 6, first: 100, last: "", plan: [3, 2], ...h }, stock(name, "stock", end, tail), null, now);
  let v = own([98]), n = say(v, now); assert.deepEqual([v.todo.kind, v.todo.qty, v.todo.steps], ["add", 3, [2]]);
  assert.deepEqual([n.title, n.todo, n.loud], ["애플, 오늘 밤 2차로 더 사세요", 1, true]); assert.match(n.body, /^정해둔 가격 \$98\.\d\d 아래인 \$98\.00로 마감했어요\. 몇 주인지는 앱에 있어요\.$/);
  v = own([98, 98]); assert.deepEqual([v.todo.kind, say(v, now).loud], ["add", false]);   // 안 샀다고 매일 울리지 않는다
  v = own([98, 96.3]); assert.deepEqual([v.todo.steps, v.todo.qty, say(v, now).title, say(v, now).loud], [[2, 3], 5, "애플, 오늘 밤 2·3차로 더 사세요", true]);
  assert.match(say([own([98]), own([98], {}, "구글")], now).body, /^· 애플, 오늘 밤 2차로 더 사기\n· 구글, 오늘 밤 2차로 더 사기$/);
  // 지수는 가격이 아니라 날짜로: 한 달(21거래일)이 지난 첫날
  const index = k => view({ date: bars(end).d.at(-1 - k), qty: 4, plan: [3, 3] }, stock("나스닥100", "index", end, null, { raw: bars(end, [], { up: 15 }) }), null, now);
  v = index(20); assert.deepEqual([v.todo.kind, v.todo.steps, say(v, now)], ["add", [2], { title: "나스닥100, 오늘 밤 2차로 더 사세요", body: "지난번에 산 지 한 달이 지났어요. 하루이틀 늦어도 괜찮아요. 몇 주인지는 앱에 있어요.", todo: 1, loud: true }]);
  assert.equal(say(index(21), now).loud, false); assert.equal(index(19).todo, null);
  // 계좌 위험이 한도를 넘으면 더 사라는 말만 거둔다. 팔라는 말은 남는다
  const sum = xs => xs.reduce((s, x) => s + x.risk, 0), pair = () => [own([98]), view({ date: back(end, 5) }, stock("구글", "stock", end, [96.5]), null, now)], after = lim => E.hush(pair(), lim), kinds = xs => xs.map(x => x.todo && x.todo.kind), total = sum(pair()), wide = { one: 1e9, index: 1e9 };
  assert.deepEqual([kinds(after({ ...wide, all: total + 1 })), kinds(after({ ...wide, all: total - 1 }))], [["add", "sell"], [null, "sell"]]); assert.equal(after({ ...wide, all: total - 1 })[0].paused, "all");
  assert.deepEqual([undefined, null, E.limitsOf(0, 0.01)].map(lim => kinds(after(lim))[0]), ["add", "add", "add"]);   // 계좌 금액을 모르면 한도도 없다
  // 그 종목만 너무 많아질 때도 쉰다. 더 안 살 테니 위험에서도 뺀다
  const stake = E.stakeOf(own([98])); v = after({ one: stake - 1, index: 1e9, all: 1e9 }); assert.deepEqual([kinds(v), v[0].paused], [[null, "sell"], "one"]); near(v[0].risk, own([98]).risk - own([98]).extra); assert.equal(after({ one: stake + 1, index: 1e9, all: 1e9 })[0].paused, undefined);
  const q = lim => E.hush([index(20)], { one: 0, all: 1e9, index: lim })[0], full = 10 * index(20).px; assert.deepEqual([q(full + 1).todo.kind, q(full - 1).todo], ["add", null]);
});

test("잠긴 화면에 뜨는 글이라 금액과 수량은 나오지 않는다", () => {
  const end = "2026-12-21", now = morning(end), M = flat(end), big = { date: back(end, 5), qty: 12345 };
  for (const v of [view(big, stock("테슬라", "stock", end, [95]), null, now), view(big, stock("테슬라", "stock", end, [110]), null, now), view(big, stock("테슬라 3배", "lever", end, [6, 4]), stock("테슬라", "stock", end, [120, 107]), now), view({ ...big, entry: 3 }, stock("테슬라 3배", "lever", end, [4]), stock("테슬라", "stock", end), now), view({ ...big, keep: 345 }, stock("테슬라 3배", "lever", end, [4]), stock("테슬라", "stock", end), now), view(big, stock("테슬라 3배", "lever", end, [4]), stock("테슬라", "stock", end, [], { events: { past: [], next: "2026-12-22", other: [] } }), now), view(big, stock("테슬라", "stock", end), null, now), view({ ...big, first: 100, plan: [12345, 12345] }, stock("스페이스X", "stock", end, [98, 96.3]), null, now), view({ ...big, date: bars(end).d.at(-21), plan: [12345, 12345] }, stock("나스닥100", "index", end, null, { raw: bars(end, [], { up: 15 }) }), null, now)]) {
    const n = say(v, now, M), all = n.title + n.body; assert.ok(!/12,?345|\d주|만원|\u2060|undefined|NaN/.test(all), all); assert.ok([...n.title].length <= 24, n.title);
  }
});

test("왜 움직였나: 시장을 따라간 몫과 혼자 움직인 몫으로 딱 나뉜다", () => {
  // 시장이 1% 움직이면 2% 움직이던 주식
  const n = 300, d = bars("2026-12-21").d, m = [500], s = [100]; let k = 1;
  const step = i => { k = k * 16807 % 2147483647; return i === n - 1 ? 0.01 : (k / 2147483647 - 0.5) * 0.02; };
  for (let i = 1; i < n; i++) { const r = step(i); m.push(m[i - 1] * (1 + r)); s.push(s[i - 1] * (1 + 2 * r + (i === n - 1 ? 0.03 : i % 2 ? 0.001 : -0.001))); }
  const b = E.prepare({ d, o: s, h: s, l: s, c: s }, { ticker: "X", market: null }), other = m.map((_, i) => 300 + (i * 7) % 5), f = E.force(b, { d, spy: other, qqq: m });
  near(f.beta, 2, 0.05); near(f.mk, 0.02, 0.001); near(f.own, 0.03, 0.001); near(f.mk + f.own, f.r, 1e-12); assert.ok(f.z > 2); assert.equal(f.d, "2026-12-21");   // 더 비슷하게 움직인 쪽(qqq)을 고른다
  assert.equal(E.force({ ...b, n: 40 }, { d, spy: m }), null); assert.equal(E.force(b, null), null);
  const say = (r, mk, z) => N.why({ r, mk, own: r - mk, z });
  assert.equal(say(0.031, 0.012, 1.2), "시장보다 훨씬 세게 올랐어요"); assert.equal(say(-0.031, -0.012, -1.2), "시장보다 훨씬 많이 내렸어요");
  assert.equal(say(0.02, 0.018, 0.1), "시장 따라 올랐어요"); assert.equal(say(-0.108, -0.091, -0.8), "시장 따라 내렸어요");
  assert.equal(say(0.02, -0.01, 1.5), "시장은 내렸는데 혼자 올랐어요"); assert.equal(say(-0.02, 0.01, -1.5), "시장은 올랐는데 혼자 내렸어요");
  assert.equal(say(0.005, 0.02, -0.9), "시장만큼은 못 올랐어요"); assert.equal(say(-0.005, -0.02, 0.9), "시장보다는 덜 내렸어요");
  assert.equal(say(-0.104, 0.002, -4), "시장은 조용했는데 혼자 내렸어요"); assert.equal(say(-0.005, 0.001, -0.3), "조용한 하루였어요");
});

test("조사와 시간 말", () => {
  assert.deepEqual(["테슬라", "애플", "나스닥100", "스페이스X", "S&P500", "IBM"].map(x => N.josa(x, "이가")), ["테슬라가", "애플이", "나스닥100이", "스페이스X가", "S&P500이", "IBM이"]);
  assert.equal(N.night("2026-12-21", new Date("2026-12-21T23:40:00Z")), "지난밤"); assert.equal(N.night("2026-12-18", new Date("2026-12-21T01:40:00Z")), "12/18(금)");
  assert.deepEqual([N.day("2026-12-21", "2026-12-24"), N.day("2025-01-02", "2026-12-24")], ["12/21(월)", "25년 1/2(목)"]);
  const k = N.sellTime(new Date("2026-12-24T23:40:00Z")); assert.deepEqual([k.head, k.at], ["12/28(월) 밤", "12/28(월) 밤 11시 30분"]);
  assert.equal(N.londonTime(new Date("2026-12-24T23:40:00Z")).text, "12/29(화) 오후 5시 런던장이 열리면"); assert.equal(N.londonTime(new Date("2026-12-22T09:00:00Z")).head, "지금");
});
