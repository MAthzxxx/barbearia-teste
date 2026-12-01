import type { Session } from '@supabase/supabase-js';
import {
  supabase,
  isSupabaseConfigured,
  setAuthPersistenceMode,
  clearAuthPersistenceMode,
} from '../utils/supabase';

export interface AdminUser {
  id: string; // barbers.id (ex.: "carlos-silva")
  barberId: string; // compatível com TeamMember.id
  authUserId: string; // auth.users.id (UUID)
  barbershopId: string; // identifica a barbearia (multi-barbearia)
  isOwner: boolean; // validado pelo banco (public.barbers.is_owner)
  active: boolean; // validado pelo banco (public.barbers.active)
  email: string;
  name: string;
  role: string;
  imageUrl: string;
}

interface BarberRow {
  id: string;
  auth_user_id: string | null;
  barbershop_id: string;
  email: string;
  name: string;
  role: string;
  image_url: string;
  is_owner: boolean;
  active: boolean;
}

type AuthListener = (user: AdminUser | null) => void;

const LEGACY_DEMO_KEYS = [
  'barberstudio_admin_session_v1',
  'barberstudio_admin_session_temp_v1',
];

function clearLegacyDemoSessions(): void {
  if (typeof window === 'undefined') return;
  try {
    for (const key of LEGACY_DEMO_KEYS) {
      window.localStorage.removeItem(key);
      window.sessionStorage.removeItem(key);
    }
  } catch {
    // Ignora falhas de acesso ao storage
  }
}

function translateSupabaseAuthError(error: { message?: string; status?: number; code?: string } | null): string {
  if (!error) {
    return 'Não foi possível concluir a autenticação. Tente novamente.';
  }

  const msg = (error.message || '').toLowerCase();
  const code = (error.code || '').toLowerCase();

  if (
    code === 'invalid_credentials' ||
    msg.includes('invalid login credentials') ||
    msg.includes('invalid email or password')
  ) {
    return 'E-mail ou senha incorretos. Verifique seus dados e tente novamente.';
  }

  if (code === 'email_not_confirmed' || msg.includes('email not confirmed')) {
    return 'Seu e-mail ainda não foi confirmado. Entre em contato com o administrador.';
  }

  if (
    code === 'over_request_rate_limit' ||
    error.status === 429 ||
    msg.includes('too many requests') ||
    msg.includes('rate limit')
  ) {
    return 'Muitas tentativas de login. Aguarde alguns instantes e tente novamente.';
  }

  if (code === 'user_banned' || msg.includes('banned')) {
    return 'Esta conta está bloqueada. Entre em contato com o administrador.';
  }

  if (
    msg.includes('failed to fetch') ||
    msg.includes('network') ||
    msg.includes('fetch failed') ||
    msg.includes('load failed')
  ) {
    return 'Não foi possível conectar ao servidor de autenticação. Verifique sua conexão com a internet.';
  }

  return 'Não foi possível realizar o login. Verifique suas credenciais e tente novamente.';
}

/**
 * Serviço de Autenticação Real do Painel Administrativo via Supabase Auth.
 * Valida a sessão JWT e identifica o profissional vinculado e ativo em public.barbers
 * exclusivamente por auth_user_id.
 */
class AuthService {
  private currentUser: AdminUser | null = null;
  private listeners = new Set<AuthListener>();
  private initialized = false;
  private initPromise: Promise<AdminUser | null> | null = null;
  private isLoggingIn = false;
  private authSubscriptionAttached = false;

  constructor() {
    clearLegacyDemoSessions();
  }

  private emit(user: AdminUser | null): void {
    this.currentUser = user;
    this.listeners.forEach((listener) => {
      try {
        listener(user);
      } catch (err) {
        console.error('Erro ao notificar listener de autenticação:', err);
      }
    });
  }

  private mapBarberRow(row: BarberRow, authUserId: string): AdminUser {
    return {
      id: row.id,
      barberId: row.id,
      authUserId,
      barbershopId: row.barbershop_id || 'barber-studio',
      isOwner: row.is_owner === true,
      active: row.active === true,
      email: row.email || '',
      name: row.name || 'Profissional',
      role: row.role || 'Barbeiro',
      imageUrl: row.image_url || '',
    };
  }

  /**
   * Busca e valida o perfil do profissional vinculado ao auth_user_id em public.barbers.
   * Só permite acesso se o vínculo existir e o profissional estiver ativo.
   */
  private async fetchLinkedActiveBarber(
    authUserId: string
  ): Promise<{ user: AdminUser | null; error?: string }> {
    if (!supabase) {
      return {
        user: null,
        error: 'Serviço de autenticação não configurado neste ambiente.',
      };
    }

    try {
      const { data: sessionCheck } = await supabase.auth.getSession();
      const hasSessionToken = Boolean(sessionCheck?.session?.access_token);

      if (!hasSessionToken) {
        console.warn('[AuthService] Sessão JWT ausente ao consultar public.barbers.', {
          authUserId,
        });
        return {
          user: null,
          error: 'Sessão de autenticação inválida ou expirada. Faça login novamente.',
        };
      }

      const { data, error, status } = await supabase
        .from('barbers')
        .select('id, auth_user_id, barbershop_id, email, name, role, image_url, is_owner, active')
        .eq('auth_user_id', authUserId)
        .maybeSingle();

      if (error) {
        console.error('[AuthService] Erro ao consultar perfil do barbeiro autenticado:', {
          status,
          code: error.code,
          message: error.message,
          authUserId,
        });
        return {
          user: null,
          error: 'Não foi possível validar o perfil do profissional. Tente novamente em instantes.',
        };
      }

      if (!data) {
        console.warn(
          '[AuthService] Nenhum registro retornado em public.barbers para o auth_user_id autenticado.',
          {
            supabaseHost: (import.meta.env.VITE_SUPABASE_URL || '').trim(),
            authUserId,
            sessionUserId: sessionCheck?.session?.user?.id || null,
            hasSessionToken,
            httpStatus: status,
          }
        );
        return {
          user: null,
          error: 'Esta conta não está vinculada a nenhum profissional autorizado.',
        };
      }

      const row = data as BarberRow;

      if (!row.active) {
        return {
          user: null,
          error: 'Seu acesso de profissional está inativo. Entre em contato com o administrador.',
        };
      }

      return { user: this.mapBarberRow(row, authUserId) };
    } catch (err) {
      console.error('[AuthService] Falha inesperada ao validar profissional:', err);
      return {
        user: null,
        error: 'Erro de conexão ao validar seu perfil de profissional. Tente novamente.',
      };
    }
  }

  private async syncFromSession(session: Session | null): Promise<AdminUser | null> {
    if (!supabase || !session?.user?.id) {
      this.emit(null);
      return null;
    }

    try {
      // Confirma no servidor do Supabase Auth se o JWT/usuário ainda é válido
      const { data: userCheck, error: userCheckError } = await supabase.auth.getUser();
      if (userCheckError || !userCheck?.user?.id) {
        await this.forceSignOut();
        return null;
      }

      const { user } = await this.fetchLinkedActiveBarber(userCheck.user.id);
      if (!user) {
        await this.forceSignOut();
        return null;
      }

      this.emit(user);
      return user;
    } catch (err) {
      console.error('Erro ao sincronizar sessão do Supabase Auth:', err);
      this.emit(null);
      return null;
    }
  }

  private async forceSignOut(): Promise<void> {
    try {
      if (supabase) {
        await supabase.auth.signOut();
      }
    } catch {
      // Ignora erro de rede ao limpar sessão inválida
    } finally {
      clearLegacyDemoSessions();
      clearAuthPersistenceMode();
      this.emit(null);
    }
  }

  private attachAuthStateListener(): void {
    if (this.authSubscriptionAttached || !supabase) return;
    this.authSubscriptionAttached = true;

    supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') {
        clearLegacyDemoSessions();
        clearAuthPersistenceMode();
        this.emit(null);
        return;
      }

      if (this.isLoggingIn) {
        return;
      }

      if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') {
        // Evita deadlock do auth lock no @supabase/supabase-js v2 ao consultar o banco
        setTimeout(() => {
          void this.syncFromSession(session);
        }, 0);
      }
    });
  }

  /**
   * Inicializa e valida a sessão real existente no Supabase Auth.
   */
  public async initialize(): Promise<AdminUser | null> {
    clearLegacyDemoSessions();

    if (!isSupabaseConfigured || !supabase) {
      this.initialized = true;
      this.emit(null);
      return null;
    }

    this.attachAuthStateListener();

    if (this.initialized) {
      return this.currentUser;
    }

    if (this.initPromise) {
      return this.initPromise;
    }

    this.initPromise = (async () => {
      try {
        const sessionResult = await Promise.race([
          supabase.auth.getSession(),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('Tempo limite ao verificar sessão.')), 8000)
          ),
        ]);

        if (sessionResult.error || !sessionResult.data.session) {
          this.emit(null);
          return null;
        }

        return await Promise.race([
          this.syncFromSession(sessionResult.data.session),
          new Promise<null>((resolve) =>
            setTimeout(() => {
              console.warn('Tempo limite excedido ao validar perfil do profissional.');
              this.emit(null);
              resolve(null);
            }, 8000)
          ),
        ]);
      } catch (err) {
        console.error('Erro ao restaurar sessão do Supabase Auth:', err);
        this.emit(null);
        return null;
      } finally {
        this.initialized = true;
        this.initPromise = null;
      }
    })();

    return this.initPromise;
  }

  /**
   * Inscreve um componente para reagir imediatamente a login, logout e expiração de sessão.
   */
  public subscribe(listener: AuthListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * Indica se há um profissional autenticado, vinculado e ativo na sessão atual.
   */
  public isAuthenticated(): boolean {
    return this.currentUser !== null;
  }

  /**
   * Retorna o profissional autenticado atual, ou null se não houver sessão válida.
   */
  public getUser(): AdminUser | null {
    return this.currentUser;
  }

  /**
   * Verifica se o usuário autenticado é o responsável autorizado da barbearia (public.barbers.is_owner).
   */
  public isBarbershopOwner(user?: AdminUser | null): boolean {
    const target = user ?? this.currentUser;
    return Boolean(target && target.isOwner === true && target.active === true);
  }

  /**
   * Realiza login real via Supabase Auth (signInWithPassword) e valida o vínculo em public.barbers.
   */
  public async login(
    email: string,
    password: string,
    rememberMe = true
  ): Promise<{ success: boolean; error?: string; user?: AdminUser }> {
    const cleanEmail = email.trim().toLowerCase();

    if (!cleanEmail || !password) {
      return { success: false, error: 'Por favor, preencha o e-mail e a senha.' };
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return { success: false, error: 'Informe um endereço de e-mail válido.' };
    }

    if (!isSupabaseConfigured || !supabase) {
      return {
        success: false,
        error: 'Serviço de autenticação não configurado. Verifique as variáveis do Supabase.',
      };
    }

    this.attachAuthStateListener();
    this.isLoggingIn = true;

    try {
      clearLegacyDemoSessions();
      setAuthPersistenceMode(rememberMe);

      const { data, error } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });

      if (error || !data.user || !data.session?.access_token) {
        clearAuthPersistenceMode();
        return {
          success: false,
          error: translateSupabaseAuthError(error),
        };
      }

      // Garante que a sessão recém-criada esteja ativa no cliente antes de consultar public.barbers
      const { data: activeSessionCheck } = await supabase.auth.getSession();
      if (!activeSessionCheck?.session?.access_token) {
        await supabase.auth.setSession({
          access_token: data.session.access_token,
          refresh_token: data.session.refresh_token,
        });
      }

      const validation = await this.fetchLinkedActiveBarber(data.user.id);
      if (!validation.user) {
        await this.forceSignOut();
        return {
          success: false,
          error:
            validation.error ||
            'Esta conta não tem permissão para acessar o painel administrativo.',
        };
      }

      this.initialized = true;
      this.emit(validation.user);
      return { success: true, user: validation.user };
    } catch (err: any) {
      clearAuthPersistenceMode();
      return {
        success: false,
        error: translateSupabaseAuthError(err),
      };
    } finally {
      this.isLoggingIn = false;
    }
  }

  /**
   * Encerra a sessão real no Supabase Auth e limpa o armazenamento local/temporário.
   */
  public async logout(): Promise<void> {
    await this.forceSignOut();
  }
}

export const authService = new AuthService();
