// build.py가 받아둔 시세로 개별주 후보의 오를 확률을 계산해 site/data/candidates.json 으로 저장한다.
// 후보가 수십 개라 폰이 전부 내려받으면 느려서, 계산은 여기서 끝내고 폰은 추천된 한 종목만 받는다. 규칙은 화면과 같은 static/engine.js
const fs = require("fs"), path = require("path"), E = require("./static/engine.js");

function rank(rows, market) {
  return rows.filter(x => x.type !== "index").map(x => {
    const b = E.prepare(x.bars, { ticker: x.ticker, market, events: x.events });
    return { ticker: x.ticker, name: x.name, type: x.type, date: b.d[b.n - 1], odds: E.upOdds(b, x.type), drop: E.dropOdds(b), jump: E.jumpOdds(b), night: E.nightScore(b), next: b.earnings, aim: E.reach(b, x.type), aim3: E.reach(b, x.type, undefined, 60), line: E.shape(b), ok: E.recommendable(b, x.type) };
  });
}

// 레버리지 ETF: 종목마다 하루 매매 기록과 다음 거래일에 쓸 값만 남긴다
const levers = rows => rows.filter(x => x.bars).map(x => { const b = E.prepare(x.bars, { ticker: x.ticker }); return { ticker: x.ticker, name: x.name, live: x.live || null, line: E.shape(b), ...E.lever(b) }; }).filter(x => x.n);

module.exports = { rank, levers };
if (require.main === module) {
  const dir = path.join(process.argv[2] || path.join(__dirname, "site"), "data"), read = f => JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
  const skip = ["index.json", "market.json", "candidates.json", "search.json", "pulse.json", "lever.json"], market = fs.existsSync(path.join(dir, "market.json")) ? read("market.json") : null;
  if (process.argv[3] === "lever") { const x = levers(read("lever.json")); fs.writeFileSync(path.join(dir, "lever.json"), JSON.stringify(x)); console.log(`레버리지 ${x.map(v => `${v.ticker} ${(v.avg * 100).toFixed(2)}%`).join(", ")}`); return; }
  const out = rank(fs.readdirSync(dir).filter(f => f.endsWith(".json") && !skip.includes(f)).map(read), market);
  fs.writeFileSync(path.join(dir, "candidates.json"), JSON.stringify(out));
  const best = E.pick(out), big = E.pickBig(out), show = (x, k) => x ? `${x.ticker} ${Math.round(x[k] * 100)}%` : "없음";
  console.log(`후보 ${out.length}개 중 살 수 있는 종목 ${out.filter(x => x.ok).length}개, 안전형 ${show(best, "odds")}, 고위험 고수익형 ${show(big, "jump")}`);
}
