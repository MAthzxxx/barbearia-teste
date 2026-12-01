import React, { useState, useEffect } from 'react';
import { BarbershopConfig, ServiceItem, TeamMember } from './data/barbershopData';
import { getBusinessStatus, BusinessStatus } from './utils/businessHours';
import { BannerAndHeader } from './components/BannerAndHeader';
import { QuickInfo } from './components/QuickInfo';
import { ServicesSection } from './components/ServicesSection';
import { TeamSection } from './components/TeamSection';
import { GallerySection } from './components/GallerySection';
import { HoursSection } from './components/HoursSection';
import { Footer } from './components/Footer';
import { MobileBookingBar } from './components/MobileBookingBar';
import { ClientAreaModal, ClientAreaSection } from './components/ClientAreaModal';
import { BookingModal } from './components/BookingModal';
import { LocationModal, HoursModal } from './components/InfoModals';
import { AdminDashboard } from './components/admin/AdminDashboard';
import { AdminLogin } from './components/admin/AdminLogin';
import { AdminUser, authService } from './services/authService';
import { servicesService } from './services/servicesService';
import { clientAreaService } from './services/clientAreaService';
import { siteConfigService, DEFAULT_BARBERSHOP_ID } from './services/siteConfigService';
import { barbersService, BARBERS_UPDATED_EVENT } from './services/barbersService';
import { scheduleService, SCHEDULE_UPDATED_EVENT } from './services/scheduleService';
import { pixPaymentService } from './services/pixPaymentService';
import { cancellationPolicyService } from './services/cancellationPolicyService';

const isAdminPath = (): boolean => {
  const path = window.location.pathname.toLowerCase();
  const hash = window.location.hash.toLowerCase();
  return (
    path === '/admin' ||
    path.startsWith('/admin/') ||
    hash === '#/admin' ||
    hash.startsWith('#/admin/') ||
    window.location.search.includes('admin=true')
  );
};

const isAdminLoginPath = (): boolean => {
  const path = window.location.pathname.toLowerCase();
  const hash = window.location.hash.toLowerCase();
  return path === '/admin/login' || hash === '#/admin/login';
};

export const App: React.FC = () => {
  const [isAdmin, setIsAdmin] = useState<boolean>(() => isAdminPath());
  const [currentAdminUser, setCurrentAdminUser] = useState<AdminUser | null>(() =>
    authService.getUser()
  );
  const [isAuthChecking, setIsAuthChecking] = useState<boolean>(true);

  // Configuração centralizada e personalizável da barbearia
  const [siteConfig, setSiteConfig] = useState<BarbershopConfig>(() =>
    siteConfigService.getMergedBarbershopConfig(DEFAULT_BARBERSHOP_ID)
  );

  const [businessStatus, setBusinessStatus] = useState<BusinessStatus>(() =>
    getBusinessStatus(siteConfigService.getMergedBarbershopConfig(DEFAULT_BARBERSHOP_ID))
  );
  const [isClientAreaOpen, setIsClientAreaOpen] = useState(false);
  const [clientAreaInitialSection, setClientAreaInitialSection] = useState<ClientAreaSection>('overview');
  const [clientFirstName, setClientFirstName] = useState<string>(() => {
    const saved = clientAreaService.getSavedProfile();
    return saved?.name?.trim().split(/\s+/)[0] || '';
  });
  const [isBookingOpen, setIsBookingOpen] = useState(false);
  const [isLocationOpen, setIsLocationOpen] = useState(false);
  const [isHoursOpen, setIsHoursOpen] = useState(false);

  // Dynamic public active services list (loaded from Supabase public.barber_services)
  const [publicServices, setPublicServices] = useState<ServiceItem[]>(() =>
    servicesService.getPublicActiveServices(DEFAULT_BARBERSHOP_ID)
  );

  // Multi-selection of services
  const [selectedServices, setSelectedServices] = useState<ServiceItem[]>(() => {
    const list = servicesService.getPublicActiveServices(DEFAULT_BARBERSHOP_ID);
    return list.length > 0 ? [list[0]] : [];
  });
  const [selectedBarber, setSelectedBarber] = useState<TeamMember | null>(null);

  // Load and sync public active services from Supabase (+ Realtime)
  useEffect(() => {
    const refreshServices = () => {
      const updatedList = servicesService.getPublicActiveServices(DEFAULT_BARBERSHOP_ID);
      setPublicServices(updatedList);
      // Filter out any selected service that might have been disabled or deleted
      setSelectedServices((prev) => {
        const synced = prev
          .filter((selected) => updatedList.some((s) => s.id === selected.id))
          .map((selected) => updatedList.find((s) => s.id === selected.id) || selected);
        return synced;
      });
    };

    refreshServices();
    void servicesService.fetchPublicServices(DEFAULT_BARBERSHOP_ID);
    const unsubscribeRealtime = servicesService.subscribeRealtime(DEFAULT_BARBERSHOP_ID);

    window.addEventListener('barberstudio_services_updated', refreshServices);
    return () => {
      unsubscribeRealtime();
      window.removeEventListener('barberstudio_services_updated', refreshServices);
    };
  }, []);

  // Sync discrete profile badge when client updates/clears saved device profile
  useEffect(() => {
    const refreshClientProfile = () => {
      const saved = clientAreaService.getSavedProfile();
      setClientFirstName(saved?.name?.trim().split(/\s+/)[0] || '');
    };

    window.addEventListener('barberstudio_client_profile_updated', refreshClientProfile);
    window.addEventListener('storage', refreshClientProfile);
    return () => {
      window.removeEventListener('barberstudio_client_profile_updated', refreshClientProfile);
      window.removeEventListener('storage', refreshClientProfile);
    };
  }, []);

  // Sincroniza dados da barbearia, profissionais e horários diretamente do Supabase (+ Realtime)
  useEffect(() => {
    const refreshSiteConfig = () => {
      const merged = siteConfigService.getMergedBarbershopConfig(DEFAULT_BARBERSHOP_ID);
      setSiteConfig(merged);
      document.title = `${merged.name} | Agendamento Online`;
      setSelectedBarber((prev) =>
        prev ? merged.team.find((b) => b.id === prev.id) || null : null
      );
    };

    refreshSiteConfig();
    void siteConfigService.fetchSettings(DEFAULT_BARBERSHOP_ID);
    void barbersService.fetchPublicBarbers(DEFAULT_BARBERSHOP_ID).then(({ barbers }) => {
      if (barbers.length > 0) {
        const ids = barbers.map((b) => b.id);
        void scheduleService.fetchAllPublicSchedules(ids);
        void pixPaymentService.fetchPublicEnabledSettings(ids);
        void cancellationPolicyService.fetchPublicPolicies(ids);
      }
    });
    const unsubscribeRealtime = siteConfigService.subscribeRealtime(DEFAULT_BARBERSHOP_ID);
    const unsubscribeSchedules = scheduleService.subscribeRealtime();

    window.addEventListener('barberstudio_site_config_updated', refreshSiteConfig);
    window.addEventListener(BARBERS_UPDATED_EVENT, refreshSiteConfig);
    window.addEventListener(SCHEDULE_UPDATED_EVENT, refreshSiteConfig);
    return () => {
      unsubscribeRealtime();
      unsubscribeSchedules();
      window.removeEventListener('barberstudio_site_config_updated', refreshSiteConfig);
      window.removeEventListener(BARBERS_UPDATED_EVENT, refreshSiteConfig);
      window.removeEventListener(SCHEDULE_UPDATED_EVENT, refreshSiteConfig);
    };
  }, []);

  // Recalculate status every minute for live accuracy
  useEffect(() => {
    const update = () => {
      setBusinessStatus(getBusinessStatus(siteConfig));
    };

    update();
    const interval = setInterval(update, 60000);
    return () => clearInterval(interval);
  }, [siteConfig]);

  // Inicializa e acompanha a sessão real do Supabase Auth em tempo real
  useEffect(() => {
    let active = true;

    const unsubscribe = authService.subscribe((user) => {
      if (!active) return;
      setCurrentAdminUser(user);
    });

    authService
      .initialize()
      .then((user) => {
        if (!active) return;
        setCurrentAdminUser(user);
      })
      .catch((err) => {
        console.error('Erro ao inicializar autenticação:', err);
        if (!active) return;
        setCurrentAdminUser(null);
      })
      .finally(() => {
        if (!active) return;
        setIsAuthChecking(false);
      });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  // Protege todas as rotas administrativas e redireciona usuários não autenticados para /admin/login
  useEffect(() => {
    if (!isAdmin || isAuthChecking) return;

    if (!currentAdminUser) {
      if (!isAdminLoginPath()) {
        window.history.replaceState(null, '', '/admin/login');
      }
    } else if (isAdminLoginPath()) {
      window.history.replaceState(null, '', '/admin');
    }
  }, [isAdmin, isAuthChecking, currentAdminUser]);

  // Listen to browser URL changes for /admin and /admin/*
  useEffect(() => {
    const checkRoute = () => {
      setIsAdmin(isAdminPath());
    };

    window.addEventListener('popstate', checkRoute);
    window.addEventListener('hashchange', checkRoute);
    return () => {
      window.removeEventListener('popstate', checkRoute);
      window.removeEventListener('hashchange', checkRoute);
    };
  }, []);

  const navigateToAdmin = () => {
    const targetPath = currentAdminUser ? '/admin' : '/admin/login';
    window.history.pushState(null, '', targetPath);
    setIsAdmin(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const navigateToClient = () => {
    window.history.pushState(null, '', '/');
    setIsAdmin(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleToggleService = (service: ServiceItem) => {
    setSelectedServices((prev) => {
      const exists = prev.some((s) => s.id === service.id);
      if (exists) {
        return prev.filter((s) => s.id !== service.id);
      } else {
        return [...prev, service];
      }
    });
  };

  const handleSelectBarber = (barber: TeamMember) => {
    setSelectedBarber(barber);
    setIsBookingOpen(true);
  };

  const handleOpenBooking = () => {
    setIsBookingOpen(true);
  };

  const handleOpenClientArea = (section: ClientAreaSection = 'overview') => {
    setClientAreaInitialSection(section);
    setIsClientAreaOpen(true);
  };

  const handleResetServices = () => {
    setSelectedServices([]);
    setSelectedBarber(null);
  };

  const totalPrice = selectedServices.reduce((sum, s) => sum + s.price, 0);

  if (isAdmin) {
    if (isAuthChecking) {
      return (
        <div className="min-h-screen bg-bg-main text-text-primary flex items-center justify-center p-6">
          <div className="flex flex-col items-center gap-3 text-center">
            <div className="w-8 h-8 rounded-full border-2 border-gold/30 border-t-gold animate-spin" />
            <p className="text-xs text-[#A3A3A3]">Verificando sessão...</p>
          </div>
        </div>
      );
    }

    if (!currentAdminUser) {
      return (
        <AdminLogin
          onLoginSuccess={(user) => {
            setCurrentAdminUser(user);
            window.history.replaceState(null, '', '/admin');
          }}
          onExit={navigateToClient}
        />
      );
    }

    return (
      <AdminDashboard
        currentUser={currentAdminUser}
        onExit={navigateToClient}
        onLogout={async () => {
          await authService.logout();
          setCurrentAdminUser(null);
          window.history.replaceState(null, '', '/admin/login');
        }}
      />
    );
  }

  return (
    <div className="min-h-screen bg-bg-main text-text-primary selection:bg-gold selection:text-black overflow-x-hidden">
      {/* Main Container - Mobile First with max-width containment on desktop */}
      <main className="relative pb-8">
        {/* Banner, Logo, Compact Presentation & Primary CTA */}
        <BannerAndHeader
          config={siteConfig}
          status={businessStatus}
          onOpenAppointments={() => handleOpenClientArea('all')}
          onOpenClientArea={() => handleOpenClientArea('overview')}
          clientFirstName={clientFirstName}
          onBookNow={handleOpenBooking}
        />

        {/* Compact Shortcuts: Horários, Localização, WhatsApp, Redes Sociais */}
        <QuickInfo
          config={siteConfig}
          status={businessStatus}
          onOpenHours={() => setIsHoursOpen(true)}
          onOpenLocation={() => setIsLocationOpen(true)}
        />

        {/* Services Showcase (Multi-select synced with booking flow) */}
        <ServicesSection
          services={publicServices}
          selectedServiceIds={selectedServices.map((s) => s.id)}
          onToggleService={handleToggleService}
        />

        {/* Team Showcase (Compact Cards & Horizontal Scroll) */}
        <TeamSection
          team={siteConfig.team}
          selectedBarberId={selectedBarber?.id}
          onSelectBarber={handleSelectBarber}
        />

        {/* Customizable Gallery (Exibida automaticamente quando há fotos cadastradas) */}
        <GallerySection
          images={siteConfig.galleryImages}
          barbershopName={siteConfig.name}
        />

        {/* Simplified Business Hours */}
        <HoursSection
          schedule={siteConfig.schedule}
          status={businessStatus}
        />
      </main>

      {/* Compact Minimalist Footer */}
      <Footer
        config={siteConfig}
        onOpenAppointments={() => handleOpenClientArea('all')}
        onOpenAdmin={navigateToAdmin}
      />

      {/* Floating Sticky Mobile Booking Bar */}
      <MobileBookingBar
        onBookNow={handleOpenBooking}
        barbershopName={siteConfig.name}
        selectedCount={selectedServices.length}
        totalPrice={totalPrice}
      />

      {/* Modal 1: Área do Cliente & Meus Agendamentos */}
      <ClientAreaModal
        isOpen={isClientAreaOpen}
        onClose={() => setIsClientAreaOpen(false)}
        config={siteConfig}
        initialSection={clientAreaInitialSection}
        onOpenBooking={handleOpenBooking}
      />

      {/* Modal 2: Fluxo de Agendamento */}
      <BookingModal
        isOpen={isBookingOpen}
        onClose={() => setIsBookingOpen(false)}
        config={{
          ...siteConfig,
          services: publicServices,
        }}
        selectedServices={selectedServices}
        onToggleService={handleToggleService}
        onResetServices={handleResetServices}
        onOpenMyAppointments={() => handleOpenClientArea('all')}
        initialBarber={selectedBarber}
      />

      {/* Modal 3: Localização Compacta */}
      <LocationModal
        isOpen={isLocationOpen}
        onClose={() => setIsLocationOpen(false)}
        config={siteConfig}
      />

      {/* Modal 4: Horários Completos */}
      <HoursModal
        isOpen={isHoursOpen}
        onClose={() => setIsHoursOpen(false)}
        config={siteConfig}
        status={businessStatus}
      />
    </div>
  );
};

export default App;
