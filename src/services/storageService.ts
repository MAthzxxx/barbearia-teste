import { supabase, isSupabaseConfigured } from '../utils/supabase';

export const MEDIA_BUCKET = 'barbershop-media';
export const MAX_IMAGE_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
export const ALLOWED_IMAGE_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

export type BarbershopImagePreset = 'logo' | 'banner' | 'gallery';
export type BarberImageFolder = 'profile' | 'services';

export interface StorageUploadResult {
  valid: boolean;
  url?: string;
  path?: string;
  error?: string;
}

const PRESET_BOUNDS: Record<
  BarbershopImagePreset | BarberImageFolder,
  { maxWidth: number; maxHeight: number; quality: number }
> = {
  logo: { maxWidth: 512, maxHeight: 512, quality: 0.9 },
  banner: { maxWidth: 1600, maxHeight: 900, quality: 0.86 },
  gallery: { maxWidth: 1200, maxHeight: 900, quality: 0.85 },
  profile: { maxWidth: 600, maxHeight: 600, quality: 0.88 },
  services: { maxWidth: 800, maxHeight: 800, quality: 0.86 },
};

function sanitizePathSegment(value: string): string {
  return String(value || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '');
}

function loadImageFromFile(file: File): Promise<{ img: HTMLImageElement; objectUrl: string }> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve({ img, objectUrl });
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Arquivo de imagem corrompido ou formato não suportado.'));
    };
    img.src = objectUrl;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, mimeType: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

function extensionForMime(mimeType: string): string {
  if (mimeType === 'image/png') return 'png';
  if (mimeType === 'image/webp') return 'webp';
  return 'jpg';
}

function translateStorageError(error: { message?: string; statusCode?: string | number } | null): string {
  if (!error) {
    return 'Não foi possível enviar a imagem. Tente novamente.';
  }

  const msg = String(error.message || '').toLowerCase();
  const status = String(error.statusCode || '');

  if (status === '403' || msg.includes('row-level security') || msg.includes('not authorized') || msg.includes('permission')) {
    return 'Você não tem permissão para enviar imagens nesta pasta. Verifique sua sessão.';
  }

  if (status === '413' || msg.includes('payload too large') || msg.includes('exceeded the maximum allowed size')) {
    return 'A imagem ultrapassa o limite máximo permitido de 5 MB.';
  }

  if (msg.includes('mime type') || msg.includes('invalid file type')) {
    return 'Formato de imagem não suportado. Utilize JPG, PNG ou WebP.';
  }

  if (msg.includes('failed to fetch') || msg.includes('network') || msg.includes('load failed')) {
    return 'Sem conexão com o Supabase Storage. Verifique sua internet e tente novamente.';
  }

  return 'Não foi possível salvar a imagem no Supabase Storage. Tente novamente.';
}

async function optimizeImageToBlob(
  file: File,
  preset: BarbershopImagePreset | BarberImageFolder
): Promise<{ blob: Blob; contentType: string }> {
  const { img, objectUrl } = await loadImageFromFile(file);
  try {
    const { maxWidth, maxHeight, quality } = PRESET_BOUNDS[preset];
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
      return { blob: file, contentType: file.type };
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

    // Preserva transparência em PNG para logo; otimiza demais em WebP/JPEG
    const preferredMime =
      preset === 'logo' && file.type === 'image/png' ? 'image/png' : 'image/webp';

    let blob = await canvasToBlob(canvas, preferredMime, quality);
    let contentType = preferredMime;

    if (!blob || !ALLOWED_IMAGE_MIME_TYPES.includes(blob.type)) {
      blob = await canvasToBlob(canvas, 'image/jpeg', quality);
      contentType = 'image/jpeg';
    }

    if (!blob) {
      return { blob: file, contentType: file.type };
    }

    if (blob.size > MAX_IMAGE_FILE_SIZE_BYTES) {
      const smallerBlob = await canvasToBlob(canvas, 'image/jpeg', 0.78);
      if (smallerBlob && smallerBlob.size <= MAX_IMAGE_FILE_SIZE_BYTES) {
        return { blob: smallerBlob, contentType: 'image/jpeg' };
      }
    }

    return { blob, contentType: blob.type || contentType };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function validateImageFile(file: File): string | null {
  if (!ALLOWED_IMAGE_MIME_TYPES.includes(file.type)) {
    return 'Formato inválido. Envie imagens em JPG, PNG ou WebP.';
  }
  if (file.size > MAX_IMAGE_FILE_SIZE_BYTES) {
    return 'Arquivo muito grande. O tamanho máximo permitido é 5 MB por imagem.';
  }
  return null;
}

class StorageService {
  /**
   * Extrai o path interno do bucket barbershop-media a partir de uma URL pública gerenciada.
   */
  public extractManagedObjectPath(publicUrl: string): string | null {
    const clean = String(publicUrl || '').trim();
    if (!clean) return null;
    const marker = `/storage/v1/object/public/${MEDIA_BUCKET}/`;
    const idx = clean.indexOf(marker);
    if (idx === -1) return null;
    const rawPath = clean.slice(idx + marker.length).split('?')[0];
    if (!rawPath || rawPath.includes('..')) return null;
    try {
      return decodeURIComponent(rawPath);
    } catch {
      return rawPath;
    }
  }

  /**
   * Envia imagem da barbearia (logo, banner ou galeria) para:
   * barbershop-media/barbershops/<barbershopId>/<preset>/<arquivo>
   * Permitido pelo RLS exclusivamente para o proprietário (is_owner = true).
   */
  public async uploadBarbershopImage(
    barbershopId: string,
    file: File,
    preset: BarbershopImagePreset
  ): Promise<StorageUploadResult> {
    const validationError = validateImageFile(file);
    if (validationError) {
      return { valid: false, error: validationError };
    }

    if (!isSupabaseConfigured || !supabase) {
      return {
        valid: false,
        error: 'Supabase Storage não configurado neste ambiente.',
      };
    }

    const safeShopId = sanitizePathSegment(barbershopId);
    if (!safeShopId) {
      return { valid: false, error: 'Identificador da barbearia inválido.' };
    }

    return this.uploadOptimizedFile(file, preset, `barbershops/${safeShopId}/${preset}`);
  }

  /**
   * Envia foto do profissional (perfil ou serviço) para:
   * barbershop-media/barbers/<barberId>/<folder>/<arquivo>
   * Permitido pelo RLS exclusivamente para o próprio barbeiro autenticado.
   */
  public async uploadBarberImage(
    barberId: string,
    file: File,
    folder: BarberImageFolder = 'profile'
  ): Promise<StorageUploadResult> {
    const validationError = validateImageFile(file);
    if (validationError) {
      return { valid: false, error: validationError };
    }

    if (!isSupabaseConfigured || !supabase) {
      return {
        valid: false,
        error: 'Supabase Storage não configurado neste ambiente.',
      };
    }

    const safeBarberId = sanitizePathSegment(barberId);
    if (!safeBarberId) {
      return { valid: false, error: 'Identificador do profissional inválido.' };
    }

    return this.uploadOptimizedFile(file, folder, `barbers/${safeBarberId}/${folder}`);
  }

  private async uploadOptimizedFile(
    file: File,
    preset: BarbershopImagePreset | BarberImageFolder,
    folderPrefix: string
  ): Promise<StorageUploadResult> {
    if (!supabase) {
      return { valid: false, error: 'Cliente Supabase indisponível.' };
    }

    try {
      const { blob, contentType } = await optimizeImageToBlob(file, preset);
      if (blob.size > MAX_IMAGE_FILE_SIZE_BYTES) {
        return {
          valid: false,
          error: 'Arquivo muito grande após otimização. Envie uma imagem menor que 5 MB.',
        };
      }

      const ext = extensionForMime(contentType);
      const uniqueName = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
      const objectPath = `${folderPrefix}/${uniqueName}`;

      const { error: uploadError } = await supabase.storage
        .from(MEDIA_BUCKET)
        .upload(objectPath, blob, {
          contentType,
          cacheControl: '3600',
          upsert: false,
        });

      if (uploadError) {
        console.error('[StorageService] Erro no upload:', uploadError);
        return {
          valid: false,
          error: translateStorageError(uploadError as any),
        };
      }

      const { data: urlData } = supabase.storage
        .from(MEDIA_BUCKET)
        .getPublicUrl(objectPath);

      if (!urlData?.publicUrl) {
        return {
          valid: false,
          error: 'A imagem foi enviada, mas não foi possível obter a URL pública.',
        };
      }

      return {
        valid: true,
        url: urlData.publicUrl,
        path: objectPath,
      };
    } catch (err: any) {
      console.error('[StorageService] Falha ao processar/enviar imagem:', err);
      return {
        valid: false,
        error: err?.message || 'Não foi possível processar e enviar a imagem.',
      };
    }
  }

  /**
   * Remove silenciosamente um arquivo gerenciado antigo do bucket barbershop-media.
   * Nunca remove URLs externas (como imagens padrão Unsplash).
   */
  public async removeManagedImageByUrl(publicUrl: string): Promise<void> {
    if (!supabase) return;
    const objectPath = this.extractManagedObjectPath(publicUrl);
    if (!objectPath) return;

    try {
      const { error } = await supabase.storage.from(MEDIA_BUCKET).remove([objectPath]);
      if (error) {
        console.warn('[StorageService] Aviso ao remover imagem antiga:', error.message);
      }
    } catch (err) {
      console.warn('[StorageService] Falha ao remover imagem antiga:', err);
    }
  }
}

export const storageService = new StorageService();
