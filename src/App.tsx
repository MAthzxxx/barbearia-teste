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
import { authService } from './services/authService';
import { servicesService } from './services/servicesService';
import { clientAreaService } from './services/clientAreaService';
import { siteConfigService, DEFAULT_BARBERSHOP_ID } from './services/siteConfigService';

export const App: React.FC = () => {
  const [isAdmin, setIsAdmin] = useState(() => {
    return (
      window.location.pathname === '/admin' ||
      window.location.hash === '#/admin' ||
      window.location.search.includes('admin=true')
    );
  });

  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(() =>
    authService.isAuthenticated()
  );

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

  // Dynamic public active services list
  const [publicServices, setPublicServices] = useState<ServiceItem[]>(() =>
    servicesService.getPublicActiveServices()
  );

  // Multi-selection of services
  const [selectedServices, setSelectedServices] = useState<ServiceItem[]>(() => {
    const list = servicesService.getPublicActiveServices();
    return list.length > 0 ? [list[0]] : [];
  });
  const [selectedBarber, setSelectedBarber] = useState<TeamMember | null>(null);

  // Update public services when services are updated in admin
  useEffect(() => {
    const refreshServices = () => {
      const updatedList = servicesService.getPublicActiveServices();
      setPublicServices(updatedList);
      // Filter out any selected service that might have been disabled or deleted
      setSelectedServices((prev) =>
        prev
          .filter((selected) => updatedList.some((s) => s.id === selected.id))
          .map((selected) => updatedList.find((s) => s.id === selected.id) || selected)
      );
    };

    window.addEventListener('barberstudio_services_updated', refreshServices);
    window.addEventListener('storage', refreshServices);
    return () => {
      window.removeEventListener('barberstudio_services_updated', refreshServices);
      window.removeEventListener('storage', refreshServices);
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

  // Sincroniza configurações personalizadas do site em tempo real e atualiza título da aba
  useEffect(() => {
    const refreshSiteConfig = () => {
      const merged = siteConfigService.getMergedBarbershopConfig(DEFAULT_BARBERSHOP_ID);
      setSiteConfig(merged);
      document.title = `${merged.name} | Agendamento Online`;
    };

    refreshSiteConfig();
    window.addEventListener('barberstudio_site_config_updated', refreshSiteConfig);
    window.addEventListener('storage', refreshSiteConfig);
    return () => {
      window.removeEventListener('barberstudio_site_config_updated', refreshSiteConfig);
      window.removeEventListener('storage', refreshSiteConfig);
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

  // Listen to browser URL changes for /admin
  useEffect(() => {
    const checkRoute = () => {
      setIsAdmin(
        window.location.pathname === '/admin' ||
        window.location.hash === '#/admin' ||
        window.location.search.includes('admin=true')
      );
    };

    window.addEventListener('popstate', checkRoute);
    window.addEventListener('hashchange', checkRoute);
    return () => {
      window.removeEventListener('popstate', checkRoute);
      window.removeEventListener('hashchange', checkRoute);
    };
  }, []);

  const navigateToAdmin = () => {
    window.history.pushState(null, '', '/admin');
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
    if (!isAuthenticated) {
      return (
        <AdminLogin
          onLoginSuccess={() => setIsAuthenticated(true)}
          onExit={navigateToClient}
        />
      );
    }

    return (
      <AdminDashboard
        onExit={navigateToClient}
        onLogout={() => {
          authService.logout();
          setIsAuthenticated(false);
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
