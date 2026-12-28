"""실행: python -m unittest discover tests"""
import contextlib
import io
import json
import re
import shutil
import sys
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).parent.parent))
import build  # noqa: E402

ROWS = [("2026-12-21", 1, 2, 0.5, 1.5), ("2026-12-22", 1.5, 2, 1, 1.8)]


def utc(*a):
    return datetime(*a, tzinfo=timezone.utc)


class SplitLive(unittest.TestCase):
    def test_장중의_오늘_봉은_판단에서_뺀다(self):
        rows, live = build.split_live(ROWS, utc(2026, 12, 22, 15, 22))
        self.assertEqual([r[0] for r in rows], ["2026-12-21"])
        self.assertEqual(live["price"], 1.8)

    def test_마감_직후까지는_미확정(self):
        self.assertIsNotNone(build.split_live(ROWS, utc(2026, 12, 22, 21, 5))[1])   # 뉴욕 16:05
        self.assertIsNone(build.split_live(ROWS, utc(2026, 12, 22, 21, 15))[1])     # 뉴욕 16:15

    def test_서머타임에는_한_시간_일찍_확정(self):
        rows = [("2026-07-20", 1, 1, 1, 1), ("2026-07-21", 1, 1, 1, 1)]
        self.assertIsNotNone(build.split_live(rows, utc(2026, 7, 21, 20, 5))[1])
        self.assertIsNone(build.split_live(rows, utc(2026, 7, 21, 20, 15))[1])

    def test_다음날_새벽_개장_전에는_전부_확정(self):
        for now in (utc(2026, 12, 23, 2, 53), utc(2026, 12, 23, 13, 0), utc(2026, 12, 26, 12, 0)):
            rows, live = build.split_live(ROWS, now)
            self.assertEqual((len(rows), live), (2, None))


class FillGaps(unittest.TestCase):
    """2026-12-23 야후 응답(TSLA): 12/22가 새벽에는 종가만, 장중에는 통째로 비어 있었다"""
    NAN = float("nan")
    DAYS = [("2026-12-17", 373.05, 381.13, 371.08, 376.03), ("2026-12-18", 375.5, 393.82, 374.59, 393.33), ("2026-12-21", 401.61, 406.2, 391.31, 391.54)]
    TODAY = ("2026-12-23", 391.62, 391.89, 385.18, 385.64)
    HOURLY = [("2026-12-21", 394.64, 395.23, 391.31, 391.4), ("2026-12-22", 387.3, 392.1, 382.68, 391.02), ("2026-12-22", 391.91, 393.13, 390.65, 391.91),
              ("2026-12-22", 391.63, 392.55, 391.37, 392.35), ("2026-12-23", 391.62, 391.89, 385.18, 385.87)]
    WANT = ("2026-12-22", 387.3, 393.13, 382.68, 392.16)

    def meta(self, price, *at):
        return {"regularMarketPrice": price, "regularMarketTime": utc(*at).timestamp()}

    def test_개장_전에_종가만_비었을_때(self):
        rows = [*self.DAYS, ("2026-12-22", 387.3, 393.13, 382.68, self.NAN)]
        got = build.fill_gaps(rows, self.meta(392.16, 2026, 12, 22, 21, 0), lambda: (self.HOURLY[:4], 391.54))
        self.assertEqual(got, [*self.DAYS, self.WANT])

    def test_장중에_전날이_통째로_비었을_때(self):
        for blank in ([], [("2026-12-22", *[self.NAN] * 4)]):
            got = build.fill_gaps([*self.DAYS, *blank, self.TODAY], self.meta(385.64, 2026, 12, 23, 15, 20), lambda: (self.HOURLY, 392.16))
            self.assertEqual(got, [*self.DAYS, self.WANT, self.TODAY])

    def test_믿을_수_없으면_그날을_뺀다(self):
        for hourly in ((self.HOURLY, 420.0), (self.HOURLY, None), ([], None)):
            got = build.fill_gaps([*self.DAYS, self.TODAY], self.meta(385.64, 2026, 12, 23, 15, 20), lambda: hourly)
            self.assertEqual(got, [*self.DAYS, self.TODAY])

    def test_빠진_날이_없으면_시간별_시세를_받지_않는다(self):
        rows = [*self.DAYS, self.WANT, self.TODAY]
        self.assertEqual(build.fill_gaps(rows, self.meta(385.64, 2026, 12, 23, 15, 20), lambda: self.fail("불필요한 요청")), rows)
        self.assertEqual(build.fill_gaps([], {}, None), [])


class Carry(unittest.TestCase):
    def test_빈_날은_직전_거래일_값을_쓰고_첫날이_비면_빈칸이다(self):
        self.assertEqual(build.carry(["a", "b", "c", "d"], {"b": 17.0, "d": 35.0}), [None, 17.0, 17.0, 35.0])


class Watchlist(unittest.TestCase):
    def test_형식(self):
        got = build.read_watchlist("# 설명\n\ntsla  # 테슬라\nQQQ 지수 # 나스닥100\n# NVDA # 쉬는 종목\nAMD\nTSLA # 중복\n")
        self.assertEqual([(r["ticker"], r["type"], r["name"]) for r in got],
                         [("TSLA", "stock", "중복"), ("QQQ", "index", "나스닥100"), ("AMD", "stock", "AMD")])

    def test_후보는_따로_표시한다(self):
        got = build.read_watchlist("TSLA # 테슬라\nAMZN 후보 # 아마존\n")
        self.assertEqual([("candidate" in r, r["type"], r["name"]) for r in got], [(False, "stock", "테슬라"), (True, "stock", "아마존")])


class Search(unittest.TestCase):
    ROWS = [("2026-%02d-%02d" % (m, d), 10.0, 11.0, 9.0, 10.5) for m in (10, 11, 12) for d in range(1, 23)]

    def run_search(self, fetch, previous, done=None, earnings=lambda t, now: None):
        items = build.read_search("KO # 코카콜라 | Coca-Cola 코크\nNKE # 나이키 | Nike\nSPY 지수 # S&P500 | SPDR\n")
        with tempfile.TemporaryDirectory() as d, mock.patch.multiple(build, OUT=Path(d), fetch=fetch, previous=previous, next_earnings=earnings), mock.patch.object(build.time, "sleep"), contextlib.redirect_stdout(io.StringIO()):
            build.build_search(items, done or {}, build.datetime(2026, 12, 23, tzinfo=build.timezone.utc))
            return json.loads((Path(d) / "search.json").read_text(encoding="utf-8")), sorted(p.stem for p in Path(d).iterdir())

    def test_이미_받은_종목은_다시_받지_않는다(self):
        asked = []
        rows, files = self.run_search(lambda t, tries: asked.append(t) or self.ROWS, lambda t: {}, {"KO": "2026-12-22"})
        self.assertEqual(rows, [["KO", "코카콜라", "Coca-Cola 코크", "stock"], ["NKE", "나이키", "Nike", "stock"], ["SPY", "S&P500", "SPDR", "index"]])
        self.assertEqual((sorted(asked), files), (["NKE", "SPY"], ["NKE", "SPY", "search"]))

    def test_못_받으면_지난_시세를_쓰고_그것도_없으면_뺀다(self):
        def fetch(t, tries):
            raise RuntimeError("막힘")
        old = {"ticker": "KO", "bars": {"d": [r[0] for r in self.ROWS]}}
        self.assertEqual(self.run_search(fetch, lambda t: old if t == "KO" else {})[1], ["KO", "search"])

    def test_갓_상장했거나_거래가_끊긴_종목은_뺀다(self):
        got = {"KO": self.ROWS[-5:], "NKE": self.ROWS[:44], "SPY": self.ROWS}
        self.assertEqual([r[0] for r in self.run_search(lambda t, tries: got[t], lambda t: {}, {"X": "2026-12-22"})[0]], ["SPY"])

    def test_막혔다가_풀리면_다시_받는다(self):
        asked = []
        def fetch(t, tries):
            asked.append(t)
            if asked.count(t) == 1 and t != "KO":
                raise RuntimeError("Too Many Requests")
            return self.ROWS
        rows, files = self.run_search(fetch, lambda t: {})
        self.assertEqual(([r[0] for r in rows], files), (["KO", "NKE", "SPY"], ["KO", "NKE", "SPY", "pulse", "search"]))
        self.assertEqual((asked.count("KO"), asked.count("NKE")), (1, 2))

    def test_3배_상품은_런던_시세를_받고_오늘의_시장에서는_뺀다(self):
        asked, items = [], build.read_search("KO # 코카콜라 | Coca-Cola\nTSL3 3배 TSLA # 테슬라 3배 | 3TSL\n")
        no = mock.Mock(side_effect=lambda t, now: None)
        with tempfile.TemporaryDirectory() as d, mock.patch.multiple(build, OUT=Path(d), fetch=lambda t, tries: asked.append(t) or self.ROWS, next_earnings=no), contextlib.redirect_stdout(io.StringIO()):
            build.build_search(items, {}, build.datetime(2026, 12, 23, tzinfo=build.timezone.utc))
            rows, pulse = (json.loads((Path(d) / f"{f}.json").read_text(encoding="utf-8")) for f in ("search", "pulse"))
        us = build.read_search("SOXL 3배 SOXX 미국  # 반도체 3배 | 속슬\n")[0]
        self.assertEqual((us["type"], us["of"], us["us"]), ("lever", "SOXX", True)); self.assertNotIn("us", items[1])
        self.assertEqual(rows[1], ["TSL3", "테슬라 3배", "3TSL", "lever", "TSLA"])
        self.assertEqual((sorted(asked), pulse["n"], [c.args[0] for c in no.call_args_list]), (["KO", "TSL3.L"], 1, ["KO"]))


class Join(unittest.TestCase):
    """2026-12-23 야후 시세: 코인베이스 3배(CON3.L)가 병합된 날 0.02075 → 41.96, 분할 표시는 비어 있었다"""
    def rows(self, *closes):
        return [(f"2026-12-{i + 1:02d}", c, c, c, c) for i, c in enumerate(closes)]

    def test_병합_앞의_시세를_지금_단위로_맞춘다(self):
        for after in ([40.0], [40.0, 36.0, 44.0]):   # 병합한 날에도, 며칠 뒤에도
            got = build.join(self.rows(0.03, 0.02, *after))
            self.assertEqual([r[4] for r in got], [60.0, 40.0, *after])
            self.assertEqual([r[0] for r in got], [r[0] for r in self.rows(0.03, 0.02, *after)])

    def test_보통_움직임은_그대로_둔다(self):
        for closes in ([5.0, 8.4, 4.1, 6.0], [40.0, 12.0, 41.0], [40.0, 38.0, 4.0, 3.5]):   # 하루 −90%도 3배 상품에서는 진짜일 수 있다
            self.assertEqual(build.join(self.rows(*closes)), self.rows(*closes))

    def test_하루만_튄_값은_뺀다(self):
        for closes, at in (([5.0, 500.0, 5.1, 5.2], 1), ([40.0, 0.4, 41.0], 1)):
            rows = self.rows(*closes)
            self.assertEqual(build.join(rows), rows[:at] + rows[at + 1:])
        last = self.rows(5.0, 5.1, 500.0)   # 마지막 날은 돌아올지 아직 모른다
        self.assertEqual(len(build.join(last)), 3)

    def test_야후가_부풀려_둔_앞_시세를_내린다(self):
        """2024-02-13 TSL3.L 5183.488 → 25.31. 그 앞은 전부 약 205배로 들어와 있었다"""
        got = [r[4] for r in build.join(self.rows(5500.0, 5000.0, 25.0, 26.0, 24.0))]
        self.assertEqual(got, [27.5, 25.0, 25.0, 26.0, 24.0])


class Market(unittest.TestCase):
    ROWS = [("2026-12-21", 1, 1, 1, 100.0), ("2026-12-22", 1, 1, 1, 101.0)]

    def run_market(self, krw):
        def fetch(t, tries=1):
            if t == "KRW=X" and krw is None:
                raise RuntimeError("막힘")
            return krw if t == "KRW=X" else self.ROWS
        with tempfile.TemporaryDirectory() as d, mock.patch.multiple(build, OUT=Path(d), fetch=fetch), contextlib.redirect_stdout(io.StringIO()):
            build.build_market(utc(2026, 12, 23, 2))
            return json.loads((Path(d) / "market.json").read_text(encoding="utf-8"))

    def test_날짜마다_환율을_붙이고_빈_날은_앞의_값을_쓴다(self):
        self.assertEqual(self.run_market([("2026-12-21", 1, 1, 1, 1336.44)])["krw"], [1336.4, 1336.4])

    def test_환율을_못_받아도_나머지는_그대로(self):
        got = self.run_market(None)
        self.assertNotIn("krw", got)
        self.assertEqual((got["qqq"], got["spy"]), ([100.0, 101.0], [100.0, 101.0]))


class Pulse(unittest.TestCase):
    def test_시세가_늦은_종목은_빼고_센다(self):
        b = lambda c, d="2026-12-23": {"d": ["2026-12-22", d], "c": c}  # noqa: E731
        got = build.pulse([("A", "가", b([100, 110])), ("B", "나", b([100, 95])), ("C", "다", b([100, 100])), ("D", "라", {"d": ["2026-12-21", "2026-12-22"], "c": [100, 300]})])
        self.assertEqual(got, {"date": "2026-12-23", "n": 3, "up": 1, "best": ["A", "가", 0.1], "worst": ["B", "나", -0.05]})


class SearchFile(unittest.TestCase):
    def test_목록에_빠진_관심종목이나_겹치는_줄이_없다(self):
        text = (build.BASE / "search.txt").read_text(encoding="utf-8")
        rows = build.read_search(text)
        self.assertEqual(len(rows), sum(1 for x in text.splitlines() if x and not x.startswith("#")))
        kinds = {r["ticker"]: (r["name"], r["type"]) for r in rows}
        for w in build.read_watchlist((build.BASE / "watchlist.txt").read_text(encoding="utf-8")):
            if "lever" in w:   # 레버리지 ETF는 '하루' 칸에만 나온다. SOXL은 갖고 있는 상품이라 찾아서 넣을 수도 있다
                self.assertEqual(w["ticker"] in kinds, w["ticker"] == "SOXL")
                continue
            self.assertEqual(kinds.get(w["ticker"]), (w["name"], w["type"]))


class NextEarnings(unittest.TestCase):
    def ask(self, calendar, old=None):
        now = build.datetime(2026, 12, 23, 20, tzinfo=build.timezone.utc)
        class Ticker:
            def __init__(self, t): pass
            @property
            def calendar(self):
                if isinstance(calendar, Exception):
                    raise calendar
                return calendar
        with mock.patch.dict("sys.modules", yfinance=mock.Mock(Ticker=Ticker)), mock.patch.object(build, "previous", lambda t: {"events": old}), contextlib.redirect_stdout(io.StringIO()):
            return build.next_earnings("KO", now)

    def test_지난_날짜는_버리고_예상일인지_알려준다(self):
        d = build.date
        self.assertEqual(self.ask({"Earnings Date": [d(2026, 10, 20), d(2027, 2, 9)], "Is Earnings Date Estimate": False}), {"past": [], "next": "2027-02-09", "guess": False})
        self.assertTrue(self.ask({"Earnings Date": [d(2026, 12, 23)]})["guess"])
        self.assertIsNone(self.ask({"Earnings Date": [d(2026, 10, 20)]}))
        self.assertIsNone(self.ask({}))

    def test_못_받으면_지난번_날짜를_쓴다(self):
        old = {"past": [], "next": "2027-02-09", "guess": True}
        self.assertEqual(self.ask(RuntimeError("막힘"), old), old)
        self.assertIsNone(self.ask(RuntimeError("막힘"), {"past": [], "next": "2026-12-01"}))


class Events(unittest.TestCase):
    SAVED = {"earnings": ["2026-07-22", "2026-10-21", "2027-01-27"], "other": [{"date": "2026-01-01", "text": "지남"}, {"date": "2027-06-14", "text": "락업"}]}

    def test_못_받으면_적어둔_날짜를_쓴다(self):
        got = build.merge_events(self.SAVED, [], "2026-12-22")
        self.assertEqual((got["past"], got["next"]), (["2026-07-22", "2026-10-21"], "2027-01-27"))
        self.assertEqual([e["text"] for e in got["other"]], ["락업"])

    def test_예상일이_바뀌면_새_날짜만_남는다(self):
        got = build.merge_events(self.SAVED, ["2026-10-21", "2027-02-03"], "2026-12-22")
        self.assertEqual((got["past"], got["next"]), (["2026-07-22", "2026-10-21"], "2027-02-03"))

    def test_발표_당일까지는_다음_일정(self):
        self.assertEqual(build.merge_events(self.SAVED, [], "2027-01-27")["next"], "2027-01-27")
        got = build.merge_events(self.SAVED, [], "2027-01-28")
        self.assertEqual((got["past"][-1], got["next"]), ("2027-01-27", None))


class StampAssets(unittest.TestCase):
    """화면(index.html)과 알림(sw.js)이 불러오는 파일은 모두 내용이 바뀌면 주소도 바뀌어야 한다"""
    def stamp(self, change=""):
        with tempfile.TemporaryDirectory() as d:
            site = Path(d) / "site"
            shutil.copytree(build.BASE / "static", site)
            with open(site / "note.js", "a", encoding="utf-8") as f:
                f.write(change)
            build.stamp_assets(site)
            return [(site / f).read_text(encoding="utf-8") for f in ("index.html", "sw.js")]

    def test_불러오는_파일마다_이름표가_붙는다(self):
        page, worker = self.stamp()
        used = re.findall(r'(?:src|href)="([^":]+\.(?:js|css)(?:\?[^"]*)?)"', page) + re.findall(r'"([^"]+\.js(?:\?[^"]*)?)"', re.search(r"importScripts\((.*?)\)", worker).group(1))
        self.assertGreaterEqual(len(used), 7)
        for url in used:
            self.assertRegex(url, r"^[a-z]+\.(js|css)\?v=[0-9a-f]{8}$")

    def test_규칙을_고치면_알림도_새로_받는다(self):
        (page, worker), (page2, worker2) = self.stamp(), self.stamp("// 고침")
        self.assertNotEqual(worker, worker2)
        note = re.compile(r"note\.js\?v=[0-9a-f]{8}")
        self.assertEqual(note.findall(page2), note.findall(worker2))
        self.assertEqual(note.sub("", worker), note.sub("", worker2))   # 고치지 않은 파일은 그대로


if __name__ == "__main__":
    unittest.main()
