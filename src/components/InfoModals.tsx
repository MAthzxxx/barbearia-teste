import React, { useState } from 'react';
import { X, MapPin, Clock, Copy, Check, Navigation, CheckCircle2 } from 'lucide-react';
import { BarbershopConfig } from '../data/barbershopData';
import { BusinessStatus } from '../utils/businessHours';

interface LocationModalProps {
  isOpen: boolean;
  onClose: () => void;
  config: BarbershopConfig;
}

export const LocationModal: React.FC<LocationModalProps> = ({
  isOpen,
  onClose,
  config,
}) => {
  const [copied, setCopied] = useState(false);

  if (!isOpen) return null;

  const fullAddress = [config.contact.address, config.contact.neighborhoodAndCity]
    .filter(Boolean)
    .join(', ');
  const mapsUrl =
    config.contact.googleMapsUrl ||
    `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
      config.contact.mapsQuery || fullAddress
    )}`;

  const handleCopy = () => {
    navigator.clipboard.writeText(fullAddress);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="absolute inset-0" onClick={onClose} />
      
      <div className="relative w-full max-w-sm bg-bg-card border border-border-discrete rounded-2xl shadow-2xl p-5 z-10 overflow-hidden">
        <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-transparent via-gold to-transparent" />

        <button
          onClick={onClose}
          className="absolute top-3.5 right-3.5 p-1.5 text-text-secondary hover:text-text-primary rounded-full hover:bg-bg-secondary transition-colors"
          aria-label="Fechar"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="flex items-center gap-2.5 mb-4">
          <div className="w-9 h-9 rounded-xl bg-gold/15 border border-gold/30 flex items-center justify-center text-gold">
            <MapPin className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-base font-bold text-text-primary font-display">
              Localização
            </h3>
            <span className="text-[10px] text-text-secondary bg-bg-secondary px-2 py-0.5 rounded border border-border-discrete">
              Demonstração
            </span>
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-bg-secondary/80 border border-border-discrete mb-4">
          <p className="text-xs font-semibold text-text-primary">
            {config.contact.address}
          </p>
          {config.contact.neighborhoodAndCity && (
            <p className="text-[11px] text-[#BDBDBD] mt-0.5">
              {config.contact.neighborhoodAndCity}
            </p>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            onClick={handleCopy}
            className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-bg-secondary hover:bg-bg-card border border-border-discrete text-xs font-medium text-text-primary hover:text-gold transition-colors active:scale-95"
          >
            {copied ? (
              <Check className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
            <span>{copied ? 'Copiado!' : 'Copiar'}</span>
          </button>

          <a
            href={mapsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-gold hover:bg-gold-light text-black text-xs font-semibold shadow-gold-sm transition-all active:scale-95"
          >
            <Navigation className="w-3.5 h-3.5" />
            <span>Como Chegar</span>
          </a>
        </div>
      </div>
    </div>
  );
};

interface HoursModalProps {
  isOpen: boolean;
  onClose: () => void;
  config: BarbershopConfig;
  status: BusinessStatus;
}

export const HoursModal: React.FC<HoursModalProps> = ({
  isOpen,
  onClose,
  config,
  status,
}) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="absolute inset-0" onClick={onClose} />
      
      <div className="relative w-full max-w-sm bg-bg-card border border-border-discrete rounded-2xl shadow-2xl p-5 z-10 overflow-hidden">
        <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-transparent via-gold to-transparent" />

        <button
          onClick={onClose}
          className="absolute top-3.5 right-3.5 p-1.5 text-text-secondary hover:text-text-primary rounded-full hover:bg-bg-secondary transition-colors"
          aria-label="Fechar"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="flex items-center justify-between gap-2 mb-4 pr-6">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-gold/15 border border-gold/30 flex items-center justify-center text-gold">
              <Clock className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-bold text-text-primary font-display">
                Horários
              </h3>
              <p className="text-[11px] text-[#BDBDBD]">
                Atendimento presencial
              </p>
            </div>
          </div>

          <span
            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold border ${
              status.isOpen
                ? 'bg-emerald-950/60 text-emerald-300 border-emerald-800/40'
                : 'bg-neutral-900 text-neutral-400 border-border-discrete'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                status.isOpen ? 'bg-emerald-400 animate-pulse' : 'bg-neutral-500'
              }`}
            />
            {status.statusBadge}
          </span>
        </div>

        <div className="divide-y divide-border-discrete/40 bg-bg-secondary/70 rounded-xl border border-border-discrete p-2 text-xs">
          {config.schedule.map((item) => {
            const isToday = item.dayOfWeek === status.currentDayOfWeek;
            return (
              <div
                key={item.dayLabel}
                className={`py-2 px-2.5 rounded-lg flex items-center justify-between ${
                  isToday
                    ? 'bg-gold/15 border border-gold/30 text-gold-light font-semibold my-0.5'
                    : 'text-[#D4D4D4]'
                }`}
              >
                <div className="flex items-center gap-1.5">
                  <span>{item.dayLabel}</span>
                  {isToday && (
                    <span className="text-[9px] uppercase px-1.5 py-0.2 rounded bg-gold text-black font-bold">
                      Hoje
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  <span className={isToday ? 'text-gold' : item.isOpen ? 'text-[#BDBDBD]' : 'text-neutral-500'}>
                    {item.displayHours}
                  </span>
                  {isToday && status.isOpen && (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-4 pt-3 border-t border-border-discrete/60 text-center">
          <p className="text-[11px] text-[#A3A3A3]">
            {status.statusDetails}
          </p>
        </div>
      </div>
    </div>
  );
};
