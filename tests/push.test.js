// 알림 보내기(push.js) 검사: node --test tests/push.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const http = require("node:http");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const P = require("../push.js");
const raw = s => Buffer.from(s, "base64url"), b64 = x => Buffer.from(x).toString("base64url");
const SITE = "https://example.com/app/";

// 폰이 만든 것과 같은 모양의 열쇠
function phone(url = "https://push.example.com/abc") {
  const ua = crypto.createECDH("prime256v1"); ua.generateKeys();
  const auth = crypto.randomBytes(16), { x, y, d } = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ format: "jwk" });
  const k = { e: url, p: b64(ua.getPublicKey()), a: b64(auth), x, y, d };
  return { ua, auth, k, text: b64(JSON.stringify(k)) };
}
// 폰이 하는 복호화
function open(body, { ua, auth }) {
  const hkdf = (key, salt, info, n) => Buffer.from(crypto.hkdfSync("sha256", key, salt, info, n));
  const salt = body.subarray(0, 16), from = body.subarray(21, 86), data = body.subarray(86);
  const ikm = hkdf(ua.computeSecret(from), auth, Buffer.concat([Buffer.from("WebPush: info\0"), ua.getPublicKey(), from]), 32);
  const c = crypto.createDecipheriv("aes-128-gcm", hkdf(ikm, salt, "Content-Encoding: aes128gcm\0", 16), hkdf(ikm, salt, "Content-Encoding: nonce\0", 12));
  c.setAuthTag(data.subarray(-16));
  const out = Buffer.concat([c.update(data.subarray(0, -16)), c.final()]);
  assert.equal(out[out.length - 1], 2);
  return out.subarray(0, -1).toString();
}

test("암호화: 표준 문서(RFC 8291 부록 A)의 예제와 한 글자도 다르지 않다", () => {
  const k = { p: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4", a: "BTBZMqHH6r4Tts7J_aSIgg" };
  const out = P.encrypt("When I grow up, I want to be a watermelon", k, { salt: raw("DGv6ra1nlYgDCS1FRnbzlw"), secret: raw("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw") });
  assert.equal(b64(out), "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN");
});

test("알림 내용: 폰만 풀 수 있고, 보유 내역 없이 시각만 들어간다", () => {
  const me = phone(), text = P.message(SITE, { updated: "2026-12-25T00:00:00+00:00", test: false }), body = P.encrypt(text, me.k);
  assert.equal(open(body, me), text); assert.ok(body.length < 1024);   // 애플 한도 4KB
  assert.throws(() => open(body, phone()));
  const m = JSON.parse(text);
  assert.deepEqual([m.web_push, m.mutable, m.notification.mutable, m.notification.navigate], [8030, true, true, SITE]);
  assert.deepEqual(m.notification.data, { updated: "2026-12-25T00:00:00+00:00", test: false });
});

test("보내는 사람 확인: 서명이 맞고 하루 안에 끝난다", () => {
  const { k } = phone(), now = Date.now(), [, jwt, key] = P.stamp(k, SITE, now).match(/^vapid t=([\w.-]+), k=([\w-]+)$/);
  const [h, b, s] = jwt.split("."), claims = JSON.parse(raw(b));
  assert.deepEqual(JSON.parse(raw(h)), { typ: "JWT", alg: "ES256" });
  assert.deepEqual([claims.aud, claims.sub], ["https://push.example.com", SITE]); assert.ok(claims.exp > now / 1000 && claims.exp < now / 1000 + 86400);
  const pub = crypto.createPublicKey({ key: { kty: "EC", crv: "P-256", x: b64(raw(key).subarray(1, 33)), y: b64(raw(key).subarray(33)) }, format: "jwk" });
  assert.equal(raw(key)[0], 4); assert.ok(crypto.verify("sha256", Buffer.from(`${h}.${b}`), { key: pub, dsaEncoding: "ieee-p1363" }, raw(s)));
});

test("열쇠 읽기: 잘리거나 엉뚱한 글자면 다시 복사하라고 한다", () => {
  const a = phone(), b = phone("https://push.example.com/def");
  assert.deepEqual(P.keys(` ${a.text}\n${b.text} `), [a.k, b.k]); assert.deepEqual([P.keys(""), P.keys(undefined)], [[], []]);
  for (const bad of [a.text.slice(0, -40), "hello", b64(JSON.stringify({ ...a.k, d: "abc" })), b64(JSON.stringify({ ...a.k, e: "http://push.example.com/abc" }))]) assert.throws(() => P.keys(bad), /다시 복사/);
  assert.match(P.nameOf(a.k), /^[0-9a-f]{8}$/); assert.notEqual(P.nameOf(a.k), P.nameOf(b.k)); assert.notEqual(P.nameOf(a.k), P.nameOf({ ...a.k, x: b.k.x }));   // 주소가 같아도 열쇠를 새로 만들었으면 다시 넣어야 한다
});

test("보내기: 잠깐 막히면 다시 보내고, 꺼진 폰과 거절은 다시 보내지 않는다", async () => {
  let codes = [], seen = [];
  const server = http.createServer((q, r) => { const xs = []; q.on("data", x => xs.push(x)); q.on("end", () => { seen.push({ h: q.headers, body: Buffer.concat(xs) }); r.writeHead(codes.shift()).end(); }); });
  await new Promise(ok => server.listen(0, "127.0.0.1", ok));
  const me = phone(`http://127.0.0.1:${server.address().port}/x`), log = console.log, said = []; console.log = s => said.push(s);
  try {
    for (const [answers, want, tries] of [[[201], "sent", 1], [[500, 429, 201], "sent", 3], [[500, 500, 500], "fail", 3], [[410], "gone", 1], [[404], "gone", 1], [[403], "fail", 1]]) {
      codes = [...answers]; seen = [];
      assert.equal(await P.send(me.k, SITE, "안녕", [1, 1]), want); assert.equal(seen.length, tries);
    }
    codes = [201]; seen = []; await P.send(me.k, SITE, "안녕", []);
    const { h, body } = seen[0];
    assert.equal(open(body, me), "안녕"); assert.deepEqual([h["content-encoding"], h.ttl, h.urgency, h.topic], ["aes128gcm", "43200", "high", "today"]); assert.match(h.authorization, /^vapid t=/);
    assert.ok(said.every(s => /^127\.0\.0\.1: \d+$/.test(s)), "기록에는 서버 이름과 번호만 남는다");
  } finally { console.log = log; server.close(); }
});

test("언제 보내나: 새벽에는 안 보내고, 주말을 넘긴 월요일에는 한 번 더", () => {
  const sends = (kst, date) => !P.hold(date, new Date(kst + ":00+09:00"));
  assert.equal(sends("2026-12-22T06:30", "2026-12-21"), false);   // 새벽
  assert.equal(sends("2026-12-22T08:20", "2026-12-21"), true);
  assert.equal(sends("2026-12-22T09:00", "2026-12-18"), false);   // 새 종가가 아직 안 들어왔으면 기다린다
  assert.equal(sends("2026-12-22T14:40", "2026-12-18"), true);    // 낮까지 안 들어오면 늦는다고 알린다
  assert.equal(sends("2026-12-19T08:20", "2026-12-18"), true);    // 토요일: 금요일 종가
  assert.equal(sends("2026-12-20T10:00", "2026-12-18"), false);   // 일요일
  assert.equal(sends("2026-12-21T10:40", "2026-12-18"), true);    // 월요일: 팔 수 있는 날 한 번 더
  assert.equal(sends("2026-12-25T08:20", "2026-12-24"), true);
  assert.equal(sends("2026-12-26T08:20", "2026-12-24"), false);   // 성탄절 휴장 다음 날인 토요일
  assert.equal(sends("2026-12-28T10:40", "2026-12-24"), true);
});

test("이름표: 연결 여부만 남고, 열쇠가 없으면 조용히 끝난다", async () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "alert-")), "alert.json"), { k, text } = phone(), mark = async env => { await P.main(["mark", f], env); return JSON.parse(fs.readFileSync(f)); };
  assert.deepEqual(await mark({ ALERT: text }), { on: [P.nameOf(k)], bad: false }); assert.ok(!fs.readFileSync(f, "utf8").includes("example.com"));
  assert.deepEqual(await mark({}), { on: [], bad: false }); assert.deepEqual(await mark({ ALERT: text.slice(9) }), { on: [], bad: true });
  const log = console.log; let said = ""; console.log = s => { said += s; };
  try { await P.main(["send", SITE, "2026-12-25T00:00:00Z", "2026-12-24"], { ALERT: "" }); await assert.rejects(P.main(["send", SITE, "", ""], { ALERT: "엉뚱한 글자" }), /다시 복사/); } finally { console.log = log; }
  assert.equal(said, "알림을 켠 폰이 없어요");
});
