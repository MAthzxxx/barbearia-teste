export interface BusinessScheduleDay {
  dayOfWeek: number; // 0 = Domingo, 1 = Segunda, ..., 6 = Sábado
  dayLabel: string;
  isOpen: boolean;
  openTime?: string;  // "09:00"
  closeTime?: string; // "19:00"
  displayHours: string;
}

export interface ServiceItem {
  id: string;
  name: string;
  description: string;
  durationMinutes: number;
  durationDisplay: string;
  price: number;
  priceDisplay: string;
  imageUrl: string;
  isPopular?: boolean;
}

export interface TeamMember {
  id: string;
  name: string;
  role: string;
  bio: string;
  imageUrl: string;
}

export interface BarbershopGalleryItem {
  id: string;
  url: string;
  caption?: string;
  createdAt: string;
}

export interface BarbershopConfig {
  barbershopId?: string;
  name: string;
  slogan: string;
  description: string;
  bannerImage: string;
  logoUrl?: string;
  logoText: string;
  galleryImages?: BarbershopGalleryItem[];
  contact: {
    address: string;
    neighborhoodAndCity: string;
    isDemoNotice: string;
    phone: string;
    phoneFormatted: string;
    whatsappNumber: string;
    whatsappMessage: string;
    instagramUsername: string;
    instagramUrl: string;
    facebookLabel?: string;
    facebookUrl?: string;
    googleMapsUrl?: string;
    mapsQuery: string;
  };
  timezone: string;
  schedule: BusinessScheduleDay[];
  services: ServiceItem[];
  team: TeamMember[];
}

export const barbershopData: BarbershopConfig = {
  name: "Barber Studio",
  slogan: "Cortes clássicos, barboterapia e cuidados masculinos exclusivos",
  description: "Ambiente sofisticado com profissionais dedicados ao alinhamento perfeito do seu visual, unindo tradição, precisão e bem-estar.",
  bannerImage: "https://images.unsplash.com/photo-1585747860715-2ba37e788b70?auto=format&fit=crop&w=1600&q=80",
  logoText: "BS",
  contact: {
    address: "Av. Paulista, 1000 - Jardins",
    neighborhoodAndCity: "São Paulo - SP",
    isDemoNotice: "Dados demonstrativos para apresentação",
    phone: "14936300228",
    phoneFormatted: "(14) 93630-0228",
    whatsappNumber: "5514936300228",
    whatsappMessage: "Olá! Gostaria de informações sobre horários disponíveis no Barber Studio.",
    instagramUsername: "@barberstudio.demo",
    instagramUrl: "https://instagram.com",
    mapsQuery: "Av. Paulista, 1000 - Bela Vista, São Paulo - SP",
  },
  timezone: "America/Sao_Paulo",
  schedule: [
    {
      dayOfWeek: 1,
      dayLabel: "Segunda-feira",
      isOpen: true,
      openTime: "09:00",
      closeTime: "19:00",
      displayHours: "09h às 19h",
    },
    {
      dayOfWeek: 2,
      dayLabel: "Terça-feira",
      isOpen: true,
      openTime: "09:00",
      closeTime: "19:00",
      displayHours: "09h às 19h",
    },
    {
      dayOfWeek: 3,
      dayLabel: "Quarta-feira",
      isOpen: true,
      openTime: "09:00",
      closeTime: "19:00",
      displayHours: "09h às 19h",
    },
    {
      dayOfWeek: 4,
      dayLabel: "Quinta-feira",
      isOpen: true,
      openTime: "09:00",
      closeTime: "19:00",
      displayHours: "09h às 19h",
    },
    {
      dayOfWeek: 5,
      dayLabel: "Sexta-feira",
      isOpen: true,
      openTime: "09:00",
      closeTime: "19:00",
      displayHours: "09h às 19h",
    },
    {
      dayOfWeek: 6,
      dayLabel: "Sábado",
      isOpen: true,
      openTime: "08:00",
      closeTime: "18:00",
      displayHours: "08h às 18h",
    },
    {
      dayOfWeek: 0,
      dayLabel: "Domingo",
      isOpen: false,
      displayHours: "Fechado",
    },
  ],
  services: [
    {
      id: "corte-masculino",
      name: "Corte masculino",
      description: "Lavagem especial, corte personalizado com tesoura ou máquina e finalização com pomada premium.",
      durationMinutes: 45,
      durationDisplay: "45 min",
      price: 40.0,
      priceDisplay: "R$ 40,00",
      imageUrl: "https://images.unsplash.com/photo-1622286342621-4bd786c2447c?auto=format&fit=crop&w=700&q=80",
      isPopular: true,
    },
    {
      id: "barba-tradicional",
      name: "Barba tradicional",
      description: "Alinhamento com navalha, toalha quente aromática, hidratação profunda e massagem facial relaxante.",
      durationMinutes: 35,
      durationDisplay: "35 min",
      price: 30.0,
      priceDisplay: "R$ 30,00",
      imageUrl: "https://images.unsplash.com/photo-1503951914875-452162b0f3f1?auto=format&fit=crop&w=700&q=80",
    },
    {
      id: "sobrancelha",
      name: "Sobrancelha",
      description: "Design limpo e natural com pinça ou lâmina, harmonizando com o desenho e formato do seu rosto.",
      durationMinutes: 15,
      durationDisplay: "15 min",
      price: 15.0,
      priceDisplay: "R$ 15,00",
      imageUrl: "https://images.unsplash.com/photo-1512496015851-a90fb38ba796?auto=format&fit=crop&w=700&q=80",
    },
    {
      id: "pigmentacao",
      name: "Pigmentação",
      description: "Correção de falhas e realce de linhas na barba ou cabelo com pigmentos naturais de alta durabilidade.",
      durationMinutes: 30,
      durationDisplay: "30 min",
      price: 25.0,
      priceDisplay: "R$ 25,00",
      imageUrl: "https://images.unsplash.com/photo-1621605815971-fbc98d665033?auto=format&fit=crop&w=700&q=80",
    },
    {
      id: "corte-infantil",
      name: "Corte infantil",
      description: "Atendimento paciente e cuidadoso para crianças, com acabamento impecável e confortável.",
      durationMinutes: 40,
      durationDisplay: "40 min",
      price: 35.0,
      priceDisplay: "R$ 35,00",
      imageUrl: "https://images.unsplash.com/photo-1503454537195-1dcabb73ffb9?auto=format&fit=crop&w=700&q=80",
    },
  ],
  team: [
    {
      id: "carlos-silva",
      name: "Carlos Silva",
      role: "Master Barber",
      bio: "Especialista em cortes modernos, clássicos e degradês de precisão.",
      imageUrl: "https://images.unsplash.com/photo-1567894340315-735d7c361db0?auto=format&fit=crop&w=600&q=80",
    },
    {
      id: "rafael-mendes",
      name: "Rafael Mendes",
      role: "Especialista em Barba",
      bio: "Especialista em barba, acabamento e cuidados masculinos.",
      imageUrl: "https://images.unsplash.com/photo-1618077360395-f3068be8e001?auto=format&fit=crop&w=600&q=80",
    },
    {
      id: "lucas-ferreira",
      name: "Lucas Ferreira",
      role: "Hair Stylist",
      bio: "Técnicas contemporâneas de degradê (fade), cortes texturizados e finalizações de alto impacto visual.",
      imageUrl: "https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=600&q=80",
    },
  ],
};
