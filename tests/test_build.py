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


class Watchlist(unittest.TestCase):
    def test_형식(self):
        got = build.read_watchlist("# 설명\n\ntsla  # 테슬라\nQQQ 지수 # 나스닥100\n# NVDA # 쉬는 종목\nAMD\nTSLA # 중복\n")
        self.assertEqual([(r["ticker"], r["type"], r["name"]) for r in got],
                         [("TSLA", "stock", "중복"), ("QQQ", "index", "나스닥100"), ("AMD", "stock", "AMD")])


if __name__ == "__main__":
    unittest.main()
