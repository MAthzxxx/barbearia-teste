import { createClient, SupabaseClient } from '@supabase/supabase-js';

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL || '').trim();
const supabaseKey = (
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  import.meta.env.VITE_SUPABASE_ANON_KEY ||
  ''
).trim();

const AUTH_PERSIST_MODE_KEY = 'barberstudio_auth_persist_mode';

// Espelho em memória para garantir disponibilidade imediata do token caso o storage do navegador falhe
const memoryAuthStorage = new Map<string, string>();

type PersistMode = 'local' | 'session';

function getCurrentPersistMode(): PersistMode {
  try {
    if (typeof window === 'undefined') return 'local';
    if (window.sessionStorage.getItem(AUTH_PERSIST_MODE_KEY) === 'session') {
      return 'session';
    }
    return 'local';
  } catch {
    return 'local';
  }
}

/**
 * Define onde a sessão do Supabase Auth será persistida:
 * - rememberMe = true  -> localStorage (mantém conectado após fechar o navegador)
 * - rememberMe = false -> sessionStorage (encerra ao fechar a aba/navegador)
 */
export function setAuthPersistenceMode(rememberMe: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (rememberMe) {
      window.localStorage.setItem(AUTH_PERSIST_MODE_KEY, 'local');
      window.sessionStorage.removeItem(AUTH_PERSIST_MODE_KEY);
      clearSupabaseAuthKeys(window.sessionStorage);
    } else {
      window.sessionStorage.setItem(AUTH_PERSIST_MODE_KEY, 'session');
      window.localStorage.removeItem(AUTH_PERSIST_MODE_KEY);
      clearSupabaseAuthKeys(window.localStorage);
    }
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function clearAuthPersistenceMode(): void {
  memoryAuthStorage.clear();
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(AUTH_PERSIST_MODE_KEY);
    window.sessionStorage.removeItem(AUTH_PERSIST_MODE_KEY);
    clearSupabaseAuthKeys(window.localStorage);
    clearSupabaseAuthKeys(window.sessionStorage);
  } catch {
    // Ignore storage errors
  }
}

function clearSupabaseAuthKeys(storage: Storage): void {
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key && key.startsWith('sb-') && key.includes('-auth-token')) {
        keysToRemove.push(key);
      }
    }
    keysToRemove.forEach((key) => storage.removeItem(key));
  } catch {
    // Ignore storage errors
  }
}

/**
 * Adaptador de armazenamento compatível com @supabase/supabase-js
 * para suportar a opção "Manter conectado" de forma real.
 */
const dynamicAuthStorage = {
  getItem(key: string): string | null {
    if (typeof window === 'undefined') {
      return memoryAuthStorage.get(key) ?? null;
    }
    try {
      const mode = getCurrentPersistMode();
      const stored =
        mode === 'session'
          ? window.sessionStorage.getItem(key)
          : window.localStorage.getItem(key) ?? window.sessionStorage.getItem(key);
      if (stored !== null) {
        memoryAuthStorage.set(key, stored);
        return stored;
      }
      return memoryAuthStorage.get(key) ?? null;
    } catch {
      return memoryAuthStorage.get(key) ?? null;
    }
  },
  setItem(key: string, value: string): void {
    memoryAuthStorage.set(key, value);
    if (typeof window === 'undefined') return;
    try {
      const mode = getCurrentPersistMode();
      if (mode === 'session') {
        window.sessionStorage.setItem(key, value);
        window.localStorage.removeItem(key);
      } else {
        window.localStorage.setItem(key, value);
        window.sessionStorage.removeItem(key);
      }
    } catch {
      // Mantém espelho em memória caso o storage do navegador esteja restrito
    }
  },
  removeItem(key: string): void {
    memoryAuthStorage.delete(key);
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.removeItem(key);
      window.sessionStorage.removeItem(key);
    } catch {
      // Ignore storage errors
    }
  },
};

/**
 * Indica se as variáveis públicas do Supabase estão configuradas no ambiente atual.
 */
export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseKey);

if (!isSupabaseConfigured && typeof console !== 'undefined') {
  console.error(
    '[Supabase] Variáveis de ambiente ausentes no build (VITE_SUPABASE_URL e/ou VITE_SUPABASE_PUBLISHABLE_KEY). Configure-as na Vercel (Settings -> Environment Variables) e faça um novo Redeploy.'
  );
}

/**
 * Cliente Supabase singleton configurado exclusivamente com a chave publicável (anon/publishable).
 * Nunca utilize chaves secretas (service_role) no frontend.
 */
export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseKey, {
      auth: {
        storage: dynamicAuthStorage,
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
      realtime: {
        params: {
          eventsPerSecond: 10,
        },
      },
    })
  : null;

/**
 * Retorna o cliente Supabase garantindo que esteja configurado.
 */
export function getSupabaseClient(): SupabaseClient {
  if (!supabase) {
    throw new Error(
      'Supabase não configurado. Defina VITE_SUPABASE_URL e VITE_SUPABASE_PUBLISHABLE_KEY no arquivo .env.'
    );
  }
  return supabase;
}

/**
 * Verifica de forma segura (somente leitura) se a conexão HTTP com o projeto Supabase está ativa.
 */
export async function checkSupabaseConnection(): Promise<{
  connected: boolean;
  configured: boolean;
  error?: string;
}> {
  if (!supabase) {
    return {
      connected: false,
      configured: false,
      error: 'Variáveis VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY ausentes.',
    };
  }

  try {
    const { error } = await supabase.auth.getSession();
    if (error) {
      return { connected: false, configured: true, error: error.message };
    }
    return { connected: true, configured: true };
  } catch (err: any) {
    return {
      connected: false,
      configured: true,
      error: err?.message || 'Falha ao conectar ao Supabase.',
    };
  }
}
