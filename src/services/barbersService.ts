import { TeamMember } from '../data/barbershopData';
import { supabase, isSupabaseConfigured } from '../utils/supabase';
import type { AdminUser } from './authService';
import { storageService, StorageUploadResult } from './storageService';

export const BARBERS_UPDATED_EVENT = 'barberstudio_barbers_updated';

interface PublicBarberRow {
  id: string;
  barbershop_id: string;
  name: string;
  role: string;
  bio: string;
  image_url: string;
}

export interface UpdateBarberProfileDTO {
  name?: string;
  role?: string;
  bio?: string;
  imageUrl?: string;
}

function mapPublicBarberRow(row: PublicBarberRow): TeamMember {
  return {
    id: row.id,
    name: row.name,
    role: row.role || 'Barbeiro',
    bio: row.bio || '',
    imageUrl: row.image_url || '',
  };
}

class BarbersService {
  private cacheByShop = new Map<string, TeamMember[]>();
  private inFlightByShop = new Map<string, Promise<{ barbers: TeamMember[]; error?: string }>>();

  private emitUpdated(barbershopId: string): void {
    if (typeof window === 'undefined') return;
    window.dispatchEvent(
      new CustomEvent(BARBERS_UPDATED_EVENT, {
        detail: { barbershopId },
      })
    );
  }

  /**
   * Retorna os profissionais ativos já carregados em memória para a barbearia.
   * Não utiliza localStorage nem lista fixa hardcoded como fonte definitiva.
   */
  public getCachedBarbers(barbershopId: string = 'barber-studio'): TeamMember[] {
    return this.cacheByShop.get(barbershopId) || [];
  }

  /**
   * Carrega os profissionais ativos diretamente do Supabase via RPC segura get_public_barbers
   * (compatível com anon e authenticated, sem expor email, auth_user_id ou is_owner).
   */
  public async fetchPublicBarbers(
    barbershopId: string = 'barber-studio',
    forceRefresh: boolean = false
  ): Promise<{ barbers: TeamMember[]; error?: string }> {
    if (!isSupabaseConfigured || !supabase) {
      return {
        barbers: this.getCachedBarbers(barbershopId),
        error: 'Conexão com o Supabase não configurada.',
      };
    }

    if (!forceRefresh) {
      const existing = this.inFlightByShop.get(barbershopId);
      if (existing) return existing;
    }

    const request = (async (): Promise<{ barbers: TeamMember[]; error?: string }> => {
      try {
        const { data, error } = await supabase.rpc('get_public_barbers', {
          p_barbershop_id: barbershopId,
        });

        if (error) {
          console.error('[BarbersService] Erro ao carregar profissionais do Supabase:', error);
          return {
            barbers: this.getCachedBarbers(barbershopId),
            error: 'Não foi possível carregar os profissionais no momento. Tente novamente.',
          };
        }

        const list = Array.isArray(data)
          ? (data as PublicBarberRow[]).map(mapPublicBarberRow)
          : [];

        this.cacheByShop.set(barbershopId, list);
        this.emitUpdated(barbershopId);
        return { barbers: list };
      } catch (err) {
        console.error('[BarbersService] Falha de conexão ao buscar profissionais:', err);
        return {
          barbers: this.getCachedBarbers(barbershopId),
          error: 'Erro de conexão ao carregar a equipe. Verifique sua internet.',
        };
      } finally {
        this.inFlightByShop.delete(barbershopId);
      }
    })();

    this.inFlightByShop.set(barbershopId, request);
    return request;
  }

  /**
   * Envia a foto de perfil do próprio barbeiro autenticado para o Supabase Storage
   * (barbershop-media/barbers/<barberId>/profile/...).
   */
  public async uploadOwnPhoto(currentUser: AdminUser, file: File): Promise<StorageUploadResult> {
    if (!currentUser?.barberId) {
      return { valid: false, error: 'Sessão de profissional inválida.' };
    }
    return storageService.uploadBarberImage(currentUser.barberId, file, 'profile');
  }

  /**
   * Atualiza exclusivamente os campos visuais permitidos do próprio perfil do barbeiro
   * (name, role, bio, image_url), respeitando o RLS e a trigger de proteção do banco.
   */
  public async updateOwnProfile(
    currentUser: AdminUser,
    updates: UpdateBarberProfileDTO
  ): Promise<{ success: boolean; barber?: TeamMember; error?: string }> {
    if (!isSupabaseConfigured || !supabase) {
      return { success: false, error: 'Conexão com o Supabase não configurada.' };
    }

    if (!currentUser?.authUserId || !currentUser?.barberId) {
      return { success: false, error: 'Sessão de profissional inválida. Faça login novamente.' };
    }

    const payload: Record<string, string> = {};
    if (updates.name !== undefined) {
      const cleanName = updates.name.trim();
      if (!cleanName) {
        return { success: false, error: 'Informe o nome do profissional.' };
      }
      payload.name = cleanName;
    }
    if (updates.role !== undefined) {
      payload.role = updates.role.trim() || 'Barbeiro';
    }
    if (updates.bio !== undefined) {
      payload.bio = updates.bio.trim();
    }
    if (updates.imageUrl !== undefined) {
      payload.image_url = updates.imageUrl.trim();
    }

    if (Object.keys(payload).length === 0) {
      return { success: true };
    }

    const previousImageUrl = currentUser.imageUrl;

    try {
      const { data, error } = await supabase
        .from('barbers')
        .update(payload)
        .eq('auth_user_id', currentUser.authUserId)
        .select('id, barbershop_id, name, role, bio, image_url')
        .single();

      if (error || !data) {
        console.error('[BarbersService] Erro ao atualizar perfil do barbeiro:', error);
        return {
          success: false,
          error: 'Não foi possível salvar os dados do profissional. Verifique sua sessão e tente novamente.',
        };
      }

      if (
        updates.imageUrl !== undefined &&
        previousImageUrl &&
        previousImageUrl !== updates.imageUrl
      ) {
        void storageService.removeManagedImageByUrl(previousImageUrl);
      }

      const updated = mapPublicBarberRow(data as PublicBarberRow);
      await this.fetchPublicBarbers(currentUser.barbershopId || 'barber-studio', true);

      return { success: true, barber: updated };
    } catch (err) {
      console.error('[BarbersService] Falha de conexão ao atualizar perfil:', err);
      return {
        success: false,
        error: 'Erro de conexão ao salvar o perfil. Tente novamente.',
      };
    }
  }
}

export const barbersService = new BarbersService();
