import type { RealtimeChannel } from '@supabase/supabase-js';
import { ServiceItem, barbershopData } from '../data/barbershopData';
import { supabase, isSupabaseConfigured } from '../utils/supabase';
import { AdminUser, authService } from './authService';
import { storageService, StorageUploadResult } from './storageService';
import { barbersService } from './barbersService';
import { DEFAULT_BARBERSHOP_ID } from './siteConfigService';

export const SERVICES_UPDATED_EVENT = 'barberstudio_services_updated';

export interface BarberServiceItem extends ServiceItem {
  active: boolean; // Ativo para agendamento ou desativado temporariamente
  barberId: string; // Dono do serviço
  barbershopId: string;
  sortOrder: number;
  updatedAt?: string;
}

interface BarberServiceRow {
  id: string;
  barber_id: string;
  barbershop_id: string;
  name: string;
  description: string;
  price: number | string;
  price_display: string;
  duration_minutes: number | string;
  duration_display: string;
  image_url: string;
  is_popular: boolean;
  active: boolean;
  sort_order: number;
  updated_at: string;
}

export interface CreateBarberServiceDTO {
  name: string;
  description: string;
  price: number;
  durationMinutes: number;
  imageUrl: string;
  isPopular?: boolean;
}

export interface UpdateBarberServiceDTO {
  name?: string;
  description?: string;
  price?: number;
  durationMinutes?: number;
  imageUrl?: string;
  isPopular?: boolean;
  active?: boolean;
  sortOrder?: number;
}

function formatPriceDisplay(price: number): string {
  return `R$ ${price.toFixed(2).replace('.', ',')}`;
}

function formatDurationDisplay(minutes: number): string {
  return `${minutes} min`;
}

function mapServiceRow(row: BarberServiceRow): BarberServiceItem {
  const numericPrice = Number(row.price);
  const safePrice = Number.isFinite(numericPrice) && numericPrice >= 0 ? numericPrice : 0;
  const numericDuration = Number(row.duration_minutes);
  const safeDuration =
    Number.isFinite(numericDuration) && numericDuration >= 5 ? Math.round(numericDuration) : 30;

  return {
    id: row.id,
    barberId: row.barber_id,
    barbershopId: row.barbershop_id || DEFAULT_BARBERSHOP_ID,
    name: row.name,
    description: row.description || '',
    price: safePrice,
    priceDisplay: row.price_display || formatPriceDisplay(safePrice),
    durationMinutes: safeDuration,
    durationDisplay: row.duration_display || formatDurationDisplay(safeDuration),
    imageUrl: row.image_url || barbershopData.services[0].imageUrl,
    isPopular: row.is_popular === true,
    active: row.active === true,
    sortOrder: Number.isFinite(Number(row.sort_order)) ? Number(row.sort_order) : 0,
    updatedAt: row.updated_at || '',
  };
}

function translateServiceDbError(error: { code?: string; message?: string } | null): string {
  if (!error) {
    return 'Não foi possível concluir a operação no catálogo de serviços. Tente novamente.';
  }

  const code = String(error.code || '');
  const msg = String(error.message || '').toLowerCase();

  if (code === '42501' || msg.includes('row-level security') || msg.includes('permission denied')) {
    return 'Você só tem permissão para gerenciar os seus próprios serviços.';
  }

  if (code === '23514' || msg.includes('check constraint')) {
    return 'Verifique os valores informados: o preço não pode ser negativo e a duração deve estar entre 5 e 480 minutos.';
  }

  if (msg.includes('failed to fetch') || msg.includes('network') || msg.includes('load failed')) {
    return 'Sem conexão com o banco de dados. Verifique sua internet e tente novamente.';
  }

  return 'Erro ao salvar alterações do serviço no Supabase. Tente novamente em instantes.';
}

const SERVICE_SELECT_COLUMNS =
  'id, barber_id, barbershop_id, name, description, price, price_display, duration_minutes, duration_display, image_url, is_popular, active, sort_order, updated_at';

class ServicesService {
  private byBarberCache = new Map<string, BarberServiceItem[]>();
  private publicByShopCache = new Map<string, BarberServiceItem[]>();
  private inFlightByBarber = new Map<
    string,
    Promise<{ services: BarberServiceItem[]; error?: string }>
  >();
  private inFlightPublic = new Map<
    string,
    Promise<{ services: ServiceItem[]; error?: string }>
  >();
  private realtimeChannels = new Map<string, RealtimeChannel>();

  private emitUpdated(detail: { barberId?: string; barbershopId?: string }): void {
    if (typeof window === 'undefined') return;
    window.dispatchEvent(new CustomEvent(SERVICES_UPDATED_EVENT, { detail }));
  }

  private syncPublicCacheFromBarber(
    barbershopId: string,
    barberId: string,
    barberServices: BarberServiceItem[]
  ): void {
    const existingPublic = this.publicByShopCache.get(barbershopId) || [];
    const otherBarbers = existingPublic.filter((s) => s.barberId !== barberId);
    const activeForBarber = barberServices.filter((s) => s.active);
    this.publicByShopCache.set(barbershopId, [...activeForBarber, ...otherBarbers]);
  }

  /**
   * Retorna os serviços já carregados em memória para um barbeiro individual.
   * Não utiliza localStorage como fonte definitiva.
   */
  public getServicesByBarber(barberId: string): BarberServiceItem[] {
    return this.byBarberCache.get(barberId) || [];
  }

  /**
   * Carrega todos os serviços (ativos e inativos) do profissional diretamente de public.barber_services.
   */
  public async fetchServicesByBarber(
    barberId: string,
    forceRefresh: boolean = false
  ): Promise<{ services: BarberServiceItem[]; error?: string }> {
    if (!barberId) {
      return { services: [] };
    }

    if (!isSupabaseConfigured || !supabase) {
      return {
        services: this.getServicesByBarber(barberId),
        error: 'Conexão com o Supabase não configurada.',
      };
    }

    if (!forceRefresh) {
      const pending = this.inFlightByBarber.get(barberId);
      if (pending) return pending;
    }

    const request = (async (): Promise<{ services: BarberServiceItem[]; error?: string }> => {
      try {
        const { data, error } = await supabase
          .from('barber_services')
          .select(SERVICE_SELECT_COLUMNS)
          .eq('barber_id', barberId)
          .order('sort_order', { ascending: true })
          .order('created_at', { ascending: false });

        if (error) {
          console.error(`[ServicesService] Erro ao carregar serviços de ${barberId}:`, error);
          return {
            services: this.getServicesByBarber(barberId),
            error: 'Não foi possível carregar seus serviços do banco de dados.',
          };
        }

        const mapped = Array.isArray(data)
          ? (data as BarberServiceRow[]).map(mapServiceRow)
          : [];

        this.byBarberCache.set(barberId, mapped);
        const shopId = mapped[0]?.barbershopId || DEFAULT_BARBERSHOP_ID;
        this.syncPublicCacheFromBarber(shopId, barberId, mapped);
        this.emitUpdated({ barberId, barbershopId: shopId });
        return { services: mapped };
      } catch (err) {
        console.error(`[ServicesService] Falha de conexão ao buscar serviços de ${barberId}:`, err);
        return {
          services: this.getServicesByBarber(barberId),
          error: 'Erro de conexão ao carregar serviços. Verifique sua internet.',
        };
      } finally {
        this.inFlightByBarber.delete(barberId);
      }
    })();

    this.inFlightByBarber.set(barberId, request);
    return request;
  }

  /**
   * Carrega todos os serviços ativos da barbearia para o site público e fluxo de agendamento.
   */
  public async fetchPublicServices(
    barbershopId: string = DEFAULT_BARBERSHOP_ID,
    forceRefresh: boolean = false
  ): Promise<{ services: ServiceItem[]; error?: string }> {
    if (!isSupabaseConfigured || !supabase) {
      return {
        services: this.getPublicActiveServices(barbershopId),
        error: 'Conexão com o Supabase não configurada.',
      };
    }

    if (!forceRefresh) {
      const pending = this.inFlightPublic.get(barbershopId);
      if (pending) return pending;
    }

    const request = (async (): Promise<{ services: ServiceItem[]; error?: string }> => {
      try {
        const { data, error } = await supabase
          .from('barber_services')
          .select(SERVICE_SELECT_COLUMNS)
          .eq('barbershop_id', barbershopId)
          .eq('active', true)
          .order('sort_order', { ascending: true })
          .order('created_at', { ascending: false });

        if (error) {
          console.error('[ServicesService] Erro ao carregar serviços públicos:', error);
          return {
            services: this.getPublicActiveServices(barbershopId),
            error: 'Não foi possível carregar o catálogo de serviços no momento.',
          };
        }

        const mapped = Array.isArray(data)
          ? (data as BarberServiceRow[]).map(mapServiceRow)
          : [];

        this.publicByShopCache.set(barbershopId, mapped);
        this.emitUpdated({ barbershopId });
        return { services: this.getPublicActiveServices(barbershopId) };
      } catch (err) {
        console.error('[ServicesService] Falha de conexão ao carregar serviços públicos:', err);
        return {
          services: this.getPublicActiveServices(barbershopId),
          error: 'Erro de conexão ao carregar o catálogo de serviços.',
        };
      } finally {
        this.inFlightPublic.delete(barbershopId);
      }
    })();

    this.inFlightPublic.set(barbershopId, request);
    return request;
  }

  /**
   * Inscreve-se em alterações em tempo real (Supabase Realtime) da tabela public.barber_services.
   */
  public subscribeRealtime(barbershopId: string = DEFAULT_BARBERSHOP_ID): () => void {
    if (!isSupabaseConfigured || !supabase) {
      return () => {};
    }

    if (this.realtimeChannels.has(barbershopId)) {
      return () => {};
    }

    const channel = supabase
      .channel(`barber-services-live-${barbershopId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'barber_services',
          filter: `barbershop_id=eq.${barbershopId}`,
        },
        () => {
          void this.fetchPublicServices(barbershopId, true);
          const loggedBarber = authService.getUser();
          if (loggedBarber?.barberId) {
            void this.fetchServicesByBarber(loggedBarber.barberId, true);
          }
        }
      )
      .subscribe();

    this.realtimeChannels.set(barbershopId, channel);

    return () => {
      const active = this.realtimeChannels.get(barbershopId);
      if (active && supabase) {
        this.realtimeChannels.delete(barbershopId);
        void supabase.removeChannel(active);
      }
    };
  }

  /**
   * Envia a imagem do serviço diretamente para o Supabase Storage:
   * barbershop-media/barbers/<barberId>/services/<arquivo>
   */
  public async uploadServiceImage(barberId: string, file: File): Promise<StorageUploadResult> {
    return storageService.uploadBarberImage(barberId, file, 'services');
  }

  /**
   * Cadastra um novo serviço exclusivo do profissional autenticado em public.barber_services.
   */
  public async addService(
    currentUser: AdminUser,
    data: CreateBarberServiceDTO
  ): Promise<{ success: boolean; service?: BarberServiceItem; error?: string }> {
    if (!isSupabaseConfigured || !supabase) {
      return { success: false, error: 'Conexão com o Supabase não configurada.' };
    }

    if (!currentUser?.barberId) {
      return { success: false, error: 'Sessão de profissional inválida.' };
    }

    const cleanName = data.name.trim();
    if (!cleanName) {
      return { success: false, error: 'Informe o nome do serviço.' };
    }

    const price = Number(data.price);
    const durationMinutes = Math.round(Number(data.durationMinutes));

    if (!Number.isFinite(price) || price < 0) {
      return { success: false, error: 'Informe um preço válido (maior ou igual a zero).' };
    }

    if (!Number.isFinite(durationMinutes) || durationMinutes < 5 || durationMinutes > 480) {
      return { success: false, error: 'A duração deve estar entre 5 e 480 minutos.' };
    }

    const barbershopId = currentUser.barbershopId || DEFAULT_BARBERSHOP_ID;
    const id = `srv_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const insertPayload = {
      id,
      barber_id: currentUser.barberId,
      barbershop_id: barbershopId,
      name: cleanName,
      description: (data.description || '').trim(),
      price: Number(price.toFixed(2)),
      price_display: formatPriceDisplay(price),
      duration_minutes: durationMinutes,
      duration_display: formatDurationDisplay(durationMinutes),
      image_url: (data.imageUrl || '').trim() || barbershopData.services[0].imageUrl,
      is_popular: Boolean(data.isPopular),
      active: true,
      sort_order: 0,
    };

    try {
      const { data: inserted, error } = await supabase
        .from('barber_services')
        .insert(insertPayload)
        .select(SERVICE_SELECT_COLUMNS)
        .single();

      if (error || !inserted) {
        console.error('[ServicesService] Erro ao cadastrar serviço:', error);
        return { success: false, error: translateServiceDbError(error) };
      }

      const created = mapServiceRow(inserted as BarberServiceRow);
      const nextList = [created, ...this.getServicesByBarber(currentUser.barberId)];
      this.byBarberCache.set(currentUser.barberId, nextList);
      this.syncPublicCacheFromBarber(barbershopId, currentUser.barberId, nextList);
      this.emitUpdated({ barberId: currentUser.barberId, barbershopId });

      return { success: true, service: created };
    } catch (err: any) {
      console.error('[ServicesService] Falha de conexão ao cadastrar serviço:', err);
      return { success: false, error: translateServiceDbError(err) };
    }
  }

  /**
   * Atualiza um serviço do profissional autenticado em public.barber_services.
   * Agendamentos anteriores preservam seus snapshots originais de preço e duração.
   */
  public async updateService(
    currentUser: AdminUser,
    serviceId: string,
    updates: UpdateBarberServiceDTO
  ): Promise<{ success: boolean; service?: BarberServiceItem; error?: string }> {
    if (!isSupabaseConfigured || !supabase) {
      return { success: false, error: 'Conexão com o Supabase não configurada.' };
    }

    if (!currentUser?.barberId) {
      return { success: false, error: 'Sessão de profissional inválida.' };
    }

    const currentList = this.getServicesByBarber(currentUser.barberId);
    const existing = currentList.find((s) => s.id === serviceId);

    const updatePayload: Record<string, unknown> = {};

    if (updates.name !== undefined) {
      const cleanName = updates.name.trim();
      if (!cleanName) {
        return { success: false, error: 'Informe o nome do serviço.' };
      }
      updatePayload.name = cleanName;
    }

    if (updates.description !== undefined) {
      updatePayload.description = updates.description.trim();
    }

    if (updates.price !== undefined) {
      const price = Number(updates.price);
      if (!Number.isFinite(price) || price < 0) {
        return { success: false, error: 'Informe um preço válido (maior ou igual a zero).' };
      }
      updatePayload.price = Number(price.toFixed(2));
      updatePayload.price_display = formatPriceDisplay(price);
    }

    if (updates.durationMinutes !== undefined) {
      const duration = Math.round(Number(updates.durationMinutes));
      if (!Number.isFinite(duration) || duration < 5 || duration > 480) {
        return { success: false, error: 'A duração deve estar entre 5 e 480 minutos.' };
      }
      updatePayload.duration_minutes = duration;
      updatePayload.duration_display = formatDurationDisplay(duration);
    }

    if (updates.imageUrl !== undefined) {
      updatePayload.image_url = updates.imageUrl.trim() || barbershopData.services[0].imageUrl;
    }

    if (updates.isPopular !== undefined) {
      updatePayload.is_popular = Boolean(updates.isPopular);
    }

    if (updates.active !== undefined) {
      updatePayload.active = Boolean(updates.active);
    }

    if (updates.sortOrder !== undefined) {
      updatePayload.sort_order = Math.round(Number(updates.sortOrder) || 0);
    }

    try {
      const { data: updatedRow, error } = await supabase
        .from('barber_services')
        .update(updatePayload)
        .eq('barber_id', currentUser.barberId)
        .eq('id', serviceId)
        .select(SERVICE_SELECT_COLUMNS)
        .single();

      if (error || !updatedRow) {
        console.error('[ServicesService] Erro ao atualizar serviço:', error);
        return { success: false, error: translateServiceDbError(error) };
      }

      const updated = mapServiceRow(updatedRow as BarberServiceRow);

      // Remove imagem antiga do Storage caso tenha sido substituída por outra
      if (
        existing?.imageUrl &&
        updates.imageUrl !== undefined &&
        existing.imageUrl !== updated.imageUrl
      ) {
        void storageService.removeManagedImageByUrl(existing.imageUrl);
      }

      const nextList = currentList.some((s) => s.id === serviceId)
        ? currentList.map((s) => (s.id === serviceId ? updated : s))
        : [updated, ...currentList];

      const barbershopId = currentUser.barbershopId || DEFAULT_BARBERSHOP_ID;
      this.byBarberCache.set(currentUser.barberId, nextList);
      this.syncPublicCacheFromBarber(barbershopId, currentUser.barberId, nextList);
      this.emitUpdated({ barberId: currentUser.barberId, barbershopId });

      return { success: true, service: updated };
    } catch (err: any) {
      console.error('[ServicesService] Falha de conexão ao atualizar serviço:', err);
      return { success: false, error: translateServiceDbError(err) };
    }
  }

  /**
   * Ativa ou desativa temporariamente um serviço no Supabase.
   */
  public async toggleActive(
    currentUser: AdminUser,
    service: BarberServiceItem
  ): Promise<{ success: boolean; service?: BarberServiceItem; error?: string }> {
    return this.updateService(currentUser, service.id, { active: !service.active });
  }

  /**
   * Exclui permanentemente um serviço do profissional autenticado em public.barber_services.
   * Agendamentos antigos permanecem intactos.
   */
  public async deleteService(
    currentUser: AdminUser,
    serviceId: string
  ): Promise<{ success: boolean; error?: string }> {
    if (!isSupabaseConfigured || !supabase) {
      return { success: false, error: 'Conexão com o Supabase não configurada.' };
    }

    if (!currentUser?.barberId) {
      return { success: false, error: 'Sessão de profissional inválida.' };
    }

    const currentList = this.getServicesByBarber(currentUser.barberId);
    const existing = currentList.find((s) => s.id === serviceId);

    try {
      const { error } = await supabase
        .from('barber_services')
        .delete()
        .eq('barber_id', currentUser.barberId)
        .eq('id', serviceId);

      if (error) {
        console.error('[ServicesService] Erro ao excluir serviço:', error);
        return { success: false, error: translateServiceDbError(error) };
      }

      if (existing?.imageUrl) {
        void storageService.removeManagedImageByUrl(existing.imageUrl);
      }

      const barbershopId = currentUser.barbershopId || DEFAULT_BARBERSHOP_ID;
      const nextList = currentList.filter((s) => s.id !== serviceId);
      this.byBarberCache.set(currentUser.barberId, nextList);
      this.syncPublicCacheFromBarber(barbershopId, currentUser.barberId, nextList);
      this.emitUpdated({ barberId: currentUser.barberId, barbershopId });

      return { success: true };
    } catch (err: any) {
      console.error('[ServicesService] Falha de conexão ao excluir serviço:', err);
      return { success: false, error: translateServiceDbError(err) };
    }
  }

  /**
   * Retorna a lista unificada de serviços ativos para a vitrine pública do cliente.
   * Agrupa serviços ativos de todos os profissionais carregados do Supabase.
   */
  public getPublicActiveServices(barbershopId: string = DEFAULT_BARBERSHOP_ID): ServiceItem[] {
    const activeRows = this.publicByShopCache.get(barbershopId) || [];
    const serviceMap = new Map<string, ServiceItem>();

    for (const s of activeRows) {
      if (!s.active) continue;
      if (!serviceMap.has(s.id)) {
        serviceMap.set(s.id, {
          id: s.id,
          name: s.name,
          description: s.description,
          price: s.price,
          priceDisplay: s.priceDisplay,
          durationMinutes: s.durationMinutes,
          durationDisplay: s.durationDisplay,
          imageUrl: s.imageUrl,
          isPopular: s.isPopular,
        });
      }
    }

    return Array.from(serviceMap.values());
  }

  /**
   * Verifica dinamicamente quais barbeiros ativos oferecem TODOS os serviços selecionados.
   */
  public getBarbersOfferingServices(
    selectedServiceIds: string[],
    barbershopId: string = DEFAULT_BARBERSHOP_ID
  ): string[] {
    const activeBarbers = barbersService.getCachedBarbers(barbershopId).map((b) => b.id);
    const activeRows = this.publicByShopCache.get(barbershopId) || [];

    const barberIdsSet = new Set<string>(activeBarbers);
    for (const row of activeRows) {
      if (row.active) barberIdsSet.add(row.barberId);
    }

    const allBarberIds = Array.from(barberIdsSet);

    if (selectedServiceIds.length === 0) {
      return allBarberIds;
    }

    const eligibleBarbers: string[] = [];

    for (const bId of allBarberIds) {
      const barberActiveIds = activeRows
        .filter((s) => s.barberId === bId && s.active)
        .map((s) => s.id);

      const offersAll = selectedServiceIds.every((srvId) => barberActiveIds.includes(srvId));
      if (offersAll) {
        eligibleBarbers.push(bId);
      }
    }

    return eligibleBarbers;
  }

  /**
   * Retorna o serviço específico de um barbeiro (com preço e duração próprios).
   */
  public getServiceForBarber(
    barberId: string,
    serviceId: string,
    barbershopId: string = DEFAULT_BARBERSHOP_ID
  ): BarberServiceItem | null {
    const ownList = this.byBarberCache.get(barberId);
    if (ownList) {
      const found = ownList.find((s) => s.id === serviceId);
      if (found) return found;
    }

    const publicList = this.publicByShopCache.get(barbershopId) || [];
    return publicList.find((s) => s.barberId === barberId && s.id === serviceId) || null;
  }
}

export const servicesService = new ServicesService();
