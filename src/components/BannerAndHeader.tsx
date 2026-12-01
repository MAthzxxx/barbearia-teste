import React from 'react';
import { Calendar, Clock, User } from 'lucide-react';
import { BarbershopConfig } from '../data/barbershopData';
import { BusinessStatus } from '../utils/businessHours';
import profileLogo from '../assets/profile-logo.jpg';

interface BannerAndHeaderProps {
  config: BarbershopConfig;
  status: BusinessStatus;
  onOpenAppointments: () => void;
  onOpenClientArea: () => void;
  clientFirstName?: string;
  onBookNow: () => void;
}

export const BannerAndHeader: React.FC<BannerAndHeaderProps> = ({
  config,
  status,
  onOpenAppointments,
  onOpenClientArea,
  clientFirstName,
  onBookNow,
}) => {
  return (
    <header className="relative w-full">
      {/* Top Bar for secondary action "Meus agendamentos" + Discrete Client Profile Icon */}
      <div className="absolute top-0 left-0 right-0 z-20 px-4 py-2.5 flex items-center justify-between max-w-4xl mx-auto">
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium bg-black/60 backdrop-blur-md border border-white/10 text-[#D4D4D4] max-w-[165px] sm:max-w-xs truncate">
          <span className="w-1.5 h-1.5 rounded-full bg-gold shrink-0"></span>
          <span className="truncate">{config.name}</span>
        </span>

        <div className="flex items-center gap-2">
          <button
            onClick={onOpenAppointments}
            className="group inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-black/60 hover:bg-black/80 backdrop-blur-md border border-border-discrete hover:border-gold/50 text-[#F5F5F5] transition-all duration-200 active:scale-95 shadow-sm"
            title="Consultar agendamentos já realizados"
          >
            <Calendar className="w-3.5 h-3.5 text-gold group-hover:scale-110 transition-transform" />
            <span>Meus agendamentos</span>
          </button>

          <button
            onClick={onOpenClientArea}
            className="group relative inline-flex items-center justify-center w-8 h-8 rounded-full bg-black/65 hover:bg-black/85 backdrop-blur-md border border-border-discrete hover:border-gold/60 text-[#F5F5F5] transition-all duration-200 active:scale-95 shadow-sm"
            title={clientFirstName ? `Área do Cliente (${clientFirstName})` : 'Área do Cliente'}
            aria-label="Abrir Área do Cliente"
          >
            <User className="w-4 h-4 text-gold group-hover:scale-105 transition-transform" />
            {clientFirstName && (
              <span className="absolute top-0 right-0 w-2 h-2 rounded-full bg-gold border border-black" />
            )}
          </button>
        </div>
      </div>

      {/* Hero Banner (-20% height: h-44 sm:h-52 md:h-60) */}
      <div className="relative h-44 sm:h-52 md:h-60 w-full overflow-hidden bg-bg-secondary">
        <img
          src={config.bannerImage}
          alt={`Ambiente da ${config.name}`}
          className="w-full h-full object-cover object-center filter brightness-[0.72] contrast-[1.1] transition-transform duration-700 hover:scale-105"
          loading="eager"
        />

        {/* Gradient overlays for seamless blend into #0D0D0D */}
        <div className="absolute inset-0 bg-gradient-to-t from-bg-main via-bg-main/50 to-black/30 pointer-events-none" />
        <div className="absolute inset-0 bg-gradient-to-b from-black/40 via-transparent to-bg-main pointer-events-none" />
        <div className="absolute top-1/4 left-1/2 -translate-x-1/2 w-80 h-24 bg-gold/10 blur-3xl pointer-events-none rounded-full" />
      </div>

      {/* Barbershop Brand Identity (Logo + Compact Presentation) */}
      <div className="relative max-w-4xl mx-auto px-4 -mt-11 sm:-mt-12 z-10">
        <div className="flex flex-col items-center text-center">
          {/* Circular Emblem / Logo (+15% size: w-[88px] h-[88px] sm:w-[98px] sm:h-[98px]) */}
          <div className="relative group">
            <div className="w-[88px] h-[88px] sm:w-[98px] sm:h-[98px] rounded-full p-[2px] bg-gradient-to-b from-gold via-gold/40 to-border-discrete shadow-gold-md">
              <div className="w-full h-full rounded-full bg-black flex items-center justify-center relative overflow-hidden border border-black">
                {config.logoUrl ? (
                  <img
                    src={config.logoUrl}
                    alt={`Logotipo ${config.name}`}
                    className="w-full h-full object-cover object-center"
                    loading="eager"
                  />
                ) : (
                  <img
                    src={profileLogo}
                    alt={`Logotipo ${config.name}`}
                    className="w-full h-full object-cover object-center"
                    loading="eager"
                  />
                )}
              </div>
            </div>

            {/* Live Indicator Ping */}
            <div className="absolute bottom-1 right-1 flex items-center justify-center">
              <span
                className={`relative flex h-3.5 w-3.5 rounded-full border-2 border-bg-main ${
                  status.isOpen ? 'bg-emerald-500' : 'bg-neutral-600'
                }`}
              >
                {status.isOpen && (
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                )}
              </span>
            </div>
          </div>

          {/* Barbershop Name */}
          <h1 className="mt-2 text-xl sm:text-2xl md:text-3xl font-bold tracking-tight text-[#F5F5F5] font-display">
            {config.name}
          </h1>

          {/* Slogan / Título da página inicial */}
          {config.slogan && (
            <p className="mt-0.5 text-xs text-gold font-medium tracking-wide">
              {config.slogan}
            </p>
          )}

          {/* Descrição personalizável da página inicial */}
          {config.description && (
            <p className="mt-1 text-[11px] sm:text-xs text-[#A3A3A3] max-w-md leading-relaxed line-clamp-2">
              {config.description}
            </p>
          )}

          {/* Status & Hours Badge (Technical timezone removed) */}
          <div className="mt-2 flex items-center justify-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium border ${
                status.isOpen
                  ? 'bg-emerald-950/40 text-emerald-300 border-emerald-800/40'
                  : 'bg-neutral-900/80 text-neutral-400 border-border-discrete'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  status.isOpen ? 'bg-emerald-400 animate-pulse' : 'bg-neutral-500'
                }`}
              />
              {status.statusBadge}
            </span>

            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs bg-bg-card text-[#D4D4D4] border border-border-discrete">
              <Clock className="w-3 h-3 text-gold" />
              <span>{status.statusDetails}</span>
            </span>
          </div>

          {/* Prominent Booking CTA Button */}
          <div className="w-full max-w-sm mt-3.5 px-2">
            <button
              onClick={onBookNow}
              className="group relative w-full py-3 sm:py-3.5 px-5 rounded-xl font-bold text-xs sm:text-sm text-black bg-gradient-to-r from-gold via-gold-light to-gold shadow-gold-md hover:shadow-gold-glow transition-all duration-300 hover:scale-[1.01] active:scale-[0.98] flex items-center justify-center gap-2 overflow-hidden"
              aria-label="Agendar horário agora"
            >
              <div className="absolute inset-0 -translate-x-full group-hover:translate-x-full transition-transform duration-1000 bg-gradient-to-r from-transparent via-white/25 to-transparent pointer-events-none" />
              <Calendar className="w-4 h-4 text-black stroke-[2.5]" />
              <span className="tracking-wider uppercase">AGENDAR HORÁRIO</span>
            </button>
          </div>
        </div>
      </div>
    </header>
  );
};
