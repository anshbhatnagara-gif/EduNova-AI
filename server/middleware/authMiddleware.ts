import type { NextFunction, Request, Response } from 'express';
import { getServerConfig } from '../config/env';

export interface AuthenticatedUser {
  id: string;
  email?: string;
  accessToken: string;
}

export interface AuthenticatedRequest extends Request {
  authUser?: AuthenticatedUser;
}

export type TokenVerifier = (
  token: string,
) => Promise<{ id: string; email?: string } | null>;

/**
 * Verifies a Supabase JWT access token against Supabase Auth `/auth/v1/user`
 * using the configured project URL and publishable API key (no service role secret needed).
 */
export async function verifySupabaseAccessToken(
  token: string,
): Promise<{ id: string; email?: string } | null> {
  const { supabaseUrl, supabasePublishableKey } = getServerConfig();
  if (!supabaseUrl || !supabasePublishableKey) {
    return null;
  }

  try {
    const response = await fetch(
      `${supabaseUrl.replace(/\/$/, '')}/auth/v1/user`,
      {
        method: 'GET',
        headers: {
          apikey: supabasePublishableKey,
          Authorization: `Bearer ${token}`,
        },
        signal: AbortSignal.timeout(8000),
      },
    );

    if (!response.ok) {
      return null;
    }

    const data = (await response.json().catch(() => null)) as
      | { id?: string; email?: string }
      | null;

    if (!data?.id) {
      return null;
    }

    return {
      id: data.id,
      email: typeof data.email === 'string' ? data.email : undefined,
    };
  } catch {
    return null;
  }
}

export function createRequireAuthMiddleware(
  verifyToken: TokenVerifier = verifySupabaseAccessToken,
) {
  return async (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    const authHeader = req.header('authorization') ?? '';
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    const token = match?.[1]?.trim();

    if (!token) {
      res.status(401).json({
        error: 'Authentication required. Please sign in to access saved notes.',
      });
      return;
    }

    const verified = await verifyToken(token);
    if (!verified?.id) {
      res.status(401).json({
        error: 'Invalid or expired authentication session. Please sign in again.',
      });
      return;
    }

    req.authUser = {
      id: verified.id,
      email: verified.email,
      accessToken: token,
    };
    next();
  };
}
