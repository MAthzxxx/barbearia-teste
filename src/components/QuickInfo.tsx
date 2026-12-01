import React from 'react';
import { Clock, MapPin, MessageCircle } from 'lucide-react';
import { InstagramIcon } from './icons/InstagramIcon';
import { FacebookIcon } from './icons/FacebookIcon';
import { BarbershopConfig } from '../data/barbershopData';
import { BusinessStatus } from '../utils/businessHours';

interface QuickInfoProps {
  config: BarbershopConfig;
  status: BusinessStatus;
  onOpenHours: () => void;
  onOpenLocation: () => void;
}

export const QuickInfo: React.FC<QuickInfoProps> = ({
  config,
  status,
  onOpenHours,
  onOpenLocation,
}) => {
  const hasWhatsApp = Boolean(config.contact.whatsappNumber);
  const hasInstagram = Boolean(config.contact.instagramUrl);
  const hasFacebook = Boolean(config.contact.facebookUrl);

  const whatsappDirectUrl = `https://wa.me/${config.contact.whatsappNumber}?text=${encodeURIComponent(
    config.contact.whatsappMessage
  )}`;

  const shortLocation =
    config.contact.address || config.contact.neighborhoodAndCity || 'Ver endereço';

  const visibleCount = 2 + (hasWhatsApp ? 1 : 0) + (hasInstagram ? 1 : 0) + (hasFacebook ? 1 : 0);
  const desktopColsClass =
    visibleCount >= 5
      ? 'sm:grid-cols-5'
      : visibleCount === 4
      ? 'sm:grid-cols-4'
      : visibleCount === 3
      ? 'sm:grid-cols-3'
      : 'sm:grid-cols-2';

  return (
    <section className="w-full max-w-4xl mx-auto px-4 mt-4">
      {/* Compact Shortcuts */}
      <div className={`grid grid-cols-2 ${desktopColsClass} gap-2`}>
        {/* Shortcut 1: Horários */}
        <button
          onClick={onOpenHours}
          className="group flex items-center gap-2 sm:gap-2.5 p-2 sm:p-2.5 rounded-xl bg-bg-card hover:bg-bg-cardHover border border-border-discrete hover:border-gold/40 transition-all text-left active:scale-[0.98]"
        >
          <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-bg-secondary flex items-center justify-center text-gold group-hover:scale-105 transition-transform shrink-0 border border-border-discrete/50">
            <Clock className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          </div>
          <div className="min-w-0 flex-1">
            <span className="block text-[10px] uppercase tracking-wider text-[#A3A3A3] font-medium leading-none">
              Horários
            </span>
            <span className="block text-[11px] sm:text-xs font-semibold text-text-primary truncate mt-1">
              {status.statusBadge}
            </span>
          </div>
        </button>

        {/* Shortcut 2: Localização */}
        <button
          onClick={onOpenLocation}
          className="group flex items-center gap-2 sm:gap-2.5 p-2 sm:p-2.5 rounded-xl bg-bg-card hover:bg-bg-cardHover border border-border-discrete hover:border-gold/40 transition-all text-left active:scale-[0.98]"
        >
          <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-bg-secondary flex items-center justify-center text-gold group-hover:scale-105 transition-transform shrink-0 border border-border-discrete/50">
            <MapPin className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          </div>
          <div className="min-w-0 flex-1">
            <span className="block text-[10px] uppercase tracking-wider text-[#A3A3A3] font-medium leading-none">
              Localização
            </span>
            <span className="block text-[11px] sm:text-xs font-semibold text-text-primary truncate mt-1">
              {shortLocation}
            </span>
          </div>
        </button>

        {/* Shortcut 3: WhatsApp (exibido somente se configurado) */}
        {hasWhatsApp && (
          <a
            href={whatsappDirectUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="group flex items-center gap-2 sm:gap-2.5 p-2 sm:p-2.5 rounded-xl bg-bg-card hover:bg-bg-cardHover border border-border-discrete hover:border-[#25D366]/40 transition-all text-left active:scale-[0.98]"
          >
            <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-bg-secondary flex items-center justify-center text-[#25D366] group-hover:scale-105 transition-transform shrink-0 border border-border-discrete/50">
              <MessageCircle className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            </div>
            <div className="min-w-0 flex-1">
              <span className="block text-[10px] uppercase tracking-wider text-[#A3A3A3] font-medium leading-none">
                WhatsApp
              </span>
              <span className="block text-[11px] sm:text-xs font-semibold text-text-primary truncate mt-1">
                {config.contact.phoneFormatted}
              </span>
            </div>
          </a>
        )}

        {/* Shortcut 4: Instagram (oculto automaticamente se não cadastrado) */}
        {hasInstagram && (
          <a
            href={config.contact.instagramUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="group flex items-center gap-2 sm:gap-2.5 p-2 sm:p-2.5 rounded-xl bg-bg-card hover:bg-bg-cardHover border border-border-discrete hover:border-[#E4405F]/40 transition-all text-left active:scale-[0.98]"
          >
            <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-bg-secondary flex items-center justify-center text-[#E4405F] group-hover:scale-105 transition-transform shrink-0 border border-border-discrete/50">
              <InstagramIcon className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            </div>
            <div className="min-w-0 flex-1">
              <span className="block text-[10px] uppercase tracking-wider text-[#A3A3A3] font-medium leading-none">
                Instagram
              </span>
              <span className="block text-[10.5px] min-[390px]:text-[11.5px] sm:text-xs font-semibold text-text-primary tracking-tight mt-1 truncate">
                {config.contact.instagramUsername}
              </span>
            </div>
          </a>
        )}

        {/* Shortcut 5: Facebook (oculto automaticamente se não cadastrado) */}
        {hasFacebook && (
          <a
            href={config.contact.facebookUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="group flex items-center gap-2 sm:gap-2.5 p-2 sm:p-2.5 rounded-xl bg-bg-card hover:bg-bg-cardHover border border-border-discrete hover:border-[#1877F2]/40 transition-all text-left active:scale-[0.98]"
          >
            <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-bg-secondary flex items-center justify-center text-[#1877F2] group-hover:scale-105 transition-transform shrink-0 border border-border-discrete/50">
              <FacebookIcon className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            </div>
            <div className="min-w-0 flex-1">
              <span className="block text-[10px] uppercase tracking-wider text-[#A3A3A3] font-medium leading-none">
                Facebook
              </span>
              <span className="block text-[10.5px] min-[390px]:text-[11.5px] sm:text-xs font-semibold text-text-primary tracking-tight mt-1 truncate">
                {config.contact.facebookLabel || 'Facebook'}
              </span>
            </div>
          </a>
        )}
      </div>
    </section>
  );
};
