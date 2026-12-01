import React, { useState } from 'react';
import { 
  X, 
  Save, 
  RotateCcw, 
  Copy, 
  Check, 
  Sliders, 
  Building2, 
  Scissors, 
  Users 
} from 'lucide-react';
import { BarbershopConfig, ServiceItem, TeamMember } from '../data/barbershopData';

interface LiveEditorDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  config: BarbershopConfig;
  onUpdateConfig: (newConfig: BarbershopConfig) => void;
  onResetToDefault: () => void;
}

export const LiveEditorDrawer: React.FC<LiveEditorDrawerProps> = ({
  isOpen,
  onClose,
  config,
  onUpdateConfig,
  onResetToDefault,
}) => {
  const [activeTab, setActiveTab] = useState<'geral' | 'servicos' | 'equipe'>('geral');
  const [copied, setCopied] = useState(false);

  // Local draft state
  const [draft, setDraft] = useState<BarbershopConfig>(config);

  // Sync draft when config changes externally
  React.useEffect(() => {
    setDraft(config);
  }, [config]);

  if (!isOpen) return null;

  const handleSave = () => {
    onUpdateConfig(draft);
    onClose();
  };

  const handleCopyCode = () => {
    const code = `export const barbershopData: BarbershopConfig = ${JSON.stringify(draft, null, 2)};`;
    navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleUpdateGeneral = (field: string, value: string) => {
    setDraft((prev) => ({
      ...prev,
      [field]: value,
    }));
  };

  const handleUpdateContact = (field: string, value: string) => {
    setDraft((prev) => ({
      ...prev,
      contact: {
        ...prev.contact,
        [field]: value,
      },
    }));
  };

  const handleUpdateService = (index: number, field: keyof ServiceItem, value: any) => {
    setDraft((prev) => {
      const updatedServices = [...prev.services];
      updatedServices[index] = {
        ...updatedServices[index],
        [field]: value,
      };
      return {
        ...prev,
        services: updatedServices,
      };
    });
  };

  const handleUpdateTeamMember = (index: number, field: keyof TeamMember, value: string) => {
    setDraft((prev) => {
      const updatedTeam = [...prev.team];
      updatedTeam[index] = {
        ...updatedTeam[index],
        [field]: value,
      };
      return {
        ...prev,
        team: updatedTeam,
      };
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/75 backdrop-blur-sm animate-in fade-in duration-200">
      {/* Backdrop */}
      <div className="absolute inset-0" onClick={onClose} />

      <div className="relative w-full max-w-lg bg-bg-card border-l border-border-discrete h-full flex flex-col shadow-2xl z-10">
        {/* Top Accent */}
        <div className="h-1 bg-gradient-to-r from-gold to-gold-light" />

        {/* Drawer Header */}
        <div className="p-4 sm:p-5 border-b border-border-discrete flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-gold/15 text-gold">
              <Sliders className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-text-primary text-base font-display">
                Editor Visual da Barbearia
              </h3>
              <p className="text-xs text-text-secondary">
                Altere textos, preços e fotos em tempo real
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-text-secondary hover:text-text-primary hover:bg-bg-secondary transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Navigation */}
        <div className="flex border-b border-border-discrete bg-bg-secondary/50 px-4 text-xs font-medium">
          <button
            onClick={() => setActiveTab('geral')}
            className={`py-3 px-3 border-b-2 flex items-center gap-1.5 transition-all ${
              activeTab === 'geral'
                ? 'border-gold text-gold font-semibold'
                : 'border-transparent text-text-secondary hover:text-text-primary'
            }`}
          >
            <Building2 className="w-3.5 h-3.5" />
            <span>Dados Gerais</span>
          </button>

          <button
            onClick={() => setActiveTab('servicos')}
            className={`py-3 px-3 border-b-2 flex items-center gap-1.5 transition-all ${
              activeTab === 'servicos'
                ? 'border-gold text-gold font-semibold'
                : 'border-transparent text-text-secondary hover:text-text-primary'
            }`}
          >
            <Scissors className="w-3.5 h-3.5" />
            <span>Serviços & Preços</span>
          </button>

          <button
            onClick={() => setActiveTab('equipe')}
            className={`py-3 px-3 border-b-2 flex items-center gap-1.5 transition-all ${
              activeTab === 'equipe'
                ? 'border-gold text-gold font-semibold'
                : 'border-transparent text-text-secondary hover:text-text-primary'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>Equipe</span>
          </button>
        </div>

        {/* Drawer Content */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 no-scrollbar">
          {/* TAB 1: GERAL */}
          {activeTab === 'geral' && (
            <div className="space-y-4 text-xs">
              <div>
                <label className="block text-text-secondary mb-1 font-medium">
                  Nome da Barbearia
                </label>
                <input
                  type="text"
                  value={draft.name}
                  onChange={(e) => handleUpdateGeneral('name', e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-bg-secondary border border-border-discrete text-text-primary focus:border-gold focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-text-secondary mb-1 font-medium">
                  Slogan / Subtítulo
                </label>
                <input
                  type="text"
                  value={draft.slogan}
                  onChange={(e) => handleUpdateGeneral('slogan', e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-bg-secondary border border-border-discrete text-text-primary focus:border-gold focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-text-secondary mb-1 font-medium">
                  Descrição Curta
                </label>
                <textarea
                  rows={3}
                  value={draft.description}
                  onChange={(e) => handleUpdateGeneral('description', e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-bg-secondary border border-border-discrete text-text-primary focus:border-gold focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-text-secondary mb-1 font-medium">
                  URL da Imagem do Banner (Fotografia do Topo)
                </label>
                <input
                  type="text"
                  value={draft.bannerImage}
                  onChange={(e) => handleUpdateGeneral('bannerImage', e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-bg-secondary border border-border-discrete text-text-primary focus:border-gold focus:outline-none"
                />
              </div>

              <div className="pt-3 border-t border-border-discrete/70 space-y-3">
                <h4 className="font-semibold text-text-primary uppercase tracking-wider text-[11px] text-gold">
                  Contatos e Redes Sociais
                </h4>

                <div>
                  <label className="block text-text-secondary mb-1 font-medium">
                    Telefone Formatado
                  </label>
                  <input
                    type="text"
                    value={draft.contact.phoneFormatted}
                    onChange={(e) => handleUpdateContact('phoneFormatted', e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-bg-secondary border border-border-discrete text-text-primary focus:border-gold focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-text-secondary mb-1 font-medium">
                    WhatsApp (apenas números com DDD)
                  </label>
                  <input
                    type="text"
                    value={draft.contact.whatsappNumber}
                    onChange={(e) => handleUpdateContact('whatsappNumber', e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-bg-secondary border border-border-discrete text-text-primary focus:border-gold focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-text-secondary mb-1 font-medium">
                    Instagram (@perfil)
                  </label>
                  <input
                    type="text"
                    value={draft.contact.instagramUsername}
                    onChange={(e) => handleUpdateContact('instagramUsername', e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-bg-secondary border border-border-discrete text-text-primary focus:border-gold focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-text-secondary mb-1 font-medium">
                    Endereço
                  </label>
                  <input
                    type="text"
                    value={draft.contact.address}
                    onChange={(e) => handleUpdateContact('address', e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-bg-secondary border border-border-discrete text-text-primary focus:border-gold focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-text-secondary mb-1 font-medium">
                    Bairro e Cidade
                  </label>
                  <input
                    type="text"
                    value={draft.contact.neighborhoodAndCity}
                    onChange={(e) => handleUpdateContact('neighborhoodAndCity', e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-bg-secondary border border-border-discrete text-text-primary focus:border-gold focus:outline-none"
                  />
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: SERVIÇOS */}
          {activeTab === 'servicos' && (
            <div className="space-y-4 text-xs">
              <p className="text-text-secondary text-[11px]">
                Edite os valores e descrições dos serviços oferecidos:
              </p>

              {draft.services.map((service, idx) => (
                <div
                  key={service.id}
                  className="p-3 rounded-xl bg-bg-secondary/70 border border-border-discrete space-y-2.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-text-primary">
                      #{idx + 1} {service.name}
                    </span>
                    <span className="text-gold font-bold">{service.priceDisplay}</span>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-text-secondary text-[10px] mb-1">
                        Nome do Serviço
                      </label>
                      <input
                        type="text"
                        value={service.name}
                        onChange={(e) => handleUpdateService(idx, 'name', e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg bg-bg-card border border-border-discrete text-text-primary focus:border-gold focus:outline-none text-xs"
                      />
                    </div>

                    <div>
                      <label className="block text-text-secondary text-[10px] mb-1">
                        Preço Exibido
                      </label>
                      <input
                        type="text"
                        value={service.priceDisplay}
                        onChange={(e) => handleUpdateService(idx, 'priceDisplay', e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg bg-bg-card border border-border-discrete text-text-primary focus:border-gold focus:outline-none text-xs"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-text-secondary text-[10px] mb-1">
                        Duração
                      </label>
                      <input
                        type="text"
                        value={service.durationDisplay}
                        onChange={(e) => handleUpdateService(idx, 'durationDisplay', e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg bg-bg-card border border-border-discrete text-text-primary focus:border-gold focus:outline-none text-xs"
                      />
                    </div>

                    <div>
                      <label className="block text-text-secondary text-[10px] mb-1">
                        Preço Numérico (R$)
                      </label>
                      <input
                        type="number"
                        value={service.price}
                        onChange={(e) => handleUpdateService(idx, 'price', parseFloat(e.target.value) || 0)}
                        className="w-full px-2.5 py-1.5 rounded-lg bg-bg-card border border-border-discrete text-text-primary focus:border-gold focus:outline-none text-xs"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-text-secondary text-[10px] mb-1">
                      Breve Descrição
                    </label>
                    <textarea
                      rows={2}
                      value={service.description}
                      onChange={(e) => handleUpdateService(idx, 'description', e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-bg-card border border-border-discrete text-text-primary focus:border-gold focus:outline-none text-xs"
                    />
                  </div>

                  <div>
                    <label className="block text-text-secondary text-[10px] mb-1">
                      URL da Imagem
                    </label>
                    <input
                      type="text"
                      value={service.imageUrl}
                      onChange={(e) => handleUpdateService(idx, 'imageUrl', e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-bg-card border border-border-discrete text-text-primary focus:border-gold focus:outline-none text-xs"
                    />
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* TAB 3: EQUIPE */}
          {activeTab === 'equipe' && (
            <div className="space-y-4 text-xs">
              <p className="text-text-secondary text-[11px]">
                Edite os profissionais e suas especialidades:
              </p>

              {draft.team.map((barber, idx) => (
                <div
                  key={barber.id}
                  className="p-3 rounded-xl bg-bg-secondary/70 border border-border-discrete space-y-2.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-text-primary">
                      {barber.name}
                    </span>
                    <span className="text-gold text-xs">{barber.role}</span>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-text-secondary text-[10px] mb-1">
                        Nome
                      </label>
                      <input
                        type="text"
                        value={barber.name}
                        onChange={(e) => handleUpdateTeamMember(idx, 'name', e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg bg-bg-card border border-border-discrete text-text-primary focus:border-gold focus:outline-none text-xs"
                      />
                    </div>

                    <div>
                      <label className="block text-text-secondary text-[10px] mb-1">
                        Especialidade / Cargo
                      </label>
                      <input
                        type="text"
                        value={barber.role}
                        onChange={(e) => handleUpdateTeamMember(idx, 'role', e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg bg-bg-card border border-border-discrete text-text-primary focus:border-gold focus:outline-none text-xs"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-text-secondary text-[10px] mb-1">
                      Biografia / Descrição
                    </label>
                    <textarea
                      rows={2}
                      value={barber.bio}
                      onChange={(e) => handleUpdateTeamMember(idx, 'bio', e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-bg-card border border-border-discrete text-text-primary focus:border-gold focus:outline-none text-xs"
                    />
                  </div>

                  <div>
                    <label className="block text-text-secondary text-[10px] mb-1">
                      URL da Foto
                    </label>
                    <input
                      type="text"
                      value={barber.imageUrl}
                      onChange={(e) => handleUpdateTeamMember(idx, 'imageUrl', e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-bg-card border border-border-discrete text-text-primary focus:border-gold focus:outline-none text-xs"
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Drawer Footer Actions */}
        <div className="p-4 border-t border-border-discrete bg-bg-secondary/70 flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <button
              onClick={handleSave}
              className="flex-1 py-2.5 px-4 rounded-xl font-bold text-xs bg-gold hover:bg-gold-light text-black flex items-center justify-center gap-1.5 shadow-gold-sm transition-all"
            >
              <Save className="w-4 h-4" />
              <span>Aplicar na Tela Agora</span>
            </button>

            <button
              onClick={handleCopyCode}
              className="py-2.5 px-3 rounded-xl text-xs bg-bg-card border border-border-discrete hover:border-gold text-text-secondary hover:text-gold flex items-center gap-1.5 transition-colors"
              title="Copiar código para colar no barbershopData.ts"
            >
              {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
              <span>{copied ? 'Copiado!' : 'Copiar TS'}</span>
            </button>
          </div>

          <div className="flex items-center justify-between text-[11px] text-text-muted px-1">
            <button
              onClick={() => {
                onResetToDefault();
                onClose();
              }}
              className="text-neutral-500 hover:text-red-400 flex items-center gap-1 transition-colors"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Restaurar Padrão</span>
            </button>
            <span>Salvo no seu navegador (localStorage)</span>
          </div>
        </div>
      </div>
    </div>
  );
};
