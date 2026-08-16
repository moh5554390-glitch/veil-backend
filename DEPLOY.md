# Deploy Veil Backend (free)

## Render
1. https://render.com → New Web Service
2. Connect this repo
3. Start command: `node standalone.js`
4. Add env vars: OPENAI_API_KEY, ANTHROPIC_API_KEY (optional)
5. Copy the public URL

## Link to game
In browser on the game site, or Admin → Settings → API URL:
```
https://YOUR-SERVICE.onrender.com
```

## Local
```bash
export OPENAI_API_KEY=sk-...
node standalone.js
```

## Endpoints
- GET /health
- POST /api/cases/generate {"lang":"ar"}
- POST /api/auth/register {"name":"..."}
- GET /admin/dashboard
