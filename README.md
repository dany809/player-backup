# Player backup server

The small server behind "Backup with a code". It runs on Cloudflare's free plan.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/dany809/Player/tree/main/server)

**What it can see:** a locked file, when it was saved and how big it is. The app turns the code into a
place, a key and a write token (PBKDF2, 200,000 rounds), locks the backup with AES-GCM on the phone, and never
sends the code or the key.

**Limits:** 1.5 MB per backup, 12 wrong codes an hour and 60 backups a day per address. Cloudflare's free plan
allows 100,000 requests a day.

**Test it on a computer:** `npm install`, `npm run dev`, and in a second window `npm test`.
