# Strangers

Two strangers. One question. 3 minutes.

A tiny web app: two people who don't know each other are matched at random, get one question, and chat by text for exactly 3 minutes. Then the conversation disappears. When nobody is around after a few seconds, the chat continues with an AI (Claude) playing a stranger. This is stated in the rules and on the consent checkbox, and the AI always admits it's an AI if asked.

- French or English, picked from the browser language.
- Text only. Links, phone numbers, social handles and slurs are blocked.
- "Report" ends the chat; 3 reports block a connection for 24 hours.
- Nothing is stored except a hashed fingerprint of reported connections and a daily conversation count.

## Stack

Cloudflare Workers + one Durable Object (`src/index.js`) for matching and relaying messages over WebSockets. Static files in `public/`.

## Run

```
npm install
npx wrangler dev
```

The AI partner needs a secret: `npx wrangler secret put ANTHROPIC_API_KEY`. Spending is capped in code (`IA_PLAFOND_USD`).
