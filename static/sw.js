/* 아침 알림. 서버는 "새 종가가 나왔다"는 신호만 보내고, 무엇을 할지는 이 폰이 계산한다.
   그래서 보유 내역은 폰 밖으로 나가지 않는다. 화면을 가로채는 일(fetch)은 하지 않는다. */
"use strict";
importScripts("engine.js", "note.js");
const E = self.Engine, N = self.Note;
// 화면(app.js)과 주고받는 상자. mine = 화면이 넣어둔 { lim: 계좌에 맞는 한도(engine.js의 limitsOf), xs: 보유 내역 }, last = 마지막으로 온 알림
const BOX = "alert";
const PLAIN = { title: "오늘 안내가 나왔어요", body: "할 일이 있는지 앱을 열어서 확인하세요.", todo: 0, loud: true };   // 계산하지 못했을 때

const sleep = ms => new Promise(ok => setTimeout(ok, ms));
const within = (ms, work) => Promise.race([work, sleep(ms).then(() => { throw new Error("시간 초과"); })]);
async function get(file) {
  const r = await fetch(`data/${encodeURIComponent(file)}.json`, { cache: "no-cache" });
  if (!r.ok) throw Object.assign(new Error(`${file} ${r.status}`), { status: r.status });
  return r.json();
}

// 방금 배포된 시세가 이 폰 근처까지 퍼졌는지 확인하고 나서 계산한다
async function ready(updated) {
  for (let k = 0; updated; k++) {
    const index = await get("index");
    if (Date.parse(index.updated) >= Date.parse(updated)) return;
    if (k === 3) throw new Error("아직 옛 시세");
    await sleep(3000);
  }
}
async function compose(updated, now) {
  const box = await caches.open(BOX), saved = await box.match("mine"), mine = saved ? await saved.json() : [], old = Array.isArray(mine);   // 배열이면 새 화면을 아직 안 연 폰
  await ready(updated);
  // 배포에 없는 파일(404)만 없는 셈 친다. 그 밖의 실패는 "할 일 없음"으로 잘못 읽히지 않게 전체를 멈추고 앱을 열어보라고 한다
  const none = e => { if (e.status === 404) return null; throw e; }, market = await get("market").catch(none), files = new Map();
  const read = ticker => {
    if (!files.has(ticker)) files.set(ticker, get(ticker).then(d => ({ ...d, b: E.prepare(d.bars, { ticker, market, events: d.events }) })));
    return files.get(ticker);
  };
  const xs = await Promise.all((old ? mine : mine.xs).map(async h => {
    const t = await read(h.ticker).catch(none);
    if (t && t.type === "lever" && !h.of) throw new Error("원래 주식을 모르는 3배 상품");
    return { ...E.check(h, t && { ...t, us: h.us }, h.of ? await read(h.of) : null, now), name: h.name };
  }));
  return N.make(E.hush(xs, mine.lim), { now, market });
}

// 신호에 담긴 것: updated = 배포한 시세의 시각, test = 사람이 직접 눌러 보낸 것
const signal = e => { try { return (e.notification ? e.notification.data : e.data.json().notification.data) || {}; } catch { return {}; } };
async function ring({ updated, test }) {
  const now = new Date(), box = await caches.open(BOX).catch(() => null), first = box && !(await box.match("last"));
  let note = await within(15000, compose(updated, now)).catch(err => { console.warn("알림 계산 실패", err); return PLAIN; });
  if (box) await box.put("last", new Response(JSON.stringify({ at: +now, title: note.title, body: note.body })));
  if (first) note = { ...note, title: "알림이 연결됐어요", body: `${note.title}. ${note.body}` };
  // 지난 알림은 치우고 늘 하나만 남긴다. 아이폰은 같은 이름표(tag)로 바꿔 끼우지 못해서 직접 닫는다
  for (const n of await self.registration.getNotifications().catch(() => [])) n.close();
  await self.registration.showNotification(note.title, {
    body: note.body, lang: "ko", tag: "today", icon: "icon-180.png", silent: !(note.loud || first || test), navigate: self.registration.scope,
  });
  for (const page of await self.clients.matchAll({ includeUncontrolled: true })) page.postMessage("ring");   // 열려 있는 화면도 "연결됐어요"로 바뀌게
  const nav = self.navigator;
  if (nav.setAppBadge) await (note.todo ? nav.setAppBadge(note.todo) : nav.clearAppBadge()).catch(() => {});
}

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("push", e => e.waitUntil(ring(signal(e))));
self.addEventListener("notificationclick", e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(xs => {
    const open = xs.find(x => x.url.startsWith(self.registration.scope));
    return open ? open.focus() : self.clients.openWindow("./");
  }));
});
