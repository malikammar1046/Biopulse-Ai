/**
 * BioPulse AI Mobile — Supabase Client & GoTrue REST Service
 *
 * Provides resilient, dependency-free Supabase Auth integration for Expo & React Native.
 * Uses direct HTTPS REST endpoints to guarantee compatibility across Expo Go,
 * iOS, Android, and Web with zero native linking requirements.
 */

import { Platform, Linking } from 'react-native';
import { authStorage } from './authStorage';

declare const process: {
  env: Record<string, string | undefined>;
};

export const SUPABASE_URL =
  process.env.EXPO_PUBLIC_SUPABASE_URL || 'https://dqqrqwjeebecmgfsihtv.supabase.co';

export const SUPABASE_ANON_KEY =
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ||
  'sb_publishable_rZfbhMCOuoCGq4TVmjiEbA_wnlcutJP';

export const AUTH_SESSION_STORAGE_KEY = 'biopulse_auth_session';

export interface SupabaseUserMetadata {
  full_name?: string;
  gender?: string;
  pathway?: 'female_pcos' | 'male_hypogonadism' | 'female' | 'male' | string;
  terms_agreed?: boolean;
  terms_agreed_at?: string;
  [key: string]: any;
}

export interface SupabaseAuthUser {
  id: string;
  aud: string;
  role: string;
  email: string;
  email_confirmed_at?: string;
  created_at: string;
  updated_at?: string;
  user_metadata?: SupabaseUserMetadata;
}

export interface SupabaseAuthSession {
  access_token: string;
  token_type: string;
  expires_in: number;
  expires_at?: number;
  refresh_token: string;
  user: SupabaseAuthUser;
}

export interface SupabaseAuthResponse {
  data: {
    user: SupabaseAuthUser | null;
    session: SupabaseAuthSession | null;
  };
  error: {
    message: string;
    status?: number;
    code?: string;
  } | null;
}

// In-memory session cache for current runtime
let activeSessionCache: SupabaseAuthSession | null = null;
let sessionEpoch = 0;
let refreshInFlight: Promise<SupabaseAuthSession | null> | null = null;
let storageQueue: Promise<void> = Promise.resolve();
const sessionListeners: Array<(session: SupabaseAuthSession | null) => void> = [];

export function subscribeToAuthChanges(
  callback: (session: SupabaseAuthSession | null) => void
): () => void {
  sessionListeners.push(callback);
  return () => {
    const idx = sessionListeners.indexOf(callback);
    if (idx !== -1) sessionListeners.splice(idx, 1);
  };
}

function notifyAuthListeners(session: SupabaseAuthSession | null, persist = true) {
  activeSessionCache = session;
  sessionEpoch++;
  if (persist) {
    storageQueue = storageQueue.catch(() => {}).then(() => session
      ? authStorage.setItem(AUTH_SESSION_STORAGE_KEY, JSON.stringify(session))
      : authStorage.removeItem(AUTH_SESSION_STORAGE_KEY));
    storageQueue.catch(() => console.warn('[BioPulse Supabase] Session could not be saved securely.'));
  }

  sessionListeners.forEach((listener) => {
    try {
      listener(session);
    } catch (e) {
      console.warn('[BioPulse Supabase] Listener callback error:', e);
    }
  });
}

/**
 * Common headers for Supabase requests
 */
function getHeaders(token?: string): Record<string, string> {
  const headers: Record<string, string> = {
    apikey: SUPABASE_ANON_KEY,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

/**
 * Execute a Supabase Auth REST request with timeout
 */
async function fetchAuthEndpoint(
  endpoint: string,
  options: {
    method: 'GET' | 'POST' | 'PUT' | 'PATCH';
    body?: any;
    token?: string;
    timeoutMs?: number;
  }
): Promise<{ status: number; body: any }> {
  const url = `${SUPABASE_URL}/auth/v1${endpoint}`;
  const timeoutMs = options.timeoutMs || 12000;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      method: options.method,
      headers: getHeaders(options.token),
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });
    clearTimeout(timer);

    let parsedBody: any = null;
    const text = await response.text();
    if (text) {
      try {
        parsedBody = JSON.parse(text);
      } catch {
        parsedBody = { message: text };
      }
    }
    return { status: response.status, body: parsedBody || {} };
  } catch (err: any) {
    clearTimeout(timer);
    if (err?.name === 'AbortError') {
      throw new Error('Connection timed out. Please check your network and retry.');
    }
    throw err;
  }
}

export const mobileSupabaseAuth = {
  /**
   * Log in user with email & password via Supabase Auth
   */
  async signInWithPassword(params: {
    email: string;
    password: string;
  }): Promise<SupabaseAuthResponse> {
    try {
      const { status, body } = await fetchAuthEndpoint('/token?grant_type=password', {
        method: 'POST',
        body: {
          email: params.email.trim().toLowerCase(),
          password: params.password,
        },
      });

      if (status >= 200 && status < 300 && body.access_token && body.user) {
        const session: SupabaseAuthSession = {
          access_token: body.access_token,
          token_type: body.token_type || 'bearer',
          expires_in: body.expires_in || 3600,
          expires_at: Math.floor(Date.now() / 1000) + (body.expires_in || 3600),
          refresh_token: body.refresh_token,
          user: body.user,
        };
        notifyAuthListeners(session);
        return {
          data: { user: session.user, session },
          error: null,
        };
      }

      // Map Supabase error codes to user-friendly clinical messages
      let message = body.msg || body.error_description || body.message || 'Invalid credentials.';
      if (body.error_code === 'invalid_credentials' || message.includes('Invalid login credentials')) {
        message = 'Invalid email address or password. Please verify your credentials.';
      } else if (message.includes('Email not confirmed')) {
        message = 'Your email address has not been confirmed yet. Please check your inbox.';
      }

      return {
        data: { user: null, session: null },
        error: { message, status, code: body.error_code },
      };
    } catch (err: any) {
      return {
        data: { user: null, session: null },
        error: {
          message:
            err?.message ||
            'Unable to reach BioPulse authentication service. Please check your internet connection.',
        },
      };
    }
  },

  /**
   * Register a new user with email & password via Supabase Auth
   */
  async signUp(params: {
    email: string;
    password: string;
    data?: SupabaseUserMetadata;
  }): Promise<SupabaseAuthResponse> {
    try {
      const { status, body } = await fetchAuthEndpoint('/signup', {
        method: 'POST',
        body: {
          email: params.email.trim().toLowerCase(),
          password: params.password,
          data: params.data || {},
        },
      });

      if (status >= 200 && status < 300) {
        // Some configurations return user directly without session if email confirm is on
        const user: SupabaseAuthUser = body.user || body;
        const session: SupabaseAuthSession | null = body.access_token
          ? {
              access_token: body.access_token,
              token_type: body.token_type || 'bearer',
              expires_in: body.expires_in || 3600,
              expires_at: Math.floor(Date.now() / 1000) + (body.expires_in || 3600),
              refresh_token: body.refresh_token,
              user,
            }
          : null;

        if (session) {
          notifyAuthListeners(session);
        }

        return {
          data: { user, session },
          error: null,
        };
      }

      let message = body.msg || body.error_description || body.message || 'Registration failed.';
      if (
        message.toLowerCase().includes('already registered') ||
        message.toLowerCase().includes('already exists') ||
        body.error_code === 'user_already_exists'
      ) {
        message = 'An account with this email address already exists. Please log in instead.';
      } else if (message.toLowerCase().includes('rate limit')) {
        message = 'Signup rate limit exceeded. Please wait a moment before trying again.';
      }

      return {
        data: { user: null, session: null },
        error: { message, status, code: body.error_code },
      };
    } catch (err: any) {
      return {
        data: { user: null, session: null },
        error: {
          message:
            err?.message ||
            'Unable to connect to BioPulse service. Please verify your connection and try again.',
        },
      };
    }
  },

  /**
   * Request password recovery reset email via Supabase Auth
   */
  async resetPasswordForEmail(email: string): Promise<{ success: boolean; message: string }> {
    try {
      const { status, body } = await fetchAuthEndpoint('/recover', {
        method: 'POST',
        body: { email: email.trim().toLowerCase() },
      });

      if (status >= 200 && status < 300) {
        return {
          success: true,
          message: 'If an account exists for this email, password recovery instructions have been sent.',
        };
      }

      return {
        success: false,
        message: body.msg || body.message || 'Unable to process password reset. Please try again.',
      };
    } catch (err: any) {
      return {
        success: false,
        message: err?.message || 'Network error occurred while requesting password reset.',
      };
    }
  },

  /**
   * Update user password (used in password reset recovery or profile settings)
   */
  async updateUserPassword(
    newPassword: string,
    token?: string
  ): Promise<{ success: boolean; message: string }> {
    const tokenToUse = token || activeSessionCache?.access_token;
    if (!tokenToUse) {
      return {
        success: false,
        message: 'Password reset link has expired or is invalid. Please request a new recovery link.',
      };
    }

    if (!newPassword || newPassword.length < 6) {
      return {
        success: false,
        message: 'Password must be at least 6 characters long.',
      };
    }

    try {
      const { status, body } = await fetchAuthEndpoint('/user', {
        method: 'PUT',
        token: tokenToUse,
        body: { password: newPassword },
      });

      if (status >= 200 && status < 300) {
        return {
          success: true,
          message: 'Your password has been successfully reset. You can now log in with your new password.',
        };
      }

      return {
        success: false,
        message: body.msg || body.error_description || body.message || 'Unable to update password. Please try again.',
      };
    } catch (err: any) {
      return {
        success: false,
        message: err?.message || 'Network error occurred while updating password.',
      };
    }
  },

  /**
   * Get Supabase OAuth URL for Google sign-in
   */
  getOAuthUrl(provider: 'google' = 'google', redirectTo?: string): string {
    const redirect = redirectTo || 'biopulse://auth/callback';
    return `${SUPABASE_URL}/auth/v1/authorize?provider=${provider}&redirect_to=${encodeURIComponent(redirect)}`;
  },

  /**
   * Initiate Google OAuth flow via system browser / deep linking
   */
  async signInWithGoogle(redirectTo?: string): Promise<{ success: boolean; error?: string }> {
    try {
      const authUrl = this.getOAuthUrl('google', redirectTo);
      await Linking.openURL(authUrl);
      return { success: true };
    } catch (err: any) {
      return {
        success: false,
        error: err?.message || 'Failed to start Google sign-in.',
      };
    }
  },

  /**
   * Parse auth tokens from deep link URL callback and resolve authentic Supabase user identity.
   */
  async handleAuthCallback(
    url: string
  ): Promise<{ success: boolean; session?: SupabaseAuthSession; error?: string }> {
    try {
      if (!url) return { success: false, error: 'No URL provided' };
      const fragment = url.includes('#') ? url.split('#')[1] : url.includes('?') ? url.split('?')[1] : '';
      const params = new URLSearchParams(fragment);
      const accessToken = params.get('access_token');
      const refreshToken = params.get('refresh_token') || '';
      const expiresIn = parseInt(params.get('expires_in') || '3600', 10);
      const tokenType = params.get('token_type') || 'bearer';

      const errorDescription = params.get('error_description') || params.get('error');
      if (errorDescription) {
        return { success: false, error: decodeURIComponent(errorDescription) };
      }

      if (accessToken) {
        let authUser: SupabaseAuthUser = {
          id: 'oauth-user',
          aud: 'authenticated',
          role: 'authenticated',
          email: '',
          created_at: new Date().toISOString(),
        };

        // Fetch authentic user profile from Supabase Auth GoTrue endpoint
        try {
          const userRes = await fetchAuthEndpoint('/user', {
            method: 'GET',
            token: accessToken,
            timeoutMs: 8000,
          });
          if (userRes.status >= 200 && userRes.status < 300 && userRes.body?.id) {
            authUser = {
              id: userRes.body.id,
              aud: userRes.body.aud || 'authenticated',
              role: userRes.body.role || 'authenticated',
              email: userRes.body.email || '',
              email_confirmed_at: userRes.body.email_confirmed_at,
              created_at: userRes.body.created_at || new Date().toISOString(),
              updated_at: userRes.body.updated_at,
              user_metadata: userRes.body.user_metadata || {},
            };
          }
        } catch (fetchErr) {
          console.warn('[BioPulse Supabase] Unable to fetch user profile for OAuth token:', fetchErr);
        }

        const session: SupabaseAuthSession = {
          access_token: accessToken,
          refresh_token: refreshToken,
          expires_in: expiresIn,
          expires_at: Math.floor(Date.now() / 1000) + expiresIn,
          token_type: tokenType,
          user: authUser,
        };

        notifyAuthListeners(session, true);
        return { success: true, session };
      }

      return { success: false, error: 'No authentication tokens found in callback URL.' };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Failed to parse authentication callback.' };
    }
  },

  /**
   * Sign out and clear active session
   */
  async signOut(): Promise<void> {
    const accessToken = activeSessionCache?.access_token;
    notifyAuthListeners(null);
    await storageQueue;
    if (accessToken) {
      try {
        await fetchAuthEndpoint('/logout', { method: 'POST', token: accessToken, timeoutMs: 4000 });
      } catch {
        // Local credentials are already cleared, including while offline.
      }
    }
  },

  /**
   * Get currently active session from memory
   */
  getSession(): SupabaseAuthSession | null {
    return activeSessionCache;
  },

  /**
   * Manually update active session cache
   */
  setSession(session: SupabaseAuthSession | null): void {
    notifyAuthListeners(session);
  },

  /**
   * Refresh active session using refresh_token
   */
  async refreshSession(refreshToken?: string): Promise<SupabaseAuthSession | null> {
    const tokenToUse = refreshToken || activeSessionCache?.refresh_token;
    if (!tokenToUse) return null;
    if (refreshInFlight) return refreshInFlight;
    const epoch = sessionEpoch;
    const owner = activeSessionCache?.user.id;
    const request = (async () => {
      try {
        const { status, body } = await fetchAuthEndpoint('/token?grant_type=refresh_token', {
          method: 'POST', body: { refresh_token: tokenToUse },
        });
        if (epoch !== sessionEpoch) return null;
        if (status >= 200 && status < 300 && body.access_token && body.user?.id && (!owner || body.user.id === owner)) {
          const session: SupabaseAuthSession = {
            access_token: body.access_token, token_type: body.token_type || 'bearer',
            expires_in: body.expires_in || 3600,
            expires_at: Math.floor(Date.now() / 1000) + (body.expires_in || 3600),
            refresh_token: body.refresh_token || tokenToUse, user: body.user,
          };
          notifyAuthListeners(session);
          return session;
        }
        if (status === 400 || status === 401 || status === 403) notifyAuthListeners(null);
      } catch {
        // A transient outage must never publish an expired session.
      }
      return null;
    })();
    refreshInFlight = request;
    try { return await request; }
    finally { if (refreshInFlight === request) refreshInFlight = null; }
  },

  async ensureValidSession(): Promise<SupabaseAuthSession | null> {
    const session = activeSessionCache;
    if (!session) return null;
    if (session.expires_at && session.expires_at > Math.floor(Date.now() / 1000) + 60) return session;
    const refreshed = await this.refreshSession();
    if (!refreshed && activeSessionCache === session && (!session.expires_at || session.expires_at <= Math.floor(Date.now() / 1000))) {
      notifyAuthListeners(null);
    }
    return refreshed;
  },

  /** Restore from secure native credentials or the current browser tab. */
  async restoreSession(): Promise<SupabaseAuthSession | null> {
    const epoch = sessionEpoch;
    try {
      await storageQueue.catch(() => {});
      const raw = await authStorage.getItem(AUTH_SESSION_STORAGE_KEY);
      if (!raw || epoch !== sessionEpoch) return activeSessionCache;
      const parsed = JSON.parse(raw);
      if (typeof parsed.refresh_token !== 'string' || !parsed.refresh_token) {
        await authStorage.removeItem(AUTH_SESSION_STORAGE_KEY);
        return null;
      }
      if (parsed.access_token && parsed.user?.id && parsed.expires_at > Math.floor(Date.now() / 1000) + 60) {
        notifyAuthListeners(parsed, false);
        return parsed;
      }
      return await this.refreshSession(parsed.refresh_token);
    } catch {
      if (epoch === sessionEpoch) {
        notifyAuthListeners(null);
        await storageQueue.catch(() => {});
      }
      return null;
    }
  },
};
