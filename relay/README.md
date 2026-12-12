# Match13 relay (for using Match13 on your phone)

Match13 doesn't allow web pages to read its data directly. On your laptop, `node server.js` relays it for you. On a phone you need this small relay running online. A Cloudflare Worker's free plan covers this easily.

## One-time setup

1. Make a free account at https://dash.cloudflare.com/sign-up
2. In this folder, run:
   ```
   npx wrangler login
   npx wrangler deploy
   npx wrangler secret put MATCH13_KEY
   ```
   Paste your Match13 key when it asks. It's stored in Cloudflare, not in this public repo.
3. `deploy` prints an address like `https://match13-relay.<your-name>.workers.dev`.
   Paste that into the app under **Settings → Match13 relay URL** on your phone.

The relay only answers requests from the app's own website, so other sites can't use up your Match13 allowance.
