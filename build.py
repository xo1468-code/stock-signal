"""정적 사이트 빌드: watchlist.txt 종목의 신호·차트·백테스트를 계산해 site/data/*.json 으로 저장.
GitHub Actions가 정해진 시간마다 실행하고, 결과를 GitHub Pages로 배포한다.
로컬 실행: python build.py  →  site 폴더 생성"""
import json
import shutil
import warnings
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path

warnings.filterwarnings("ignore")
import signals  # noqa: E402

BASE = Path(__file__).parent
SITE = BASE / "site"
OUT = SITE / "data"


def read_watchlist():
    lines = (BASE / "watchlist.txt").read_text(encoding="utf-8").splitlines()
    tickers = [ln.split("#")[0].strip().upper() for ln in lines]
    return list(dict.fromkeys(t for t in tickers if t))


def build_one(t):
    """종목 하나: 요약 + 차트 + 백테스트(1/3/5년) + 보유종목 계산용 값."""
    try:
        s = signals.summary(t)
        df = signals.get_history(t)
        x = df.iloc[-1]
        detail = {
            "summary": s,
            "chart": signals.chart_data(t),
            "backtest": {str(y): signals.backtest(t, y) for y in (1, 3, 5)},
            # 폰에서 보유종목 손절/목표가를 계산할 때 쓰는 값
            "risk": {
                "atr": round(float(x["ATR"]), 4),
                "sma200": round(float(x["SMA200"]), 2) if x["SMA200"] == x["SMA200"] else None,
                "highs": [{"time": i.strftime("%Y-%m-%d"), "high": round(float(h), 2)}
                          for i, h in df["High"].iloc[-400:].items()],
            },
        }
        (OUT / f"{t}.json").write_text(json.dumps(detail, ensure_ascii=False), encoding="utf-8")
        print(f"  ✓ {t:6s} {s['score']:>4}점  {s['label']}")
        return s
    except Exception as e:
        print(f"  ✗ {t}: {e}")
        return {"ticker": t, "error": str(e)}


def main():
    if SITE.exists():
        shutil.rmtree(SITE)
    shutil.copytree(BASE / "static", SITE)
    OUT.mkdir(parents=True, exist_ok=True)

    tickers = read_watchlist()
    print(f"{len(tickers)}개 종목 계산 중…")
    with ThreadPoolExecutor(max_workers=6) as ex:
        rows = list(ex.map(build_one, tickers))

    meta = {
        "updated": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "leveraged": signals.LEVERAGED,
        "risk": {
            "stock_stop": signals.STOCK_STOP_PCT, "stock_target": signals.STOCK_TARGET_PCT,
            "stock_trail": signals.STOCK_TRAIL_PCT, "lev_stop_atr": signals.LEV_STOP_ATR,
            "lev_target_atr": signals.LEV_TARGET_ATR, "lev_trail_atr": signals.LEV_TRAIL_ATR,
            "sell_strong": signals.SELL_STRONG,
        },
        "signals": rows,
    }
    (OUT / "signals.json").write_text(json.dumps(meta, ensure_ascii=False), encoding="utf-8")
    print("완료 →", SITE)


if __name__ == "__main__":
    main()
