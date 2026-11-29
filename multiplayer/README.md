# MathWorld Multiplayer Server (Colyseus)

Server Node.js + Colyseus dedicato alla stanza multiplayer `MathWorldRoom` (massimo 20 giocatori nella Fase 3), pronto per il deploy su Railway.

## Sviluppo locale

```bash
cd multiplayer
npm install
npm run dev
```

## Build e avvio in produzione

```bash
cd multiplayer
npm install
npm run build
npm start
```

- `npm run build` compila TypeScript in `dist/`.
- `npm start` avvia `node dist/index.js`.
- Espone `GET /health` (`200 OK`) e WebSocket Colyseus sulla porta `PORT` (default `2567`).

## Variabili d'ambiente su Railway

- `PORT`: gestita automaticamente da Railway.
- `HOST`: `0.0.0.0` (default).
- `CORS_ORIGIN`: origine HTTPS autorizzata del frontend Vercel (es. `https://tuo-progetto.vercel.app`, oppure più origini separate da virgola).
- `NODE_ENV`: `production`.

## Collegamento dal Frontend (Vercel)

Imposta sul progetto Vercel:

```env
VITE_MULTIPLAYER_URL=https://tuo-servizio.up.railway.app
```

`@colyseus/sdk` userà automaticamente `https://` per il matchmaker e `wss://` per il WebSocket.
