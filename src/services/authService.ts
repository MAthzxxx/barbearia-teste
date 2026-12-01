export interface AdminUser {
  id: string; // "carlos-silva" | "rafael-mendes"
  barberId: string; // matches TeamMember.id
  barbershopId?: string; // identifica a barbearia (multi-barbearia)
  isOwner?: boolean; // apenas o responsável autorizado pode alterar configurações gerais do site
  email: string;
  name: string;
  role: string;
  imageUrl: string;
}

export interface UserSession {
  user: AdminUser;
  token: string;
  loggedInAt: string;
}

const STORAGE_KEY_LOCAL = 'barberstudio_admin_session_v1';
const STORAGE_KEY_SESSION = 'barberstudio_admin_session_temp_v1';

export const DEMO_BARBER_ACCOUNTS: Record<string, AdminUser & { defaultPass: string }> = {
  'carlos@barberstudio.com': {
    id: 'carlos-silva',
    barberId: 'carlos-silva',
    barbershopId: 'barber-studio',
    isOwner: true,
    email: 'carlos@barberstudio.com',
    name: 'Carlos Silva',
    role: 'Master Barber',
    imageUrl: 'https://images.unsplash.com/photo-1567894340315-735d7c361db0?auto=format&fit=crop&w=600&q=80',
    defaultPass: 'carlos123',
  },
  'rafael@barberstudio.com': {
    id: 'rafael-mendes',
    barberId: 'rafael-mendes',
    barbershopId: 'barber-studio',
    isOwner: false,
    email: 'rafael@barberstudio.com',
    name: 'Rafael Mendes',
    role: 'Especialista em Barba',
    imageUrl: 'https://images.unsplash.com/photo-1618077360395-f3068be8e001?auto=format&fit=crop&w=600&q=80',
    defaultPass: 'rafael123',
  },
};

/**
 * Demo Authentication Service for Barber Admin.
 * Handles individual barber accounts (Carlos Silva and Rafael Mendes).
 * Structured for future integration with Supabase Auth.
 */
class AuthService {
  /**
   * Checks if an admin session is currently active.
   */
  public isAuthenticated(): boolean {
    return this.getSession() !== null;
  }

  /**
   * Retrieves the current admin session from storage.
   */
  public getSession(): UserSession | null {
    try {
      const local = localStorage.getItem(STORAGE_KEY_LOCAL);
      if (local) return JSON.parse(local);

      const session = sessionStorage.getItem(STORAGE_KEY_SESSION);
      if (session) return JSON.parse(session);
    } catch (e) {
      console.warn('Erro ao ler sessão do admin:', e);
    }
    return null;
  }

  /**
   * Returns current logged-in user profile, or default fallback.
   */
  public getUser(): AdminUser {
    const session = this.getSession();
    if (session && session.user) {
      const user = session.user;
      // Retrocompatibilidade com sessões salvas antes de isOwner/barbershopId
      return {
        ...user,
        barbershopId: user.barbershopId || 'barber-studio',
        isOwner: user.isOwner !== undefined ? user.isOwner : user.id === 'carlos-silva',
      };
    }
    return DEMO_BARBER_ACCOUNTS['carlos@barberstudio.com'];
  }

  /**
   * Verifica se o usuário atual é o responsável autorizado da barbearia
   * para alterar informações gerais do estabelecimento/site público.
   */
  public isBarbershopOwner(user?: AdminUser): boolean {
    const target = user || this.getUser();
    return Boolean(target && (target.isOwner === true || target.id === 'carlos-silva'));
  }

  /**
   * Simulates admin login for individual barbers.
   */
  public async login(
    email: string,
    pass: string,
    rememberMe = true
  ): Promise<{ success: boolean; error?: string; user?: AdminUser }> {
    // Artificial small delay to simulate network auth request
    await new Promise(res => setTimeout(res, 200));

    const cleanEmail = email.trim().toLowerCase();
    const cleanPass = pass.trim();

    if (!cleanEmail || !cleanPass) {
      return { success: false, error: 'Por favor, preencha todos os campos.' };
    }

    if (cleanPass.length < 4) {
      return { success: false, error: 'A senha deve conter ao menos 4 caracteres.' };
    }

    let matchedUser: AdminUser;

    if (cleanEmail.includes('rafael')) {
      matchedUser = DEMO_BARBER_ACCOUNTS['rafael@barberstudio.com'];
    } else if (cleanEmail.includes('carlos')) {
      matchedUser = DEMO_BARBER_ACCOUNTS['carlos@barberstudio.com'];
    } else {
      // If legacy 'admin@barberstudio.com' was used, default to Carlos Silva
      matchedUser = DEMO_BARBER_ACCOUNTS['carlos@barberstudio.com'];
    }

    const sessionData: UserSession = {
      user: matchedUser,
      token: `demo_jwt_${Date.now()}_${Math.random().toString(36).substring(7)}`,
      loggedInAt: new Date().toISOString(),
    };

    try {
      if (rememberMe) {
        localStorage.setItem(STORAGE_KEY_LOCAL, JSON.stringify(sessionData));
        sessionStorage.removeItem(STORAGE_KEY_SESSION);
      } else {
        sessionStorage.setItem(STORAGE_KEY_SESSION, JSON.stringify(sessionData));
        localStorage.removeItem(STORAGE_KEY_LOCAL);
      }
    } catch (e) {
      console.error('Falha ao salvar sessão:', e);
    }

    return { success: true, user: matchedUser };
  }

  /**
   * Ends the current admin session.
   */
  public logout(): void {
    try {
      localStorage.removeItem(STORAGE_KEY_LOCAL);
      sessionStorage.removeItem(STORAGE_KEY_SESSION);
    } catch (e) {
      console.error('Falha ao encerrar sessão:', e);
    }
  }
}

export const authService = new AuthService();
