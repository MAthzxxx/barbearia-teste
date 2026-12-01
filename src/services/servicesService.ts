import { ServiceItem, barbershopData } from '../data/barbershopData';

export interface BarberServiceItem extends ServiceItem {
  active: boolean; // Ativo para agendamento ou desativado temporariamente
  barberId: string; // Dono do serviço
  updatedAt?: string;
}

const STORAGE_PREFIX = 'barberstudio_services_';

class ServicesService {
  private getStorageKey(barberId: string): string {
    return `${STORAGE_PREFIX}${barberId}_v1`;
  }

  /**
   * Retorna os serviços de um barbeiro individual.
   * Se for a primeira vez que o barbeiro acessa, clona os serviços base do barbershopData.
   */
  public getServicesByBarber(barberId: string): BarberServiceItem[] {
    try {
      const stored = localStorage.getItem(this.getStorageKey(barberId));
      if (stored) {
        return JSON.parse(stored);
      }
    } catch (e) {
      console.error(`Falha ao ler serviços do barbeiro ${barberId}:`, e);
    }

    // Inicializa com os serviços padrões vinculados a este barbeiro
    const initialServices: BarberServiceItem[] = barbershopData.services.map((s) => ({
      ...s,
      active: true,
      barberId,
      updatedAt: new Date().toISOString(),
    }));

    this.saveServices(barberId, initialServices);
    return initialServices;
  }

  /**
   * Salva a lista de serviços de um barbeiro individual.
   */
  public saveServices(barberId: string, services: BarberServiceItem[]): void {
    try {
      localStorage.setItem(this.getStorageKey(barberId), JSON.stringify(services));
      // Dispara evento customizado para sincronizar componentes abertos em tempo real
      window.dispatchEvent(new CustomEvent('barberstudio_services_updated', { detail: { barberId } }));
    } catch (e) {
      console.error(`Falha ao salvar serviços do barbeiro ${barberId}:`, e);
    }
  }

  /**
   * Adiciona um novo serviço para o barbeiro.
   */
  public addService(
    barberId: string,
    data: {
      name: string;
      description: string;
      price: number;
      durationMinutes: number;
      imageUrl: string;
      isPopular?: boolean;
    }
  ): BarberServiceItem {
    const services = this.getServicesByBarber(barberId);
    const id = `srv_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const priceDisplay = `R$ ${data.price.toFixed(2).replace('.', ',')}`;
    const durationDisplay = `${data.durationMinutes} min`;

    const newService: BarberServiceItem = {
      id,
      name: data.name.trim(),
      description: data.description.trim(),
      price: data.price,
      priceDisplay,
      durationMinutes: data.durationMinutes,
      durationDisplay,
      imageUrl: data.imageUrl || barbershopData.services[0].imageUrl,
      isPopular: !!data.isPopular,
      active: true,
      barberId,
      updatedAt: new Date().toISOString(),
    };

    services.unshift(newService);
    this.saveServices(barberId, services);
    return newService;
  }

  /**
   * Atualiza as informações de um serviço existente.
   */
  public updateService(
    barberId: string,
    serviceId: string,
    updates: Partial<Omit<BarberServiceItem, 'id' | 'barberId'>>
  ): boolean {
    const services = this.getServicesByBarber(barberId);
    const index = services.findIndex((s) => s.id === serviceId);
    if (index === -1) return false;

    const current = services[index];
    const newPrice = updates.price !== undefined ? updates.price : current.price;
    const newDuration = updates.durationMinutes !== undefined ? updates.durationMinutes : current.durationMinutes;

    services[index] = {
      ...current,
      ...updates,
      price: newPrice,
      priceDisplay: updates.price !== undefined ? `R$ ${newPrice.toFixed(2).replace('.', ',')}` : current.priceDisplay,
      durationMinutes: newDuration,
      durationDisplay: updates.durationMinutes !== undefined ? `${newDuration} min` : current.durationDisplay,
      updatedAt: new Date().toISOString(),
    };

    this.saveServices(barberId, services);
    return true;
  }

  /**
   * Ativa ou desativa temporariamente um serviço.
   */
  public toggleActive(barberId: string, serviceId: string): boolean {
    const services = this.getServicesByBarber(barberId);
    const item = services.find((s) => s.id === serviceId);
    if (!item) return false;

    item.active = !item.active;
    item.updatedAt = new Date().toISOString();
    this.saveServices(barberId, services);
    return true;
  }

  /**
   * Exclui um serviço permanentemente.
   */
  public deleteService(barberId: string, serviceId: string): boolean {
    const services = this.getServicesByBarber(barberId);
    const filtered = services.filter((s) => s.id !== serviceId);
    if (filtered.length === services.length) return false;

    this.saveServices(barberId, filtered);
    return true;
  }

  /**
   * Retorna a lista unificada de serviços ativos para a vitrine pública do cliente.
   * Agrupa serviços de todos os barbeiros ativos (Carlos e Rafael).
   * Se ambos oferecem o mesmo serviço, preserva os dados consistentes.
   */
  public getPublicActiveServices(): ServiceItem[] {
    const barberIds = ['carlos-silva', 'rafael-mendes'];
    const serviceMap = new Map<string, ServiceItem>();

    for (const bId of barberIds) {
      const bServices = this.getServicesByBarber(bId).filter((s) => s.active);
      for (const s of bServices) {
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
    }

    return Array.from(serviceMap.values());
  }

  /**
   * Verifica quais barbeiros oferecem TODOS os serviços selecionados pelo cliente.
   * Usado na etapa de seleção de profissional do fluxo de agendamento.
   */
  public getBarbersOfferingServices(selectedServiceIds: string[]): string[] {
    if (selectedServiceIds.length === 0) {
      return ['carlos-silva', 'rafael-mendes'];
    }

    const eligibleBarbers: string[] = [];
    const barberIds = ['carlos-silva', 'rafael-mendes'];

    for (const bId of barberIds) {
      const activeServices = this.getServicesByBarber(bId)
        .filter((s) => s.active)
        .map((s) => s.id);

      const offersAll = selectedServiceIds.every((srvId) => activeServices.includes(srvId));
      if (offersAll) {
        eligibleBarbers.push(bId);
      }
    }

    return eligibleBarbers;
  }

  /**
   * Retorna o preço e duração de um serviço específico para um barbeiro selecionado.
   * Se o barbeiro tiver preço customizado, respeita os dados dele; caso contrário usa o fallback.
   */
  public getServiceForBarber(barberId: string, serviceId: string): BarberServiceItem | null {
    const services = this.getServicesByBarber(barberId);
    return services.find((s) => s.id === serviceId) || null;
  }
}

export const servicesService = new ServicesService();
