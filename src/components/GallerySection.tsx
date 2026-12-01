import React, { useState } from 'react';
import { Image as ImageIcon, X } from 'lucide-react';
import { BarbershopGalleryItem } from '../data/barbershopData';

interface GallerySectionProps {
  images?: BarbershopGalleryItem[];
  barbershopName: string;
}

export const GallerySection: React.FC<GallerySectionProps> = ({
  images = [],
  barbershopName,
}) => {
  const [selectedUrl, setSelectedUrl] = useState<string | null>(null);

  if (!images || images.length === 0) return null;

  return (
    <section className="w-full max-w-4xl mx-auto px-4 mt-8 sm:mt-10">
      <div className="flex items-center justify-between mb-3.5 px-0.5">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-gold/10 border border-gold/25 flex items-center justify-center text-gold">
            <ImageIcon className="w-3.5 h-3.5" />
          </div>
          <div>
            <h2 className="text-base sm:text-lg font-bold text-text-primary font-display leading-tight">
              Galeria
            </h2>
            <p className="text-[11px] text-[#A3A3A3]">
              Ambiente e trabalhos da {barbershopName}
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        {images.map((photo) => (
          <button
            key={photo.id}
            type="button"
            onClick={() => setSelectedUrl(photo.url)}
            className="group relative aspect-[4/3] rounded-xl overflow-hidden bg-bg-card border border-border-discrete hover:border-gold/50 transition-all active:scale-[0.98]"
          >
            <img
              src={photo.url}
              alt={`Galeria ${barbershopName}`}
              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
              loading="lazy"
            />
          </button>
        ))}
      </div>

      {selectedUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/90 backdrop-blur-sm animate-in fade-in duration-150"
          onClick={() => setSelectedUrl(null)}
        >
          <button
            type="button"
            onClick={() => setSelectedUrl(null)}
            className="absolute top-4 right-4 p-2 rounded-full bg-bg-card/90 border border-border-discrete text-white hover:text-gold transition-colors"
            aria-label="Fechar visualização"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={selectedUrl}
            alt={`Foto da galeria ${barbershopName}`}
            className="max-w-full max-h-[85vh] rounded-2xl border border-gold/30 shadow-2xl object-contain"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </section>
  );
};
