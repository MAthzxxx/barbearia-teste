import React from 'react';
import { Phone, MapPin } from 'lucide-react';
import { InstagramIcon } from './icons/InstagramIcon';
import { FacebookIcon } from './icons/FacebookIcon';
import { BarbershopConfig } from '../data/barbershopData';

interface FooterProps {
  config: BarbershopConfig;
  onOpenAppointments: () => void;
  onOpenAdmin?: () => void;
}

export const Footer: React.FC<FooterProps> = ({ config, onOpenAppointments, onOpenAdmin }) => {
  const displayAddress = [config.contact.address, config.contact.neighborhoodAndCity]
    .filter(Boolean)
    .join(', ');

  return (
    <footer className="w-full bg-bg-secondary border-t border-border-discrete mt-10 sm:mt-12 pb-20 sm:pb-8 text-xs text-[#BDBDBD]">
      <div className="max-w-4xl mx-auto px-4 py-6">
        <div className="flex flex-col sm:flex-row items-center justify-between gap-4 text-center sm:text-left">
          {/* Logo & Name */}
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-full bg-bg-card border border-gold/40 flex items-center justify-center text-gold font-display font-bold text-xs shadow-gold-sm overflow-hidden shrink-0">
              {config.logoUrl ? (
                <img
                  src={config.logoUrl}
                  alt={config.name}
                  className="w-full h-full object-cover"
                />
              ) : (
                config.logoText
              )}
            </div>
            <div>
              <span className="font-display font-bold text-sm text-[#F5F5F5] tracking-wide block">
                {config.name}
              </span>
              <span className="text-[10px] text-gold uppercase tracking-wider block">
                Agendamento Online
              </span>
            </div>
          </div>

          {/* Quick Contact Line */}
          <div className="flex flex-wrap items-center justify-center gap-4 text-[11px] text-[#A3A3A3]">
            {displayAddress && (
              <span className="flex items-center gap-1 max-w-[240px] truncate">
                <MapPin className="w-3 h-3 text-gold shrink-0" />
                <span className="truncate">{displayAddress}</span>
              </span>
            )}
            {config.contact.phoneFormatted && (
              <span className="flex items-center gap-1">
                <Phone className="w-3 h-3 text-gold shrink-0" />
                <span>{config.contact.phoneFormatted}</span>
              </span>
            )}
            {config.contact.instagramUrl && (
              <a
                href={config.contact.instagramUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1 hover:text-gold transition-colors"
              >
                <InstagramIcon className="w-3 h-3 text-gold shrink-0" />
                <span>{config.contact.instagramUsername}</span>
              </a>
            )}
            {config.contact.facebookUrl && (
              <a
                href={config.contact.facebookUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1 hover:text-gold transition-colors"
              >
                <FacebookIcon className="w-3 h-3 text-gold shrink-0" />
                <span>{config.contact.facebookLabel || 'Facebook'}</span>
              </a>
            )}
          </div>

          {/* Appointments & Admin Shortcuts */}
          <div className="flex items-center justify-center gap-3">
            <button
              onClick={onOpenAppointments}
              className="text-xs text-gold hover:text-gold-light hover:underline font-medium transition-colors"
            >
              Meus Agendamentos
            </button>
            {onOpenAdmin && (
              <>
                <span className="text-neutral-700">•</span>
                <button
                  onClick={onOpenAdmin}
                  className="text-xs text-[#A3A3A3] hover:text-gold transition-colors"
                  title="Acessar Área do Barbeiro"
                >
                  Painel do Barbeiro
                </button>
              </>
            )}
          </div>
        </div>

        {/* Bottom Line */}
        <div className="mt-5 pt-4 border-t border-border-discrete/40 flex flex-col sm:flex-row items-center justify-between gap-2 text-[10px] text-neutral-500 text-center">
          <p>© 2026 {config.name}. Todos os direitos reservados.</p>
          <p>Ambiente seguro de agendamento online</p>
        </div>
      </div>
    </footer>
  );
};
