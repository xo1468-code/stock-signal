"""실행: python -m unittest discover tests"""
import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path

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


class FillClose(unittest.TestCase):
    """2026-12-23 새벽 야후 응답: 12/22 시가·고가·저가는 있는데 종가만 비어 있었다"""
    NAN = float("nan")
    DAY = [("2026-12-21", 401.61, 406.2, 391.31, 391.54), ("2026-12-22", 387.3, 393.13, 382.68, NAN)]

    def meta(self, price, *at):
        return {"regularMarketPrice": price, "regularMarketTime": utc(*at).timestamp()}

    def fill(self, rows, meta, prev=None):
        return build.fill_close(rows, meta, lambda: prev)

    def test_비어_있는_종가를_공식_종가로_채운다(self):
        got = self.fill(self.DAY, self.meta(392.16, 2026, 12, 22, 21, 0))
        self.assertEqual(got[-1], ("2026-12-22", 387.3, 393.13, 382.68, 392.16))

    def test_다음날_장이_열린_뒤에는_전일_종가로_채운다(self):
        got = self.fill(self.DAY, self.meta(385.0, 2026, 12, 23, 15, 0), 392.16)
        self.assertEqual(got[-1][4], 392.16)

    def test_믿을_수_없으면_예전처럼_그날을_뺀다(self):
        for meta, prev in ((self.meta(420.0, 2026, 12, 22, 21, 0), None), (self.meta(385.0, 2026, 12, 23, 15, 0), None), (self.meta(392.0, 2026, 12, 21, 21, 0), 392.16)):
            self.assertEqual([r[0] for r in self.fill(self.DAY, meta, prev)], ["2026-12-21"])

    def test_정상인_날과_통째로_빈_날(self):
        self.assertEqual(self.fill(self.DAY[:1], {}), self.DAY[:1])
        self.assertEqual(self.fill([self.DAY[0], ("2026-12-22", *[self.NAN] * 4)], {}), self.DAY[:1])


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


if __name__ == "__main__":
    unittest.main()
