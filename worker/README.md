# Portfolio chatbot (Cloudflare Workers AI)

The chat bubble on the site sends questions to this Worker. The Worker reads the
live portfolio page (www.isteyak.com), gives that text to a Workers AI model
(`@cf/google/gemma-4-26b-a4b-it`) as its only source of facts, and returns a
short answer. If the Worker can't be reached, the site falls back to its
built-in FAQ answers.

## Deploy

```
cd worker
npm install
npx wrangler login
npx wrangler deploy
```

That's it: Workers AI is connected through the `[ai]` binding in
`wrangler.toml`, so there is no API key or secret to set.

## Run locally

Serve the site on port 8000, then:

```
npx wrangler dev
```

The chat window on `http://127.0.0.1:8000` talks to `http://127.0.0.1:8787`.
Model calls still run on Cloudflare and count towards your daily Workers AI
allowance.

## Safety notes

- **No secrets.** The model is reached through the binding, so nothing
  sensitive lives in the code, in git, or in the browser.
- **Only your sites can use it.** Requests from other origins get `403`.
- **Rate limited.** Each visitor gets 15 messages per 10 minutes, tracked in
  memory only; nothing about visitors is stored.
- **Grounded answers.** The model is told to answer only from the portfolio
  text and to say it doesn't know otherwise.
- **Errors stay private.** Model errors go to `wrangler tail` logs, never to
  the visitor.
- **Cost.** The free Workers plan includes a daily Workers AI allowance; when it
  runs out, requests fail (and the site shows its FAQ answers) rather than
  billing you.
