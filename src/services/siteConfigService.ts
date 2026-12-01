import type { RealtimeChannel } from '@supabase/supabase-js';
import { barbershopData, BarbershopConfig, BarbershopGalleryItem, TeamMember } from '../data/barbershopData';
import { AdminUser, authService } from './authService';
import { supabase, isSupabaseConfigured } from '../utils/supabase';
import {
  storageService,
  MAX_IMAGE_FILE_SIZE_BYTES,
  ALLOWED_IMAGE_MIME_TYPES,
  BarbershopImagePreset,
} from './storageService';
import { barbersService } from './barbersService';
import { scheduleService } from './scheduleService';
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

export type ImageUploadPreset = BarbershopImagePreset;

export interface ImageValidationResult {
  valid: boolean;
  url?: string;
  dataUrl?: string;
  error?: string;
}

interface BarbershopRow {
  id: string;
  name: string;
  slogan: string;
  home_title: string;
  home_description: string;
  logo_url: string;
  logo_text: string;
  banner_image_url: string;
  gallery_images: unknown;
  full_address: string;
  neighborhood_and_city: string;
  whatsapp_phone: string;
  whatsapp_message: string;
  instagram: string;
  instagram_url: string;
  facebook: string;
  facebook_url: string;
  google_maps_url: string;
  maps_query: string;
  timezone: string;
  updated_at: string;
}

export const DEFAULT_BARBERSHOP_ID = 'barber-studio';
export const MAX_GALLERY_PHOTOS = 8;
export { MAX_IMAGE_FILE_SIZE_BYTES, ALLOWED_IMAGE_MIME_TYPES };

function formatPhoneBR(raw: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  const local =
    digits.length > 11 && digits.startsWith('55') ? digits.slice(2, 13) : digits.slice(0, 11);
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

  const cleanHandle = trimmed
    .replace(/^@/, '')
    .replace(/^instagram\.com\//i, '')
    .replace(/^www\.instagram\.com\//i, '')
    .split('/')[0];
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

  const cleanSlug = trimmed
    .replace(/^\/+/, '')
    .replace(/^facebook\.com\//i, '')
    .replace(/^www\.facebook\.com\//i, '');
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

function normalizeGalleryImages(raw: unknown): BarbershopGalleryItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (item): item is BarbershopGalleryItem =>
        Boolean(item) && typeof item === 'object' && typeof (item as any).url === 'string'
    )
    .slice(0, MAX_GALLERY_PHOTOS)
    .map((item, idx) => ({
      id: typeof item.id === 'string' && item.id ? item.id : `gal_${idx}`,
      url: item.url,
      caption: typeof item.caption === 'string' ? item.caption : undefined,
      createdAt:
        typeof item.createdAt === 'string' && item.createdAt
          ? item.createdAt
          : new Date().toISOString(),
    }));
}

function getInitialPlaceholderSettings(
  barbershopId: string = DEFAULT_BARBERSHOP_ID
): BarbershopSiteSettings {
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

function mapBarbershopRow(row: BarbershopRow): BarbershopSiteSettings {
  const addressParts = [row.full_address, row.neighborhood_and_city]
    .map((p) => String(p || '').trim())
    .filter(Boolean);

  return {
    barbershopId: row.id,
    name: row.name || barbershopData.name,
    logoUrl: row.logo_url || '',
    bannerImageUrl: row.banner_image_url || barbershopData.bannerImage,
    galleryImages: normalizeGalleryImages(row.gallery_images),
    homeTitle: row.home_title || row.slogan || '',
    homeDescription: row.home_description || '',
    fullAddress: addressParts.join(', '),
    whatsappPhone: formatPhoneBR(row.whatsapp_phone || ''),
    instagram: row.instagram || '',
    facebook: row.facebook || '',
    googleMapsUrl: row.google_maps_url || '',
    updatedAt: row.updated_at || '',
  };
}

function translateSaveError(error: { code?: string; message?: string } | null): string {
  if (!error) {
    return 'Não foi possível salvar as alterações da barbearia. Tente novamente.';
  }

  const code = String(error.code || '');
  const msg = String(error.message || '').toLowerCase();

  if (code === '42501' || msg.includes('row-level security') || msg.includes('permission denied')) {
    return 'Apenas o responsável autorizado pela barbearia pode alterar as informações gerais do site.';
  }

  if (msg.includes('failed to fetch') || msg.includes('network') || msg.includes('load failed')) {
    return 'Sem conexão com o banco de dados. Verifique sua internet e tente salvar novamente.';
  }

  return 'Erro ao salvar as alterações no banco de dados. Tente novamente em instantes.';
}

class SiteConfigService {
  private cacheByShop = new Map<string, BarbershopSiteSettings>();
  private inFlightByShop = new Map<
    string,
    Promise<{ settings: BarbershopSiteSettings; error?: string }>
  >();
  private realtimeChannels = new Map<string, RealtimeChannel>();

  private emitUpdated(barbershopId: string): void {
    if (typeof window === 'undefined') return;
    window.dispatchEvent(
      new CustomEvent('barberstudio_site_config_updated', {
        detail: { barbershopId },
      })
    );
  }

  /**
   * Retorna a última versão em memória carregada do Supabase (ou placeholder visual inicial
   * apenas durante o carregamento inicial). Não lê localStorage como fonte definitiva.
   */
  public getSettings(barbershopId: string = DEFAULT_BARBERSHOP_ID): BarbershopSiteSettings {
    return this.cacheByShop.get(barbershopId) || getInitialPlaceholderSettings(barbershopId);
  }

  /**
   * Carrega os dados definitivos da barbearia diretamente da tabela public.barbershops no Supabase.
   */
  public async fetchSettings(
    barbershopId: string = DEFAULT_BARBERSHOP_ID,
    forceRefresh: boolean = false
  ): Promise<{ settings: BarbershopSiteSettings; error?: string }> {
    if (!isSupabaseConfigured || !supabase) {
      return {
        settings: this.getSettings(barbershopId),
        error: 'Conexão com o Supabase não configurada.',
      };
    }

    if (!forceRefresh) {
      const pending = this.inFlightByShop.get(barbershopId);
      if (pending) return pending;
    }

    const request = (async (): Promise<{ settings: BarbershopSiteSettings; error?: string }> => {
      try {
        const { data, error } = await supabase
          .from('barbershops')
          .select(
            'id, name, slogan, home_title, home_description, logo_url, logo_text, banner_image_url, gallery_images, full_address, neighborhood_and_city, whatsapp_phone, whatsapp_message, instagram, instagram_url, facebook, facebook_url, google_maps_url, maps_query, timezone, updated_at'
          )
          .eq('id', barbershopId)
          .maybeSingle();

        if (error) {
          console.error('[SiteConfig] Erro ao carregar barbearia do Supabase:', error);
          return {
            settings: this.getSettings(barbershopId),
            error: 'Não foi possível carregar as configurações da barbearia. Tente novamente.',
          };
        }

        if (!data) {
          return {
            settings: this.getSettings(barbershopId),
            error: 'Cadastro da barbearia não encontrado no banco de dados.',
          };
        }

        const mapped = mapBarbershopRow(data as BarbershopRow);
        this.cacheByShop.set(barbershopId, mapped);
        this.emitUpdated(barbershopId);
        return { settings: mapped };
      } catch (err) {
        console.error('[SiteConfig] Falha de conexão ao buscar barbearia:', err);
        return {
          settings: this.getSettings(barbershopId),
          error: 'Erro de conexão com o Supabase. Verifique sua internet.',
        };
      } finally {
        this.inFlightByShop.delete(barbershopId);
      }
    })();

    this.inFlightByShop.set(barbershopId, request);
    return request;
  }

  /**
   * Inscreve-se em alterações em tempo real (Supabase Realtime) da tabela public.barbershops
   * para refletir mudanças imediatamente em todos os dispositivos conectados.
   */
  public subscribeRealtime(barbershopId: string = DEFAULT_BARBERSHOP_ID): () => void {
    if (!isSupabaseConfigured || !supabase) {
      return () => {};
    }

    const existing = this.realtimeChannels.get(barbershopId);
    if (existing) {
      return () => {};
    }

    const channel = supabase
      .channel(`barbershops-live-${barbershopId}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'barbershops',
          filter: `id=eq.${barbershopId}`,
        },
        (payload) => {
          if (payload.new && typeof payload.new === 'object') {
            const mapped = mapBarbershopRow(payload.new as BarbershopRow);
            this.cacheByShop.set(barbershopId, mapped);
            this.emitUpdated(barbershopId);
          }
        }
      )
      .subscribe();

    this.realtimeChannels.set(barbershopId, channel);

    return () => {
      const activeChannel = this.realtimeChannels.get(barbershopId);
      if (activeChannel && supabase) {
        this.realtimeChannels.delete(barbershopId);
        void supabase.removeChannel(activeChannel);
      }
    };
  }

  /**
   * Salva as configurações da barbearia diretamente em public.barbershops no Supabase.
   * Protegido no frontend e no banco (RLS barbershops_owner_update: somente is_owner = true).
   */
  public async saveSettings(
    barbershopId: string,
    settings: Omit<BarbershopSiteSettings, 'barbershopId' | 'updatedAt'>,
    currentUser: AdminUser
  ): Promise<{ success: boolean; settings?: BarbershopSiteSettings; error?: string }> {
    if (!authService.isBarbershopOwner(currentUser)) {
      return {
        success: false,
        error:
          'Apenas o responsável autorizado pela barbearia pode alterar as informações gerais do site.',
      };
    }

    if (!isSupabaseConfigured || !supabase) {
      return {
        success: false,
        error: 'Conexão com o Supabase não configurada.',
      };
    }

    const cleanName = settings.name.trim();
    if (!cleanName) {
      return { success: false, error: 'Informe o nome da barbearia.' };
    }

    const targetId = barbershopId || DEFAULT_BARBERSHOP_ID;
    const previous = this.cacheByShop.get(targetId);

    const cleanLogoUrl = (settings.logoUrl || '').trim();
    const cleanBannerUrl = (settings.bannerImageUrl || '').trim();
    const cleanGallery = Array.isArray(settings.galleryImages)
      ? settings.galleryImages.slice(0, MAX_GALLERY_PHOTOS)
      : [];
    const cleanHomeTitle = settings.homeTitle.trim();
    const cleanHomeDescription = settings.homeDescription.trim();
    const cleanAddress = settings.fullAddress.trim();
    const whatsappInternational = toInternationalWhatsApp(settings.whatsappPhone);
    const instagram = parseInstagram(settings.instagram);
    const facebook = parseFacebook(settings.facebook);
    const cleanMapsUrl = normalizeHttpUrl(settings.googleMapsUrl);

    // Atualiza exclusivamente as colunas autorizadas pelo GRANT de security_patch.sql
    const updatePayload = {
      name: cleanName,
      slogan: cleanHomeTitle,
      home_title: cleanHomeTitle,
      home_description: cleanHomeDescription,
      logo_url: cleanLogoUrl,
      logo_text: computeInitials(cleanName),
      banner_image_url: cleanBannerUrl,
      gallery_images: cleanGallery,
      full_address: cleanAddress,
      neighborhood_and_city: '',
      whatsapp_phone: whatsappInternational,
      whatsapp_message: `Olá! Gostaria de informações sobre horários disponíveis na ${cleanName}.`,
      instagram: instagram.username || settings.instagram.trim(),
      instagram_url: instagram.url,
      facebook: facebook.label || settings.facebook.trim(),
      facebook_url: facebook.url,
      google_maps_url: cleanMapsUrl,
      maps_query: cleanAddress,
    };

    try {
      const { data, error } = await supabase
        .from('barbershops')
        .update(updatePayload)
        .eq('id', targetId)
        .select(
          'id, name, slogan, home_title, home_description, logo_url, logo_text, banner_image_url, gallery_images, full_address, neighborhood_and_city, whatsapp_phone, whatsapp_message, instagram, instagram_url, facebook, facebook_url, google_maps_url, maps_query, timezone, updated_at'
        )
        .single();

      if (error || !data) {
        console.error('[SiteConfig] Erro ao salvar em public.barbershops:', error);
        return {
          success: false,
          error: translateSaveError(error),
        };
      }

      const saved = mapBarbershopRow(data as BarbershopRow);
      this.cacheByShop.set(targetId, saved);
      this.emitUpdated(targetId);

      // Remove do Storage imagens antigas substituídas ou excluídas (somente URLs gerenciadas)
      if (previous) {
        const urlsToCleanup: string[] = [];
        if (previous.logoUrl && previous.logoUrl !== saved.logoUrl) {
          urlsToCleanup.push(previous.logoUrl);
        }
        if (previous.bannerImageUrl && previous.bannerImageUrl !== saved.bannerImageUrl) {
          urlsToCleanup.push(previous.bannerImageUrl);
        }
        const nextGalleryUrls = new Set(saved.galleryImages.map((g) => g.url));
        for (const oldItem of previous.galleryImages) {
          if (oldItem.url && !nextGalleryUrls.has(oldItem.url)) {
            urlsToCleanup.push(oldItem.url);
          }
        }
        urlsToCleanup.forEach((url) => {
          void storageService.removeManagedImageByUrl(url);
        });
      }

      return { success: true, settings: saved };
    } catch (err: any) {
      console.error('[SiteConfig] Falha de conexão ao salvar barbearia:', err);
      return {
        success: false,
        error: translateSaveError(err),
      };
    }
  }

  /**
   * Envia logo, banner ou foto de galeria diretamente para o Supabase Storage (barbershop-media).
   */
  public async uploadImage(
    file: File,
    preset: ImageUploadPreset,
    barbershopId: string = DEFAULT_BARBERSHOP_ID
  ): Promise<ImageValidationResult> {
    const res = await storageService.uploadBarbershopImage(barbershopId, file, preset);
    if (!res.valid || !res.url) {
      return {
        valid: false,
        error: res.error || 'Não foi possível enviar a imagem.',
      };
    }
    return {
      valid: true,
      url: res.url,
      dataUrl: res.url,
    };
  }

  public formatPhoneInput(raw: string): string {
    return formatPhoneBR(raw);
  }

  /**
   * Retorna a configuração centralizada da barbearia para o site público e modais,
   * combinando os dados reais de public.barbershops com os profissionais reais de public.barbers.
   */
  public getMergedBarbershopConfig(
    barbershopId: string = DEFAULT_BARBERSHOP_ID,
    teamOverride?: TeamMember[]
  ): BarbershopConfig {
    const s = this.getSettings(barbershopId);
    const instagram = parseInstagram(s.instagram);
    const facebook = parseFacebook(s.facebook);
    const whatsappDigits = toInternationalWhatsApp(s.whatsappPhone);
    const formattedPhone = formatPhoneBR(s.whatsappPhone);
    const cleanMapsUrl = normalizeHttpUrl(s.googleMapsUrl);
    const activeTeam =
      teamOverride !== undefined ? teamOverride : barbersService.getCachedBarbers(barbershopId);
    const primaryBarberId = activeTeam[0]?.id;
    const syncedSchedule =
      (primaryBarberId && scheduleService.toPublicBusinessSchedule(primaryBarberId)) ||
      barbershopData.schedule;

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
      schedule: syncedSchedule,
      team: activeTeam,
      contact: {
        ...barbershopData.contact,
        address: s.fullAddress || barbershopData.contact.address,
        neighborhoodAndCity: s.fullAddress ? '' : barbershopData.contact.neighborhoodAndCity,
        phone:
          whatsappDigits.startsWith('55') && whatsappDigits.length > 11
            ? whatsappDigits.slice(2)
            : whatsappDigits,
        phoneFormatted: formattedPhone,
        whatsappNumber: whatsappDigits,
        whatsappMessage: `Olá! Gostaria de informações sobre horários disponíveis na ${
          s.name || barbershopData.name
        }.`,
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
