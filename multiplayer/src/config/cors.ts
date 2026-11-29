import type { NextFunction, Request, Response } from 'express';
import { matchMaker, type BeforeUpgradeHandler } from 'colyseus';

export interface CorsConfig {
  restricted: boolean;
  allowedOrigins: string[];
  isOriginAllowed: (origin: string | undefined | null) => boolean;
  expressMiddleware: (req: Request, res: Response, next: NextFunction) => void;
  beforeUpgrade: BeforeUpgradeHandler;
}

function normalizeOrigin(origin: string | undefined | null): string | null {
  if (!origin) return null;
  const trimmed = origin.trim().replace(/\/+$/, '');
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    return parsed.origin;
  } catch {
    return null;
  }
}

export function parseAllowedOrigins(rawEnv: string | undefined): string[] {
  if (!rawEnv || rawEnv.trim() === '' || rawEnv.trim() === '*') {
    return [];
  }

  const parsed = new Set<string>();
  for (const entry of rawEnv.split(',')) {
    const normalized = normalizeOrigin(entry);
    if (normalized) {
      parsed.add(normalized);
    }
  }
  return Array.from(parsed);
}

/**
 * Configura CORS su Express, Colyseus MatchMaker e handshake WebSocket.
 * Se CORS_ORIGIN è impostata (es. "https://mathworld.vercel.app"), limita l'accesso
 * esclusivamente alle origini autorizzate; se vuota, mantiene l'accesso aperto per sviluppo locale.
 */
export function configureCors(rawEnv: string | undefined = process.env.CORS_ORIGIN): CorsConfig {
  const allowedOrigins = parseAllowedOrigins(rawEnv);
  const allowedSet = new Set(allowedOrigins);
  const restricted = allowedOrigins.length > 0;
  const fallbackOrigin = allowedOrigins[0] ?? '*';

  const isOriginAllowed = (origin: string | undefined | null): boolean => {
    if (!restricted) return true;
    const normalized = normalizeOrigin(origin);
    if (!normalized) return false;
    return allowedSet.has(normalized);
  };

  if (restricted) {
    const defaultHeaders = matchMaker.controller.DEFAULT_CORS_HEADERS as Record<string, string>;
    defaultHeaders['Access-Control-Allow-Origin'] = fallbackOrigin;
    defaultHeaders['Vary'] = 'Origin';

    matchMaker.controller.getCorsHeaders = (headers: Headers) => {
      const reqOrigin = normalizeOrigin(headers.get('origin'));
      if (reqOrigin && allowedSet.has(reqOrigin)) {
        return {
          'Access-Control-Allow-Origin': reqOrigin,
          Vary: 'Origin',
        };
      }
      return {
        'Access-Control-Allow-Origin': fallbackOrigin,
        Vary: 'Origin',
      };
    };
  }

  const expressMiddleware = (req: Request, res: Response, next: NextFunction): void => {
    const reqOrigin = normalizeOrigin(req.headers.origin);

    if (!restricted) {
      res.setHeader('Access-Control-Allow-Origin', reqOrigin ?? '*');
      if (reqOrigin) {
        res.setHeader('Vary', 'Origin');
      }
      next();
      return;
    }

    if (reqOrigin && !allowedSet.has(reqOrigin)) {
      res.status(403).json({ error: 'Origine non autorizzata (CORS_ORIGIN).' });
      return;
    }

    res.setHeader('Access-Control-Allow-Origin', reqOrigin ?? fallbackOrigin);
    res.setHeader('Vary', 'Origin');
    next();
  };

  const beforeUpgrade: BeforeUpgradeHandler = (_request, context) => {
    if (!restricted) return;
    const originHeader = context.headers.get('origin');
    // I client Node/CLI senza header Origin restano consentiti se non provengono da browser;
    // tutti i browser inviano sempre Origin nell'handshake WebSocket.
    if (originHeader && !isOriginAllowed(originHeader)) {
      return new Response('Origine WebSocket non autorizzata', { status: 403 });
    }
  };

  return {
    restricted,
    allowedOrigins,
    isOriginAllowed,
    expressMiddleware,
    beforeUpgrade,
  };
}
