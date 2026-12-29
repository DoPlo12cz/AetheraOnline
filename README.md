# AETHERA Mobile — original learning brain

This is a mobile-friendly browser port of AETHERA's **offline learning system**. It does not use Ollama, Claude, OpenAI, or another hosted language model. It learns through the same core mechanisms as the original Python program: facts, phrase-to-response lessons, corrections, saved conversation history, mood-aware replies, habit observations, suggestions, and memory controls.

## Run locally

Python 3.10+ is recommended.

```bash
pip install -r requirements.txt
```

Set a private access key, then start the server:

**Windows PowerShell**
```powershell
$env:AETHERA_ACCESS_KEY = "replace-with-a-long-private-key"
python server.py
```

**macOS / Linux**
```bash
export AETHERA_ACCESS_KEY="replace-with-a-long-private-key"
python server.py
```

Open `http://127.0.0.1:8000` and enter the same key. The SQLite database is created in `data/aethera_brain.db` by default.

## Deploy on Railway

1. Create a GitHub repository and upload the contents of this folder (not the parent folder).
2. In Railway, create a project from that GitHub repository.
3. In the Railway service's **Variables**, add:
   - `AETHERA_ACCESS_KEY` = a long, unique secret. Do not share it.
   - `AETHERA_DB_PATH` = `/data/aethera_brain.db`
4. Add a Railway **Volume** to the service and mount it at `/data`. This is important: without a persistent volume, the SQLite learning database may be lost when the service is redeployed.
5. Deploy. Open the public domain Railway assigns and enter your access key.

Railway uses the `Procfile` / `railway.json` start command. The service listens on Railway's `PORT` environment variable.

## Learning commands

- `remember that ...`
- `my favorite color is blue`
- `I like pizza` / `I dislike ...`
- `I live in ...` / `I study ...` / `my birthday is ...`
- `what do you know about me` / `what do I like` / `what is my favorite color`
- `when I say hello, reply hey there`
- `teach: hello => hey there`
- `you should have said ...` (corrects the previous response)
- `what have you learned` / `unlearn hello`
- `my habits` / `suggest something`
- `stop learning my habits` / `start learning my habits` / `forget my habits`
- `stop saving chats` / `start saving chats` / `clear chat history`
- `brain status`
- `forget that ...` / `forget everything` (full reset asks for confirmation)

## Privacy and differences from desktop

- Messages, facts, lessons, settings, and habit events are stored in the server's SQLite database. The server does not send them to an AI provider.
- The access key protects the API. Use HTTPS through your host's public domain and keep the key private.
- Habit learning can only observe actions performed inside this browser app (currently opening supported sites and using its search shortcuts). A website cannot observe which desktop applications you open or monitor your whole phone, so the original PC-wide habit tracking is not available in a browser.
- Personality notes can be edited in Settings and saved, matching the original editable notes feature. Since this build intentionally has no language model, those notes are stored but do not alter generated prose.
- Desktop-only capabilities (whole-drive file indexing, launching/closing local apps, system power actions, and the YouTube browser helper) are not available to a normal mobile website.

## Files

- `index.html`, `style.css`, `app.js` — mobile web interface
- `server.py` — learning engine and private API
- `requirements.txt` — Python dependencies
- `Procfile`, `railway.json` — Railway deployment configuration
