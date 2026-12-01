import QRCode from 'qrcode';
import { supabase, isSupabaseConfigured } from '../utils/supabase';

export type PixKeyType = 'cpf' | 'cnpj' | 'email' | 'telefone' | 'aleatoria';

export interface BarberPixSettings {
  barberId: string;
  enabled: boolean;
  pixKeyType: PixKeyType;
  pixKey: string;
  receiverName: string;
  receiverCity: string;
  updatedAt: string;
}

interface BarberPixRow {
  barber_id: string;
  enabled: boolean;
  pix_key_type: PixKeyType;
  pix_key: string;
  receiver_name: string;
  receiver_city: string;
  updated_at: string;
}

export const PIX_KEY_TYPE_OPTIONS: Array<{
  id: PixKeyType;
  label: string;
  placeholder: string;
}> = [
  { id: 'cpf', label: 'CPF', placeholder: '000.000.000-00' },
  { id: 'cnpj', label: 'CNPJ', placeholder: '00.000.000/0001-00' },
  { id: 'email', label: 'E-mail', placeholder: 'recebimentos@barbearia.com' },
  { id: 'telefone', label: 'Telefone / Celular', placeholder: '(11) 99999-9999' },
  { id: 'aleatoria', label: 'Chave aleatória (EVP)', placeholder: 'xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx' },
];

export const PIX_SETTINGS_UPDATED_EVENT = 'barberstudio_pix_settings_updated';

function normalizeEmvText(input: string, maxLen: number): string {
  const cleaned = String(input || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9 .\-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
  return cleaned.slice(0, maxLen) || 'NAO INFORMADO'.slice(0, maxLen);
}

export function formatPixKeyForBrCode(keyType: PixKeyType, rawKey: string): string {
  const trimmed = String(rawKey || '').trim();
  if (!trimmed) return '';

  if (keyType === 'cpf') {
    return trimmed.replace(/\D/g, '').slice(0, 11);
  }
  if (keyType === 'cnpj') {
    return trimmed.replace(/\D/g, '').slice(0, 14);
  }
  if (keyType === 'telefone') {
    const digits = trimmed.replace(/\D/g, '');
    if (!digits) return '';
    if (digits.startsWith('55') && (digits.length === 12 || digits.length === 13)) {
      return `+${digits}`;
    }
    if (digits.length === 10 || digits.length === 11) {
      return `+55${digits}`;
    }
    return trimmed.startsWith('+') ? `+${digits}` : `+55${digits}`;
  }
  if (keyType === 'email') {
    return trimmed.toLowerCase();
  }
  return trimmed;
}

function emvField(id: string, value: string): string {
  const len = String(value.length).padStart(2, '0');
  return `${id}${len}${value}`;
}

export function computeCrc16Ccitt(payload: string): string {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i++) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let bit = 0; bit < 8; bit++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

export function generatePixBrCode(params: {
  pixKeyType: PixKeyType;
  pixKey: string;
  receiverName: string;
  receiverCity: string;
  amount: number;
  txid?: string;
}): string {
  const formattedKey = formatPixKeyForBrCode(params.pixKeyType, params.pixKey);
  if (!formattedKey) {
    throw new Error('Chave PIX inválida para geração do QR Code.');
  }

  const merchantName = normalizeEmvText(params.receiverName, 25);
  const merchantCity = normalizeEmvText(params.receiverCity, 15);
  const txidClean = String(params.txid || '')
    .replace(/[^a-zA-Z0-9]/g, '')
    .slice(0, 25);
  const txid = txidClean.length >= 1 ? txidClean : '***';

  const merchantAccountInfo =
    emvField('00', 'br.gov.bcb.pix') + emvField('01', formattedKey);

  const amountStr =
    Number.isFinite(params.amount) && params.amount > 0 ? params.amount.toFixed(2) : '';

  let payload = '';
  payload += emvField('00', '01');
  payload += emvField('26', merchantAccountInfo);
  payload += emvField('52', '0000');
  payload += emvField('53', '986');
  if (amountStr) {
    payload += emvField('54', amountStr);
  }
  payload += emvField('58', 'BR');
  payload += emvField('59', merchantName);
  payload += emvField('60', merchantCity);
  payload += emvField('62', emvField('05', txid));
  payload += '6304';

  const crc = computeCrc16Ccitt(payload);
  return `${payload}${crc}`;
}

function defaultPixSettings(barberId: string): BarberPixSettings {
  return {
    barberId,
    enabled: false,
    pixKeyType: 'telefone',
    pixKey: '',
    receiverName: '',
    receiverCity: '',
    updatedAt: '',
  };
}

function mapPixRow(row: BarberPixRow): BarberPixSettings {
  return {
    barberId: row.barber_id,
    enabled: row.enabled === true,
    pixKeyType: row.pix_key_type || 'cpf',
    pixKey: row.pix_key || '',
    receiverName: row.receiver_name || '',
    receiverCity: row.receiver_city || '',
    updatedAt: row.updated_at || '',
  };
}

class PixPaymentService {
  private cacheByBarber = new Map<string, BarberPixSettings>();

  private emitUpdated(barberId?: string): void {
    if (typeof window === 'undefined') return;
    window.dispatchEvent(new CustomEvent(PIX_SETTINGS_UPDATED_EVENT, { detail: { barberId } }));
  }

  public getSettings(barberId: string | null | undefined): BarberPixSettings {
    const safeId = barberId || '';
    if (!safeId) return defaultPixSettings('');
    return this.cacheByBarber.get(safeId) || defaultPixSettings(safeId);
  }

  /**
   * Carrega as configurações PIX de um profissional diretamente de public.barber_pix_settings.
   */
  public async fetchSettings(
    barberId: string
  ): Promise<{ settings: BarberPixSettings; error?: string }> {
    if (!barberId) return { settings: defaultPixSettings('') };
    if (!isSupabaseConfigured || !supabase) {
      return {
        settings: this.getSettings(barberId),
        error: 'Conexão com o Supabase não configurada.',
      };
    }

    try {
      const { data, error } = await supabase
        .from('barber_pix_settings')
        .select('barber_id, enabled, pix_key_type, pix_key, receiver_name, receiver_city, updated_at')
        .eq('barber_id', barberId)
        .maybeSingle();

      if (error) {
        console.error('[PixPayment] Erro ao carregar configurações PIX:', error);
        return {
          settings: this.getSettings(barberId),
          error: 'Não foi possível carregar as configurações de pagamento.',
        };
      }

      const mapped = data ? mapPixRow(data as BarberPixRow) : defaultPixSettings(barberId);
      this.cacheByBarber.set(barberId, mapped);
      this.emitUpdated(barberId);
      return { settings: mapped };
    } catch (err) {
      console.error('[PixPayment] Falha de conexão ao carregar PIX:', err);
      return {
        settings: this.getSettings(barberId),
        error: 'Erro de conexão ao carregar configurações de pagamento.',
      };
    }
  }

  /**
   * Carrega em lote as configurações PIX habilitadas para os profissionais ativos (checkout público).
   */
  public async fetchPublicEnabledSettings(barberIds: string[]): Promise<void> {
    if (!isSupabaseConfigured || !supabase || barberIds.length === 0) return;

    try {
      const { data, error } = await supabase
        .from('barber_pix_settings')
        .select('barber_id, enabled, pix_key_type, pix_key, receiver_name, receiver_city, updated_at')
        .in('barber_id', barberIds)
        .eq('enabled', true);

      if (error) {
        console.warn('[PixPayment] Aviso ao carregar PIX público:', error.message);
        return;
      }

      const enabledSet = new Set<string>();
      for (const row of (data || []) as BarberPixRow[]) {
        const mapped = mapPixRow(row);
        this.cacheByBarber.set(mapped.barberId, mapped);
        enabledSet.add(mapped.barberId);
      }

      for (const id of barberIds) {
        if (!enabledSet.has(id) && !this.cacheByBarber.has(id)) {
          this.cacheByBarber.set(id, defaultPixSettings(id));
        }
      }

      this.emitUpdated();
    } catch (err) {
      console.error('[PixPayment] Falha ao carregar PIX público:', err);
    }
  }

  public validateSettings(
    settings: Omit<BarberPixSettings, 'barberId' | 'updatedAt'>
  ): string | null {
    if (!settings.enabled) return null;

    const key = settings.pixKey.trim();
    if (!key) return 'Informe a chave PIX para ativar o pagamento antecipado.';

    if (settings.pixKeyType === 'cpf' && key.replace(/\D/g, '').length !== 11) {
      return 'CPF inválido. Informe os 11 dígitos do CPF.';
    }
    if (settings.pixKeyType === 'cnpj' && key.replace(/\D/g, '').length !== 14) {
      return 'CNPJ inválido. Informe os 14 dígitos do CNPJ.';
    }
    if (settings.pixKeyType === 'telefone' && key.replace(/\D/g, '').length < 10) {
      return 'Telefone inválido. Informe DDD + número.';
    }
    if (settings.pixKeyType === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(key)) {
      return 'E-mail inválido para chave PIX.';
    }
    if (settings.pixKeyType === 'aleatoria' && key.length < 16) {
      return 'Chave aleatória (EVP) muito curta.';
    }
    if (!settings.receiverName.trim()) {
      return 'Informe o nome do recebedor.';
    }
    if (!settings.receiverCity.trim()) {
      return 'Informe a cidade do recebedor.';
    }
    return null;
  }

  public async saveSettings(
    barberId: string,
    settings: Omit<BarberPixSettings, 'barberId' | 'updatedAt'>
  ): Promise<{ success: boolean; settings?: BarberPixSettings; error?: string }> {
    const safeId = barberId.trim();
    if (!safeId) return { success: false, error: 'Profissional inválido.' };

    const validationError = this.validateSettings(settings);
    if (validationError) {
      return { success: false, error: validationError };
    }

    if (!isSupabaseConfigured || !supabase) {
      return { success: false, error: 'Conexão com o Supabase não configurada.' };
    }

    try {
      const { data, error } = await supabase
        .from('barber_pix_settings')
        .upsert(
          {
            barber_id: safeId,
            enabled: Boolean(settings.enabled),
            pix_key_type: settings.pixKeyType,
            pix_key: settings.pixKey.trim(),
            receiver_name: settings.receiverName.trim(),
            receiver_city: settings.receiverCity.trim() || 'SAO PAULO',
          },
          { onConflict: 'barber_id' }
        )
        .select('barber_id, enabled, pix_key_type, pix_key, receiver_name, receiver_city, updated_at')
        .single();

      if (error || !data) {
        console.error('[PixPayment] Erro ao salvar configurações PIX:', error);
        return {
          success: false,
          error:
            error?.code === '42501'
              ? 'Você só tem permissão para editar suas próprias configurações de pagamento.'
              : 'Não foi possível salvar as configurações de pagamento no banco de dados.',
        };
      }

      const mapped = mapPixRow(data as BarberPixRow);
      this.cacheByBarber.set(safeId, mapped);
      this.emitUpdated(safeId);
      return { success: true, settings: mapped };
    } catch (err) {
      console.error('[PixPayment] Falha ao salvar configurações PIX:', err);
      return {
        success: false,
        error: 'Erro de conexão ao salvar as configurações de pagamento.',
      };
    }
  }

  public isPrepaymentAvailableForBarber(barberId: string | null | undefined): boolean {
    if (!barberId) return false;
    const s = this.getSettings(barberId);
    return Boolean(
      s.enabled && s.pixKey.trim() && s.receiverName.trim() && s.receiverCity.trim()
    );
  }

  public async generateChargeForAppointment(params: {
    barberId: string;
    appointmentId: string;
    amount: number;
  }): Promise<{
    copyPasteCode: string;
    qrCodeDataUrl: string;
    receiverName: string;
    receiverCity: string;
  }> {
    let settings = this.getSettings(params.barberId);
    if (!settings.enabled || !settings.pixKey) {
      const refreshed = await this.fetchSettings(params.barberId);
      settings = refreshed.settings;
    }

    if (!settings.enabled || !settings.pixKey || !settings.receiverName || !settings.receiverCity) {
      throw new Error('Pagamento antecipado via PIX não está configurado para este profissional.');
    }

    const txid = `BS${params.appointmentId.replace(/[^a-zA-Z0-9]/g, '').slice(-18)}`;
    const copyPasteCode = generatePixBrCode({
      pixKeyType: settings.pixKeyType,
      pixKey: settings.pixKey,
      receiverName: settings.receiverName,
      receiverCity: settings.receiverCity,
      amount: params.amount,
      txid,
    });

    const qrCodeDataUrl = await QRCode.toDataURL(copyPasteCode, {
      width: 260,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#000000',
        light: '#FFFFFF',
      },
    });

    return {
      copyPasteCode,
      qrCodeDataUrl,
      receiverName: settings.receiverName,
      receiverCity: settings.receiverCity,
    };
  }
}

export const pixPaymentService = new PixPaymentService();
