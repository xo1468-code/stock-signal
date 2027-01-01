/* 전략 교육: 강의에 나오는 숫자와 계산. 보여주는 일은 app.js가 한다.
   따로 적지 않은 숫자는 규칙을 정할 때 안 쓴 두 기록의 평균이다: 유명한 종목 39개(2018년부터, 26,326번)와 미국 대형주 489개(2013~2017년, 192,751번).
   50일선과 200일선 위에 있는 날의 다음 날 시가에 사고 수수료까지 뺐다. 유명한 종목의 1999~2017년 기록에서도 방향은 모두 같았다. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./engine.js"));
  else root.Study = factory(root.Engine);
})(typeof self !== "undefined" ? self : this, function (E) {
  "use strict";
  const sum = (xs, f) => xs.reduce((s, x) => s + f(x), 0);
  const MONTH = 21;

  const LESSONS = [
    { key: "split", name: "나눠 사기", hook: "한 번에 다 사지 마세요.", color: "#8fa35a", fig: Math.round(E.WAYS.split * 100) + "%", small: "이익으로 끝난 비율. 한 번에 다 사면 60%" },
    { key: "stop", name: "파는 가격", hook: "가까우면 더 후회해요.", color: "#d0604a", fig: "55%", small: "3% 빠졌다고 팔면, 이만큼은 한 달 안에 되돌아왔어요" },
    { key: "take", name: "이익 챙기기", hook: "94% 이기는 방법의 함정.", color: "#d39a3a", fig: "94%", small: "이겨도 한 번 지면 다 까먹는 방법" },
    { key: "size", name: "얼마나 살까", hook: "다 넣어도 별로 더 못 벌어요.", color: "#5fae8f", fig: "9%와 8%", small: "한 종목에 다 넣을 때와 넷으로 나눌 때, 1년에 번 돈" },
    { key: "chart", name: "차트 신호", hook: "좋은 차트가 더 오를까?", color: "#7fb0a8", fig: "53%", small: "신호가 다 좋을 때 한 달 뒤 오른 비율. 다 나쁠 때는 58%" },
    { key: "triple", name: "3배 상품", hook: "테슬라는 제자리, 3배는 −68%.", color: "#c96f8e", fig: "−68%", small: "테슬라가 1년 뒤 제자리일 때 TSL3" },
    { key: "saying", name: "주식 격언", hook: "진짜인지 재봤어요.", color: "#a788c8", fig: "O 아니면 X", small: "산타 랠리부터 '빚내서라도 사라'까지 8개" },
  ];

  // 2강. x만큼 빠져 마감하면 파는 방법(석 달까지 들고 감): 판 뒤 한 달 안에 산 가격으로 돌아온 비율, 이익으로 끝난 비율, 가장 나빴던 5%의 평균
  const STOPS = [{ x: 0.03, back: 0.55, win: 0.29, bad: -0.11 }, { x: 0.05, back: 0.43, win: 0.39, bad: -0.13 }, { x: 0.08, back: 0.29, win: 0.48, bad: -0.15 }, { x: 0.10, back: 0.22, win: 0.51, bad: -0.17 }];
  const OURS = { back: 0.25, win: 0.63, bad: -0.16, gap: 0.087, gain: 0.076, loss: -0.084 };   // 앱 규칙 전체(나눠 사고, 첫 목표에서 3분의 1). gap = 산 가격에서 파는 가격까지의 평균, gain·loss = 이겼을 때와 졌을 때의 평균
  // 3강. 첫 목표에 닿았을 때 얼마나 파나. best = 가장 잘 풀린 5%의 평균. 가장 나빴던 5%는 셋 다 −16%
  const TAKES = [{ key: "all", part: 1, win: 0.64, mean: 0.012, best: 0.14 }, { key: "third", part: 1 / 3, win: 0.63, mean: 0.019, best: 0.28 }, { key: "none", part: 0, win: 0.57, mean: 0.022, best: 0.37 }];
  const TRAP = { goal: 0.03, win: 0.94, gain: 0.030, loss: -0.27, mean: 0.014 };   // 3% 오르면 다 팔고, 손해면 1년까지 버티기
  // 4강. 한 종목에 계좌의 몇 %씩 넣고 앱 규칙으로 쉬지 않고 사고판 모의 계산: 해마다 번 비율, 1년 뒤 손해였던 비율, 가장 깊이 빠진 폭.
  // half = 유명한 종목의 1999년 6월~2017년 기록(닷컴, 리먼 위기)에서 한 번이라도 꼭대기에서 반토막 난 계좌
  const SIZES = [{ w: 1, year: 0.09, red: 0.32, deep: -0.32, half: 1 }, { w: 0.5, year: 0.09, red: 0.28, deep: -0.24, half: 0.81 }, { w: 0.25, year: 0.08, red: 0.25, deep: -0.23, half: 0.55 }, { w: 0.1, year: 0.08, red: 0.21, deep: -0.20, half: 0 }];
  const ROW3 = 0.49;     // 63% 이기는 방법으로 20번 사고팔 때 세 번 이상 연달아 지는 일이 한 번이라도 생길 확률
  // 5강. 같은 종목 안에서 비교. up = 한 달 뒤 올라 있던 비율, drop = 한 달 안에 15% 넘게 빠진 적이 있는 비율. [앞의 상태, 뒤의 상태]
  const CHARTS = [
    { key: "ma", name: "이동평균선", sides: ["200일 평균 위", "200일 평균 아래"], up: [0.54, 0.57], drop: [0.14, 0.16] },
    { key: "cloud", name: "일목 구름", sides: ["구름 위", "구름 아래"], up: [0.53, 0.57], drop: [0.14, 0.16] },
    { key: "adx", name: "ADX", sides: ["오르는 힘이 셈", "내리는 힘이 셈"], up: [0.53, 0.57], drop: [0.13, 0.16] },
    { key: "rsi", name: "RSI", sides: ["70 위", "30 아래"], up: [0.52, 0.57], drop: [0.12, 0.17] },
    { key: "macd", name: "MACD", sides: ["신호선 위", "신호선 아래"], up: [0.55, 0.55], drop: [0.14, 0.15] },
    { key: "band", name: "볼린저밴드", sides: ["위쪽 띠 위", "아래쪽 띠 아래"], up: [0.55, 0.58], drop: [0.12, 0.14] },
  ];
  const OTHERS = [   // 접어 두는 나머지 신호
    { name: "50일 평균", sides: ["위", "아래"], up: [0.54, 0.56], drop: [0.14, 0.16] },
    { name: "5일·20일 평균", sides: ["골든크로스", "데드크로스"], up: [0.55, 0.56], drop: [0.13, 0.13] },
    { name: "50일·200일 평균", sides: ["골든크로스 뒤 한 달", "데드크로스 뒤 한 달"], up: [0.56, 0.56], drop: [0.12, 0.14] },
    { name: "1년 최고가", sides: ["5% 안쪽", "30% 넘게 아래"], up: [0.53, 0.59], drop: [0.10, 0.18] },
  ];
  const BOTH = { up: [0.53, 0.58], drop: [0.13, 0.17] };   // 50일선, 200일선, 구름, ADX 네 가지가 모두 좋은 날과 모두 나쁜 날
  // 한 종목에 1%씩 걸고 10종목까지 들고 가는 계좌로 모의 계산. [앱처럼 50일선 아래면 쉬고 200일선 아래면 절반만, 차트를 안 보고 매번 다]. 거래 하나씩 보면 50일선 아래에서 산 쪽이 오히려 조금 더 자주 이겼다(63%와 61%)
  const REST = { year: [0.054, 0.060], deep: [-0.15, -0.17] };
  // 6강. 진짜 TSL3 기록(2021년 3월~2026년 12월). same = 테슬라가 산 값의 3% 안쪽으로 돌아왔을 때 TSL3(가운데 값), lost = 테슬라는 올랐는데 TSL3는 손해였던 비율
  const TRIPLES = [{ name: "1주", days: 5, same: -0.01, lost: 0.11 }, { name: "한 달", days: 21, same: -0.07, lost: 0.17 }, { name: "석 달", days: 63, same: -0.24, lost: 0.22 }, { name: "반년", days: 126, same: -0.41, lost: 0.33 }, { name: "1년", days: 252, same: -0.68, lost: 0.73 }];
  // 7강. S&P500은 1993년, 나스닥100은 1999년부터 2026년 12월까지의 ETF 기록(배당 포함)
  const SAYINGS = [
    { key: "may", q: "5월에 팔고 떠나라", yes: false, fact: "5월부터 10월까지는 <b>79%</b> 확률로 올랐어요. 나머지 반년도 똑같이 79%예요.", so: "해마다 5월에 팔고 11월에 다시 샀다면 1만원이 9만원, 계속 들고 있었다면 30만원이에요. 달력 보고 팔지 마세요." },
    { key: "santa", q: "연말에는 산타 랠리가 온다", yes: true, fact: "12월 마지막 5일부터 새해 첫 2일까지(장이 열린 날)는 <b>70%</b> 확률로 올랐어요. 아무 7일이나 고르면 60%예요.", so: "오른 폭은 평균 0.8%로 작아요. 이것만 보고 사지는 마세요." },
    { key: "monday", q: "월요일에는 떨어진다", yes: false, fact: "월요일은 <b>56%</b> 확률로 올랐어요. 다섯 요일 중 가장 자주 올랐어요.", so: "요일은 신경 쓰지 않아도 돼요." },
    { key: "high", q: "가장 비쌀 때 사면 물린다", yes: false, fact: "1년 중 가장 비싼 날 사도 1년 뒤 <b>87%</b>가 이익이었어요. 아무 날이나 사면 82%예요.", so: "비싸 보인다고 기다릴 필요는 없어요. 지수 얘기예요. 개별주는 아무 날과 비슷했어요." },
    { key: "long", q: "오래 들고 있으면 이긴다", yes: true, fact: "하루 뒤에는 54%, 1년 뒤에는 82%, 10년 뒤에는 <b>92%</b>가 이익이었어요.", so: "S&P500 얘기예요. 회사 하나는 망하기도 해서 장담 못 해요." },
    { key: "crash", q: "폭락한 날 사면 무조건 번다", yes: false, fact: "3% 넘게 빠진 날 사면 1년 뒤 S&P500은 88%가 이익이었지만, 나스닥100은 <b>53%</b>였어요. 아무 날(80%)보다 나빠요.", so: "하루 빠졌다고 다 사지 말고 나눠 사세요." },
    { key: "ten", q: "가장 오른 10일만 놓쳐도 반도 못 번다", yes: true, fact: "34년 가까이 계속 들고 있었다면 30배, 가장 오른 10일만 빠지면 <b>13배</b>예요.", so: "그 10일은 모두 폭락 앞뒤 2주 안에 있었어요. 무서워서 다 팔면 오르는 날도 놓쳐요." },
    { key: "debt", q: "폭락하면 빚내서라도 사라", yes: false, fact: "큰 위기 5번 모두 결국 올랐어요. 그런데 빚을 냈다면 <b>3번은 강제로</b> 팔렸어요.", so: "사는 건 맞고, 빚은 틀려요." },
  ];
  // 산타 랠리 기간(그해 마지막 5거래일과 다음 해 첫 2거래일) 안이면 [시작, 끝]
  function santa(d) {
    const y = +d.slice(0, 4) - (d.slice(5, 7) === "01" ? 1 : 0), go = (from, dir, k) => Array.from({ length: k }).reduce(x => E.shiftSession(x, dir), from), from = go(`${y + 1}-01-01`, -1, 5), to = go(`${y}-12-31`, 1, 2);
    return d >= from && d <= to ? [from, to] : null;
  }

  // 강의마다 한 문제. ok = 맞는 답의 차례
  const QUIZ = {
    split: { q: "쓸 돈이 100만원이에요. 오늘은 얼마어치 살까요?", a: ["100만원어치 다", "50만원어치만"], ok: 1, why: "나머지 절반은 떨어지면 두 번에 나눠 사요. 안 떨어지면 안 사도 돼요." },
    stop: { q: "떨어질까 봐 무서워요. 뭘 바꿀까요?", a: ["사는 수량을 적게", "파는 가격을 가깝게"], ok: 0, why: "가까우면 잠깐 흔들려도 팔려요. 적게 사면 같은 만큼 빠져도 덜 잃어요." },
    take: { q: "10주를 샀고 첫 목표에 닿았어요. 몇 주 팔까요?", a: ["10주 다", "3주만"], ok: 1, why: "3주로 번 돈을 챙기고, 7주는 더 오를 때를 기다려요." },
    size: { q: "세 번 연달아 손해 봤어요. 다음에는 얼마나 살까요?", a: ["평소만큼", "두 배로 사서 만회"], ok: 0, why: "세 번 연달아 지는 건 흔한 일이에요. 두 배로 사면 네 번째에 두 배로 아파요." },
    chart: { q: "차트 신호가 다 좋은 주식이에요. 한 달 뒤 오를 확률은?", a: ["다른 때보다 훨씬 높다", "다른 때와 비슷하다"], ok: 1, why: "신호는 오를지 말지를 못 맞혀요. 크게 빠질 위험이 조금 줄어들 뿐이에요." },
    triple: { q: "산 지 1년, 테슬라가 산 날 가격 그대로예요. TSL3는?", a: ["절반 넘게 줄었다", "TSL3도 그대로"], ok: 0, why: "오르내릴 때마다 조금씩 깎여요. 그래서 짧게만 들고 가요." },
  };

  // ── 계산 ──────────────────────────────────────────────
  // 2강: 아무 날 다음 시가에 사서 한 달 안에 x만큼 빠져 마감한 비율(hit)과, 그 뒤 한 달 안에 산 가격으로 돌아온 비율(back). 기록이 짧으면 null
  function touch(b, x) {
    let n = 0, hit = 0, back = 0;
    for (let i = 60; i + 2 * MONTH + 1 < b.n; i++) {
      const e = b.o[i + 1];
      let j = i + 1;
      n++;
      while (j <= i + MONTH && b.c[j] > e * (1 - x)) j++;
      if (j > i + MONTH) continue;
      hit++;
      for (let k = j + 1; k <= j + MONTH; k++) if (b.c[k] >= e) { back++; break; }
    }
    return n < 250 ? null : { hit: hit / n, back: hit ? back / hit : null, n };
  }

  // 4강: 이길 확률 p로 n번. true = 이김
  const flips = (n, p, rand = Math.random) => Array.from({ length: n }, () => rand() < p);
  const longestLoss = xs => xs.reduce(([now, top], w) => w ? [0, top] : [now + 1, Math.max(top, now + 1)], [0, 0])[1];

  // 5강: 차트 신호 여섯 가지. 마지막 값은 engine.js가 쓰는 값과 같다
  function signals(b) {
    const n = b.n, c = b.c, mix = (p, v) => p + (v - p) / 14, rsi = [null], adx = [null], up = [false];
    const ema = (xs, k) => { let p = xs[0]; return xs.map(x => p += (x - p) * 2 / (k + 1)); };
    let g = 0, l = 0, pd = 0, md = 0, dx = null;
    for (let i = 1; i < n; i++) {
      const d = c[i] - c[i - 1], u = b.h[i] - b.h[i - 1], w = b.l[i - 1] - b.l[i];
      g = mix(g, Math.max(d, 0)); l = mix(l, Math.max(-d, 0)); rsi.push(g + l ? 100 * g / (g + l) : 50);
      pd = mix(pd, u > w && u > 0 ? u : 0); md = mix(md, w > u && w > 0 ? w : 0);
      const x = pd + md > 0 ? Math.abs(pd - md) / (pd + md) * 100 : 0;
      dx = dx == null ? x : mix(dx, x); adx.push(dx); up.push(pd > md);
    }
    const fast = ema(c, 12), slow = ema(c, 26), macd = fast.map((v, i) => v - slow[i]), mid = E.sma(c, 20);
    const sd = mid.map((m, i) => m == null ? null : Math.sqrt(sum(c.slice(i - 19, i + 1), v => (v - m) ** 2) / 20));
    return { rsi, adx, up, macd, signal: ema(macd, 9), mid, high: mid.map((m, i) => m == null ? null : m + 2 * sd[i]), low: mid.map((m, i) => m == null ? null : m - 2 * sd[i]), cloud: E.cloud(b) };
  }
  // 지금 어느 쪽인가: 0 = CHARTS의 앞의 상태, 1 = 뒤의 상태, -1 = 어느 쪽도 아님, null = 기록이 짧아 모름
  function sideOf(key, b, x) {
    const i = b.n - 1, c = b.c[i], k = x.cloud[i], pick = (a, z) => a ? 0 : z ? 1 : -1;
    if (b.n < 60) return null;
    if (key === "ma") return b.maTrend[i] == null ? null : pick(c > b.maTrend[i], true);
    if (key === "cloud") return k ? pick(c > k[1], c < k[0]) : null;
    if (key === "adx") return x.adx[i] > 25 ? pick(x.up[i], true) : -1;
    if (key === "rsi") return pick(x.rsi[i] > 70, x.rsi[i] < 30);
    if (key === "macd") return pick(x.macd[i] > x.signal[i], true);
    return pick(c > x.high[i], c < x.low[i]);
  }

  // 6강: 원래 주식이 10% 내렸다가 제자리로 돌아오기를 times번 한 뒤, 100이던 3배 상품
  const bounce = times => 100 * ((1 - 0.1 * E.X3.times) * (1 + E.X3.times * (1 / 0.9 - 1))) ** times;
  // 원래 주식(u)이 지금과 거의 같은 가격(1% 안쪽)이던 지난 1년 중 가장 오래된 날. 그날과 지금의 [원래 주식, 3배 상품] 가격
  function samePrice(u, b) {
    const last = u.n - 1, at = new Map(b.d.map((d, i) => [d, i]));
    for (let i = Math.max(0, last - 252); i <= last - MONTH; i++) {
      const k = at.get(u.d[i]);
      if (k != null && Math.abs(u.c[i] / u.c[last] - 1) <= 0.01) return { d: u.d[i], from: [u.c[i], b.c[k]], to: [u.c[last], b.c[b.n - 1]], r: b.c[b.n - 1] / b.c[k] - 1 };
    }
    return null;
  }

  // ── 지금 들을 강의 하나 ────────────────────────────────
  // views = engine.js check()의 결과들(예시 주식이면 빈 배열), lim = limitsOf(), done = 들은 강의. { key, why, v }, 다 들었으면 null
  function suggest(views, lim, done) {
    const rules = [
      ["stop", "sell", v => v.m && v.todo && ["sell", "touch", "late"].includes(v.todo.kind)],   // late = 파는 날이 지났는데 아직 들고 있다
      ["triple", "lever", v => v.x],
      ["take", "goal", v => v.m && (v.todo && v.todo.kind === "third" || !v.m.targetHit && !v.m.signal && v.px > v.m.entry && v.m.target - v.px < (v.m.target - v.m.entry) * 0.3)],
      ["size", "big", v => lim.all > 0 && (v.s ? v.left * v.px > lim.index : v.m && v.m.stage === 1 && E.stakeOf(v) > lim.one)],
      ["split", "adds", v => v.adds && v.adds.length],
      ["chart", "weak", v => v.m && E.entryState(v.t.b).under],
    ];
    for (const [key, why, f] of rules) {
      const v = done[key] ? null : views.find(f);
      if (v) return { key, why, v };
    }
    const next = LESSONS.find(l => !done[l.key]);
    return next ? { key: next.key, why: "next", v: null } : null;
  }

  // ── 실전 계획: 갖고 있는 주식마다 '이럴 땐 이렇게'를 미리 정한다 ─────────
  // 3배 상품의 기록. own = 테슬라(2010~2026년), chip = 반도체 ETF(2001~2026년, 파는 선 15%), fresh = 신규 상장주 20개를 첫 500거래일 안에 샀을 때(스페이스X처럼 기록이 짧은 주식).
  // 원래 주식 시세로 만든 3배 상품(비용 연 12%)을 아무 날이나 다음 날 시가에 사서 1년까지 들고 간 결과다. 수수료 0.1%도 뺐다
  //   size = [계좌에서 차지하는 몫, 1년 뒤, 그사이 꼭대기에서 가장 깊이 빠진 폭, 한 번이라도 반토막 난 계좌의 비율]. 앞의 둘은 가운데 값. 앱 규칙으로 팔고, 원래 주식이 50일 평균 위면 다시 샀다
  //   fall = 파는 신호에서 [버티기, 절반 팔기, 전부 팔기], rise = 30% 올랐을 때 [그냥 두기, 절반 팔기, 전부 팔기](신호가 나오면 전부 판다)
  //     win 이익으로 끝난 비율, half 반토막 넘게 잃은 비율, back 20% 넘게 벌다가 손해로 끝난 비율, best 가장 잘된 20%의 문턱, mean 평균, mid 가운데 값. after = 신호에서 판 뒤 한 달, 더 내려가 있던 비율
  const TRIPLE = {
    own: { size: [[0.1, 0.013, -0.12, 0], [0.25, 0.014, -0.27, 0.04], [0.5, -0.025, -0.47, 0.43], [0.75, -0.104, -0.63, 0.82], [1, -0.233, -0.75, 0.91]], after: 0.53,
      fall: { win: [0.38, 0.45, 0.37], half: [0.40, 0.13, 0.01], mean: [4.04, 2.22, 0.39], mid: [-0.33, -0.12, -0.13], best: [1.61, 0.98, 0.52] }, rise: { best: [0.52, 0.48, 0.39], win: [0.37, 0.48, 0.49], mean: [0.39, 0.22, 0.05], back: [0.35, 0.17, 0.16] } },
    chip: { size: [[0.1, 0.029, -0.06, 0], [0.25, 0.068, -0.13, 0], [0.5, 0.129, -0.23, 0.04], [0.75, 0.170, -0.33, 0.22], [1, 0.196, -0.42, 0.35]], after: 0.53,
      fall: { win: [0.56, 0.51, 0.40], half: [0.20, 0.10, 0.01], mean: [0.43, 0.31, 0.18], mid: [0.14, 0.02, -0.14], best: [1.11, 0.84, 0.67] }, rise: { best: [0.67, 0.50, 0.35], win: [0.40, 0.61, 0.62], mean: [0.18, 0.12, 0.07], back: [0.43, 0.14, 0.12] } },
    fresh: { size: [[0.1, 0.011, -0.10, 0], [0.25, 0.012, -0.23, 0], [0.5, -0.024, -0.39, 0.26], [0.75, -0.090, -0.54, 0.60], [1, -0.178, -0.65, 0.89]], after: 0.62,
      fall: { win: [0.28, 0.31, 0.33], half: [0.63, 0.39, 0.02], mean: [0.84, 0.47, 0.09], mid: [-0.78, -0.40, -0.17], best: [0.93, 0.65, 0.26] }, rise: { best: [0.26, 0.35, 0.39], win: [0.33, 0.45, 0.46], mean: [0.09, 0.06, 0.04], back: [0.41, 0.19, 0.17] } },
  };
  const EVE = { win: [0.48, 0.49], mean: [0.22, 0.21] };   // 테슬라 3배: 실적을 [다 들고 넘겼을 때, 전날 절반을 팔고 넘겼을 때]. 30% 오르면 절반을 파는 건 둘 다 같다
  const kind3 = b => { const r = E.x3Rule(b); return r === E.X3 ? "own" : r === E.X3.chip ? "chip" : "fresh"; };   // b = 원래 주식
  // 하루에 x 넘게 움직인 날의 수: [오른 날, 내린 날]
  const bigDays = (b, x) => b.c.reduce((n, c, i) => { const r = i ? c / b.c[i - 1] - 1 : 0; if (Math.abs(r) >= x) n[r > 0 ? 0 : 1]++; return n; }, [0, 0]);
  const reports = b => b.d.flatMap((_, i) => b.toEarnings[i] === 0 && i + 1 < b.n ? [b.c[i + 1] / b.c[i] - 1] : []);   // 실적이 나온 다음 날마다 움직인 폭

  // 표에 없는 몫은 위아래 두 줄 사이를 잇는다
  function sizeAt(rows, w) {
    const k = rows.findIndex(r => r[0] >= w), b = rows[k < 0 ? rows.length - 1 : k], a = rows[Math.max(0, rows.indexOf(b) - 1)], p = a === b || w >= b[0] ? 1 : (w - a[0]) / (b[0] - a[0]);
    return b.map((v, i) => a[i] + (v - a[i]) * p);
  }

  // 계좌에 견줘 많은가. w = 차지하는 몫, lose = 파는 가격에서 잃을 몫(개별주), fit = 너무 많을 때 맞는 수량(아니면 0).
  // 3배 상품은 계좌의 10%까지, 개별주는 잃을 몫이 정해둔 비율(risk)이 되는 수량까지. 조금 넘은 것(1.2배, 1.5배)은 그대로 둔다
  function sizing(v, account, risk) {
    const w = v.left * v.px / account, floor = q => q >= 1 ? Math.floor(q) : Math.floor(q * 100) / 100;
    if (!v.m) return { w, fit: v.x && w > E.X3.cap * 1.2 ? floor(account * E.X3.cap / v.px) : 0 };
    const adds = v.paused === "one" ? [] : v.adds, lose = v.m.stage > 1 ? 0 : E.stakeOf(v, adds) / account;
    return { w, lose, adds, fit: lose > risk * 1.5 ? floor(Math.min((v.size + sum(adds, x => x.qty)) * risk / lose, account / v.m.entry)) : 0 };
  }
  const stuck = v => v.todo && ["date", "late"].includes(v.todo.kind);   // 산 날을 모르거나 파는 신호가 지났다. 오늘부터 새로 관리할지부터 정한다
  // 무엇을 물을까. 이미 이익을 챙겼거나, 팔아도 본전이거나, 실적 전에 줄이지 않는 주식이면 그 질문은 뺀다
  function asks(v, b = (v.u || v.t).b) {   // b = 살지 팔지를 정하는 주가. 산 날을 모르는 3배 상품은 아직 v.u가 없어서 따로 받는다
    if (v.t.type === "index") return ["fall", "check"];
    const m = v.m || {};
    return [...(m.stage > 1 ? [] : ["size"]), ...(v.took || m.targetHit ? [] : ["rise"]), "fall", ...(b.profile.cushion > 0 ? ["report"] : [])];
  }
  // 계획을 세울 차례. 많이 움직이는 것부터. 팔 차례이거나 시세가 없는 주식은 뺀다. 세웠더라도 산 날이 지워졌거나 파는 날이 지났으면 다시 정한다
  const swing = v => v.left * v.px * (v.t.type === "lever" ? E.X3.times : 1);
  const queue = views => views.filter(v => stuck(v) || !v.h.planned && (v.m || v.s || v.x) && !(v.todo && ["sell", "touch"].includes(v.todo.kind))).sort((a, b) => swing(b) - swing(a));

  // ── 차트 연습: 지난 하루를 골라 그 뒤를 가린다 ─────────────────
  const PRACTICE = { past: 120, next: 60, enough: 5 };   // 보여줄 지난 날, 가린 날, 습관을 말해 줄 만큼의 판 수
  // 하루를 아무렇게나 고른다. 앞으로 1년(평균선), 뒤로 석 달이 있는 날만. 기록이 짧으면 -1
  function deal(b, rand = Math.random) {
    const lo = 252, hi = b.n - 1 - PRACTICE.next;
    return hi < lo ? -1 : lo + Math.min(hi - lo, Math.floor(rand() * (hi - lo + 1)));
  }
  // i일까지만 있는 시세. 뒤의 값이 새어 나오지 않게 정말로 잘라낸다
  const upTo = (b, i) => ({ ...Object.fromEntries(Object.entries(b).map(([k, v]) => [k, Array.isArray(v) && v.length >= b.n ? v.slice(0, i + 1) : v])), n: i + 1 });
  // i일까지 보고 산 결과. 파는 건 앱 규칙대로, 석 달이 지나도 안 팔았으면 마지막 종가로 친다.
  // ret은 준비한 돈에 견준 값이라 절반만 샀으면 절반만큼만 움직인다. hold = 다 사서 그냥 들고 있었다면
  function play(b, i) {
    const last = i + PRACTICE.next, seen = upTo(b, last), fee = E.RULES.fee;
    const run = parts => {
      const w = E.walk(seen, i, parts);
      return w && { ret: ((w.got + w.left * b.c[last]) * (1 - fee) - w.paid * (1 + fee)) / w.p.first, buys: w.buys, end: w.end, left: w.left };
    };
    const once = run([1]), split = run(E.SPLIT.parts);
    return once && split ? { once, split, hold: b.c[last] / b.o[i + 1] - 1 } : null;
  }
  // 결과 한마디: 왜 그렇게 됐는지 한 가지만. 한 번에 사면 목표와 파는 가격이 가깝고, 나눠 사면 둘 다 멀다.
  // 나눠 산 쪽이 진 판이면 졌다고 말한다. 문장마다 그 판의 사실과 맞는지 tests/study.test.js가 확인한다
  function say(me, { once, split, hold }) {
    const my = me === "once" ? once : split, gap = once.ret - split.ret, added = split.buys.length > 1;
    if (me === "skip") {
      const top = Math.max(once.ret, split.ret), low = Math.min(once.ret, split.ret);
      return top > 0.01 && low < -0.01 ? "어떻게 샀느냐에 따라 갈렸을 판이에요." : top > 0.01 ? "이번에는 놓쳤지만 잃은 것도 없어요. 기회는 또 와요." : low < -0.01 ? "안 사서 손해를 피했어요." : "샀어도 거의 그대로였어요.";
    }
    if (my.ret < -0.0005) {
      if (me === "split" && gap > 0.02 && once.left < 1) return `${my.end ? "이번에는 졌어요." : "아직 손해예요."} 한 번에 산 쪽이 나았어요. 목표와 파는 가격이 가까워서 먼저 팔았거든요.`;
      if (me === "once" && split.ret > 0.005) return !my.end ? "아직 손해예요. 나눠 샀으면 평균 가격이 내려가서 벌써 이익이에요."
        : `이번에는 졌어요. 나눠 샀으면 이겼어요. ${split.end && split.end <= my.end ? "떨어졌을 때 더 사서 평균 가격이 낮거든요." : "파는 가격이 멀어서 안 팔리고 버텼거든요."}`;
      if (!my.end) return me === "split" && hold < my.ret - 0.02 ? "아직 손해지만, 나눠 산 덕에 덜 빠졌어요. 파는 가격까지는 안 내려와서 계속 갖고 있어요." : "아직 손해예요. 파는 가격까지는 안 내려와서 계속 갖고 있어요.";
      return hold < my.ret - 0.02 ? "졌지만 여기서 멈췄어요. 파는 가격을 정해 둔 덕분이에요." : hold > 0 ? `팔고 나서 다시 올랐어요. 앱 규칙으로 팔아도 ${Math.round(OURS.back * 100)}%쯤은 한 달 안에 이렇게 돌아와요.` : "이번에는 졌어요. 틀려도 괜찮을 만큼만 사면 다음 기회가 있어요.";
    }
    if (my.ret < 0.0005) return "본전이에요. 잃지 않은 것도 잘한 거예요.";
    if (Math.abs(gap) < 0.005) return "이겼어요. 어떻게 사도 비슷한 판이었어요.";
    if (me === "once") return gap < 0 ? "이겼어요. 나눠 샀으면 더 벌었어요." : split.ret < 0 ? "이겼어요. 떨어지기 전에 목표에 닿아서 일부를 팔았어요." : added ? "이겼어요. 잠깐 떨어졌다가 올라서, 한 번에 산 게 더 벌었어요." : "이겼어요. 바로 올라서 한 번에 산 게 더 벌었어요.";
    return gap > 0 ? added ? "이겼어요. 한 번에 산 것보다는 덜 벌었어요." : "이겼어요. 바로 올라서 한 번에 산 것보다는 덜 벌었어요." : added ? "이겼어요. 떨어질 때 더 산 덕을 봤어요." : "이겼어요. 파는 가격을 멀리 둔 덕을 봤어요.";
  }
  const mine = p => p.me === "skip" ? 0 : p[p.me];
  // always = 고르지 않고 매번 나눠 샀다면. 내 평균이 이보다 높아야 차트를 보고 고른 게 도움이 된 것이다
  function tally(plays) {
    const bought = plays.filter(p => p.me !== "skip"), mean = f => plays.length ? sum(plays, f) / plays.length : 0;
    return { n: plays.length, bought: bought.length, win: bought.filter(p => mine(p) > 0).length, me: mean(mine), always: mean(p => p.split), worst: Math.min(0, ...plays.map(mine)) };
  }
  // 몇 판의 수익은 운이라서 결과가 아니라 습관을 짚는다: 산 판의 절반 넘게 한 번에 샀으면 once, 전체의 절반 넘게 안 샀으면 shy
  function habit(plays) {
    if (plays.length < PRACTICE.enough) return null;
    const bought = plays.filter(p => p.me !== "skip"), once = bought.filter(p => p.me === "once").length, shy = plays.length - bought.length;
    return shy > plays.length / 2 ? { key: "shy", k: shy, n: plays.length } : once > bought.length / 2 ? { key: "once", k: once, n: bought.length } : { key: "good" };
  }

  // ── 진도: 이 기기에만 저장한다 ───────────────────────────
  const isDay = d => /^\d{4}-\d\d-\d\d$/.test(d), KEEP = 100;
  function clean(raw) {
    const o = raw && typeof raw === "object" ? raw : {}, from = (x, keys, ok) => Object.fromEntries(keys.filter(k => x && typeof x === "object" && ok(x[k])).map(k => [k, x[k]]));
    const good = p => p && typeof p === "object" && typeof p.t === "string" && isDay(p.d) && ["once", "split", "skip"].includes(p.me) && Number.isFinite(p.once) && Number.isFinite(p.split);
    return { done: from(o.done, LESSONS.map(l => l.key), isDay), ox: from(o.ox, SAYINGS.map(s => s.key), v => typeof v === "boolean"),
      plays: (Array.isArray(o.plays) ? o.plays : []).filter(good).slice(-KEEP).map(({ t, d, me, once, split }) => ({ t, d, me, once, split })) };
  }

  return { TRIPLE, EVE, kind3, bigDays, reports, sizeAt, sizing, stuck, asks, queue, LESSONS, STOPS, OURS, TAKES, TRAP, SIZES, ROW3, CHARTS, OTHERS, BOTH, REST, TRIPLES, SAYINGS, QUIZ, PRACTICE, KEEP, santa, touch, flips, longestLoss, signals, sideOf, bounce, samePrice, suggest, deal, upTo, play, say, mine, tally, habit, clean };
});
