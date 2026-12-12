# Game Strategist AI (prototype)

A hands-free voice debate partner for FRC strategy. Tap once to start, then just talk. It waits for you to pause, answers out loud, and goes back to listening. Tap again to turn it off.

## How it works (all free)

| Piece | What it uses | Cost |
|---|---|---|
| Hearing you | Browser speech recognition (Chrome/Edge/Safari) | Free |
| Talking back | Browser text-to-speech | Free |
| Thinking | Google Gemini free tier (default), Groq free tier, or Ollama on your own computer | Free |

## Setup

1. Get a free API key:
   - **Gemini (recommended to start):** https://aistudio.google.com/apikey (sign in with a Google account, no credit card).
   - **Groq (fastest replies):** https://console.groq.com/keys
2. Start the app:
   ```
   node server.js
   ```
3. Open http://localhost:8080 in **Chrome or Edge**.
4. Open **Settings**, pick a provider, paste your key. If you get a "model not found" error, press **List models** and pick one (a "flash" model for Gemini).
5. Fill in **Strategy context** with your team, robot and scouting notes.
6. Tap the big button and start talking.

Your key and notes are saved only in this browser (localStorage). They are sent only to the AI provider you picked.

## Tips

- **Headphones mode** (in Settings): lets you talk over the AI to cut it off. Leave it off when using laptop speakers, or the AI will hear itself.
- **Pause before it answers:** raise this if it jumps in before you finish a thought.
- Say **"new topic"** to reset the debate, or **"stop listening"** to turn it off by voice.

## Known limits

- Browser speech recognition sends audio to Google (Chrome) or Apple (Safari) and needs internet. At events, use phone cellular data directly. **Do not** run a phone hotspot (FRC events ban personal Wi-Fi networks).
- To use it on a phone, the page must be served over HTTPS (for example GitHub Pages). `localhost` only works on the computer running the server.
- Free tiers have rate limits that change over time; check your provider's console.
- Check the current FRC Game Manual for rules about electronics and outside communication for the drive team before using it in queue or on the field.
