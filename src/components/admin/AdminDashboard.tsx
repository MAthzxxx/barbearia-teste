import React, { useState, useEffect } from 'react';
import { 
  Calendar, 
  DollarSign, 
  Settings, 
  ExternalLink, 
  LogOut 
} from 'lucide-react';
import { AdminAgenda } from './AdminAgenda';
import { AdminBilling } from './AdminBilling';
import { AdminSettings } from './AdminSettings';
import { AdminUser } from '../../services/authService';
import { siteConfigService, DEFAULT_BARBERSHOP_ID } from '../../services/siteConfigService';
import { appointmentService } from '../../services/appointmentService';
import { servicesService } from '../../services/servicesService';
import { scheduleService } from '../../services/scheduleService';
import { pixPaymentService } from '../../services/pixPaymentService';
import { cancellationPolicyService } from '../../services/cancellationPolicyService';
import { whatsappService } from '../../services/whatsappService';

interface AdminDashboardProps {
  currentUser: AdminUser;
  onExit: () => void;
  onLogout: () => void | Promise<void>;
}

type AdminTab = 'agenda' | 'billing' | 'settings';

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  currentUser,
  onExit,
  onLogout,
}) => {
  const [activeTab, setActiveTab] = useState<AdminTab>('agenda');
  const [settingsResetCounter, setSettingsResetCounter] = useState(0);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const barbershopId = currentUser?.barbershopId || DEFAULT_BARBERSHOP_ID;
  const [barbershopName, setBarbershopName] = useState<string>(() =>
    siteConfigService.getMergedBarbershopConfig(barbershopId).name
  );

  useEffect(() => {
    const syncName = () => {
      setBarbershopName(siteConfigService.getMergedBarbershopConfig(barbershopId).name);
    };
    syncName();
    void siteConfigService.fetchSettings(barbershopId);
    const unsubscribeRealtime = siteConfigService.subscribeRealtime(barbershopId);

    const barberId = currentUser?.barberId;
    if (barberId) {
      void Promise.allSettled([
        appointmentService.fetchBarberAppointments(barberId),
        servicesService.fetchServicesByBarber(barberId),
        scheduleService.fetchSchedule(barberId),
        pixPaymentService.fetchSettings(barberId),
        cancellationPolicyService.fetchPolicy(barberId),
        whatsappService.fetchSettings(barberId),
      ]);
    }

    window.addEventListener('barberstudio_site_config_updated', syncName);
    return () => {
      unsubscribeRealtime();
      window.removeEventListener('barberstudio_site_config_updated', syncName);
    };
  }, [barbershopId, currentUser?.barberId]);

  if (!currentUser) {
    return null;
  }

  const navItems = [
    { id: 'agenda' as AdminTab, label: 'Agenda', fullLabel: 'Agenda', icon: Calendar },
    { id: 'billing' as AdminTab, label: 'Faturamento', fullLabel: 'Faturamento', icon: DollarSign },
    { id: 'settings' as AdminTab, label: 'Ajustes', fullLabel: 'Ajustes', icon: Settings },
  ];

  const handleSelectTab = (tabId: AdminTab) => {
    if (tabId === 'settings' && activeTab === 'settings') {
      setSettingsResetCounter((c) => c + 1);
    }
    setActiveTab(tabId);
  };

  return (
    <div className="min-h-screen bg-bg-main text-text-primary selection:bg-gold selection:text-black flex flex-col">
      {/* 1. Admin Topbar - Compact (~60px) minimalist mobile header; original desktop layout preserved */}
      <header className="sticky top-0 z-40 bg-bg-card/95 backdrop-blur-md border-b border-border-discrete/80 h-[60px] md:h-auto px-3 md:px-6 md:py-3 flex items-center">
        <div className="max-w-7xl w-full mx-auto flex items-center justify-between gap-2 md:gap-2.5">
          {/* Connected Barber Identity */}
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="relative shrink-0">
              <img
                src={currentUser.imageUrl}
                alt={currentUser.name}
                className="w-[34px] h-[34px] md:w-10 md:h-10 rounded-full md:rounded-xl object-cover border border-gold/80 md:border-2 md:border-gold shadow-gold-sm"
              />
              <span
                className="absolute bottom-0 right-0 md:-bottom-0.5 md:-right-0.5 w-2 h-2 md:w-3 md:h-3 rounded-full bg-emerald-500 border-[1.5px] md:border-2 border-black"
                title="Barbeiro Conectado"
              />
            </div>

            <div className="min-w-0 flex flex-col justify-center">
              <div className="flex items-center gap-1.5 min-w-0">
                <h1 className="text-[13px] md:text-base font-semibold md:font-bold text-white md:text-text-primary font-display tracking-tight leading-tight truncate">
                  {currentUser.name}
                </h1>
                <span className="hidden md:inline-flex px-2 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider bg-gold/15 text-gold border border-gold/30 shrink-0">
                  {currentUser.role}
                </span>
              </div>

              {/* Mobile: nome da barbearia em dourado (sem "Painel Individual") */}
              <p className="md:hidden text-[10.5px] font-medium text-gold leading-tight mt-0.5 truncate">
                {barbershopName}
              </p>

              {/* Desktop: layout original preservado */}
              <p className="hidden md:block text-[11px] text-[#A3A3A3] truncate">
                {barbershopName} • Painel Individual
              </p>
            </div>
          </div>

          {/* Action Buttons: Client Site & Logout */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={onExit}
              className="px-2.5 md:px-3.5 py-1.5 md:py-2 rounded-lg md:rounded-xl text-[11px] md:text-xs font-semibold bg-bg-secondary hover:bg-bg-card border border-border-discrete hover:border-gold/50 text-[#D4D4D4] hover:text-gold transition-all flex items-center gap-1 md:gap-1.5 group shadow-sm active:scale-[0.98]"
            >
              <span className="hidden md:inline">Ver Site do Cliente</span>
              <span className="md:hidden">Site</span>
              <ExternalLink className="w-3 h-3 md:w-3.5 md:h-3.5 group-hover:translate-x-0.5 transition-transform" />
            </button>

            <button
              onClick={async () => {
                if (isLoggingOut) return;
                setIsLoggingOut(true);
                try {
                  await onLogout();
                } finally {
                  setIsLoggingOut(false);
                }
              }}
              disabled={isLoggingOut}
              className="px-2 md:px-3 py-1.5 md:py-2 rounded-lg md:rounded-xl text-[11px] md:text-xs font-semibold bg-bg-secondary hover:bg-rose-500/10 text-neutral-400 hover:text-rose-400 border border-border-discrete hover:border-rose-500/30 transition-colors flex items-center gap-1 active:scale-[0.98] disabled:opacity-60"
              title="Encerrar sessão"
              aria-label="Sair da conta"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden md:inline">{isLoggingOut ? 'Saindo...' : 'Sair'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* 2. Desktop Navigation Bar (Hidden on Mobile) */}
      <nav className="hidden md:block bg-bg-card border-b border-border-discrete/80 px-6">
        <div className="max-w-7xl mx-auto flex items-center gap-1.5 overflow-x-auto no-scrollbar py-2">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;

            return (
              <button
                key={item.id}
                onClick={() => handleSelectTab(item.id)}
                className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 whitespace-nowrap transition-all ${
                  isActive
                    ? 'bg-gold text-black shadow-gold-sm'
                    : 'text-text-secondary hover:text-text-primary hover:bg-bg-secondary/60'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{item.fullLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* 3. Main Dashboard Body - pb-28 ensures fixed mobile bottom bar never covers content */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-3.5 sm:p-6 pb-28 md:pb-8">
        {activeTab === 'agenda' && <AdminAgenda currentUser={currentUser} />}

        {activeTab === 'billing' && <AdminBilling currentUser={currentUser} />}

        {activeTab === 'settings' && (
          <AdminSettings
            currentUser={currentUser}
            onPreviewSite={onExit}
            resetSignal={settingsResetCounter}
          />
        )}
      </main>

      {/* 4. Mobile Fixed Bottom Navigation Bar (md:hidden) — 3 opções igualmente distribuídas */}
      <nav className="fixed bottom-0 left-0 right-0 z-40 md:hidden bg-[#121212]/95 backdrop-blur-xl border-t border-border-discrete/80 pb-[max(8px,env(safe-area-inset-bottom))] pt-1.5 px-2 shadow-2xl">
        <div className="grid grid-cols-3 w-full">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => handleSelectTab(item.id)}
                className={`flex flex-col items-center justify-center py-1.5 px-2 rounded-xl transition-all select-none active:scale-95 ${
                  isActive
                    ? 'text-gold'
                    : 'text-[#8C8C8C] hover:text-[#D4D4D4]'
                }`}
              >
                <div className={`px-3 py-1 rounded-xl transition-all ${
                  isActive ? 'bg-gold/15 scale-105' : ''
                }`}>
                  <Icon className="w-4 h-4" />
                </div>
                <span className={`text-[10.5px] mt-0.5 font-medium tracking-tight truncate max-w-full ${
                  isActive ? 'font-bold text-gold' : 'text-[#8C8C8C]'
                }`}>
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* 5. Minimalist Desktop Footer */}
      <footer className="hidden md:block border-t border-border-discrete/60 py-4 px-6 text-center text-xs text-[#737373] bg-bg-card/40">
        <p>Barber Studio Management • Conectado individualmente como {currentUser.name}</p>
      </footer>
    </div>
  );
};
