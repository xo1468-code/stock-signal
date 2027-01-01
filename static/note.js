/* 글자와 시간, 그리고 아침 알림 한 통. 화면(app.js)과 알림(sw.js)이 같이 쓴다. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./engine.js"));
  else root.Note = factory(root.Engine);
})(typeof self !== "undefined" ? self : this, function (E) {
  "use strict";

  // ── 글자 ──────────────────────────────────────────────
  const commas = (v, d) => v.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
  const price = v => commas(v, v >= 1000 ? 0 : 2);
  const usd = v => "$" + price(v);
  const sign = v => v > 0 ? "+" : v < 0 ? "−" : "";
  const PERCENT = "%\u2060";   // 뒤에 붙는 조사("10%까지")가 다음 줄로 떨어지지 않게 하는 보이지 않는 글자
  const pct = (v, d = 1) => { const r = +(v * 100).toFixed(d); return sign(r) + commas(Math.abs(r), d) + PERCENT; };
  const share = (v, d = 1) => commas(v * 100, d) + PERCENT;
  const shares = v => commas(v, 2).replace(/\.?0+$/, "") + "주";
  const nth = steps => steps.join("·") + "차";   // 나눠 사기의 차례. [2] → "2차", [2, 3] → "2·3차"
  // 받침에 맞는 조사: josa("애플", "이가") → "애플이", josa("테슬라", "은는") → "테슬라는". 숫자와 영어는 읽는 소리로 (나스닥100은, 스페이스X는)
  function josa(name, pair) {
    const c = String(name).trim().slice(-1), k = c.charCodeAt(0);
    const end = k >= 0xAC00 && k <= 0xD7A3 ? (k - 0xAC00) % 28 > 0 : /[013678LMNRlmnr]/.test(c);
    return name + pair[end ? 0 : 1];
  }

  // ── 시간: 장은 뉴욕과 런던, 화면은 한국시간 ───────────────
  const KST = 9 * 36e5;
  const stamp = d => { const t = new Date(d + "T00:00:00Z"); return `${t.getUTCMonth() + 1}/${t.getUTCDate()}(${"일월화수목금토"[t.getUTCDay()]})`; };
  // 12/21(월). today보다 열 달 넘게 지난 날짜에는 연도도 붙인다
  const day = (d, today) => ((Date.parse(today) - Date.parse(d)) / 864e5 > 300 ? d.slice(2, 4) + "년 " : "") + stamp(d);
  const NY = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  function ny(t) {
    const p = Object.fromEntries(NY.formatToParts(t).map(x => [x.type, x.value]));
    return { date: `${p.year}-${p.month}-${p.day}`, min: p.hour * 60 + +p.minute };
  }
  const nyTime = (d, hh, mm) => [4, 5].map(z => new Date(`${d}T${hh}:${mm}:00-0${z}:00`)).find(t => ny(t).min === hh * 60 + +mm);
  const OPEN = 9 * 60 + 30, CLOSE = 16 * 60;
  function market(now = new Date()) {
    const n = ny(now), on = E.isSession(n.date), next = E.shiftSession(n.date, 1);
    const g = ny(new Date(+now - 4 * 36e5));   // 마감 뒤 4시간까지는 갱신을 기다려 준다
    return {
      date: n.date, open: on && n.min >= OPEN && n.min < CLOSE,
      nextOpen: nyTime(on && n.min < OPEN ? n.date : next, "09", "30"),
      nextUpdate: nyTime(on && n.min < CLOSE ? n.date : next, "17", "00"),
      closed: on && n.min >= CLOSE ? n.date : E.shiftSession(n.date, -1),   // 마지막으로 끝난 장
      expected: E.isSession(g.date) && g.min >= CLOSE ? g.date : E.shiftSession(g.date, -1),
    };
  }
  // 한국시간으로 언제: { day: "오늘 밤", time: "11시 30분" }
  function when(t, now = new Date()) {
    const a = new Date(+t + KST), gap = Math.floor(a / 864e5) - Math.floor((+now + KST) / 864e5), h = a.getUTCHours(), m = a.getUTCMinutes();
    const d = gap === 0 ? "오늘" : gap === 1 ? "내일" : stamp(a.toISOString().slice(0, 10));
    return { date: d, day: `${d} ${h < 5 ? "새벽" : h < 12 ? "아침" : h < 18 ? "낮" : "밤"}`, time: `${h % 12 || 12}시${m ? ` ${m}분` : ""}` };
  }
  // 마지막 장이 언제였나. 막 끝난 장이면 "지난밤", 주말이나 휴장을 넘겼으면 날짜
  const night = (d, now = new Date()) => +now - nyTime(d, "16", "00") < 20 * 36e5 ? "지난밤" : stamp(d);
  // 사고팔 수 있는 시간. TSL3와 ELON은 런던, 나머지는 미국. head는 제목용, text는 문장용
  function londonTime(now = new Date()) {
    const l = E.london(now), k = when(l.nextOpen, now), at = `오후 ${k.time}`;
    return l.open ? { open: true, head: "지금", at: "지금", text: "지금 런던장이 열려 있으니 바로" } : { head: k.date, at: `${k.date} ${at}`, text: `${k.date} ${at} 런던장이 열리면` };
  }
  function sellTime(now = new Date()) {
    const k = market(now), w = when(k.nextOpen, now);
    return k.open ? { open: true, head: "지금", at: "지금", text: "지금 미국장이 열려 있으니 바로" } : { head: w.day, at: `${w.day} ${w.time}`, text: `${w.day} ${w.time} 장이 열리면` };
  }

  // ── 왜 움직였나, 한마디로 ────────────────────────────────
  // f = E.force(). 시장을 따라간 몫(mk)과 종목 혼자 움직인 몫(own) 중 무엇이 컸는지, 서로 반대였는지만 말한다
  function why(f) {
    const up = f.r > 0, same = f.mk * f.own > 0, quiet = Math.abs(f.mk) < 0.003;
    if (Math.abs(f.z) < 0.5) return quiet || f.r * f.mk < 0 ? "조용한 하루였어요" : up ? "시장 따라 올랐어요" : "시장 따라 내렸어요";   // 혼자 움직인 몫이 평소 흔들림의 절반도 안 되면 시장을 따라간 것이다
    if (quiet) return `시장은 조용했는데 혼자 ${up ? "올랐어요" : "내렸어요"}`;
    if (Math.abs(f.own) > Math.abs(f.mk)) return same ? up ? "시장보다 훨씬 세게 올랐어요" : "시장보다 훨씬 많이 내렸어요" : up ? "시장은 내렸는데 혼자 올랐어요" : "시장은 올랐는데 혼자 내렸어요";
    return same ? up ? "시장 따라 올랐어요" : "시장 따라 내렸어요" : up ? "시장만큼은 못 올랐어요" : "시장보다는 덜 내렸어요";
  }

  // ── 아침 알림 한 통 ────────────────────────────────────
  // 다른 앱은 가격이 움직일 때마다 울린다. 여기서는 할 일이 새로 생긴 날만 소리를 내고(loud), 나머지 날은 소리 없이 한 줄만 보낸다.
  // 잠긴 화면에 뜨는 글이라 금액과 수량은 적지 않는다
  const FIRST = ["sell", "touch", "eve", "late", "gain", "add", "third", "trim", "half", "refill", "fix", "date"];   // 급한 순서
  const JOB = {   // [제목, 내용, 할 일이 여럿일 때의 한 줄]. at = 사고팔 수 있는 시간
    sell: (v, at) => [`${v.name}, ${at.head} 전부 파세요`, v.x ? `${at.text} 파세요. ${josa(v.u.name, "이가")} 산 뒤 가장 높았던 가격보다 ${share(1 - v.x.signal.close / v.x.top, 0)} 내려왔어요.`
      : v.m.signal.type === "emergency" ? `비상 주문 가격 ${usd(v.m.signal.line)}까지 떨어졌어요. 걸어둔 주문이 안 팔렸으면 ${at.text} 파세요.`
        : `${at.text} 파세요. 파는 가격 ${usd(v.m.signal.line)} 아래인 ${usd(v.m.signal.close)}로 마감했어요.`, `${v.name}, ${at.head} 전부 팔기`],
    touch: v => [`${v.name}, 비상 주문 확인하세요`, `가격이 ${usd(v.todo.price)} 아래로 내려왔어요. 걸어둔 주문이 팔렸는지 증권사 앱에서 보세요.`, `${v.name}, 비상 주문 확인`],
    eve: (v, at) => [`${v.name}, ${at.head} 절반만 파세요`, v.x ? `이번 장이 끝난 뒤 ${v.u.name} 실적이 나와요. 3배 상품은 하룻밤에 크게 흔들려서, 절반만 들고 넘어가는 게 안전해요.` : "이번 장이 끝나면 실적이 나와요. 지금 수익으로는 크게 빠질 때 못 버텨서, 절반만 들고 넘어가는 게 안전해요.", `${v.name}, ${at.head} 절반 팔기`],
    late: v => [`${v.name}, 파셨나요?`, `${stamp((v.x || v.m).signal.date)}에 파는 신호가 나왔어요. 팔았으면 기록하고, 아직이면 앱에서 확인하세요.`, `${v.name}, 팔았는지 기록하기`],
    gain: (v, at) => [`${v.name}, ${at.head} 절반만 파세요`, `${at.text} 파세요. ${v.h.restart ? "새로 보기 시작한 날" : "산 가격"}보다 ${share(E.X3.take, 0)} 넘게 올랐어요. 나머지는 그대로 두세요.`, `${v.name}, ${at.head} 절반 팔기`],
    trim: (v, at) => [`${v.name}, 정한 만큼 줄이세요`, `실전 계획에서 정한 수량보다 많아요. ${at.text} 줄이세요. 몇 주인지는 앱에 있어요.`, `${v.name}, 정한 만큼 줄이기`],
    add: (v, at) => [`${v.name}, ${at.head} ${nth(v.todo.steps)}로 더 사세요`, `${v.s ? "지난번에 산 지 한 달이 지났어요. 하루이틀 늦어도 괜찮아요." : `정해둔 가격 ${usd(v.todo.line)} 아래인 ${usd(v.t.b.c[v.t.b.n - 1])}로 마감했어요.`} 몇 주인지는 앱에 있어요.`, `${v.name}, ${at.head} ${nth(v.todo.steps)}로 더 사기`],
    third: v => [`${v.name}, 1/3만 팔아 수익 챙기세요`, `목표 ${usd(v.todo.price)}까지 올랐어요. 걸어둔 주문이 팔렸으면 기록만 하고, 나머지는 그대로 두세요.`, `${v.name}, 1/3만 팔기`],
    half: v => [`${v.name}, 절반만 파세요`, `월말 가격이 200일 평균 아래로 내려왔어요. 급하진 않아요. ${stamp(v.s.nextCheck)} 전까지만 하면 돼요.`, `${v.name}, 절반만 팔기`],
    refill: v => [`${v.name}, 팔았던 만큼 다시 사세요`, v.s.fear ? "시장의 공포가 심해요. 이럴 때 산 결과가 가장 좋았어요." : "월말 가격이 200일 평균 위로 올라왔어요.", `${v.name}, 팔았던 만큼 다시 사기`],
    fix: v => [`${v.name}, 수량을 고쳐주세요`, "주식이 합쳐지거나 나뉘었어요. 증권사 앱에 나온 가격과 수량으로 바꿔야 파는 날을 알려드릴 수 있어요.", `${v.name}, 수량 고치기`],
    date: v => [`${v.name}, 산 날짜를 넣어주세요`, "그래야 파는 날을 알려드릴 수 있어요.", `${v.name}, 산 날짜 넣기`],
  };
  const NEAR = 0.03;   // 파는 가격까지 이만큼 안쪽이면 미리 말해준다
  // 위기 매수: S&P500이 고점 뒤로 처음 −20, −30, −40%까지 내려와 마감한 아침에만. 선 근처를 오르내린다고 또 알리지 않는다
  function crash(M) {
    const s = E.crisisState(M);
    if (!s || !s.stage || M.spy.slice(M.d.indexOf(s.peakDate), -1).some(c => c > 0 && c <= s.levels[s.stage - 1].price)) return [];
    return [[`폭락이에요. 지금이 ${s.stage}차 매수예요`, `S&P500이 최고가보다 ${share(s.down, 0)} 내려왔어요. 위기용 현금의 ${s.stage === 3 ? "전부" : `${s.stage}/3`}까지 S&P500 ETF로 사도 돼요. 빚은 내지 마세요.`, `S&P500, ${s.stage}차 위기 매수`]];
  }
  // xs = E.check() 결과에 name을 붙인 것. 돌려주는 todo는 할 일 수, loud는 소리를 낼지
  function make(xs, { now = new Date(), market: M } = {}) {
    const send = (title, body, todo = 0, loud = false) => ({ title: title.replace(/\u2060/g, ""), body: body.replace(/\u2060/g, ""), todo, loud }), buy = crash(M);
    const jobs = xs.filter(v => v.todo).sort((a, b) => FIRST.indexOf(a.todo.kind) - FIRST.indexOf(b.todo.kind));
    const root = v => v.u || v.t, last = v => root(v).b.d[root(v).b.n - 1];   // 3배 상품은 원래 주식으로 말한다
    // 하루짜리 할 일은 늘, 나머지는 처음 나온 날에만 소리를 낸다. 기록을 미뤘다고 매일 울리면 알림을 꺼버리게 된다
    const loud = buy.length > 0 || jobs.some(v => ["sell", "touch", "eve"].includes(v.todo.kind) || v.todo.isNew || [v.m && v.m.targetDate, v.s && v.s.since].includes(last(v)));
    const said = [...jobs.map(v => JOB[v.todo.kind](v, v.t.type === "lever" && !v.t.us ? londonTime(now) : sellTime(now))), ...buy];
    if (said.length > 1) return send(`오늘 할 일 ${said.length}가지`, said.map(s => "· " + s[2]).join("\n"), said.length, loud);
    if (said.length) return send(said[0][0], said[0][1], 1, loud);

    if (!xs.length) { const s = E.crisisState(M); return send("오늘 안내가 나왔어요", `${s ? `S&P500은 최고가보다 ${share(s.down)} 아래예요. ` : ""}내 주식을 넣어두면 파는 날을 알려드려요.`); }
    // 할 일이 없는 날: 어떻게 움직였고, 곧 실적이 나오는지, 파는 가격까지 얼마나 남았는지 중 두 가지
    const ok = xs.filter(v => v.m || v.s || v.x), near = ok.filter(v => v.far != null).sort((a, b) => a.far - b.far)[0];
    if (!ok.length) return send("오늘 안내가 나왔어요", "시세를 받지 못한 주식이 있어요. 앱을 열어 확인하세요.");
    // 하나라도 가격이 밀렸으면 "그대로 두세요"라고 말할 수 없다. 며칠째 멈춰 있는 주식이면(거래 정지 등) 매일 울리지는 않는다
    const days = ok.map(last).sort(), day = days[days.length - 1], due = market(now).expected, stop = v => (v.x || v.m).stop;
    if (days[0] < due) return send("새 안내가 늦어지고 있어요", `${stamp(days[0])} 가격까지만 반영됐어요. 앱을 열어 확인하세요.`, 0, E.shiftSession(days[0], 3) >= due);
    const line = v => `${josa(root(v).name, "이가")} ${usd(stop(v))} 아래로 마감하면 파는 날이에요. ${share(v.far)} 남았어요.`;
    if (near && near.far < NEAR) return send(`${near.name}, 파는 가격이 가까워요`, line(near));
    const says = [], stocks = ok.filter(v => root(v).type !== "index").map(v => ({ v, f: E.force(root(v).b, M) })).filter(x => x.f).sort((a, b) => Math.abs(b.f.z) - Math.abs(a.f.z));
    if (night(day, now) === "지난밤") {   // 새 종가가 나온 아침에만. 주말을 넘긴 월요일에는 이미 한 얘기다
      const b = root(ok[0]).b, r = b.c[b.n - 1] / b.c[b.n - 2] - 1;
      says.push(stocks[0] ? `지난밤 ${root(stocks[0].v).name} ${pct(stocks[0].f.r)}, ${why(stocks[0].f)}.` : `지난밤 ${josa(root(ok[0]).name, "은는")} ${Math.abs(r) < 0.0005 ? "제자리였어요" : pct(r) + "였어요"}.`);
    }
    const soon = ok.map(root).find(({ b, events }) => b.earnings && b.toEarnings[b.n - 1] > 0 && b.toEarnings[b.n - 1] <= 5 && !(events && events.guess));
    if (soon) says.push(`${josa(soon.name, "은는")} ${stamp(soon.b.earnings)}에 실적이 나와요.`);
    if (says.length < 2) says.push(!near ? `다음 확인은 ${stamp(ok[0].s.nextCheck)}이에요.` : ok.length > 1 ? `파는 가격에 가장 가까운 건 ${near.name}, ${share(near.far)} 남았어요.` : says.length ? `파는 가격까지 ${share(near.far)} 남았어요.` : line(near));
    return send(ok.length > 1 ? `내 주식 ${ok.length}개, 그대로 두세요` : `${ok[0].name}, 그대로 두세요`, says.join(" "));
  }

  return { commas, price, usd, sign, PERCENT, pct, share, shares, nth, josa, stamp, day, ny, nyTime, market, when, night, londonTime, sellTime, why, make };
});
