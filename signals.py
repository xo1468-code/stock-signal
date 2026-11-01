"""신호 계산 엔진: 데이터 수집, 지표, 점수, 보유종목 손절/익절, 백테스트."""
import time
import threading

import numpy as np
import pandas as pd
import yfinance as yf

# 레버리지 ETF: 하락 추세에서 가치가 녹아내리므로 추세 필터를 더 엄격하게 적용
LEVERAGED = {
    "TQQQ": "QQQ", "SOXL": "SOXX", "UPRO": "SPY", "SPXL": "SPY", "TECL": "XLK",
    "NVDL": "NVDA", "NVDU": "NVDA", "TSLL": "TSLA", "TSLT": "TSLA",
    "FNGU": "QQQ", "TNA": "IWM", "LABU": "XBI", "CONL": "COIN", "MSTU": "MSTR",
}

# '보통' 리스크 성향 기본값
STOCK_STOP_PCT = 0.08      # 개별주 손절 -8%
STOCK_TARGET_PCT = 0.15    # 개별주 목표 +15%
STOCK_TRAIL_PCT = 0.10     # 개별주 고점 대비 -10% 이탈 시 트레일링 손절
LEV_STOP_ATR = 2.5         # 레버리지: 매수가 - 2.5 ATR
LEV_TARGET_ATR = 4.0       # 레버리지: 매수가 + 4 ATR
LEV_TRAIL_ATR = 3.0        # 레버리지: 고점 - 3 ATR

BUY_STRONG, BUY, SELL, SELL_STRONG = 40, 15, -15, -40

_cache = {}
_lock = threading.Lock()
CACHE_TTL = 600  # 10분


def is_leveraged(ticker):
    return ticker.upper() in LEVERAGED


def get_history(ticker, force=False):
    """일봉 5년치. 10분간 메모리 캐시."""
    ticker = ticker.upper()
    with _lock:
        hit = _cache.get(ticker)
        if hit and not force and time.time() - hit[0] < CACHE_TTL:
            return hit[1]
    df = yf.Ticker(ticker).history(period="5y", interval="1d", auto_adjust=True)
    if df is None or df.empty:
        raise ValueError(f"{ticker}: 데이터를 가져오지 못했어요 (티커 확인)")
    df = df[["Open", "High", "Low", "Close", "Volume"]].dropna()
    df.index = pd.to_datetime(df.index).tz_localize(None)
    df = add_indicators(df)
    with _lock:
        _cache[ticker] = (time.time(), df)
    return df


def add_indicators(df):
    c = df["Close"]
    df["SMA20"] = c.rolling(20).mean()
    df["SMA50"] = c.rolling(50).mean()
    df["SMA200"] = c.rolling(200).mean()

    delta = c.diff()
    gain = delta.clip(lower=0).ewm(alpha=1 / 14, adjust=False).mean()
    loss = (-delta.clip(upper=0)).ewm(alpha=1 / 14, adjust=False).mean()
    df["RSI"] = 100 - 100 / (1 + gain / loss.replace(0, np.nan))

    ema12 = c.ewm(span=12, adjust=False).mean()
    ema26 = c.ewm(span=26, adjust=False).mean()
    df["MACD"] = ema12 - ema26
    df["MACD_SIG"] = df["MACD"].ewm(span=9, adjust=False).mean()
    df["MACD_HIST"] = df["MACD"] - df["MACD_SIG"]

    std20 = c.rolling(20).std()
    df["BB_UP"] = df["SMA20"] + 2 * std20
    df["BB_LO"] = df["SMA20"] - 2 * std20

    prev_c = c.shift()
    tr = pd.concat([df["High"] - df["Low"], (df["High"] - prev_c).abs(),
                    (df["Low"] - prev_c).abs()], axis=1).max(axis=1)
    df["ATR"] = tr.ewm(alpha=1 / 14, adjust=False).mean()
    df["VOL_RATIO"] = df["Volume"] / df["Volume"].rolling(20).mean()
    df["SCORE"] = score_series(df)
    return df


def score_series(df):
    """모든 날짜의 신호 점수(-100~+100). 백테스트와 현재 신호가 같은 로직을 씀."""
    c = df["Close"]
    has200 = df["SMA200"].notna()
    up200 = (c > df["SMA200"]) & has200
    s = pd.Series(0.0, index=df.index)

    # 1) 추세 (최대 ±30)
    s += np.where(has200, np.where(c > df["SMA200"], 10, -10), 0)
    s += np.where(has200, np.where(df["SMA50"] > df["SMA200"], 10, -10), 0)
    s += np.where(df["SMA20"].notna(), np.where(c > df["SMA20"], 5, -5), 0)
    slope = df["SMA20"] - df["SMA20"].shift(5)
    s += np.where(slope.notna(), np.where(slope > 0, 5, -5), 0)

    # 2) 모멘텀 MACD (최대 ±20)
    h = df["MACD_HIST"]
    cross_up = ((h > 0) & (h.shift() <= 0)).astype(int).rolling(3).max().fillna(0) > 0
    cross_dn = ((h < 0) & (h.shift() >= 0)).astype(int).rolling(3).max().fillna(0) > 0
    s += np.where(cross_up, 15, np.where(cross_dn, -15, 0))
    s += np.where(h > 0, 5, -5)

    # 3) 눌림목 / 과열 (최대 ±30)
    r = df["RSI"]
    s += np.where(r < 30, 20, np.where(r < 40, 10, 0))
    s += np.where((r < 40) & up200, 10, 0)          # 상승추세 속 눌림목 보너스
    s += np.where(r > 80, -30, np.where(r > 70, -20, 0))
    s += np.where(c < df["BB_LO"], 10, np.where(c > df["BB_UP"], -10, 0))

    # 4) 거래량 (최대 ±10)
    vr = df["VOL_RATIO"]
    up_day = c > c.shift()
    s += np.where(vr > 1.5, np.where(up_day, 10, -10), 0)

    return s.clip(-100, 100).round()


def label(score):
    if score >= BUY_STRONG:
        return "강한 매수"
    if score >= BUY:
        return "매수 관심"
    if score > SELL:
        return "관망"
    if score > SELL_STRONG:
        return "매도 관심"
    return "강한 매도"


def reasons(df, ticker):
    """마지막 날 기준 사람이 읽을 수 있는 근거 목록 [(+/-/0, 문장)]."""
    x, p = df.iloc[-1], df.iloc[-2]
    out = []
    c = x["Close"]
    if pd.notna(x["SMA200"]):
        if c > x["SMA200"]:
            out.append(("+", f"200일선(${x['SMA200']:.2f}) 위 — 장기 상승추세"))
        else:
            out.append(("-", f"200일선(${x['SMA200']:.2f}) 아래 — 장기 하락추세"))
        if x["SMA50"] > x["SMA200"]:
            out.append(("+", "50일선이 200일선 위 (골든크로스 상태)"))
        else:
            out.append(("-", "50일선이 200일선 아래 (데드크로스 상태)"))
    else:
        out.append(("0", f"상장 기간이 짧아 200일선 없음 ({len(df)}거래일) — 추세 판단은 단기 지표만 사용"))

    slope_up = x["SMA20"] > df["SMA20"].iloc[-6]
    if c > x["SMA20"] and slope_up:
        out.append(("+", "20일선 위 + 20일선 우상향 — 단기 상승"))
    elif c < x["SMA20"] and not slope_up:
        out.append(("-", "20일선 아래 + 20일선 우하향 — 단기 하락"))
    else:
        out.append(("0", "20일선 부근 — 단기 방향 애매"))

    h = df["MACD_HIST"].iloc[-3:]
    hp = df["MACD_HIST"].iloc[-4:-1]
    if ((h > 0) & (hp.values <= 0)).any():
        out.append(("+", "최근 3일 내 MACD 골든크로스 — 상승 전환 신호"))
    elif ((h < 0) & (hp.values >= 0)).any():
        out.append(("-", "최근 3일 내 MACD 데드크로스 — 하락 전환 신호"))

    r = x["RSI"]
    if r < 30:
        out.append(("+", f"RSI {r:.0f} — 과매도 (반등 가능 구간)"))
    elif r < 40:
        out.append(("+", f"RSI {r:.0f} — 눌림목 구간"))
    elif r > 80:
        out.append(("-", f"RSI {r:.0f} — 극단적 과열"))
    elif r > 70:
        out.append(("-", f"RSI {r:.0f} — 과매수 (추격매수 주의)"))
    else:
        out.append(("0", f"RSI {r:.0f} — 중립"))

    if c < x["BB_LO"]:
        out.append(("+", "볼린저밴드 하단 이탈 — 단기 낙폭 과대"))
    elif c > x["BB_UP"]:
        out.append(("-", "볼린저밴드 상단 돌파 — 단기 과열"))

    if x["VOL_RATIO"] > 1.5:
        sign = "+" if c > p["Close"] else "-"
        what = "상승" if sign == "+" else "하락"
        out.append((sign, f"거래량 평소의 {x['VOL_RATIO']:.1f}배 + {what} — 수급 강함"))

    if is_leveraged(ticker):
        out.append(("0", f"레버리지 ETF (기초: {LEVERAGED[ticker.upper()]}) — 횡보·하락장에서 손실이 커지므로 200일선 아래면 보유 자제"))
    return out


def summary(ticker):
    df = get_history(ticker)
    x, p = df.iloc[-1], df.iloc[-2]
    score = float(x["SCORE"])
    return {
        "ticker": ticker.upper(),
        "price": round(float(x["Close"]), 2),
        "change_pct": round(float(x["Close"] / p["Close"] - 1) * 100, 2),
        "date": df.index[-1].strftime("%Y-%m-%d"),
        "score": int(score),
        "prev_score": int(p["SCORE"]),
        "label": label(score),
        "rsi": round(float(x["RSI"]), 1),
        "leveraged": bool(is_leveraged(ticker)),
        "reasons": reasons(df, ticker),
    }


def risk_levels(ticker, entry, atr, high_since):
    """보통 성향 기본 손절가/목표가/트레일링 손절가."""
    if is_leveraged(ticker):
        stop = entry - LEV_STOP_ATR * atr
        target = entry + LEV_TARGET_ATR * atr
        trail = high_since - LEV_TRAIL_ATR * atr
    else:
        stop = entry * (1 - STOCK_STOP_PCT)
        target = entry * (1 + STOCK_TARGET_PCT)
        trail = high_since * (1 - STOCK_TRAIL_PCT)
    return stop, target, trail


def evaluate_holding(h):
    """보유종목 하나 평가: 수익률, 손절/목표/트레일링, 행동 권고."""
    t = h["ticker"].upper()
    df = get_history(t)
    x = df.iloc[-1]
    price, atr = float(x["Close"]), float(x["ATR"])
    entry, qty = float(h["entry"]), float(h["qty"])
    since = df[df.index >= pd.to_datetime(h.get("date") or df.index[-1])]
    high_since = float(max(since["High"].max() if len(since) else price, entry))

    stop, target, trail = risk_levels(t, entry, atr, high_since)
    if h.get("stop"):
        stop = float(h["stop"])
    if h.get("target"):
        target = float(h["target"])
    # 트레일링 손절은 수익 구간에서만 의미 있음
    trail_active = trail > entry

    score = float(x["SCORE"])
    alerts = []
    action = "보유"
    if price <= stop:
        action = "매도 (손절)"
        alerts.append(f"손절가 ${stop:.2f} 도달 — 원칙대로 정리 권장")
    elif trail_active and price <= trail:
        action = "매도 (수익 보호)"
        alerts.append(f"고점 ${high_since:.2f} 대비 밀림 — 트레일링 손절가 ${trail:.2f} 이탈")
    elif price >= target:
        action = "일부 익절"
        alerts.append(f"목표가 ${target:.2f} 도달 — 절반 익절 후 나머지는 트레일링으로 관리")
    elif score <= SELL_STRONG:
        action = "매도 검토"
        alerts.append(f"신호 점수 {score:.0f} (강한 매도) — 추세 훼손")
    elif is_leveraged(t) and pd.notna(x["SMA200"]) and price < x["SMA200"]:
        action = "비중 축소 검토"
        alerts.append("레버리지 ETF가 200일선 아래 — 장기 보유 시 손실 누적 위험")
    elif price <= stop * 1.03:
        alerts.append(f"손절가 ${stop:.2f}까지 3% 이내 — 주의")

    return {
        **h,
        "ticker": t,
        "price": round(price, 2),
        "pnl_pct": round((price / entry - 1) * 100, 2),
        "pnl_usd": round((price - entry) * qty, 2),
        "value": round(price * qty, 2),
        "stop": round(stop, 2),
        "target": round(target, 2),
        "trail": round(trail, 2) if trail_active else None,
        "high_since": round(high_since, 2),
        "score": int(score),
        "label": label(score),
        "action": action,
        "alerts": alerts,
    }


def backtest(ticker, years=3):
    """신호 그대로 매매했다면? 점수 ≥ 매수관심(15)이면서 직전에 미달 → 다음날 시가 매수.
    점수 ≤ -15 또는 손절가 이탈 → 다음날 시가 매도. 수수료 0.1% 반영."""
    df = get_history(ticker)
    start = df.index[-1] - pd.DateOffset(years=years)
    d = df[df.index >= start].copy()
    if len(d) < 30:
        raise ValueError("백테스트할 데이터가 부족해요")
    fee = 0.001
    lev = is_leveraged(ticker)

    cash, shares, entry, peak = 1.0, 0.0, 0.0, 0.0
    equity, trades, pending = [], [], None
    opens, closes, lows = d["Open"].values, d["Close"].values, d["Low"].values
    scores, atrs, idx = d["SCORE"].values, d["ATR"].values, d.index

    for i in range(len(d)):
        # 전날 결정한 주문을 오늘 시가에 체결
        if pending == "buy" and shares == 0:
            entry = opens[i]
            shares = cash * (1 - fee) / entry
            cash, peak = 0.0, entry
            stop = entry - LEV_STOP_ATR * atrs[i] if lev else entry * (1 - STOCK_STOP_PCT)
            trades.append({"buy_date": idx[i].strftime("%Y-%m-%d"), "buy": round(entry, 2)})
        elif pending == "sell" and shares > 0:
            px = opens[i]
            cash = shares * px * (1 - fee)
            shares = 0.0
            trades[-1].update(sell_date=idx[i].strftime("%Y-%m-%d"), sell=round(px, 2),
                              ret=round((px / entry - 1) * 100, 2))
        pending = None

        # 장중 손절 (손절가에 체결 가정)
        if shares > 0 and lows[i] <= stop:
            px = min(stop, opens[i])
            cash = shares * px * (1 - fee)
            shares = 0.0
            trades[-1].update(sell_date=idx[i].strftime("%Y-%m-%d"), sell=round(px, 2),
                              ret=round((px / entry - 1) * 100, 2), stop=True)

        equity.append(cash + shares * closes[i])

        prev = scores[i - 1] if i else 0
        if shares == 0 and scores[i] >= BUY and prev < BUY:
            pending = "buy"
        elif shares > 0 and scores[i] <= SELL:
            pending = "sell"

    eq = pd.Series(equity, index=idx)
    bh = pd.Series(closes / closes[0], index=idx)

    def stats(s):
        yrs = max((s.index[-1] - s.index[0]).days / 365.25, 1e-9)
        return {
            "total": round((s.iloc[-1] - 1) * 100, 1),
            "cagr": round((s.iloc[-1] ** (1 / yrs) - 1) * 100, 1),
            "mdd": round(((s / s.cummax()) - 1).min() * 100, 1),
        }

    closed = [t for t in trades if "ret" in t]
    wins = [t for t in closed if t["ret"] > 0]
    return {
        "ticker": ticker.upper(),
        "start": idx[0].strftime("%Y-%m-%d"),
        "end": idx[-1].strftime("%Y-%m-%d"),
        "strategy": stats(eq),
        "buyhold": stats(bh),
        "trades": len(closed),
        "win_rate": round(len(wins) / len(closed) * 100, 1) if closed else None,
        "avg_ret": round(float(np.mean([t["ret"] for t in closed])), 2) if closed else None,
        "in_position": bool(shares > 0 and pending != "sell"),  # 마지막 날 매도 신호면 보유 아님
        "trade_list": trades[-30:],
        "equity": [{"time": t.strftime("%Y-%m-%d"), "value": round(float(v) * 100, 2)} for t, v in eq.items()],
        "buyhold_curve": [{"time": t.strftime("%Y-%m-%d"), "value": round(float(v) * 100, 2)} for t, v in bh.items()],
    }


def chart_data(ticker):
    df = get_history(ticker).iloc[-400:]

    def line(col):
        return [{"time": i.strftime("%Y-%m-%d"), "value": round(float(v), 2)}
                for i, v in df[col].items() if pd.notna(v)]

    return {
        "candles": [{"time": i.strftime("%Y-%m-%d"), "open": round(r.Open, 2), "high": round(r.High, 2),
                     "low": round(r.Low, 2), "close": round(r.Close, 2)} for i, r in df.iterrows()],
        "sma20": line("SMA20"), "sma50": line("SMA50"), "sma200": line("SMA200"),
        "rsi": line("RSI"), "score": line("SCORE"),
    }
