import { barbershopData, BarbershopConfig, BarbershopGalleryItem } from '../data/barbershopData';
import { AdminUser, authService } from './authService';
import defaultLogoImg from '../assets/profile-logo.jpg';

export interface BarbershopSiteSettings {
  barbershopId: string;
  name: string;
  logoUrl: string;
  bannerImageUrl: string;
  galleryImages: BarbershopGalleryItem[];
  homeTitle: string;
  homeDescription: string;
  fullAddress: string;
  whatsappPhone: string;
  instagram: string;
  facebook: string;
  googleMapsUrl: string;
  updatedAt: string;
}

export type ImageUploadPreset = 'logo' | 'banner' | 'gallery';

export interface ImageValidationResult {
  valid: boolean;
  dataUrl?: string;
  error?: string;
}

/**
 * Interface preparada para futura migração de persistência (ex.: Supabase / PostgreSQL)
 */
export interface SiteConfigRepository {
  load(barbershopId: string): BarbershopSiteSettings | null;
  save(barbershopId: string, settings: BarbershopSiteSettings): { ok: boolean; error?: string };
}

/**
 * Interface preparada para futura migração de armazenamento de imagens (ex.: S3 / Supabase Storage / R2)
 */
export interface ImageStorageAdapter {
  processAndStore(file: File, preset: ImageUploadPreset): Promise<ImageValidationResult>;
}

const STORAGE_KEY_PREFIX = 'barberstudio_site_config_v1_';
export const DEFAULT_BARBERSHOP_ID = 'barber-studio';
export const MAX_IMAGE_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_GALLERY_PHOTOS = 8;
export const ALLOWED_IMAGE_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

const IMAGE_PRESET_BOUNDS: Record<ImageUploadPreset, { maxWidth: number; maxHeight: number; quality: number }> = {
  logo: { maxWidth: 512, maxHeight: 512, quality: 0.9 },
  banner: { maxWidth: 1600, maxHeight: 900, quality: 0.86 },
  gallery: { maxWidth: 1200, maxHeight: 900, quality: 0.85 },
};

const localSiteConfigRepository: SiteConfigRepository = {
  load(barbershopId: string): BarbershopSiteSettings | null {
    try {
      const raw = localStorage.getItem(`${STORAGE_KEY_PREFIX}${barbershopId}`);
      if (!raw) return null;
      return JSON.parse(raw) as BarbershopSiteSettings;
    } catch (err) {
      console.error('[SiteConfig] Erro ao ler configurações do localStorage:', err);
      return null;
    }
  },
  save(barbershopId: string, settings: BarbershopSiteSettings): { ok: boolean; error?: string } {
    try {
      localStorage.setItem(`${STORAGE_KEY_PREFIX}${barbershopId}`, JSON.stringify(settings));
      return { ok: true };
    } catch (err: any) {
      console.error('[SiteConfig] Erro ao salvar configurações no localStorage:', err);
      if (err?.name === 'QuotaExceededError') {
        return {
          ok: false,
          error:
            'Limite de armazenamento local do navegador atingido. Remova alguma imagem antiga ou envie arquivos menores.',
        };
      }
      return { ok: false, error: 'Não foi possível salvar as configurações neste dispositivo.' };
    }
  },
};

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Falha ao ler o arquivo de imagem.'));
    reader.readAsDataURL(file);
  });
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Arquivo de imagem corrompido ou formato não suportado.'));
    img.src = src;
  });
}

const localImageStorageAdapter: ImageStorageAdapter = {
  async processAndStore(file: File, preset: ImageUploadPreset): Promise<ImageValidationResult> {
    if (!ALLOWED_IMAGE_MIME_TYPES.includes(file.type)) {
      return {
        valid: false,
        error: 'Formato inválido. Envie imagens em JPG, PNG ou WebP.',
      };
    }

    if (file.size > MAX_IMAGE_FILE_SIZE_BYTES) {
      return {
        valid: false,
        error: 'Arquivo muito grande. O tamanho máximo permitido é 5 MB por imagem.',
      };
    }

    try {
      const rawDataUrl = await readFileAsDataUrl(file);
      const img = await loadImageElement(rawDataUrl);
      const { maxWidth, maxHeight, quality } = IMAGE_PRESET_BOUNDS[preset];

      let targetWidth = img.naturalWidth || img.width;
      let targetHeight = img.naturalHeight || img.height;

      const scale = Math.min(1, maxWidth / targetWidth, maxHeight / targetHeight);
      targetWidth = Math.max(1, Math.round(targetWidth * scale));
      targetHeight = Math.max(1, Math.round(targetHeight * scale));

      const canvas = document.createElement('canvas');
      canvas.width = targetWidth;
      canvas.height = targetHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        return { valid: true, dataUrl: rawDataUrl };
      }

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

      // Preserva transparência em PNG para logo; otimiza demais em WebP/JPEG de alta qualidade
      const outputMime =
        preset === 'logo' && file.type === 'image/png' ? 'image/png' : 'image/webp';
      let optimized = canvas.toDataURL(outputMime, quality);
      if (!optimized.startsWith(`data:${outputMime}`)) {
        optimized = canvas.toDataURL('image/jpeg', quality);
      }

      return { valid: true, dataUrl: optimized };
    } catch (err: any) {
      return {
        valid: false,
        error: err?.message || 'Não foi possível processar a imagem enviada.',
      };
    }
  },
};

function formatPhoneBR(raw: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  const local = digits.length > 11 && digits.startsWith('55') ? digits.slice(2, 13) : digits.slice(0, 11);
  if (!local) return '';
  if (local.length <= 2) return `(${local}`;
  if (local.length <= 6) return `(${local.slice(0, 2)}) ${local.slice(2)}`;
  if (local.length === 10) return `(${local.slice(0, 2)}) ${local.slice(2, 6)}-${local.slice(6)}`;
  return `(${local.slice(0, 2)}) ${local.slice(2, 7)}-${local.slice(7)}`;
}

function toInternationalWhatsApp(raw: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if ((digits.length === 12 || digits.length === 13) && digits.startsWith('55')) {
    return digits;
  }
  if (digits.length === 10 || digits.length === 11) {
    return `55${digits}`;
  }
  return digits;
}

function parseInstagram(input: string): { username: string; url: string } {
  const trimmed = String(input || '').trim();
  if (!trimmed) return { username: '', url: '' };

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      const handle = parsed.pathname.replace(/^\/+|\/+$/g, '').split('/')[0];
      return {
        username: handle ? `@${handle.replace(/^@/, '')}` : 'Instagram',
        url: trimmed,
      };
    } catch {
      return { username: 'Instagram', url: trimmed };
    }
  }

  const cleanHandle = trimmed.replace(/^@/, '').replace(/^instagram\.com\//i, '').replace(/^www\.instagram\.com\//i, '').split('/')[0];
  if (!cleanHandle) return { username: '', url: '' };
  return {
    username: `@${cleanHandle}`,
    url: `https://instagram.com/${cleanHandle}`,
  };
}

function parseFacebook(input: string): { label: string; url: string } {
  const trimmed = String(input || '').trim();
  if (!trimmed) return { label: '', url: '' };

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      const seg = parsed.pathname.replace(/^\/+|\/+$/g, '').split('/')[0];
      return {
        label: seg && seg !== 'profile.php' ? `/${seg}` : 'Facebook',
        url: trimmed,
      };
    } catch {
      return { label: 'Facebook', url: trimmed };
    }
  }

  const cleanSlug = trimmed.replace(/^\/+/, '').replace(/^facebook\.com\//i, '').replace(/^www\.facebook\.com\//i, '');
  if (!cleanSlug) return { label: '', url: '' };
  return {
    label: `/${cleanSlug.split('/')[0]}`,
    url: `https://facebook.com/${cleanSlug}`,
  };
}

function normalizeHttpUrl(input: string): string {
  const trimmed = String(input || '').trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

function computeInitials(name: string): string {
  const parts = String(name || 'BS')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'BS';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function getDefaultSettings(barbershopId: string = DEFAULT_BARBERSHOP_ID): BarbershopSiteSettings {
  return {
    barbershopId,
    name: barbershopData.name,
    logoUrl: defaultLogoImg,
    bannerImageUrl: barbershopData.bannerImage,
    galleryImages: [],
    homeTitle: barbershopData.slogan,
    homeDescription: barbershopData.description,
    fullAddress: `${barbershopData.contact.address}, ${barbershopData.contact.neighborhoodAndCity}`,
    whatsappPhone: barbershopData.contact.phoneFormatted,
    instagram: barbershopData.contact.instagramUsername,
    facebook: '',
    googleMapsUrl: '',
    updatedAt: '',
  };
}

class SiteConfigService {
  private repository: SiteConfigRepository = localSiteConfigRepository;
  private imageAdapter: ImageStorageAdapter = localImageStorageAdapter;

  public getSettings(barbershopId: string = DEFAULT_BARBERSHOP_ID): BarbershopSiteSettings {
    const defaults = getDefaultSettings(barbershopId);
    const saved = this.repository.load(barbershopId);
    if (!saved) return defaults;

    return {
      ...defaults,
      ...saved,
      barbershopId,
      galleryImages: Array.isArray(saved.galleryImages) ? saved.galleryImages : [],
    };
  }

  public saveSettings(
    barbershopId: string,
    settings: Omit<BarbershopSiteSettings, 'barbershopId' | 'updatedAt'>,
    currentUser: AdminUser
  ): { success: boolean; settings?: BarbershopSiteSettings; error?: string } {
    if (!authService.isBarbershopOwner(currentUser)) {
      return {
        success: false,
        error: 'Apenas o responsável autorizado pela barbearia pode alterar as informações gerais do site.',
      };
    }

    const cleanName = settings.name.trim();
    if (!cleanName) {
      return { success: false, error: 'Informe o nome da barbearia.' };
    }

    const payload: BarbershopSiteSettings = {
      barbershopId: barbershopId || DEFAULT_BARBERSHOP_ID,
      name: cleanName,
      logoUrl: settings.logoUrl || '',
      bannerImageUrl: settings.bannerImageUrl || '',
      galleryImages: Array.isArray(settings.galleryImages)
        ? settings.galleryImages.slice(0, MAX_GALLERY_PHOTOS)
        : [],
      homeTitle: settings.homeTitle.trim(),
      homeDescription: settings.homeDescription.trim(),
      fullAddress: settings.fullAddress.trim(),
      whatsappPhone: formatPhoneBR(settings.whatsappPhone),
      instagram: settings.instagram.trim(),
      facebook: settings.facebook.trim(),
      googleMapsUrl: settings.googleMapsUrl.trim(),
      updatedAt: new Date().toISOString(),
    };

    const result = this.repository.save(payload.barbershopId, payload);
    if (!result.ok) {
      return { success: false, error: result.error };
    }

    window.dispatchEvent(
      new CustomEvent('barberstudio_site_config_updated', {
        detail: { barbershopId: payload.barbershopId },
      })
    );

    return { success: true, settings: payload };
  }

  public async uploadImage(file: File, preset: ImageUploadPreset): Promise<ImageValidationResult> {
    return this.imageAdapter.processAndStore(file, preset);
  }

  public formatPhoneInput(raw: string): string {
    return formatPhoneBR(raw);
  }

  /**
   * Retorna a configuração centralizada completa da barbearia para consumo do site público e modais
   */
  public getMergedBarbershopConfig(barbershopId: string = DEFAULT_BARBERSHOP_ID): BarbershopConfig {
    const s = this.getSettings(barbershopId);
    const instagram = parseInstagram(s.instagram);
    const facebook = parseFacebook(s.facebook);
    const whatsappDigits = toInternationalWhatsApp(s.whatsappPhone);
    const formattedPhone = formatPhoneBR(s.whatsappPhone);
    const cleanMapsUrl = normalizeHttpUrl(s.googleMapsUrl);

    return {
      ...barbershopData,
      barbershopId: s.barbershopId,
      name: s.name || barbershopData.name,
      slogan: s.homeTitle,
      description: s.homeDescription,
      bannerImage: s.bannerImageUrl || barbershopData.bannerImage,
      logoUrl: s.logoUrl || '',
      logoText: computeInitials(s.name || barbershopData.name),
      galleryImages: s.galleryImages || [],
      contact: {
        ...barbershopData.contact,
        address: s.fullAddress || barbershopData.contact.address,
        neighborhoodAndCity: s.fullAddress ? '' : barbershopData.contact.neighborhoodAndCity,
        phone: whatsappDigits.startsWith('55') && whatsappDigits.length > 11 ? whatsappDigits.slice(2) : whatsappDigits,
        phoneFormatted: formattedPhone,
        whatsappNumber: whatsappDigits,
        whatsappMessage: `Olá! Gostaria de informações sobre horários disponíveis na ${s.name || barbershopData.name}.`,
        instagramUsername: instagram.username,
        instagramUrl: instagram.url,
        facebookLabel: facebook.label,
        facebookUrl: facebook.url,
        googleMapsUrl: cleanMapsUrl,
        mapsQuery: s.fullAddress || barbershopData.contact.mapsQuery,
      },
    };
  }
}

export const siteConfigService = new SiteConfigService();
