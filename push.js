/* 아침 알림 보내기. GitHub Actions에서 배포가 끝난 뒤 실행된다.
   보내는 건 "새 종가가 나왔다"는 신호뿐이고, 무엇을 할지는 폰이 계산한다(static/sw.js).
   열쇠(ALERT)는 저장소의 Secrets에만 있다. 실행 기록은 누구나 볼 수 있으니 알림 주소나 열쇠는 찍지 않는다. */
"use strict";
const crypto = require("node:crypto");
const N = require("./static/note.js");
const b64 = x => Buffer.from(x).toString("base64url"), raw = x => Buffer.from(x, "base64url");

// 앱이 만든 열쇠: { e: 알림 주소, p·a: 폰의 암호 열쇠, x·y·d: 보내는 사람 확인용 열쇠 }를 base64url로 묶은 글자
function decode(text) {
  try {
    const k = JSON.parse(raw(text));
    if (new URL(k.e).protocol === "https:" && raw(k.p).length === 65 && raw(k.a).length === 16 && [k.x, k.y, k.d].every(v => raw(v).length === 32)) return k;
  } catch { /* 아래에서 안내 */ }
  throw new Error("열쇠가 잘렸거나 다른 글자가 들어갔어요. 앱에서 다시 복사해 붙여넣어 주세요.");
}
const keys = text => String(text || "").split(/\s+/).filter(Boolean).map(decode);
const nameOf = k => crypto.createHash("sha256").update(k.e + k.x).digest("hex").slice(0, 8);   // 앱이 "지금 이 폰의 열쇠가 들어 있나"를 알아보는 이름표. 주소나 열쇠를 되돌려 알아낼 수는 없다

// 웹 푸시 암호화(RFC 8291, aes128gcm): 폰만 풀 수 있다
function encrypt(text, k, { salt = crypto.randomBytes(16), secret } = {}) {
  const me = crypto.createECDH("prime256v1"), you = raw(k.p), hkdf = (key, salt, info, n) => Buffer.from(crypto.hkdfSync("sha256", key, salt, info, n));
  if (secret) me.setPrivateKey(secret); else me.generateKeys();
  const ikm = hkdf(me.computeSecret(you), raw(k.a), Buffer.concat([Buffer.from("WebPush: info\0"), you, me.getPublicKey()]), 32);
  const c = crypto.createCipheriv("aes-128-gcm", hkdf(ikm, salt, "Content-Encoding: aes128gcm\0", 16), hkdf(ikm, salt, "Content-Encoding: nonce\0", 12));
  const size = Buffer.alloc(4); size.writeUInt32BE(4096);
  return Buffer.concat([salt, size, Buffer.from([65]), me.getPublicKey(), c.update(text), c.update(Buffer.from([2])), c.final(), c.getAuthTag()]);
}
// 보내는 사람 확인(VAPID, RFC 8292)
function stamp(k, site, now = Date.now()) {
  const head = b64(JSON.stringify({ typ: "JWT", alg: "ES256" })), body = b64(JSON.stringify({ aud: new URL(k.e).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: site }));
  const key = crypto.createPrivateKey({ key: { kty: "EC", crv: "P-256", x: k.x, y: k.y, d: k.d }, format: "jwk" });
  return `vapid t=${head}.${body}.${b64(crypto.sign("sha256", Buffer.from(`${head}.${body}`), { key, dsaEncoding: "ieee-p1363" }))}, k=${b64(Buffer.concat([Buffer.from([4]), raw(k.x), raw(k.y)]))}`;
}

// 아이폰(iOS 18.4부터)은 폰에서 계산에 실패해도 여기 적힌 글을 대신 보여준다. 옛 아이폰과 다른 브라우저는 sw.js가 읽는다
const message = (site, data) => JSON.stringify({
  web_push: 8030, mutable: true,
  notification: { title: "오늘 안내가 나왔어요", body: "할 일이 있는지 앱을 열어서 확인하세요.", navigate: site, lang: "ko", mutable: true, data },
});

const sleep = ms => new Promise(ok => setTimeout(ok, ms));
// "sent" 보냈다 / "gone" 폰에서 알림이 꺼졌다 / "fail" 못 보냈다
async function send(k, site, text, wait = [5000, 20000]) {
  for (let n = 0; ; n++) {
    let code = 0;
    try {
      const r = await fetch(k.e, { method: "POST", body: encrypt(text, k), signal: AbortSignal.timeout(20000),
        headers: { "Content-Type": "application/octet-stream", "Content-Encoding": "aes128gcm", TTL: "43200", Urgency: "high", Topic: "today", Authorization: stamp(k, site) } });
      code = r.status;
    } catch { /* 연결 실패. 아래에서 다시 */ }
    console.log(`${new URL(k.e).hostname}: ${code || "연결 실패"}`);
    if (code >= 200 && code < 300) return "sent";
    if (code === 404 || code === 410) return "gone";
    if ((code && code !== 429 && code < 500) || n >= wait.length) return "fail";
    await sleep(wait[n]);
  }
}

// 예약 실행 때 지금 보낼지. 보내지 않으면 이유를 돌려준다
function hold(date, now = new Date()) {
  const kst = new Date(+now + 9 * 36e5), hour = kst.getUTCHours(), dow = kst.getUTCDay();
  if (hour < 8) return "한국 시간 아침 8시 전이라 다음 갱신 때 보내요";
  if (date < N.market(now).closed && hour < 12) return "새 종가가 아직이라 다음 갱신 때 보내요";
  // 주말에는 막 나온 금요일 종가만. 평일에는 새 종가가 없어도(월요일, 미국 휴장 다음 날) 파는 날 아침에 한 번 더 알린다
  if (dow % 6 === 0 && Date.parse(date) < Date.parse(kst.toISOString().slice(0, 10)) - 864e5) return "쉬는 날이라 보내지 않아요";
  return "";
}
// 배포한 시세가 실제 주소에서 보일 때까지 기다린다
async function published(site, updated, tries = 24) {
  for (let k = 0; k < tries; k++) {
    try { const r = await fetch(new URL("data/index.json", site), { cache: "no-store" }); if (r.ok && Date.parse((await r.json()).updated) >= Date.parse(updated)) return true; } catch { /* 다시 */ }
    await sleep(5000);
  }
  return false;
}

async function main([what, ...args], env) {
  const fs = require("node:fs");
  let ks = [], bad = "";
  try { ks = keys(env.ALERT); } catch (e) { bad = e.message; }
  // 화면이 "연결됐어요"를 보여줄 수 있게 이름표만 남긴다
  if (what === "mark") return fs.writeFileSync(args[0], JSON.stringify({ on: ks.map(nameOf), bad: !!bad }));
  if (bad) throw new Error(bad);
  if (!ks.length) return console.log("알림을 켠 폰이 없어요");
  const [url, updated, date] = args, site = url.replace(/\/?$/, "/"), test = env.GITHUB_EVENT_NAME === "workflow_dispatch", why = test ? "" : hold(date);
  if (why) return console.log(why);
  if (!await published(site, updated)) console.log("새 시세가 아직 안 보이지만 보내요. 폰이 다시 확인해요");
  const done = await Promise.all(ks.map(k => send(k, site, message(site, { updated, test }))));
  if (done.includes("gone")) console.log("::warning::폰에서 알림이 꺼졌어요. 앱의 '내 주식'에서 다시 켜고 열쇠를 바꿔 넣어주세요.");
  if (done.includes("fail")) throw new Error("알림을 보내지 못했어요");
  if (env.GITHUB_OUTPUT) fs.appendFileSync(env.GITHUB_OUTPUT, "sent=true\n");
}
module.exports = { decode, keys, nameOf, encrypt, stamp, message, send, hold, published, main };
if (require.main === module) main(process.argv.slice(2), process.env).catch(e => { console.log(`::error::${e.message}`); process.exitCode = 1; });
