# The optional proxy

Daymark follows calendar links from your browser. Browsers only let a page read another site when that site allows it, and most calendar hosts, Google and Outlook included, don't. This is one small file that fetches the calendar for you.

You only need it if Daymark says a link's site doesn't let other web pages read it. Everything else works without it.

**Run your own.** Whoever runs a proxy can read every calendar that goes through it. That's why Daymark doesn't come with one switched on.

## Set it up

It runs on Cloudflare Workers' free plan. You need a Cloudflare account and Node.

```
cd proxy
npx wrangler deploy
```

It prints an address like `https://daymark-proxy.your-name.workers.dev`. Paste that into Daymark under **Settings → Calendar links → Your proxy**.

If you host Daymark somewhere else, put that address in `ALLOWED_ORIGINS` in `wrangler.toml` first.

`worker.js` uses only standard `Request`, `Response` and `fetch`, so it runs on Deno and Bun too. On a server inside a private network, block its access to that network as well: the check on names here can't see what a public name points to.

## What it does

- Answers only the pages in `ALLOWED_ORIGINS`.
- Returns only calendars (text starting with `BEGIN:VCALENDAR`), up to 10 MB.
- Fetches only `https` addresses with public names, checking again after each redirect.
- Stores nothing and logs nothing. Daymark sends the address in the request body so it doesn't end up in URL logs.

One limit to know about: the allowed-pages check is something browsers enforce. A program that isn't a browser can claim to be any page, so someone who learns your proxy's address could fetch public calendars through it. They can't see yours without your links.
