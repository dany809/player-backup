// Asks a server that runs on this computer (`npm run dev`) what the app asks.
const base = process.argv[2] ?? "http://127.0.0.1:8787";
const hex = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, "0")).join("");
let failed = 0;
const check = (what, ok) => { console.log(ok ? "ok  " : "FAIL", what); if (!ok) failed += 1; };
const from = (address, more = {}) => ({ "CF-Connecting-IP": address, ...more });
const put = (place, token, body, address = "10.0.0.1") =>
  fetch(`${base}/v1/${place}`, { method: "PUT", body, headers: from(address, { Authorization: `Bearer ${token}` }) });
const get = (place, address = "10.0.0.1") => fetch(`${base}/v1/${place}`, { headers: from(address) });
const erase = (place, token, address = "10.0.0.1") =>
  fetch(`${base}/v1/${place}`, { method: "DELETE", headers: from(address, { Authorization: `Bearer ${token}` }) });

check("says who it is", (await (await fetch(base)).json()).name === "Player backup");
const place = hex(16), token = hex(32), data = crypto.getRandomValues(new Uint8Array(200_000 > 65536 ? 65536 : 200_000));
check("nothing there yet", (await get(place)).status === 404);
check("keeps a backup", (await put(place, token, data)).status === 200);
const back = await get(place, "10.0.0.2");
check("gives it back to another phone", back.status === 200 && Buffer.compare(Buffer.from(await back.arrayBuffer()), Buffer.from(data)) === 0);
check("says when it was saved", Math.abs(Date.parse(back.headers.get("X-Saved")) - Date.now()) < 60_000);
check("the owner can change it", (await put(place, token, "new")).status === 200 && (await (await get(place)).text()) === "new");
check("nobody else can", (await put(place, hex(32), "mine", "10.0.0.3")).status === 403 && (await (await get(place)).text()) === "new");
check("nor erase it", (await erase(place, hex(32), "10.0.0.3")).status === 404);
check("needs a token", (await fetch(`${base}/v1/${place}`, { method: "PUT", body: "x", headers: from("10.0.0.4") })).status === 401);
check("refuses what is too big", (await put(hex(16), hex(32), new Uint8Array(1_600_000), "10.0.0.5")).status === 413);
check("takes a big one", (await put(hex(16), hex(32), new Uint8Array(1_400_000), "10.0.0.5")).status === 200);
check("other addresses lead nowhere", (await fetch(`${base}/v1/abc`)).status === 404);
const tries = [];
for (let i = 0; i < 14; i++) tries.push((await get(hex(16), "10.0.0.9")).status);
check("stops wrong tries after 12: " + tries.join(" "), tries.slice(0, 12).every((s) => s === 404) && tries.slice(12).every((s) => s === 429));
check("also for a right code then", (await get(place, "10.0.0.9")).status === 429);
check("but not for others", (await get(place, "10.0.0.10")).status === 200);
const six = [];
for (let i = 0; i < 13; i++) six.push((await get(hex(16), `2001:db8:1:2:${i.toString(16)}::1`)).status);
check("one home counts as one", six[12] === 429);
check("the owner can erase it", (await erase(place, token)).status === 200 && (await get(place)).status === 404);
console.log(failed ? `${failed} failed` : "all good");
process.exit(failed ? 1 : 0);
