import React, { useState, useEffect, useRef } from 'react';
import { 
  Scissors, 
  Plus, 
  Edit3, 
  Trash2, 
  Check, 
  X, 
  Clock, 
  DollarSign, 
  Star, 
  Upload, 
  AlertCircle,
  ToggleLeft,
  ToggleRight,
  Info
} from 'lucide-react';
import { AdminUser } from '../../services/authService';
import { servicesService, BarberServiceItem } from '../../services/servicesService';

interface AdminServicesProps {
  currentUser: AdminUser;
}

export const AdminServices: React.FC<AdminServicesProps> = ({ currentUser }) => {
  const barberId = currentUser.barberId || 'carlos-silva';

  const [services, setServices] = useState<BarberServiceItem[]>(() =>
    servicesService.getServicesByBarber(barberId)
  );

  // Modal State: Create / Edit
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingService, setEditingService] = useState<BarberServiceItem | null>(null);

  // Form Fields
  const [formName, setFormName] = useState('');
  const [formDescription, setFormDescription] = useState('');
  const [formPrice, setFormPrice] = useState<number | ''>(40);
  const [formDuration, setFormDuration] = useState<number | ''>(30);
  const [formImageUrl, setFormImageUrl] = useState('');
  const [formIsPopular, setFormIsPopular] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Confirmation for Delete Modal
  const [serviceToDelete, setServiceToDelete] = useState<BarberServiceItem | null>(null);

  // Success Feedback
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);

  // Refresh services if user changes
  useEffect(() => {
    setServices(servicesService.getServicesByBarber(barberId));
  }, [barberId]);

  const showNotification = (msg: string) => {
    setFeedbackMessage(msg);
    setTimeout(() => {
      setFeedbackMessage(null);
    }, 3500);
  };

  const handleOpenCreateModal = () => {
    setEditingService(null);
    setFormName('');
    setFormDescription('');
    setFormPrice(40);
    setFormDuration(30);
    setFormImageUrl('https://images.unsplash.com/photo-1622286342621-4bd786c2447c?auto=format&fit=crop&w=700&q=80');
    setFormIsPopular(false);
    setIsModalOpen(true);
  };

  const handleOpenEditModal = (service: BarberServiceItem) => {
    setEditingService(service);
    setFormName(service.name);
    setFormDescription(service.description);
    setFormPrice(service.price);
    setFormDuration(service.durationMinutes);
    setFormImageUrl(service.imageUrl);
    setFormIsPopular(!!service.isPopular);
    setIsModalOpen(true);
  };

  // Image Upload handler (with data URL preview)
  const handleImageFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => {
        if (typeof reader.result === 'string') {
          setFormImageUrl(reader.result);
        }
      };
      reader.readAsDataURL(file);
    }
  };

  const handleSaveService = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formName.trim()) return;

    const numericPrice = typeof formPrice === 'number' ? formPrice : parseFloat(formPrice) || 0;
    const numericDuration = typeof formDuration === 'number' ? formDuration : parseInt(formDuration as any, 10) || 30;

    if (editingService) {
      // Update existing
      servicesService.updateService(barberId, editingService.id, {
        name: formName.trim(),
        description: formDescription.trim(),
        price: numericPrice,
        durationMinutes: numericDuration,
        imageUrl: formImageUrl,
        isPopular: formIsPopular,
      });
      showNotification(`Serviço "${formName}" atualizado com sucesso!`);
    } else {
      // Add new
      servicesService.addService(barberId, {
        name: formName.trim(),
        description: formDescription.trim(),
        price: numericPrice,
        durationMinutes: numericDuration,
        imageUrl: formImageUrl,
        isPopular: formIsPopular,
      });
      showNotification(`Novo serviço "${formName}" cadastrado com sucesso!`);
    }

    setServices(servicesService.getServicesByBarber(barberId));
    setIsModalOpen(false);
  };

  // Toggle Active/Inactive
  const handleToggleActive = (service: BarberServiceItem) => {
    servicesService.toggleActive(barberId, service.id);
    const updated = servicesService.getServicesByBarber(barberId);
    setServices(updated);
    showNotification(
      service.active 
        ? `Serviço "${service.name}" desativado temporariamente.`
        : `Serviço "${service.name}" reativado para agendamentos!`
    );
  };

  // Confirm and Delete Service
  const handleConfirmDelete = () => {
    if (!serviceToDelete) return;
    servicesService.deleteService(barberId, serviceToDelete.id);
    setServices(servicesService.getServicesByBarber(barberId));
    showNotification(`Serviço "${serviceToDelete.name}" excluído.`);
    setServiceToDelete(null);
  };

  return (
    <div className="space-y-6">
      {/* 1. Header Card */}
      <div className="bg-bg-card border border-border-discrete rounded-2xl p-4 sm:p-6 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <div className="p-2 bg-gold/10 text-gold rounded-xl border border-gold/20">
                <Scissors className="w-5 h-5" />
              </div>
              <h2 className="text-base sm:text-xl font-bold font-display text-text-primary">
                Meus Serviços & Catálogo
              </h2>
            </div>
            <p className="text-xs text-[#A3A3A3] mt-1">
              Gerencie seus serviços, preços, durações e disponibilidades. 
              Configurações exclusivas do profissional <strong className="text-gold">{currentUser.name}</strong>.
            </p>
          </div>

          <button
            onClick={handleOpenCreateModal}
            className="w-full sm:w-auto px-5 py-2.5 rounded-xl font-bold text-xs uppercase tracking-wider bg-gold text-black hover:bg-gold-light active:scale-95 transition-all flex items-center justify-center gap-2 shadow-gold-sm shrink-0"
          >
            <Plus className="w-4 h-4 text-black stroke-[3]" />
            <span>Novo Serviço</span>
          </button>
        </div>

        {/* Feedback message banner */}
        {feedbackMessage && (
          <div className="mt-4 p-3 bg-emerald-500/10 border border-emerald-500/30 rounded-xl flex items-center gap-2 text-xs text-emerald-400 animate-fadeIn">
            <Check className="w-4 h-4 shrink-0" />
            <span>{feedbackMessage}</span>
          </div>
        )}
      </div>

      {/* 2. Grid de Serviços */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4">
        {services.map((service) => (
          <div
            key={service.id}
            className={`bg-bg-card border rounded-2xl p-3.5 sm:p-4 transition-all flex flex-col justify-between gap-3 shadow-sm ${
              service.active
                ? 'border-border-discrete hover:border-gold/40'
                : 'border-border-discrete/50 opacity-60 bg-bg-secondary/30'
            }`}
          >
            <div className="flex gap-3 sm:gap-4 items-start">
              {/* Thumbnail com badge de Destaque */}
              <div className="relative w-20 h-20 sm:w-24 sm:h-24 rounded-xl overflow-hidden shrink-0 bg-bg-secondary border border-border-discrete">
                <img
                  src={service.imageUrl}
                  alt={service.name}
                  className="w-full h-full object-cover object-center"
                />
                {service.isPopular && (
                  <span className="absolute top-1 left-1 px-1.5 py-0.5 rounded text-[8.5px] font-bold bg-gold text-black flex items-center gap-0.5 shadow">
                    <Star className="w-2.5 h-2.5 fill-black" />
                    Destaque
                  </span>
                )}
                {!service.active && (
                  <div className="absolute inset-0 bg-black/60 flex items-center justify-center">
                    <span className="text-[10px] font-bold text-neutral-300 uppercase px-1 py-0.5 bg-black/80 rounded border border-neutral-700">
                      Inativo
                    </span>
                  </div>
                )}
              </div>

              {/* Informações do Serviço */}
              <div className="flex-1 min-w-0">
                <div className="flex items-start justify-between gap-1.5">
                  <h3 className="font-bold text-sm sm:text-base text-text-primary truncate">
                    {service.name}
                  </h3>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider shrink-0 ${
                      service.active
                        ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                        : 'bg-neutral-800 text-neutral-400 border border-neutral-700'
                    }`}
                  >
                    {service.active ? 'Ativo' : 'Inativo'}
                  </span>
                </div>

                <p className="text-xs text-[#A3A3A3] mt-1 line-clamp-2 leading-relaxed">
                  {service.description || 'Sem descrição cadastrada.'}
                </p>

                {/* Preço e Duração */}
                <div className="flex items-center gap-3 mt-2.5 text-xs">
                  <span className="font-extrabold text-gold text-sm">
                    {service.priceDisplay}
                  </span>
                  <span className="text-neutral-500">•</span>
                  <span className="text-[#A3A3A3] flex items-center gap-1 font-medium">
                    <Clock className="w-3 h-3 text-neutral-400" />
                    {service.durationDisplay}
                  </span>
                </div>
              </div>
            </div>

            {/* Ações: Ativar/Desativar, Editar e Excluir */}
            <div className="flex items-center justify-between pt-2.5 border-t border-border-discrete/70 gap-2">
              <button
                type="button"
                onClick={() => handleToggleActive(service)}
                className={`text-xs font-semibold flex items-center gap-1.5 px-2.5 py-1 rounded-lg transition-colors ${
                  service.active
                    ? 'text-neutral-400 hover:text-amber-400 hover:bg-amber-500/10'
                    : 'text-emerald-400 hover:text-emerald-300 hover:bg-emerald-500/10'
                }`}
                title={service.active ? 'Desativar temporariamente' : 'Ativar serviço'}
              >
                {service.active ? (
                  <>
                    <ToggleRight className="w-4 h-4 text-emerald-400" />
                    <span className="text-[11px]">Desativar</span>
                  </>
                ) : (
                  <>
                    <ToggleLeft className="w-4 h-4 text-neutral-500" />
                    <span className="text-[11px]">Ativar</span>
                  </>
                )}
              </button>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleOpenEditModal(service)}
                  className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-bg-secondary hover:bg-gold/15 text-neutral-300 hover:text-gold border border-border-discrete hover:border-gold/40 transition-all flex items-center gap-1"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>Editar</span>
                </button>

                <button
                  type="button"
                  onClick={() => setServiceToDelete(service)}
                  className="p-1.5 rounded-xl text-neutral-500 hover:text-rose-400 hover:bg-rose-500/10 border border-transparent hover:border-rose-500/20 transition-all"
                  title="Excluir serviço"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>

      {services.length === 0 && (
        <div className="p-12 text-center bg-bg-card border border-border-discrete rounded-2xl">
          <Scissors className="w-12 h-12 text-neutral-600 mx-auto mb-3 opacity-60" />
          <h3 className="text-base font-bold text-text-primary">
            Nenhum serviço cadastrado
          </h3>
          <p className="text-xs text-neutral-400 mt-1">
            Clique no botão "+ Novo Serviço" acima para cadastrar seu primeiro serviço.
          </p>
        </div>
      )}

      {/* ================= MODAL DE CRIAÇÃO / EDIÇÃO ================= */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-sm animate-fadeIn">
          <div className="bg-bg-card border border-border-discrete rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto p-5 sm:p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-border-discrete">
              <h3 className="text-base font-bold text-text-primary font-display flex items-center gap-2">
                <Scissors className="w-4 h-4 text-gold" />
                <span>{editingService ? 'Editar Serviço' : 'Novo Serviço'}</span>
              </h3>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-bg-secondary"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveService} className="space-y-4 text-xs">
              {/* Nome */}
              <div>
                <label className="block text-[11px] text-neutral-300 font-semibold mb-1">
                  Nome do Serviço *
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ex: Corte Degradê Navalhado"
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  className="w-full bg-bg-secondary border border-border-discrete rounded-xl p-2.5 text-text-primary focus:outline-none focus:border-gold placeholder:text-neutral-600"
                />
              </div>

              {/* Descrição */}
              <div>
                <label className="block text-[11px] text-neutral-300 font-semibold mb-1">
                  Descrição detalhada
                </label>
                <textarea
                  rows={2}
                  placeholder="Descreva o procedimento, acabamentos ou produtos inclusos..."
                  value={formDescription}
                  onChange={(e) => setFormDescription(e.target.value)}
                  className="w-full bg-bg-secondary border border-border-discrete rounded-xl p-2.5 text-text-primary focus:outline-none focus:border-gold placeholder:text-neutral-600 resize-none"
                />
              </div>

              {/* Upload e Imagem com Preview */}
              <div>
                <label className="block text-[11px] text-neutral-300 font-semibold mb-1">
                  Foto do Serviço
                </label>
                <div className="flex items-center gap-3">
                  <div className="w-16 h-16 rounded-xl overflow-hidden bg-bg-secondary border border-border-discrete shrink-0 relative">
                    {formImageUrl ? (
                      <img
                        src={formImageUrl}
                        alt="Preview"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-neutral-600">
                        <Scissors className="w-6 h-6" />
                      </div>
                    )}
                  </div>

                  <div className="flex-1 space-y-1.5">
                    <input
                      type="file"
                      ref={fileInputRef}
                      accept="image/*"
                      onChange={handleImageFileChange}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-bg-secondary hover:bg-neutral-800 border border-border-discrete hover:border-gold/50 text-neutral-300 flex items-center gap-1.5 transition-all"
                    >
                      <Upload className="w-3.5 h-3.5 text-gold" />
                      <span>Fazer upload de foto</span>
                    </button>
                    <input
                      type="url"
                      placeholder="Ou cole a URL da imagem..."
                      value={formImageUrl}
                      onChange={(e) => setFormImageUrl(e.target.value)}
                      className="w-full bg-bg-secondary border border-border-discrete rounded-xl p-1.5 text-[11px] text-text-primary focus:outline-none focus:border-gold placeholder:text-neutral-600"
                    />
                  </div>
                </div>
              </div>

              {/* Preço e Duração em Minutos */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-neutral-300 font-semibold mb-1 flex items-center gap-1">
                    <DollarSign className="w-3 h-3 text-gold" />
                    <span>Preço (R$) *</span>
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    required
                    value={formPrice}
                    onChange={(e) => setFormPrice(e.target.value === '' ? '' : parseFloat(e.target.value))}
                    className="w-full bg-bg-secondary border border-border-discrete rounded-xl p-2.5 text-text-primary font-bold focus:outline-none focus:border-gold"
                  />
                </div>

                <div>
                  <label className="block text-[11px] text-neutral-300 font-semibold mb-1 flex items-center gap-1">
                    <Clock className="w-3 h-3 text-gold" />
                    <span>Duração (minutos) *</span>
                  </label>
                  <input
                    type="number"
                    step="5"
                    min="5"
                    max="300"
                    required
                    value={formDuration}
                    onChange={(e) => setFormDuration(e.target.value === '' ? '' : parseInt(e.target.value, 10))}
                    className="w-full bg-bg-secondary border border-border-discrete rounded-xl p-2.5 text-text-primary font-bold focus:outline-none focus:border-gold"
                  />
                </div>
              </div>

              {/* Opção para Destacar o Serviço */}
              <div className="flex items-center gap-2.5 p-3 rounded-xl bg-bg-secondary/60 border border-border-discrete/70 cursor-pointer select-none">
                <input
                  type="checkbox"
                  id="formIsPopular"
                  checked={formIsPopular}
                  onChange={(e) => setFormIsPopular(e.target.checked)}
                  className="w-4 h-4 rounded text-gold focus:ring-0 bg-neutral-900 border-neutral-700 cursor-pointer"
                />
                <label htmlFor="formIsPopular" className="text-xs text-text-primary font-semibold flex items-center gap-1 cursor-pointer">
                  <Star className="w-3.5 h-3.5 text-gold fill-gold" />
                  <span>Destacar este serviço (Selo "Destaque" na vitrine pública)</span>
                </label>
              </div>

              {/* Info nota */}
              <div className="text-[11px] text-neutral-400 flex items-start gap-1.5 p-2.5 rounded-xl bg-bg-secondary/30 border border-border-discrete/40">
                <Info className="w-3.5 h-3.5 text-gold shrink-0 mt-0.5" />
                <span>
                  As alterações refletem imediatamente na área pública do cliente e novos agendamentos calcularão a duração e o valor automaticamente.
                </span>
              </div>

              {/* Ações do Formulário */}
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-border-discrete">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-neutral-400 hover:text-white bg-bg-secondary hover:bg-neutral-800 transition-colors"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-gold text-black font-bold hover:bg-gold-light active:scale-95 transition-all shadow-gold-sm"
                >
                  Salvar Serviço
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= MODAL DE CONFIRMAÇÃO DE EXCLUSÃO ================= */}
      {serviceToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fadeIn">
          <div className="bg-bg-card border border-border-discrete rounded-2xl max-w-sm w-full p-5 shadow-2xl space-y-4">
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-400">
                <AlertCircle className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-text-primary">
                  Excluir Serviço?
                </h3>
                <p className="text-xs text-neutral-400 mt-0.5">
                  Esta ação não pode ser desfeita.
                </p>
              </div>
            </div>

            <p className="text-xs text-neutral-300 leading-relaxed bg-bg-secondary p-3 rounded-xl border border-border-discrete">
              Tem certeza que deseja remover permanentemente o serviço{' '}
              <strong className="text-white font-bold">"{serviceToDelete.name}"</strong>? 
              <br />
              <span className="text-[11px] text-neutral-400 mt-1 block">
                Agendamentos já realizados anteriormente não serão afetados.
              </span>
            </p>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setServiceToDelete(null)}
                className="px-3.5 py-2 rounded-xl text-xs text-neutral-400 hover:text-white bg-bg-secondary hover:bg-neutral-800"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-500 text-white transition-all shadow-sm"
              >
                Confirmar Exclusão
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
