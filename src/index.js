// The server behind "Backup with a code" in Player.
//
// It keeps one locked file per code and never learns the code: the phone turns
// the code into a place, a key and a write token, locks the file with the key
// and sends only the place, the token and the locked file.
import { DurableObject } from "cloudflare:workers";

const MAX_BYTES = 1_500_000;
const HOUR = 3_600_000;
const LIMITS = {
  // Codes that lead nowhere, per address. Real people mistype a few times.
  wrong: { most: 12, every: HOUR },
  // Backups that are written, per address.
  saves: { most: 60, every: 24 * HOUR },
};

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname === "/") return answer({ name: "Player backup", version: 1 });
    const place = pathname.match(/^\/v1\/([0-9a-f]{32})$/)?.[1];
    if (!place) return answer({ error: "nothing here" }, 404);

    const guard = env.GUARDS.get(env.GUARDS.idFromName(await fingerprint(home(request))));
    const backup = env.BACKUPS.get(env.BACKUPS.idFromName(place));

    if (request.method === "GET") {
      if (await guard.isFull("wrong")) return answer({ error: "too many tries" }, 429, { "Retry-After": "3600" });
      const found = await backup.read();
      if (!found) {
        await guard.count("wrong");
        return answer({ error: "no backup" }, 404);
      }
      return new Response(found.data, { headers: { ...plain, "Content-Type": "application/octet-stream", "X-Saved": found.saved } });
    }

    const token = request.headers.get("Authorization")?.match(/^Bearer ([0-9a-f]{64})$/)?.[1];
    if (!token) return answer({ error: "no token" }, 401);
    const mark = await fingerprint(token);

    if (request.method === "PUT") {
      if (Number(request.headers.get("Content-Length") ?? 0) > MAX_BYTES) return answer({ error: "too big" }, 413);
      if ((await guard.isFull("saves")) || (await guard.isFull("wrong"))) {
        return answer({ error: "too many tries" }, 429, { "Retry-After": "3600" });
      }
      const data = await request.arrayBuffer();
      if (data.byteLength === 0 || data.byteLength > MAX_BYTES) return answer({ error: "too big" }, 413);
      await guard.count("saves");
      const saved = new Date().toISOString();
      if (!(await backup.write(mark, data, saved))) {
        await guard.count("wrong");
        return answer({ error: "wrong token" }, 403);
      }
      return answer({ saved });
    }

    if (request.method === "DELETE") {
      if (await guard.isFull("wrong")) return answer({ error: "too many tries" }, 429, { "Retry-After": "3600" });
      if (!(await backup.erase(mark))) {
        await guard.count("wrong");
        return answer({ error: "no backup" }, 404);
      }
      return answer({ erased: true });
    }
    return answer({ error: "not that way" }, 405);
  },
};

/** One backup. Only who made it can change or erase it. */
export class Backup extends DurableObject {
  async read() {
    const [data, saved] = await Promise.all([this.ctx.storage.get("data"), this.ctx.storage.get("saved")]);
    return data ? { data, saved } : null;
  }

  async write(mark, data, saved) {
    const owner = await this.ctx.storage.get("owner");
    if (owner && owner !== mark) return false;
    await this.ctx.storage.put({ owner: mark, data, saved });
    return true;
  }

  async erase(mark) {
    if ((await this.ctx.storage.get("owner")) !== mark) return false;
    await this.ctx.storage.deleteAll();
    return true;
  }
}

/** Counts what one address does, and forgets it after a day. */
export class Guard extends DurableObject {
  async recent(kind) {
    const since = Date.now() - LIMITS[kind].every;
    return ((await this.ctx.storage.get(kind)) ?? []).filter((time) => time > since);
  }

  async isFull(kind) {
    return (await this.recent(kind)).length >= LIMITS[kind].most;
  }

  async count(kind) {
    await this.ctx.storage.put(kind, [...(await this.recent(kind)), Date.now()]);
    await this.ctx.storage.setAlarm(Date.now() + 24 * HOUR);
  }

  async alarm() {
    await this.ctx.storage.deleteAll();
  }
}

/** Where a request comes from. One home has a whole block of the long addresses. */
function home(request) {
  const address = request.headers.get("CF-Connecting-IP") ?? "unknown";
  return address.includes(":") ? address.split(":").slice(0, 4).join(":") : address;
}

async function fingerprint(text) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

const plain = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

function answer(body, status = 200, headers = {}) {
  return Response.json(body, { status, headers: { ...plain, ...headers } });
}
