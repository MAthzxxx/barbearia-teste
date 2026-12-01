import QRCode from 'qrcode';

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

const PIX_SETTINGS_KEY_PREFIX = 'barberstudio_pix_settings_v1_';

/**
 * Remove acentos e caracteres fora do padrão ASCII EMV-Co (BCB BR Code)
 */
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

/**
 * Formata a chave PIX conforme padrão exigido pelo Banco Central no campo 26.01
 */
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
  // Chave aleatória (EVP)
  return trimmed;
}

/**
 * Monta um campo EMV TLV: ID (2 dígitos) + Tamanho (2 dígitos) + Valor
 */
function emvField(id: string, value: string): string {
  const len = String(value.length).padStart(2, '0');
  return `${id}${len}${value}`;
}

/**
 * Calcula CRC16-CCITT (polinômio 0x1021, valor inicial 0xFFFF) exigido pelo padrão PIX BR Code
 */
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

/**
 * Gera payload PIX EMV-Co (BR Code / Copia e Cola) válido para bancos brasileiros
 */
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

  const amountStr = Number.isFinite(params.amount) && params.amount > 0
    ? params.amount.toFixed(2)
    : '';

  let payload = '';
  payload += emvField('00', '01'); // Payload Format Indicator
  payload += emvField('26', merchantAccountInfo); // Merchant Account Info (PIX)
  payload += emvField('52', '0000'); // Merchant Category Code
  payload += emvField('53', '986'); // Currency BRL (ISO 4217)
  if (amountStr) {
    payload += emvField('54', amountStr); // Transaction Amount
  }
  payload += emvField('58', 'BR'); // Country Code
  payload += emvField('59', merchantName); // Merchant Name
  payload += emvField('60', merchantCity); // Merchant City
  payload += emvField('62', emvField('05', txid)); // Additional Data Field (txid)
  payload += '6304'; // CRC16 placeholder

  const crc = computeCrc16Ccitt(payload);
  return `${payload}${crc}`;
}

class PixPaymentService {
  public getSettings(barberId: string | null | undefined): BarberPixSettings {
    const safeId = barberId || 'carlos-silva';
    const fallback: BarberPixSettings = {
      barberId: safeId,
      enabled: false,
      pixKeyType: 'telefone',
      pixKey: '',
      receiverName: '',
      receiverCity: '',
      updatedAt: '',
    };

    try {
      const raw = localStorage.getItem(`${PIX_SETTINGS_KEY_PREFIX}${safeId}`);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw) as Partial<BarberPixSettings>;
      return {
        ...fallback,
        ...parsed,
        barberId: safeId,
      };
    } catch (err) {
      console.error('[PixPayment] Erro ao ler configurações de pagamento:', err);
      return fallback;
    }
  }

  public validateSettings(settings: Omit<BarberPixSettings, 'barberId' | 'updatedAt'>): string | null {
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

  public saveSettings(
    barberId: string,
    settings: Omit<BarberPixSettings, 'barberId' | 'updatedAt'>
  ): { success: boolean; settings?: BarberPixSettings; error?: string } {
    const safeId = barberId || 'carlos-silva';
    const validationError = this.validateSettings(settings);
    if (validationError) {
      return { success: false, error: validationError };
    }

    const payload: BarberPixSettings = {
      barberId: safeId,
      enabled: Boolean(settings.enabled),
      pixKeyType: settings.pixKeyType,
      pixKey: settings.pixKey.trim(),
      receiverName: settings.receiverName.trim(),
      receiverCity: settings.receiverCity.trim(),
      updatedAt: new Date().toISOString(),
    };

    try {
      localStorage.setItem(`${PIX_SETTINGS_KEY_PREFIX}${safeId}`, JSON.stringify(payload));
      window.dispatchEvent(new CustomEvent('barberstudio_pix_settings_updated'));
      return { success: true, settings: payload };
    } catch (err) {
      console.error('[PixPayment] Erro ao salvar configurações de pagamento:', err);
      return { success: false, error: 'Não foi possível salvar as configurações de pagamento.' };
    }
  }

  /**
   * Verifica se o barbeiro habilitou e preencheu corretamente o pagamento antecipado via PIX
   */
  public isPrepaymentAvailableForBarber(barberId: string | null | undefined): boolean {
    if (!barberId) return false;
    const s = this.getSettings(barberId);
    return Boolean(
      s.enabled &&
      s.pixKey.trim() &&
      s.receiverName.trim() &&
      s.receiverCity.trim()
    );
  }

  /**
   * Gera código PIX Copia e Cola + QR Code em Data URL (100% local, sem serviços externos)
   */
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
    const settings = this.getSettings(params.barberId);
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
