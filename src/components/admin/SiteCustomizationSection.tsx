import React, { useState, useEffect, useRef } from 'react';
import {
  Palette,
  Upload,
  Trash2,
  RefreshCw,
  Image as ImageIcon,
  MapPin,
  Phone,
  Globe,
  Check,
  ExternalLink,
  AlertTriangle,
  Lock,
  Save,
  Plus,
  Loader2,
} from 'lucide-react';
import { AdminUser, authService } from '../../services/authService';
import {
  siteConfigService,
  DEFAULT_BARBERSHOP_ID,
  MAX_GALLERY_PHOTOS,
} from '../../services/siteConfigService';
import { BarbershopGalleryItem } from '../../data/barbershopData';
import { InstagramIcon } from '../icons/InstagramIcon';

interface SiteCustomizationSectionProps {
  currentUser: AdminUser;
  onPreviewSite?: () => void;
  embedded?: boolean;
}

export const SiteCustomizationSection: React.FC<SiteCustomizationSectionProps> = ({
  currentUser,
  onPreviewSite,
  embedded = false,
}) => {
  const barbershopId = currentUser.barbershopId || DEFAULT_BARBERSHOP_ID;
  const isOwner = authService.isBarbershopOwner(currentUser);

  const [name, setName] = useState('');
  const [logoUrl, setLogoUrl] = useState('');
  const [bannerImageUrl, setBannerImageUrl] = useState('');
  const [galleryImages, setGalleryImages] = useState<BarbershopGalleryItem[]>([]);
  const [homeTitle, setHomeTitle] = useState('');
  const [homeDescription, setHomeDescription] = useState('');
  const [fullAddress, setFullAddress] = useState('');
  const [whatsappPhone, setWhatsappPhone] = useState('');
  const [instagram, setInstagram] = useState('');
  const [facebook, setFacebook] = useState('');
  const [googleMapsUrl, setGoogleMapsUrl] = useState('');

  const [isUploading, setIsUploading] = useState<'logo' | 'banner' | 'gallery' | null>(null);
  const [isLoadingSettings, setIsLoadingSettings] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isSaved, setIsSaved] = useState(false);

  const logoInputRef = useRef<HTMLInputElement>(null);
  const bannerInputRef = useRef<HTMLInputElement>(null);
  const galleryAddInputRef = useRef<HTMLInputElement>(null);
  const galleryReplaceInputRef = useRef<HTMLInputElement>(null);
  const [replacingGalleryId, setReplacingGalleryId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    const applySettings = (current: ReturnType<typeof siteConfigService.getSettings>) => {
      setName(current.name);
      setLogoUrl(current.logoUrl);
      setBannerImageUrl(current.bannerImageUrl);
      setGalleryImages(current.galleryImages || []);
      setHomeTitle(current.homeTitle);
      setHomeDescription(current.homeDescription);
      setFullAddress(current.fullAddress);
      setWhatsappPhone(current.whatsappPhone);
      setInstagram(current.instagram);
      setFacebook(current.facebook);
      setGoogleMapsUrl(current.googleMapsUrl);
    };

    applySettings(siteConfigService.getSettings(barbershopId));
    setIsLoadingSettings(true);

    siteConfigService
      .fetchSettings(barbershopId, true)
      .then(({ settings, error }) => {
        if (!active) return;
        applySettings(settings);
        if (error) {
          setSaveError(error);
        }
      })
      .finally(() => {
        if (active) setIsLoadingSettings(false);
      });

    return () => {
      active = false;
    };
  }, [barbershopId]);

  const handleSingleImageUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    preset: 'logo' | 'banner'
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setUploadError(null);
    setSaveError(null);
    setIsUploading(preset);
    try {
      const res = await siteConfigService.uploadImage(file, preset, barbershopId);
      const uploadedUrl = res.url || res.dataUrl;
      if (!res.valid || !uploadedUrl) {
        setUploadError(res.error || 'Arquivo inválido.');
        return;
      }
      if (preset === 'logo') {
        setLogoUrl(uploadedUrl);
      } else {
        setBannerImageUrl(uploadedUrl);
      }
    } finally {
      setIsUploading(null);
    }
  };

  const handleGalleryAdd = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    setUploadError(null);
    setSaveError(null);

    const remainingSlots = MAX_GALLERY_PHOTOS - galleryImages.length;
    if (remainingSlots <= 0) {
      setUploadError(`Limite máximo de ${MAX_GALLERY_PHOTOS} fotos na galeria atingido.`);
      return;
    }

    const filesToProcess = files.slice(0, remainingSlots);
    setIsUploading('gallery');

    try {
      const added: BarbershopGalleryItem[] = [];
      for (const file of filesToProcess) {
        const res = await siteConfigService.uploadImage(file, 'gallery', barbershopId);
        const uploadedUrl = res.url || res.dataUrl;
        if (!res.valid || !uploadedUrl) {
          setUploadError(res.error || `Falha ao enviar "${file.name}".`);
          continue;
        }
        added.push({
          id: `gal_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          url: uploadedUrl,
          createdAt: new Date().toISOString(),
        });
      }

      if (added.length > 0) {
        setGalleryImages((prev) => [...prev, ...added].slice(0, MAX_GALLERY_PHOTOS));
      }
    } finally {
      setIsUploading(null);
    }
  };

  const handleGalleryReplace = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const targetId = replacingGalleryId;
    setReplacingGalleryId(null);
    if (!file || !targetId) return;

    setUploadError(null);
    setSaveError(null);
    setIsUploading('gallery');

    try {
      const res = await siteConfigService.uploadImage(file, 'gallery', barbershopId);
      const uploadedUrl = res.url || res.dataUrl;
      if (!res.valid || !uploadedUrl) {
        setUploadError(res.error || 'Arquivo inválido.');
        return;
      }
      setGalleryImages((prev) =>
        prev.map((item) => (item.id === targetId ? { ...item, url: uploadedUrl } : item))
      );
    } finally {
      setIsUploading(null);
    }
  };

  const handleRemoveGalleryPhoto = (id: string) => {
    setGalleryImages((prev) => prev.filter((item) => item.id !== id));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving || isUploading) return;

    setSaveError(null);
    setUploadError(null);
    setIsSaving(true);

    try {
      const res = await siteConfigService.saveSettings(
        barbershopId,
        {
          name,
          logoUrl,
          bannerImageUrl,
          galleryImages,
          homeTitle,
          homeDescription,
          fullAddress,
          whatsappPhone,
          instagram,
          facebook,
          googleMapsUrl,
        },
        currentUser
      );

      if (!res.success) {
        setSaveError(res.error || 'Não foi possível salvar as alterações.');
        return;
      }

      setIsSaved(true);
      setTimeout(() => setIsSaved(false), 3000);
    } finally {
      setIsSaving(false);
    }
  };

  const handlePreview = () => {
    if (onPreviewSite) {
      onPreviewSite();
    } else {
      window.open('/', '_blank', 'noopener,noreferrer');
    }
  };

  return (
    <div className={embedded ? 'bg-bg-card border border-border-discrete rounded-2xl overflow-hidden' : 'bg-bg-card border border-border-discrete rounded-2xl overflow-hidden shadow-sm'}>
      {/* Cabeçalho da Seção (oculto quando já exibido pela subtela) */}
      {!embedded && (
        <div className="p-4 sm:p-6 border-b border-border-discrete flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-gold/15 border border-gold/30 flex items-center justify-center text-gold shrink-0">
              <Palette className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-base font-bold text-text-primary">
                  Personalizar meu site
                </h3>
                {isOwner ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-gold/15 border border-gold/30 text-gold">
                    Responsável autorizado
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-neutral-800 border border-border-discrete text-neutral-400">
                    <Lock className="w-3 h-3" />
                    <span>Acesso restrito</span>
                  </span>
                )}
              </div>
              <p className="text-xs text-[#A3A3A3] mt-0.5">
                Edite nome, imagens, textos e contatos do site público.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handlePreview}
            className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-bg-secondary hover:bg-neutral-800 border border-border-discrete hover:border-gold/50 text-text-primary hover:text-gold transition-all flex items-center justify-center gap-1.5 self-start sm:self-auto shrink-0"
          >
            <span>Visualizar meu site</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Controle de permissão: apenas responsável autorizado */}
      {!isOwner ? (
        <div className="p-5 sm:p-6">
          <div className="p-4 rounded-xl bg-bg-secondary/60 border border-border-discrete flex items-start gap-3 text-xs text-neutral-300">
            <Lock className="w-4 h-4 text-gold shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-semibold text-text-primary">
                Configurações gerais protegidas
              </p>
              <p className="text-[#A3A3A3] leading-relaxed">
                Apenas o responsável autorizado pela barbearia pode alterar as informações gerais do site público (nome, logo, imagens, endereço e redes sociais). Suas configurações individuais de WhatsApp, lembretes e política de cancelamento continuam liberadas normalmente.
              </p>
            </div>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSave} className="p-4 sm:p-6 space-y-6">
          {/* Alertas de erro ou sucesso */}
          {(uploadError || saveError) && (
            <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 flex items-start gap-2.5 text-xs text-rose-300">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
              <span>{uploadError || saveError}</span>
            </div>
          )}

          {isSaved && (
            <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center gap-2.5 text-xs text-emerald-300">
              <Check className="w-4 h-4 shrink-0 text-emerald-400 stroke-[2.5]" />
              <span>Alterações salvas! O site público foi atualizado automaticamente.</span>
            </div>
          )}

          {/* BLOCO 1: IDENTIDADE E TEXTOS */}
          <div className="space-y-3.5">
            <h4 className="text-xs font-bold uppercase tracking-wider text-gold">
              Identidade e Página Inicial
            </h4>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-text-primary mb-1.5">
                  Nome da barbearia
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ex: Barber Studio"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-bg-secondary border border-border-discrete text-xs text-text-primary focus:outline-none focus:border-gold placeholder:text-neutral-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-text-primary mb-1.5">
                  Título da página inicial
                </label>
                <input
                  type="text"
                  value={homeTitle}
                  onChange={(e) => setHomeTitle(e.target.value)}
                  placeholder="Ex: Cortes clássicos e cuidados masculinos exclusivos"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-bg-secondary border border-border-discrete text-xs text-text-primary focus:outline-none focus:border-gold placeholder:text-neutral-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-text-primary mb-1.5">
                Descrição da página inicial
              </label>
              <textarea
                rows={3}
                value={homeDescription}
                onChange={(e) => setHomeDescription(e.target.value)}
                placeholder="Descreva o diferencial e o ambiente da sua barbearia..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-bg-secondary border border-border-discrete text-xs text-text-primary focus:outline-none focus:border-gold placeholder:text-neutral-500 resize-none"
              />
            </div>
          </div>

          {/* BLOCO 2: GERENCIAMENTO DE IMAGENS */}
          <div className="space-y-4 pt-4 border-t border-border-discrete/60">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
              <h4 className="text-xs font-bold uppercase tracking-wider text-gold">
                Imagens do Site
              </h4>
              <span className="text-[11px] text-[#A3A3A3]">
                Formatos: JPG, PNG ou WebP (máx. 5 MB por arquivo)
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Upload: Logo da Barbearia */}
              <div className="p-4 rounded-2xl bg-bg-secondary/50 border border-border-discrete space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-text-primary">
                    Logo da barbearia
                  </span>
                  {logoUrl && (
                    <button
                      type="button"
                      onClick={() => setLogoUrl('')}
                      className="text-[11px] text-neutral-400 hover:text-rose-400 flex items-center gap-1 transition-colors"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Remover</span>
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-4">
                  <div className="w-16 h-16 rounded-full p-[2px] bg-gradient-to-b from-gold via-gold/40 to-border-discrete shrink-0">
                    <div className="w-full h-full rounded-full bg-black overflow-hidden flex items-center justify-center">
                      {logoUrl ? (
                        <img
                          src={logoUrl}
                          alt="Pré-visualização da logo"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <ImageIcon className="w-6 h-6 text-neutral-600" />
                      )}
                    </div>
                  </div>

                  <div className="flex-1 space-y-2">
                    <input
                      ref={logoInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={(e) => handleSingleImageUpload(e, 'logo')}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={isUploading === 'logo'}
                      onClick={() => logoInputRef.current?.click()}
                      className="w-full py-2 px-3 rounded-xl text-xs font-semibold bg-bg-card hover:bg-neutral-800 border border-border-discrete hover:border-gold/50 text-text-primary flex items-center justify-center gap-1.5 transition-all"
                    >
                      {isUploading === 'logo' ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-gold" />
                          <span>Processando...</span>
                        </>
                      ) : (
                        <>
                          <Upload className="w-3.5 h-3.5 text-gold" />
                          <span>{logoUrl ? 'Substituir logo' : 'Enviar logo'}</span>
                        </>
                      )}
                    </button>
                    <p className="text-[10.5px] text-neutral-500">
                      Recomendado: imagem quadrada (ex: 512×512px).
                    </p>
                  </div>
                </div>
              </div>

              {/* Upload: Imagem Principal (Banner) */}
              <div className="p-4 rounded-2xl bg-bg-secondary/50 border border-border-discrete space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-text-primary">
                    Imagem principal do site
                  </span>
                  {bannerImageUrl && (
                    <button
                      type="button"
                      onClick={() => setBannerImageUrl('')}
                      className="text-[11px] text-neutral-400 hover:text-rose-400 flex items-center gap-1 transition-colors"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Remover</span>
                    </button>
                  )}
                </div>

                <div className="relative h-24 rounded-xl overflow-hidden bg-black/70 border border-border-discrete/70 flex items-center justify-center">
                  {bannerImageUrl ? (
                    <img
                      src={bannerImageUrl}
                      alt="Pré-visualização do banner principal"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span className="text-[11px] text-neutral-500 flex items-center gap-1.5">
                      <ImageIcon className="w-4 h-4" />
                      <span>Imagem padrão será utilizada</span>
                    </span>
                  )}
                </div>

                <input
                  ref={bannerInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => handleSingleImageUpload(e, 'banner')}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={isUploading === 'banner'}
                  onClick={() => bannerInputRef.current?.click()}
                  className="w-full py-2 px-3 rounded-xl text-xs font-semibold bg-bg-card hover:bg-neutral-800 border border-border-discrete hover:border-gold/50 text-text-primary flex items-center justify-center gap-1.5 transition-all"
                >
                  {isUploading === 'banner' ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-gold" />
                      <span>Processando...</span>
                    </>
                  ) : (
                    <>
                      <Upload className="w-3.5 h-3.5 text-gold" />
                      <span>{bannerImageUrl ? 'Substituir imagem principal' : 'Enviar imagem principal'}</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Upload: Fotos da Galeria */}
            <div className="p-4 rounded-2xl bg-bg-secondary/50 border border-border-discrete space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <span className="text-xs font-semibold text-text-primary block">
                    Fotos da galeria ({galleryImages.length}/{MAX_GALLERY_PHOTOS})
                  </span>
                  <span className="text-[10.5px] text-neutral-400">
                    Mostre cortes, ambiente e estrutura da barbearia no site público.
                  </span>
                </div>

                <input
                  ref={galleryAddInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  multiple
                  onChange={handleGalleryAdd}
                  className="hidden"
                />
                <input
                  ref={galleryReplaceInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleGalleryReplace}
                  className="hidden"
                />

                <button
                  type="button"
                  disabled={isUploading === 'gallery' || galleryImages.length >= MAX_GALLERY_PHOTOS}
                  onClick={() => galleryAddInputRef.current?.click()}
                  className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-gold/15 hover:bg-gold/25 border border-gold/40 text-gold flex items-center justify-center gap-1.5 transition-all disabled:opacity-40 disabled:cursor-not-allowed self-start sm:self-auto"
                >
                  {isUploading === 'gallery' ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Enviando...</span>
                    </>
                  ) : (
                    <>
                      <Plus className="w-3.5 h-3.5" />
                      <span>Adicionar fotos</span>
                    </>
                  )}
                </button>
              </div>

              {galleryImages.length === 0 ? (
                <div className="p-5 rounded-xl border border-dashed border-border-discrete/80 text-center text-xs text-neutral-500">
                  Nenhuma foto adicionada à galeria. Envie imagens do celular ou computador para exibi-las no site.
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {galleryImages.map((photo) => (
                    <div
                      key={photo.id}
                      className="group relative aspect-[4/3] rounded-xl overflow-hidden bg-black border border-border-discrete"
                    >
                      <img
                        src={photo.url}
                        alt="Foto da galeria"
                        className="w-full h-full object-cover"
                      />
                      <div className="absolute inset-x-0 bottom-0 p-1.5 bg-gradient-to-t from-black/90 via-black/60 to-transparent flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setReplacingGalleryId(photo.id);
                            galleryReplaceInputRef.current?.click();
                          }}
                          className="p-1.5 rounded-lg bg-black/70 hover:bg-gold text-white hover:text-black border border-white/15 transition-colors"
                          title="Substituir foto"
                        >
                          <RefreshCw className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveGalleryPhoto(photo.id)}
                          className="p-1.5 rounded-lg bg-black/70 hover:bg-rose-600 text-rose-300 hover:text-white border border-white/15 transition-colors"
                          title="Remover foto"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* BLOCO 3: CONTATO, LOCALIZAÇÃO E REDES SOCIAIS */}
          <div className="space-y-3.5 pt-4 border-t border-border-discrete/60">
            <h4 className="text-xs font-bold uppercase tracking-wider text-gold">
              Contato, Localização e Redes Sociais
            </h4>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="sm:col-span-2">
                <label className="flex items-center gap-1.5 text-xs font-semibold text-text-primary mb-1.5">
                  <MapPin className="w-3.5 h-3.5 text-gold" />
                  <span>Endereço completo</span>
                </label>
                <input
                  type="text"
                  value={fullAddress}
                  onChange={(e) => setFullAddress(e.target.value)}
                  placeholder="Ex: Av. Paulista, 1000 - Jardins, São Paulo - SP"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-bg-secondary border border-border-discrete text-xs text-text-primary focus:outline-none focus:border-gold placeholder:text-neutral-500"
                />
              </div>

              <div>
                <label className="flex items-center gap-1.5 text-xs font-semibold text-text-primary mb-1.5">
                  <Phone className="w-3.5 h-3.5 text-[#25D366]" />
                  <span>WhatsApp comercial</span>
                </label>
                <input
                  type="tel"
                  value={whatsappPhone}
                  onChange={(e) => setWhatsappPhone(siteConfigService.formatPhoneInput(e.target.value))}
                  placeholder="(11) 99999-9999"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-bg-secondary border border-border-discrete text-xs text-text-primary focus:outline-none focus:border-gold placeholder:text-neutral-500"
                />
              </div>

              <div>
                <label className="flex items-center gap-1.5 text-xs font-semibold text-text-primary mb-1.5">
                  <Globe className="w-3.5 h-3.5 text-gold" />
                  <span>Link de localização no Google Maps</span>
                </label>
                <input
                  type="url"
                  value={googleMapsUrl}
                  onChange={(e) => setGoogleMapsUrl(e.target.value)}
                  placeholder="https://maps.app.goo.gl/..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-bg-secondary border border-border-discrete text-xs text-text-primary focus:outline-none focus:border-gold placeholder:text-neutral-500"
                />
              </div>

              <div>
                <label className="flex items-center gap-1.5 text-xs font-semibold text-text-primary mb-1.5">
                  <InstagramIcon className="w-3.5 h-3.5 text-[#E4405F]" />
                  <span>Instagram (deixe vazio para ocultar)</span>
                </label>
                <input
                  type="text"
                  value={instagram}
                  onChange={(e) => setInstagram(e.target.value)}
                  placeholder="@suabarbearia ou https://instagram.com/..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-bg-secondary border border-border-discrete text-xs text-text-primary focus:outline-none focus:border-gold placeholder:text-neutral-500"
                />
              </div>

              <div>
                <label className="flex items-center gap-1.5 text-xs font-semibold text-text-primary mb-1.5">
                  <Globe className="w-3.5 h-3.5 text-[#1877F2]" />
                  <span>Facebook (deixe vazio para ocultar)</span>
                </label>
                <input
                  type="text"
                  value={facebook}
                  onChange={(e) => setFacebook(e.target.value)}
                  placeholder="https://facebook.com/suabarbearia"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-bg-secondary border border-border-discrete text-xs text-text-primary focus:outline-none focus:border-gold placeholder:text-neutral-500"
                />
              </div>
            </div>
          </div>

          {/* BARRA DE AÇÕES: SALVAR ALTERAÇÕES + VISUALIZAR MEU SITE */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2.5 pt-3 border-t border-border-discrete/60">
            <button
              type="button"
              onClick={handlePreview}
              className="py-2.5 px-4 rounded-xl text-xs font-semibold bg-bg-secondary hover:bg-neutral-800 border border-border-discrete hover:border-gold/50 text-text-primary hover:text-gold transition-all flex items-center justify-center gap-1.5"
            >
              <span>Visualizar meu site</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </button>

            <button
              type="submit"
              disabled={Boolean(isUploading) || isSaving || isLoadingSettings}
              className="py-2.5 px-5 rounded-xl text-xs font-bold bg-gradient-to-r from-gold via-gold-light to-gold text-black shadow-gold-sm hover:opacity-95 active:scale-[0.98] transition-all flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {isSaving ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Salvando...</span>
                </>
              ) : (
                <>
                  <Save className="w-4 h-4 stroke-[2.5]" />
                  <span>Salvar alterações</span>
                </>
              )}
            </button>
          </div>
        </form>
      )}
    </div>
  );
};
