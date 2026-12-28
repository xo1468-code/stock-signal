"""정적 사이트 빌드: 관심종목의 일봉을 받아 site/data/*.json 으로 저장한다.

여기서는 데이터만 만든다. 매매 규칙과 계산은 전부 static/engine.js 에 있다.
GitHub Actions가 예약 시간마다 실행하고 결과를 GitHub Pages로 배포한다.
로컬 실행: python build.py  →  site 폴더 생성
"""
import hashlib
import json
import os
import shutil
import subprocess
import sys
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

BASE = Path(__file__).parent
SITE = BASE / "site"
OUT = SITE / "data"
NEW_YORK = ZoneInfo("America/New_York")
CLOSE_CONFIRMED = (16, 10)  # 뉴욕 16:00 마감 + 데이터 반영 여유 10분
YEARS = "10y"


def read_watchlist(text):
    """'QQQ 지수 # 나스닥100' → {"ticker": "QQQ", "name": "나스닥100", "type": "index"}"""
    rows = {}
    for line in text.splitlines():
        body, _, name = line.partition("#")
        words = body.split()
        if not words:
            continue
        ticker = words[0].upper()
        rows[ticker] = {
            "ticker": ticker,
            "name": name.strip() or ticker,
            "type": "index" if "지수" in words[1:] else "stock",
            **({"lever": True} if "레버리지" in words[1:] else {}),   # '하루' 칸의 레버리지 ETF에만 쓴다
            **({"type": "lever", "of": words[words.index("3배") + 1].upper()} if "3배" in words[1:-1] else {}),   # 3배 상품. of = 원래 주식
            **({"us": True} if "3배" in words[1:-1] and "미국" in words[1:] else {}),   # 런던이 아니라 미국에 상장된 3배 상품
            **({"candidate": True} if "후보" in words[1:] else {}),   # 화면 목록에는 없고 추천 후보로만 쓴다
        }
    return list(rows.values())


def read_search(text):
    """'KO # 코카콜라 | Coca-Cola' → {"ticker": "KO", "name": "코카콜라", "type": "stock", "alias": "Coca-Cola"}"""
    rows = []
    for x in read_watchlist(text):
        name, _, alias = (s.strip() for s in x["name"].partition("|"))
        rows.append({**x, "name": name, "alias": alias})
    return rows


def split_live(rows, now):
    """확정 일봉과 '아직 안 끝난 오늘 봉'을 나눈다.

    장중에 만든 봉은 마감 때까지 계속 바뀐다. 이걸 판단에 섞으면 장중에 떴던 매도 신호가
    마감 후 사라지는 일이 생기므로, 참고 가격(live)으로만 따로 넘긴다.
    rows: [(날짜, 시가, 고가, 저가, 종가)] 오래된 순
    """
    ny = now.astimezone(NEW_YORK)
    unfinished = rows and rows[-1][0] >= ny.strftime("%Y-%m-%d") and (ny.hour, ny.minute) < CLOSE_CONFIRMED
    if not unfinished:
        return rows, None
    return rows[:-1], {"price": rows[-1][4], "open": rows[-1][1], "at": now.isoformat(timespec="minutes")}


def whole(rows):
    return [r for r in rows if all(v == v for v in r[1:])]


def fill_gaps(rows, meta, hourly):
    """야후는 지난 거래일의 종가만, 또는 그날을 통째로 비워 보낼 때가 있다. 그날을 버리면 화면이 하루 전으로 돌아가므로 시간별 시세로 다시 만든다.

    rows: [(날짜, 시가, 고가, 저가, 종가)], meta: 같은 응답에 든 마지막 정규장 정보
    hourly(): (최근 5거래일 시간별 [(날짜, 시가, 고가, 저가, 종가)], 직전 거래일의 공식 종가). 빠진 평일이 있을 때만 부른다
    """
    rows = whole(rows)
    if not rows:
        return rows
    at = meta["regularMarketTime"]   # yfinance 버전에 따라 초 단위 숫자이거나 날짜 객체다
    last = (at.astimezone(NEW_YORK) if isinstance(at, datetime) else datetime.fromtimestamp(at, NEW_YORK)).date()
    have, d, gaps = {r[0] for r in rows[-4:]}, date.fromisoformat(rows[-4:][0][0]), []
    while d <= last:
        if d.weekday() < 5 and d.isoformat() not in have:
            gaps.append(d.isoformat())
        d += timedelta(days=1)
    if not gaps:
        return rows
    bars, prev_close = hourly()
    bars, last = whole(bars), last.isoformat()
    before = max((b[0] for b in bars if b[0] < last), default=None)
    for day in gaps:
        part = [b for b in bars if b[0] == day]
        if not part:   # 휴장일이거나 시간별 시세도 없다
            continue
        high, low = max(b[2] for b in part), min(b[3] for b in part)
        close = meta["regularMarketPrice"] if day == last else prev_close if day == before else part[-1][4]
        if close and low * 0.995 <= close <= high * 1.005:   # 그날 고가와 저가 사이가 아니면 다른 날 가격이다
            rows.append((day, part[0][1], max(high, close), min(low, close), close))
    return sorted(rows)


def join(rows):
    """3배 상품은 값이 너무 떨어지면 여러 주를 한 주로 합친다(병합). 야후는 지난 시세를 고쳐주지 않아서, 그 앞을 지금 단위로 맞춘다.

    앞 닷새보다 뒤 닷새가 전부 4배 넘게 높은 곳을 병합으로 본다. 진짜로 하루에 그만큼 오르려면 원래 주식이 두 배가 돼야 한다.
    거꾸로 뒤 닷새가 전부 50분의 1도 안 되면 야후가 앞 시세를 엉뚱하게 부풀려 둔 것이다 (TSL3.L의 2022-12-09와 2024-02-13). 똑같이 맞춘다.
    하루만 50배 넘게 튀었다가 돌아온 값은 잘못 들어온 시세라 뺀다 (TSL3.L의 2023-12-22와 12-29)
    """
    close = [r[4] for r in rows]
    odd = {i for i in range(1, len(rows) - 1) if close[i] > max(close[i - 1], close[i + 1]) * 50 or close[i] * 50 < min(close[i - 1], close[i + 1])}
    rows = [r for i, r in enumerate(rows) if i not in odd]
    out, k = [], 1
    for i in range(len(rows) - 1, -1, -1):
        out.append((rows[i][0], *(round(v * k, 4) for v in rows[i][1:])))
        if not i:
            break
        after, before = [r[4] for r in rows[i:i + 5]], [r[4] for r in rows[max(0, i - 5):i]]
        if min(after) > max(before) * 4 or max(after) * 50 < min(before):
            k *= rows[i][4] / rows[i - 1][4]
    return out[::-1]


def carry(days, values):
    """days에 맞춘 값 목록. 야후가 비워 보낸 날은 직전 거래일 값을 쓴다 (빈칸이면 화면이 VIX를 0으로 읽는다)"""
    out = []
    for d in days:
        out.append(values.get(d, out[-1] if out else None))
    return out


def fetch(ticker, period=YEARS, tries=4):
    import yfinance as yf  # 테스트에서 네트워크 라이브러리 없이 불러올 수 있게 여기서 import

    for n in range(tries):
        try:
            # 증권사 앱에 보이는 가격과 맞추려고 배당 조정은 하지 않는다 (액면분할은 반영됨)
            t = yf.Ticker(ticker)

            def bars(**k):
                df = t.history(auto_adjust=False, **k)[["Open", "High", "Low", "Close"]]
                return [(i.strftime("%Y-%m-%d"), *map(float, r)) for i, r in zip(df.index, df.itertuples(index=False))]

            def hourly():
                try:
                    return bars(period="5d", interval="1h"), t.history_metadata.get("previousClose")
                except Exception as e:  # noqa: BLE001 - 빈 날을 못 채워도 나머지 시세는 쓴다
                    print(f"  {ticker} 시간별 시세 실패: {e}")
                    return [], None

            daily = bars(period=period, interval="1d")
            rows = fill_gaps(daily, dict(t.history_metadata), hourly)
            if rows:
                return [(d, *(round(v, 2 if v >= 10 else 4) for v in r)) for d, *r in rows]
        except Exception as e:  # noqa: BLE001 - 야후 오류는 종류가 제각각이라 모두 재시도
            print(f"  {ticker} {n + 1}번째 시도 실패: {e}")
        time.sleep(5 * (n + 1))
    raise RuntimeError("시세를 받지 못했어요")


def previous(name):
    """지금 배포돼 있는 data/{name}.json. 시세를 못 받았을 때 대신 쓴다."""
    owner, _, repo = os.environ.get("GITHUB_REPOSITORY", "").partition("/")
    if not repo:
        return {}
    try:
        with urllib.request.urlopen(f"https://{owner}.github.io/{repo}/data/{name}.json", timeout=20) as r:
            return json.load(r)
    except (OSError, ValueError):
        return {}


def merge_events(saved, dates, today):
    """events.json에 적어둔 실적 발표일과 방금 받은 발표일을 합친다. 열흘 안쪽 차이는 같은 발표로 보고 새로 받은 날짜를 쓴다."""
    near = lambda a, b: abs((date.fromisoformat(a) - date.fromisoformat(b)).days) <= 10  # noqa: E731
    days = sorted({*dates, *(d for d in saved.get("earnings", []) if not any(near(d, x) for x in dates))})
    return {
        "past": [d for d in days if d < today],
        "next": next((d for d in days if d >= today), None),
        "other": [e for e in saved.get("other", []) if e["date"] >= today],
    }


def fetch_earnings(ticker):
    import yfinance as yf

    return [i.strftime("%Y-%m-%d") for i in yf.Ticker(ticker).get_earnings_dates(limit=12).index]


def next_earnings(ticker, now):
    """다음 실적 발표일 하나만. guess가 True면 회사가 아직 날짜를 확정하지 않은 예상일이다"""
    import yfinance as yf

    today = now.astimezone(NEW_YORK).strftime("%Y-%m-%d")
    try:
        c = yf.Ticker(ticker).calendar or {}
        days = sorted(d.isoformat() for d in c.get("Earnings Date") or [])
        day = next((d for d in days if d >= today), None)
        if day:
            return {"past": [], "next": day, "guess": c.get("Is Earnings Date Estimate") is not False}
        return None
    except Exception as e:  # noqa: BLE001 - 날짜를 못 받아도 시세는 보여준다
        print(f"  {ticker} 실적 일정: {e}")
    old = previous(ticker).get("events")
    return old if old and (old.get("next") or "") >= today else None


def events_of(ticker, now):
    saved = json.loads((BASE / "events.json").read_text(encoding="utf-8")).get(ticker)
    if not saved:   # 지난 발표일까지 필요한 건 실적 규칙이 있는 종목(events.json)뿐이다
        return next_earnings(ticker, now)
    try:
        dates = fetch_earnings(ticker)
    except Exception as e:  # noqa: BLE001 - 못 받으면 events.json에 적어둔 날짜를 쓴다
        print(f"  {ticker} 실적 일정: {e} → events.json 사용")
        dates = []
    return merge_events(saved, dates, now.astimezone(NEW_YORK).strftime("%Y-%m-%d"))


def build_market(now):
    """종목 규칙에 쓰는 시장 상태: 나스닥100(QQQ), 공포지수(VIX), 위기 판단용 S&P500(SPY)의 확정 종가"""
    try:
        qqq, vix = split_live(fetch("QQQ"), now)[0], {r[0]: r[4] for r in split_live(fetch("^VIX"), now)[0]}
        data = {"d": [r[0] for r in qqq], "qqq": [r[4] for r in qqq], "vix": carry([r[0] for r in qqq], vix)}
        try:   # 이게 없어도 나머지 규칙은 돌아가야 한다
            spy = {r[0]: r[4] for r in split_live(fetch("SPY", tries=2), now)[0]}
            data["spy"] = [spy.get(d) for d in data["d"]]
        except Exception as e:  # noqa: BLE001
            print(f"  △ S&P500: {e} → 위기 알림 없이 진행")
        try:   # 산 날의 환율. 없으면 '환율까지 넣으면' 줄만 안 나온다
            data["krw"] = carry(data["d"], {r[0]: round(r[4], 1) for r in fetch("KRW=X", tries=2)})
        except Exception as e:  # noqa: BLE001
            print(f"  △ 지난 환율: {e} → 원화 손익은 지금 환율로만")
        print(f"  ✓ 시장   VIX {data['vix'][-1]}")
    except Exception as e:  # noqa: BLE001
        data = previous("market")
        print(f"  △ 시장: {e} → " + ("기존 데이터 유지" if data else "시장 상태 없이 진행"))
    if data:
        (OUT / "market.json").write_text(json.dumps(data, separators=(",", ":")), encoding="utf-8")


def build_one(item, now, tries=4):
    ticker = item["ticker"]
    try:
        bars, live = split_live(fetch(ticker, tries=tries), now)
        d, o, h, l, c = (list(x) for x in zip(*bars))
        data = {**item, "live": live, "events": None if item["type"] == "index" else events_of(ticker, now), "bars": {"d": d, "o": o, "h": h, "l": l, "c": c}}
        print(f"  ✓ {ticker:6s} {len(d)}일치, 확정 종가 {d[-1]} ${c[-1]:.2f}" + (f", 장중 ${live['price']:.2f}" if live else ""))
    except Exception as e:  # noqa: BLE001
        data = previous(ticker)  # 날짜가 같이 있어 화면에 '지난 데이터'로 표시된다
        if "bars" not in data:
            print(f"  ✗ {ticker}: {e}")
            return {**item, "error": str(e)}
        print(f"  △ {ticker}: {e} → 기존 데이터 유지 ({data['bars']['d'][-1]})")
    (OUT / f"{ticker}.json").write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return {**item, "date": data["bars"]["d"][-1]}


def build_candidates(items, now):
    """추천 후보의 시세를 받고, 화면과 같은 규칙(engine.js)으로 확률을 계산해 candidates.json을 만든다."""
    with ThreadPoolExecutor(4) as pool:   # 한 번에 너무 많이 부르면 야후가 막는다
        rows = list(pool.map(lambda i: build_one({k: v for k, v in i.items() if k != "candidate"}, now, tries=2), items))
    try:
        subprocess.run(["node", str(BASE / "rank.js"), str(SITE)], check=True)
    except (OSError, subprocess.CalledProcessError) as e:   # Node가 없는 PC에서는 관심종목 안에서만 추천한다
        print(f"  △ 추천 후보: {e} → 관심종목 안에서만 추천")
    return rows


def build_lever(items, now):
    """레버리지 ETF의 하루 매매 기록을 lever.json에 남긴다. 받지 못하면 지난 값을 쓰고, 화면은 날짜를 보고 지난 값이면 추천하지 않는다."""
    rows = []
    for i in items:
        try:
            bars, live = split_live(fetch(i["ticker"], tries=2), now)
            rows.append({"ticker": i["ticker"], "name": i["name"], "live": live, "bars": dict(zip("dohlc", (list(x) for x in zip(*bars))))})
        except Exception as e:  # noqa: BLE001 - 하나가 빠져도 나머지는 보여준다
            print(f"  ✗ {i['ticker']}: {e}")
    try:
        if not rows:
            raise ValueError("시세 없음")
        (OUT / "lever.json").write_text(json.dumps(rows, ensure_ascii=False), encoding="utf-8")
        subprocess.run(["node", str(BASE / "rank.js"), str(SITE), "lever"], check=True)
    except (OSError, ValueError, subprocess.CalledProcessError) as e:
        old = previous("lever")
        (OUT / "lever.json").write_text(json.dumps(old if isinstance(old, list) else [], ensure_ascii=False), encoding="utf-8")
        print(f"  △ 레버리지: {e} → 지난 값")


def pulse(stocks):
    """개별주 전체에서 하루에 오른 종목 수와 가장 크게 움직인 종목. stocks: [(티커, 이름, bars)]"""
    day = max(b["d"][-1] for _, _, b in stocks)
    moves = sorted(((b["c"][-1] / b["c"][-2] - 1, t, name) for t, name, b in stocks if b["d"][-1] == day and len(b["c"]) > 1), key=lambda x: x[0])
    show = lambda m: [m[1], m[2], round(m[0], 4)]  # noqa: E731
    return {"date": day, "n": len(moves), "up": sum(m[0] > 0 for m in moves), "best": show(moves[-1]), "worst": show(moves[0])}


def build_search(items, done, now):
    """'종목 찾기'로 찾을 수 있는 종목의 시세를 받고, 이름 목록을 search.json에 남긴다.

    수백 개라 야후가 막을 수 있다. 연달아 실패하면 더 부르지 않고 지금 배포된 시세를 그대로 쓰고, 그것도 없는 종목은 목록에서 뺀다.
    done: 관심종목과 추천 후보로 이미 받은 티커
    """
    fails, got, last = [0], {}, done and max(done.values())

    def ask(item):
        ticker, lever = item["ticker"], item["type"] == "lever"
        if fails[0] >= 15 and not lever:   # 3배 상품은 실제로 갖고 있는 종목이라 꼭 받아본다
            return
        try:
            bars, live = split_live(fetch(ticker, tries=3) if "us" in item else join(fetch(ticker + ".L", tries=3)) if lever else fetch(ticker, tries=1), now)
            d, o, h, l, c = (list(x) for x in zip(*bars))
            got[ticker], fails[0] = {**{k: item[k] for k in ("ticker", "name", "type")}, "live": live, "events": None if item["type"] != "stock" else next_earnings(ticker, now), "bars": {"d": d, "o": o, "h": h, "l": l, "c": c}}, 0
        except Exception as e:  # noqa: BLE001
            fails[0] += 1
            print(f"  △ 찾기 {ticker}: {e}")

    def one(item):
        ticker = item["ticker"]
        lever = item["type"] == "lever"
        row = [ticker, item["name"], item["alias"], item["type"], *([item["of"]] if lever else []), *(["us"] if "us" in item else [])]
        if ticker in done:
            return row
        data = got.get(ticker) or previous(ticker)
        days = data.get("bars", {}).get("d", [])
        # 갓 상장했거나 거래가 끊긴 종목은 규칙으로 볼 수 없다
        if len(days) < 15 or last and (date.fromisoformat(last) - date.fromisoformat(days[-1])).days > 7:
            print(f"  ✗ 찾기 {ticker}: 시세 {len(days)}일치" + (f", 마지막 {days[-1]}" if days else ""))
            return None
        (OUT / f"{ticker}.json").write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        return row

    # 야후는 한 번에 640개쯤 부르면 잠시 막는다. 실제로 가진 3배 상품을 먼저, 나머지는 매시간 다른 곳부터 받아서 늘 같은 종목만 밀리지 않게 한다
    want = [i for i in items if i["ticker"] not in done]
    k = len(want) * now.hour // 24
    want = sorted(want[k:] + want[:k], key=lambda i: i["type"] != "lever")
    with ThreadPoolExecutor(6) as pool:
        for wait in (0, 60, 120):   # 못 받은 종목은 쉬었다가 다시 받는다
            left = [i for i in want if i["ticker"] not in got]
            if not left or wait == 120 and len(left) == before:   # 쉬어도 그대로면 상장폐지처럼 원래 없는 시세다
                break
            before = len(left)
            if wait:
                print(f"  {len(left)}개를 못 받아 {wait}초 뒤 다시 받아요")
                time.sleep(wait)
            fails[0] = 0
            list(pool.map(ask, left))
        rows = [r for r in pool.map(one, items) if r]
    (OUT / "search.json").write_text(json.dumps(rows, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"종목 찾기 {len(rows)}/{len(items)}개")
    funds = {i["of"] for i in items if "us" in i}
    try:
        p = pulse([(r[0], r[1], json.loads((OUT / f"{r[0]}.json").read_text(encoding="utf-8"))["bars"]) for r in rows if r[3] == "stock" and r[0] not in funds])   # 반도체 ETF는 회사 하나가 아니다
        (OUT / "pulse.json").write_text(json.dumps(p, ensure_ascii=False), encoding="utf-8")
        print(f"오늘의 시장 {p}")
    except Exception as e:  # noqa: BLE001 - 없어도 나머지 화면은 그대로 나온다
        print(f"  △ 오늘의 시장: {e}")


def stamp_assets(site):
    """코드를 고쳐 배포했을 때 폰에 남아 있던 예전 파일과 섞이지 않게, 내용이 바뀌면 주소도 바뀌게 한다."""
    names = ("style.css", "copy.js", "engine.js", "study.js", "note.js", "app.js")
    version = {name: hashlib.sha256((site / name).read_bytes()).hexdigest()[:8] for name in names}
    for page in (site / "index.html", site / "sw.js"):   # 알림(sw.js)도 규칙이 바뀌면 폰이 새로 받는다
        text = page.read_text(encoding="utf-8")
        for name in names:
            text = text.replace(f'"{name}"', f'"{name}?v={version[name]}"')
        page.write_text(text, encoding="utf-8")


def main():
    if SITE.exists():
        shutil.rmtree(SITE)
    shutil.copytree(BASE / "static", SITE)
    OUT.mkdir(parents=True, exist_ok=True)
    stamp_assets(SITE)

    now = datetime.now(timezone.utc)
    items = read_watchlist((BASE / "watchlist.txt").read_text(encoding="utf-8"))
    levers = [i for i in items if "lever" in i]
    items = [i for i in items if "lever" not in i]
    watch = [i for i in items if "candidate" not in i]
    print(f"관심종목 {len(watch)}개, 추천 후보 {len(items) - len(watch)}개 받는 중…")
    rows = [build_one(i, now) for i in watch]
    build_market(now)
    if not any("date" in r for r in rows):
        sys.exit("한 종목도 받지 못해 배포하지 않습니다. 기존 화면이 그대로 유지돼요.")
    cands = build_candidates([i for i in items if "candidate" in i], now)
    build_lever(levers, now)
    # 추천 계산(rank.js)은 data 폴더의 종목을 모두 후보로 보므로, 찾기용 시세는 반드시 그 뒤에 받는다
    build_search(read_search((BASE / "search.txt").read_text(encoding="utf-8")), {r["ticker"]: r["date"] for r in rows + cands if "date" in r}, now)

    try:
        usdkrw = round(fetch("KRW=X", "5d", tries=2)[-1][4], 1)
    except Exception as e:  # noqa: BLE001 - 환율은 하루쯤 지난 값이어도 된다. 그것도 없으면 달러로 보여준다
        usdkrw = previous("index").get("usdkrw")
        print(f"  환율: {e} → 지난 값 {usdkrw}")

    index = {"updated": now.isoformat(timespec="seconds"), "usdkrw": usdkrw, "tickers": rows}
    (OUT / "index.json").write_text(json.dumps(index, ensure_ascii=False), encoding="utf-8")
    print("완료 →", SITE)


if __name__ == "__main__":
    main()
