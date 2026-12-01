import React from 'react';
import { UserCheck } from 'lucide-react';
import { TeamMember } from '../data/barbershopData';

interface TeamSectionProps {
  team: TeamMember[];
  selectedBarberId?: string | null;
  onSelectBarber?: (barber: TeamMember) => void;
}

export const TeamSection: React.FC<TeamSectionProps> = ({
  team,
  selectedBarberId,
  onSelectBarber,
}) => {
  return (
    <section id="equipe" className="w-full max-w-4xl mx-auto px-4 mt-6 sm:mt-8 scroll-mt-6">
      {/* Section Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between mb-4 pb-2 border-b border-border-discrete/80">
        <div>
          <span className="text-[11px] font-semibold uppercase tracking-[0.2em] text-gold block mb-0.5">
            Especialistas
          </span>
          <h2 className="text-lg sm:text-xl font-bold text-[#F5F5F5] font-display tracking-tight">
            Nossa Equipe
          </h2>
        </div>
        <p className="text-xs text-[#A3A3A3] mt-0.5 sm:mt-0">
          Profissionais dedicados ao seu estilo
        </p>
      </div>

      {/* Compact Team Cards */}
      <div className="flex sm:grid sm:grid-cols-3 gap-3 overflow-x-auto no-scrollbar pb-1 sm:pb-0 snap-x snap-mandatory">
        {team.map((member) => {
          const isSelected = selectedBarberId === member.id;

          return (
            <div
              key={member.id}
              onClick={() => onSelectBarber && onSelectBarber(member)}
              className={`min-w-[200px] sm:min-w-0 snap-center bg-bg-card rounded-xl border p-2.5 transition-all duration-200 flex flex-col justify-between group cursor-pointer ${
                isSelected
                  ? 'border-gold shadow-gold-sm bg-gradient-to-b from-bg-card to-[#1a1711]'
                  : 'border-border-discrete hover:border-gold/40 hover:bg-bg-cardHover'
              }`}
            >
              <div>
                {/* Compact Photo with aspect ratio */}
                <div className="relative aspect-[4/3.2] w-full rounded-lg overflow-hidden mb-2.5 bg-bg-secondary border border-border-discrete/60">
                  <img
                    src={member.imageUrl}
                    alt={member.name}
                    className="w-full h-full object-cover object-top group-hover:scale-105 transition-transform duration-500 filter brightness-[0.92] contrast-[1.05]"
                    loading="lazy"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent pointer-events-none" />

                  {/* Specialty Badge on Photo */}
                  <div className="absolute bottom-1.5 left-1.5 right-1.5">
                    <span className="inline-block px-2 py-0.5 rounded text-[9px] font-semibold bg-black/85 backdrop-blur-md text-gold border border-gold/30 truncate max-w-full">
                      {member.role}
                    </span>
                  </div>
                </div>

                {/* Name */}
                <h3 className="font-semibold text-sm text-[#F5F5F5] group-hover:text-gold-light transition-colors truncate">
                  {member.name}
                </h3>

                {/* Bio displayed fully without ellipsis or clipping */}
                <p className="text-[11px] text-[#BDBDBD] mt-1 leading-relaxed">
                  {member.bio}
                </p>
              </div>

              {/* Card Footer */}
              <div className="mt-2.5 pt-2 border-t border-border-discrete/40 flex items-center justify-between text-[11px]">
                <span className="text-[#A3A3A3]">
                  Com hora marcada
                </span>
                <span className="text-xs text-gold flex items-center gap-1 font-medium group-hover:translate-x-0.5 transition-transform">
                  <UserCheck className="w-3.5 h-3.5" />
                  <span>Escolher</span>
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};
