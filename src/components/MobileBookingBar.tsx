import React from 'react';
import { Calendar } from 'lucide-react';

interface MobileBookingBarProps {
  onBookNow: () => void;
  barbershopName?: string;
  selectedCount?: number;
  totalPrice?: number;
}

export const MobileBookingBar: React.FC<MobileBookingBarProps> = ({
  onBookNow,
  selectedCount = 0,
  totalPrice = 0,
}) => {
  return (
    <div className="fixed bottom-0 left-0 right-0 z-40 sm:hidden px-4 py-3 bg-bg-main/90 backdrop-blur-lg border-t border-border-discrete/80 pb-[max(12px,env(safe-area-inset-bottom))] shadow-2xl">
      <div className="flex items-center gap-3 max-w-md mx-auto">
        <button
          onClick={onBookNow}
          className="group relative flex-1 py-3.5 px-5 rounded-xl font-bold text-xs uppercase tracking-wider text-black bg-gradient-to-r from-gold via-gold-light to-gold shadow-gold-md active:scale-95 transition-all flex items-center justify-center gap-2 overflow-hidden"
          aria-label="Agendar horário"
        >
          {/* Subtle light sweep */}
          <div className="absolute inset-0 -translate-x-full group-active:translate-x-full transition-transform duration-700 bg-gradient-to-r from-transparent via-white/30 to-transparent pointer-events-none" />

          <Calendar className="w-4 h-4 text-black stroke-[2.5]" />
          <span>AGENDAR HORÁRIO</span>
          {selectedCount > 0 && totalPrice > 0 && (
            <span className="ml-1 px-2 py-0.5 rounded-md bg-black/15 text-black font-extrabold text-[11px]">
              R$ {totalPrice.toFixed(2).replace('.', ',')}
            </span>
          )}
        </button>
      </div>
    </div>
  );
};
