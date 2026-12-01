export interface ClientSavedProfile {
  name: string;
  phone: string;
  rememberDevice: boolean;
  updatedAt: string;
}

const CLIENT_PROFILE_KEY = 'barberstudio_client_profile_v1';
const CLIENT_TOKENS_KEY = 'barberstudio_client_booking_tokens_v1';

/**
 * Serviço da Área do Cliente.
 *
 * IMPORTANTE (Segurança):
 * - O perfil salvo em localStorage serve APENAS para conveniência de preenchimento automático.
 * - O acesso e cancelamento de reservas exige um token individual de gerenciamento por reserva
 *   (nunca apenas o número de telefone).
 * - Em ambiente demonstrativo (localStorage), os tokens ficam armazenados localmente no dispositivo;
 *   antes de publicação comercial, reservas e validação de tokens devem migrar para banco de dados + backend.
 */
class ClientAreaService {
  /**
   * Gera um token individual criptograficamente aleatório para gerenciamento da reserva
   */
  public generateManagementToken(): string {
    try {
      const bytes = new Uint8Array(16);
      window.crypto.getRandomValues(bytes);
      const hex = Array.from(bytes)
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('')
        .toUpperCase();
      return `RSV-${hex.slice(0, 4)}-${hex.slice(4, 8)}-${hex.slice(8, 12)}`;
    } catch {
      const rand = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`.toUpperCase();
      return `RSV-${rand.slice(0, 4)}-${rand.slice(4, 8)}-${rand.slice(8, 12)}`;
    }
  }

  /**
   * Lê dados salvos do cliente para preenchimento automático (não é autenticação)
   */
  public getSavedProfile(): ClientSavedProfile | null {
    try {
      const raw = localStorage.getItem(CLIENT_PROFILE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as ClientSavedProfile;
      if (!parsed || typeof parsed.name !== 'string' || typeof parsed.phone !== 'string') {
        return null;
      }
      return parsed;
    } catch (err) {
      console.error('[ClientArea] Erro ao ler perfil salvo:', err);
      return null;
    }
  }

  /**
   * Salva ou atualiza os dados do cliente neste dispositivo
   */
  public saveProfile(name: string, phone: string, rememberDevice: boolean = true): ClientSavedProfile {
    const profile: ClientSavedProfile = {
      name: name.trim(),
      phone: phone.trim(),
      rememberDevice,
      updatedAt: new Date().toISOString(),
    };
    try {
      localStorage.setItem(CLIENT_PROFILE_KEY, JSON.stringify(profile));
      window.dispatchEvent(new CustomEvent('barberstudio_client_profile_updated'));
    } catch (err) {
      console.error('[ClientArea] Erro ao salvar perfil:', err);
    }
    return profile;
  }

  /**
   * Remove os dados pessoais salvos deste dispositivo (sem excluir agendamentos)
   */
  public clearProfile(): void {
    try {
      localStorage.removeItem(CLIENT_PROFILE_KEY);
      window.dispatchEvent(new CustomEvent('barberstudio_client_profile_updated'));
    } catch (err) {
      console.error('[ClientArea] Erro ao remover perfil:', err);
    }
  }

  /**
   * Registra o token individual de gerenciamento de uma reserva na carteira deste dispositivo
   */
  public saveBookingToken(appointmentId: string, token: string): void {
    if (!appointmentId || !token) return;
    try {
      const wallet = this.getBookingTokens();
      wallet[appointmentId] = token.trim().toUpperCase();
      localStorage.setItem(CLIENT_TOKENS_KEY, JSON.stringify(wallet));
      window.dispatchEvent(new CustomEvent('barberstudio_client_profile_updated'));
    } catch (err) {
      console.error('[ClientArea] Erro ao salvar token de reserva:', err);
    }
  }

  /**
   * Retorna o mapa de tokens de reservas autorizadas neste dispositivo (appointmentId -> token)
   */
  public getBookingTokens(): Record<string, string> {
    try {
      const raw = localStorage.getItem(CLIENT_TOKENS_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }

  /**
   * Obtém o token salvo localmente para um agendamento específico
   */
  public getTokenForAppointment(appointmentId: string): string | null {
    const wallet = this.getBookingTokens();
    return wallet[appointmentId] || null;
  }

  /**
   * Encerra a sessão local do cliente ("Sair"): remove dados de preenchimento automático
   * e limpa os tokens armazenados neste dispositivo sem excluir nenhum agendamento.
   */
  public signOutDevice(): void {
    try {
      localStorage.removeItem(CLIENT_PROFILE_KEY);
      localStorage.removeItem(CLIENT_TOKENS_KEY);
      window.dispatchEvent(new CustomEvent('barberstudio_client_profile_updated'));
    } catch (err) {
      console.error('[ClientArea] Erro ao sair do dispositivo:', err);
    }
  }

  /**
   * Aplica máscara brasileira de WhatsApp: (DD) 9XXXX-XXXX
   */
  public formatPhoneMask(val: string): string {
    const clean = val.replace(/\D/g, '').slice(0, 11);
    if (clean.length > 6) {
      return `(${clean.slice(0, 2)}) ${clean.slice(2, 7)}-${clean.slice(7)}`;
    }
    if (clean.length > 2) {
      return `(${clean.slice(0, 2)}) ${clean.slice(2)}`;
    }
    return clean;
  }
}

export const clientAreaService = new ClientAreaService();
