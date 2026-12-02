import React from 'react';
import { Plus, Check } from 'lucide-react';
import { ServiceItem } from '../data/barbershopData';

interface ServicesSectionProps {
  services: ServiceItem[];
  selectedServiceIds: string[];
  onToggleService: (service: ServiceItem) => void;
}

export const ServicesSection: React.FC<ServicesSectionProps> = ({
  services,
  selectedServiceIds,
  onToggleService,
}) => {
  return (
    <section id="servicos" className="w-full max-w-4xl mx-auto px-4 mt-6 sm:mt-7 scroll-mt-6">
      {/* Section Title */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between mb-3.5 pb-2 border-b border-border-discrete/80">
        <div>
          <span className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-[0.2em] text-gold block mb-0.5">
            Menu de Cuidados
          </span>
          <h2 className="text-base sm:text-lg font-bold text-[#F5F5F5] font-display tracking-tight">
            Nossos Serviços
          </h2>
        </div>
        <div className="flex items-center gap-2 mt-0.5 sm:mt-0">
          <p className="text-[11px] text-[#A3A3A3]">
            Toque para selecionar
          </p>
          {selectedServiceIds.length > 0 && (
            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-gold text-black">
              {selectedServiceIds.length} {selectedServiceIds.length === 1 ? 'selecionado' : 'selecionados'}
            </span>
          )}
        </div>
      </div>

      {/* Services Grid with Balanced Golden Proportion */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 sm:gap-3">
        {services.map((service) => {
          const isSelected = selectedServiceIds.includes(service.id);

          return (
            <article
              key={service.id}
              onClick={() => onToggleService(service)}
              className={`group relative bg-bg-card hover:bg-bg-cardHover border rounded-xl p-2.5 sm:p-3 transition-all duration-200 cursor-pointer flex gap-3 items-center select-none ${
                isSelected
                  ? 'border-gold shadow-gold-sm bg-gradient-to-r from-bg-card to-[#1d1912]'
                  : 'border-border-discrete hover:border-gold/40'
              }`}
            >
              {/* Proportional Service Thumbnail (68px mobile / 76px desktop) */}
              <div className="relative w-[68px] h-[68px] sm:w-[76px] sm:h-[76px] rounded-xl overflow-hidden shrink-0 bg-bg-secondary border border-border-discrete/50">
                <img
                  src={service.imageUrl}
                  alt={service.name}
                  className="w-full h-full object-cover object-center group-hover:scale-105 transition-transform duration-500"
                  loading="lazy"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/40 via-transparent to-transparent pointer-events-none" />
              </div>

              {/* Service Info */}
              <div className="flex-1 min-w-0 pr-0.5">
                {/* Title & Proportional "Destaque" Badge Aligned in the Same Row */}
                <div className="flex items-center justify-between gap-1.5">
                  <h3 className="font-semibold text-xs sm:text-sm text-text-primary group-hover:text-gold-light transition-colors truncate">
                    {service.name}
                  </h3>

                  {service.isPopular && (
                    <span className="shrink-0 px-2 py-0.5 rounded-full text-[9.5px] font-semibold bg-gold/20 text-gold-light border border-gold/40 leading-none">
                      Destaque
                    </span>
                  )}
                </div>

                {/* Short description (10% smaller font, single line on desktop without ellipsis) */}
                <p className="text-[10px] sm:text-[10.8px] text-[#BDBDBD] mt-1 leading-snug">
                  {service.description}
                </p>

                {/* Price & Selection Footer */}
                <div className="mt-2 flex items-center justify-between gap-2 pt-1.5 border-t border-border-discrete/40">
                  <span className="text-xs sm:text-sm font-bold text-gold font-display">
                    {service.priceDisplay}
                  </span>

                  <button
                    type="button"
                    className={`w-6 h-6 sm:w-7 sm:h-7 rounded-lg flex items-center justify-center transition-all ${
                      isSelected
                        ? 'bg-gold text-black shadow-gold-sm'
                        : 'bg-bg-secondary hover:bg-gold hover:text-black text-text-secondary border border-border-discrete'
                    }`}
                    aria-label={`Selecionar ${service.name}`}
                  >
                    {isSelected ? (
                      <Check className="w-3.5 h-3.5 stroke-[3]" />
                    ) : (
                      <Plus className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
};
