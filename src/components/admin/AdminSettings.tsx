import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  MessageCircle,
  CheckCircle2,
  XCircle,
  Loader2,
  Copy,
  Check,
  Smartphone,
  RefreshCw,
  Send,
  AlertTriangle,
  Clock,
  Bell,
  Palette,
  QrCode,
  History,
  ChevronRight,
  ArrowLeft,
  Lock,
  Save,
  ExternalLink,
  Scissors,
  ShieldCheck,
} from 'lucide-react';
import { AdminUser, authService } from '../../services/authService';
import {
  whatsappService,
  WhatsAppConnectionState,
  WhatsAppDeliveryLog,
  ReminderLeadMinutes,
  REMINDER_LEAD_OPTIONS,
} from '../../services/whatsappService';
import {
  cancellationPolicyService,
  CANCELLATION_POLICY_OPTIONS,
  CancellationMinNoticeMinutes,
} from '../../services/cancellationPolicyService';
import { pixPaymentService } from '../../services/pixPaymentService';
import { servicesService } from '../../services/servicesService';
import { SiteCustomizationSection } from './SiteCustomizationSection';
import { PaymentSettingsSection } from './PaymentSettingsSection';
import { AdminServices } from './AdminServices';
import { AdminHours } from './AdminHours';

type SettingsSection =
  | null
  | 'services'
  | 'hours'
  | 'site'
  | 'payments'
  | 'cancellation'
  | 'whatsapp'
  | 'automations'
  | 'history';

type MessageTypeFilter = 'all' | 'confirmation' | 'reminder' | 'cancellation';
type MessageStatusFilter = 'all' | 'enviado' | 'desconectado' | 'falha';

interface AdminSettingsProps {
  currentUser: AdminUser;
  onPreviewSite?: () => void;
  resetSignal?: number;
}

function classifyLogType(log: WhatsAppDeliveryLog & { type?: string }): 'confirmation' | 'reminder' | 'cancellation' {
  if (log.type === 'reminder') return 'reminder';
  const text = (log.details || '').toLowerCase();
  if (text.includes('lembrete')) return 'reminder';
  if (text.includes('cancelamento')) return 'cancellation';
  return 'confirmation';
}

function formatHumanLogDetails(log: WhatsAppDeliveryLog & { type?: string }): string {
  const raw = (log.details || '').trim();
  const type = classifyLogType(log);

  if (log.status === 'enviado') {
    if (type === 'reminder') {
      const leadMatch = raw.match(/\(([^)]+antes)\)/i);
      return leadMatch
        ? `Lembrete automático enviado (${leadMatch[1]})`
        : 'Lembrete automático enviado com sucesso';
    }
    if (type === 'cancellation') {
      return 'Aviso de cancelamento enviado com sucesso';
    }
    return 'Confirmação de agendamento enviada com sucesso';
  }

  if (log.status === 'desconectado') {
    if (raw.toLowerCase().includes('desativado')) {
      return 'Envio automático desativado nas configurações';
    }
    return 'WhatsApp desconectado no momento do disparo';
  }

  // Remove detalhes técnicos (ex.: códigos HTTP ou IDs internos)
  return raw
    .replace(/\s*\(ID:[^)]+\)/gi, '')
    .replace(/\s*\(HTTP\s*\d+\)/gi, '')
    .trim() || 'Não foi possível concluir o envio';
}

export const AdminSettings: React.FC<AdminSettingsProps> = ({
  currentUser,
  onPreviewSite,
  resetSignal = 0,
}) => {
  const barberId = currentUser.barberId || 'carlos-silva';
  const isOwner = authService.isBarbershopOwner(currentUser);

  // Navegação estilo aplicativo nativo (null = tela principal de Ajustes)
  const [activeSection, setActiveSection] = useState<SettingsSection>(null);
  const [activeServicesCount, setActiveServicesCount] = useState<number>(
    () => servicesService.getServicesByBarber(barberId).filter((s) => s.active).length
  );

  useEffect(() => {
    if (resetSignal > 0) {
      setActiveSection(null);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [resetSignal]);

  // Estados de Conexão WhatsApp
  const [connectionState, setConnectionState] = useState<WhatsAppConnectionState>({
    connected: false,
    state: 'close',
    instanceName: `barber-${barberId}`,
  });
  const [isLoadingStatus, setIsLoadingStatus] = useState<boolean>(true);
  const [isPairingLoading, setIsPairingLoading] = useState<boolean>(false);
  const [isDisconnecting, setIsDisconnecting] = useState<boolean>(false);
  const [phoneInput, setPhoneInput] = useState<string>('');
  const [pairingCode, setPairingCode] = useState<string | null>(null);
  const [isCopied, setIsCopied] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Mensagens Automáticas (Confirmação + Lembretes)
  const [autoSend, setAutoSend] = useState<boolean>(true);
  const [autoReminderEnabled, setAutoReminderEnabled] = useState<boolean>(true);
  const [reminderLeadMinutes, setReminderLeadMinutes] = useState<ReminderLeadMinutes>(60);
  const [scheduledReminderCount, setScheduledReminderCount] = useState<number>(0);
  const [isSavingAutomations, setIsSavingAutomations] = useState<boolean>(false);
  const [automationsSaved, setAutomationsSaved] = useState<boolean>(false);

  // Política de Cancelamento
  const [cancelNoticeMinutes, setCancelNoticeMinutes] = useState<CancellationMinNoticeMinutes>(0);
  const [policySaved, setPolicySaved] = useState<boolean>(false);

  // Resumo PIX para a tela principal
  const [isPixEnabled, setIsPixEnabled] = useState<boolean>(false);

  // Histórico de Mensagens + Filtros
  const [logs, setLogs] = useState<Array<WhatsAppDeliveryLog & { type?: string }>>([]);
  const [isLoadingLogs, setIsLoadingLogs] = useState<boolean>(false);
  const [typeFilter, setTypeFilter] = useState<MessageTypeFilter>('all');
  const [statusFilter, setStatusFilter] = useState<MessageStatusFilter>('all');

  const pollIntervalRef = useRef<any>(null);

  const openSection = (section: SettingsSection) => {
    setActiveSection(section);
    setErrorMessage(null);
    setAutomationsSaved(false);
    setPolicySaved(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const refreshPixSummary = () => {
    setIsPixEnabled(pixPaymentService.isPrepaymentAvailableForBarber(barberId));
  };

  const refreshServicesSummary = () => {
    setActiveServicesCount(
      servicesService.getServicesByBarber(barberId).filter((s) => s.active).length
    );
  };

  // Carrega dados iniciais do barbeiro diretamente do Supabase
  useEffect(() => {
    let active = true;
    setActiveSection(null);

    const applyWhatsAppSettings = (settings: ReturnType<typeof whatsappService.getSettings>) => {
      setAutoSend(settings.autoSendConfirmation);
      setAutoReminderEnabled(settings.autoReminderEnabled);
      setReminderLeadMinutes(settings.reminderMinutesBefore);
      if (settings.phone) {
        setPhoneInput(whatsappService.formatPhoneInput(settings.phone));
      } else {
        setPhoneInput('');
      }
    };

    applyWhatsAppSettings(whatsappService.getSettings(barberId));
    setCancelNoticeMinutes(cancellationPolicyService.getPolicy(barberId));
    refreshPixSummary();
    refreshServicesSummary();

    void whatsappService.fetchSettings(barberId).then((remote) => {
      if (active) applyWhatsAppSettings(remote);
    });
    void cancellationPolicyService.fetchPolicy(barberId).then(({ minutes }) => {
      if (active) setCancelNoticeMinutes(minutes);
    });
    void pixPaymentService.fetchSettings(barberId).then(() => {
      if (active) refreshPixSummary();
    });
    void servicesService.fetchServicesByBarber(barberId).then(() => {
      if (active) refreshServicesSummary();
    });

    refreshStatus();
    loadLogs();

    return () => {
      active = false;
      if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);
    };
  }, [barberId]);

  // Atualiza contadores resumidos ao retornar à tela principal de Ajustes
  useEffect(() => {
    if (activeSection === null) {
      refreshServicesSummary();
      refreshPixSummary();
    }
  }, [activeSection, barberId]);

  const refreshStatus = async () => {
    setIsLoadingStatus(true);
    setErrorMessage(null);
    try {
      const status = await whatsappService.getStatus(barberId);
      setConnectionState(status);
      if (status.connected) {
        setPairingCode(null);
        if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);
      }
    } catch {
      setErrorMessage('Não foi possível verificar o status da conexão.');
    } finally {
      setIsLoadingStatus(false);
    }
  };

  const loadLogs = async () => {
    setIsLoadingLogs(true);
    try {
      const localLogs = whatsappService.getLogs(barberId);
      const reminderData = await whatsappService.getReminderData(barberId);

      setAutoReminderEnabled(reminderData.settings.autoReminderEnabled);
      setReminderLeadMinutes(reminderData.settings.reminderMinutesBefore);
      setScheduledReminderCount(
        reminderData.jobs.filter((j) => j.reminderStatus === 'scheduled').length
      );

      const combined = [...reminderData.logs, ...localLogs].sort(
        (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
      );
      setLogs(combined.slice(0, 80));
    } finally {
      setIsLoadingLogs(false);
    }
  };

  const startPollingConnection = () => {
    if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);
    pollIntervalRef.current = setInterval(async () => {
      const status = await whatsappService.getStatus(barberId);
      setConnectionState(status);
      if (status.connected) {
        clearInterval(pollIntervalRef.current);
        setPairingCode(null);
        setIsPairingLoading(false);
        loadLogs();
      }
    }, 3000);
  };

  const requestFreshPairingCode = async () => {
    const clean = phoneInput.replace(/\D/g, '');
    if (clean.length < 10) {
      setErrorMessage('Informe seu número completo com DDD.');
      return;
    }

    if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);
    setErrorMessage(null);
    setIsPairingLoading(true);
    setIsCopied(false);

    const result = await whatsappService.requestPairingCode(barberId, clean);

    if (result.success && result.alreadyConnected) {
      setPairingCode(null);
      setIsPairingLoading(false);
      await refreshStatus();
      return;
    }

    if (result.success && result.pairingCode) {
      setPairingCode(result.pairingCode);
      setIsPairingLoading(false);
      startPollingConnection();
    } else {
      setIsPairingLoading(false);
      setErrorMessage(
        result.error || 'Não foi possível gerar o código agora. Tente novamente em instantes.'
      );
    }
  };

  const handleRequestPairing = async (e: React.FormEvent) => {
    e.preventDefault();
    setPairingCode(null);
    await requestFreshPairingCode();
  };

  const handleCopyCode = () => {
    if (!pairingCode) return;
    navigator.clipboard.writeText(pairingCode);
    setIsCopied(true);
    setTimeout(() => setIsCopied(false), 2500);
  };

  const handleDisconnect = async () => {
    if (!confirm('Deseja realmente desconectar seu WhatsApp deste painel?')) {
      return;
    }
    setIsDisconnecting(true);
    if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);
    await whatsappService.disconnect(barberId);
    setPairingCode(null);
    setIsDisconnecting(false);
    refreshStatus();
  };

  const handleCancelPairing = async () => {
    if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);
    setPairingCode(null);
    setIsPairingLoading(false);
    if (!connectionState.connected) {
      await whatsappService.disconnect(barberId);
    }
    refreshStatus();
  };

  const handleSaveAutomations = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingAutomations(true);
    setAutomationsSaved(false);
    setErrorMessage(null);
    try {
      const saveRes = await whatsappService.saveSettings(barberId, {
        autoSendConfirmation: autoSend,
        autoReminderEnabled,
        reminderMinutesBefore: reminderLeadMinutes,
      });
      if (!saveRes.success && saveRes.error) {
        setErrorMessage(saveRes.error);
        return;
      }
      await whatsappService.saveReminderSettings(barberId, {
        autoReminderEnabled,
        reminderMinutesBefore: reminderLeadMinutes,
      });
      await loadLogs();
      setAutomationsSaved(true);
      setTimeout(() => setAutomationsSaved(false), 2500);
    } finally {
      setIsSavingAutomations(false);
    }
  };

  const handleSaveCancellationPolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    const res = await cancellationPolicyService.savePolicy(barberId, cancelNoticeMinutes);
    if (!res.success) {
      setErrorMessage(res.error || 'Não foi possível salvar a política de cancelamento.');
      return;
    }
    setPolicySaved(true);
    setTimeout(() => setPolicySaved(false), 2500);
  };

  const filteredLogs = useMemo(() => {
    return logs.filter((log) => {
      if (typeFilter !== 'all' && classifyLogType(log) !== typeFilter) return false;
      if (statusFilter !== 'all' && log.status !== statusFilter) return false;
      return true;
    });
  }, [logs, typeFilter, statusFilter]);

  const currentPolicyShortLabel =
    CANCELLATION_POLICY_OPTIONS.find((o) => o.minutes === cancelNoticeMinutes)?.shortLabel ||
    'A qualquer momento';

  const currentReminderShortLabel =
    REMINDER_LEAD_OPTIONS.find((o) => o.minutes === reminderLeadMinutes)?.label || '1 hora';

  const sectionMeta: Record<Exclude<SettingsSection, null>, { title: string; subtitle: string }> = {
    services: {
      title: 'Serviços',
      subtitle: 'Catálogo, preços, durações e fotos dos serviços',
    },
    hours: {
      title: 'Horários de atendimento',
      subtitle: 'Intervalo, jornada semanal, bloqueios e extras',
    },
    site: {
      title: 'Personalizar meu site',
      subtitle: 'Identidade, imagens, endereço e redes sociais',
    },
    payments: {
      title: 'Pagamentos',
      subtitle: 'PIX antecipado e dados de recebimento',
    },
    cancellation: {
      title: 'Política de cancelamento',
      subtitle: 'Prazo mínimo permitido para cancelamento',
    },
    whatsapp: {
      title: 'Integração com WhatsApp',
      subtitle: 'Conexão do aparelho e pareamento por código',
    },
    automations: {
      title: 'Mensagens automáticas',
      subtitle: 'Confirmações, lembretes e antecedência',
    },
    history: {
      title: 'Histórico de mensagens',
      subtitle: 'Registros reais de confirmações e lembretes',
    },
  };

  // ================= 1. TELA PRINCIPAL (CENTRAL DE AJUSTES) =================
  if (activeSection === null) {
    return (
      <div className="max-w-2xl mx-auto pb-8 space-y-5 animate-fadeIn">
        {/* Cabeçalho Minimalista */}
        <div className="flex items-center justify-between gap-3 px-0.5">
          <div>
            <h2 className="text-lg sm:text-xl font-bold font-display text-text-primary">
              Ajustes
            </h2>
            <p className="text-xs text-[#A3A3A3]">
              Gerencie serviços, horários, estabelecimento e automações
            </p>
          </div>

          <span className="px-2.5 py-1 rounded-full bg-bg-card border border-border-discrete text-[11px] font-semibold text-gold shrink-0">
            {currentUser.name}
          </span>
        </div>

        {/* CATEGORIA 1: ATENDIMENTO (SERVIÇOS E HORÁRIOS) */}
        <div className="space-y-2">
          <h3 className="px-1 text-[10.5px] font-bold uppercase tracking-[0.14em] text-[#A3A3A3]">
            Atendimento
          </h3>

          <div className="space-y-2">
            {/* Serviços */}
            <button
              type="button"
              onClick={() => openSection('services')}
              className="w-full px-4 py-3.5 rounded-2xl bg-bg-card border border-border-discrete hover:border-gold/40 hover:bg-bg-secondary/50 active:scale-[0.99] transition-all flex items-center justify-between gap-3 text-left shadow-sm"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-gold/12 border border-gold/25 flex items-center justify-center text-gold shrink-0">
                  <Scissors className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <span className="text-sm font-semibold text-text-primary block truncate">
                    Serviços
                  </span>
                  <p className="text-[11.5px] text-[#A3A3A3] truncate">
                    Catálogo, valores, durações e fotos
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="px-2 py-0.5 rounded-full bg-bg-secondary border border-border-discrete text-[10px] font-semibold text-neutral-300">
                  {activeServicesCount} {activeServicesCount === 1 ? 'ativo' : 'ativos'}
                </span>
                <ChevronRight className="w-4 h-4 text-neutral-500" />
              </div>
            </button>

            {/* Horários */}
            <button
              type="button"
              onClick={() => openSection('hours')}
              className="w-full px-4 py-3.5 rounded-2xl bg-bg-card border border-border-discrete hover:border-gold/40 hover:bg-bg-secondary/50 active:scale-[0.99] transition-all flex items-center justify-between gap-3 text-left shadow-sm"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-gold/12 border border-gold/25 flex items-center justify-center text-gold shrink-0">
                  <Clock className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <span className="text-sm font-semibold text-text-primary block truncate">
                    Horários
                  </span>
                  <p className="text-[11.5px] text-[#A3A3A3] truncate">
                    Jornada semanal, intervalos, bloqueios e extras
                  </p>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-neutral-500 shrink-0" />
            </button>
          </div>
        </div>

        {/* CATEGORIA 2: ESTABELECIMENTO */}
        <div className="space-y-2">
          <h3 className="px-1 text-[10.5px] font-bold uppercase tracking-[0.14em] text-[#A3A3A3]">
            Estabelecimento
          </h3>

          <div className="space-y-2">
            {/* Personalizar meu site */}
            <button
              type="button"
              onClick={() => openSection('site')}
              className="w-full px-4 py-3.5 rounded-2xl bg-bg-card border border-border-discrete hover:border-gold/40 hover:bg-bg-secondary/50 active:scale-[0.99] transition-all flex items-center justify-between gap-3 text-left shadow-sm"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-gold/12 border border-gold/25 flex items-center justify-center text-gold shrink-0">
                  <Palette className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-sm font-semibold text-text-primary truncate">
                      Personalizar meu site
                    </span>
                    {!isOwner && <Lock className="w-3 h-3 text-neutral-500 shrink-0" />}
                  </div>
                  <p className="text-[11.5px] text-[#A3A3A3] truncate">
                    Nome, logo, imagens, endereço e redes sociais
                  </p>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-neutral-500 shrink-0" />
            </button>

            {/* Pagamentos */}
            <button
              type="button"
              onClick={() => openSection('payments')}
              className="w-full px-4 py-3.5 rounded-2xl bg-bg-card border border-border-discrete hover:border-gold/40 hover:bg-bg-secondary/50 active:scale-[0.99] transition-all flex items-center justify-between gap-3 text-left shadow-sm"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-gold/12 border border-gold/25 flex items-center justify-center text-gold shrink-0">
                  <QrCode className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <span className="text-sm font-semibold text-text-primary block truncate">
                    Pagamentos
                  </span>
                  <p className="text-[11.5px] text-[#A3A3A3] truncate">
                    PIX antecipado e dados de recebimento
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span
                  className={`inline-flex items-center gap-1 text-[10.5px] font-semibold ${
                    isPixEnabled ? 'text-emerald-400' : 'text-neutral-500'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      isPixEnabled ? 'bg-emerald-400' : 'bg-neutral-600'
                    }`}
                  />
                  <span className="hidden sm:inline">{isPixEnabled ? 'Ativo' : 'Desativado'}</span>
                </span>
                <ChevronRight className="w-4 h-4 text-neutral-500" />
              </div>
            </button>

            {/* Política de cancelamento */}
            <button
              type="button"
              onClick={() => openSection('cancellation')}
              className="w-full px-4 py-3.5 rounded-2xl bg-bg-card border border-border-discrete hover:border-gold/40 hover:bg-bg-secondary/50 active:scale-[0.99] transition-all flex items-center justify-between gap-3 text-left shadow-sm"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-gold/12 border border-gold/25 flex items-center justify-center text-gold shrink-0">
                  <ShieldCheck className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <span className="text-sm font-semibold text-text-primary block truncate">
                    Política de cancelamento
                  </span>
                  <p className="text-[11.5px] text-[#A3A3A3] truncate">
                    {currentPolicyShortLabel}
                  </p>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-neutral-500 shrink-0" />
            </button>
          </div>
        </div>

        {/* CATEGORIA 3: COMUNICAÇÃO E AUTOMAÇÕES */}
        <div className="space-y-2">
          <h3 className="px-1 text-[10.5px] font-bold uppercase tracking-[0.14em] text-[#A3A3A3]">
            Comunicação e Automações
          </h3>

          <div className="space-y-2">
            {/* Integração com WhatsApp */}
            <button
              type="button"
              onClick={() => openSection('whatsapp')}
              className="w-full px-4 py-3.5 rounded-2xl bg-bg-card border border-border-discrete hover:border-gold/40 hover:bg-bg-secondary/50 active:scale-[0.99] transition-all flex items-center justify-between gap-3 text-left shadow-sm"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-[#25D366]/12 border border-[#25D366]/25 flex items-center justify-center text-[#25D366] shrink-0">
                  <MessageCircle className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <span className="text-sm font-semibold text-text-primary block truncate">
                    Integração com WhatsApp
                  </span>
                  <p className="text-[11.5px] text-[#A3A3A3] truncate">
                    Conexão do aparelho e pareamento sem QR Code
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {isLoadingStatus ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-neutral-500" />
                ) : (
                  <span
                    className={`inline-flex items-center gap-1.5 text-[10.5px] font-semibold ${
                      connectionState.connected ? 'text-[#25D366]' : 'text-neutral-500'
                    }`}
                  >
                    <span
                      className={`w-2 h-2 rounded-full ${
                        connectionState.connected ? 'bg-[#25D366]' : 'bg-neutral-600'
                      }`}
                    />
                    <span className="hidden sm:inline">
                      {connectionState.connected ? 'Conectado' : 'Desconectado'}
                    </span>
                  </span>
                )}
                <ChevronRight className="w-4 h-4 text-neutral-500" />
              </div>
            </button>

            {/* Mensagens automáticas */}
            <button
              type="button"
              onClick={() => openSection('automations')}
              className="w-full px-4 py-3.5 rounded-2xl bg-bg-card border border-border-discrete hover:border-gold/40 hover:bg-bg-secondary/50 active:scale-[0.99] transition-all flex items-center justify-between gap-3 text-left shadow-sm"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-gold/12 border border-gold/25 flex items-center justify-center text-gold shrink-0">
                  <Bell className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <span className="text-sm font-semibold text-text-primary block truncate">
                    Mensagens automáticas
                  </span>
                  <p className="text-[11.5px] text-[#A3A3A3] truncate">
                    {autoReminderEnabled
                      ? `Confirmações e lembretes (${currentReminderShortLabel} antes)`
                      : 'Confirmações e lembretes automáticos'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    autoSend || autoReminderEnabled ? 'bg-[#25D366]' : 'bg-neutral-600'
                  }`}
                />
                <ChevronRight className="w-4 h-4 text-neutral-500" />
              </div>
            </button>

            {/* Histórico de mensagens */}
            <button
              type="button"
              onClick={() => {
                loadLogs();
                openSection('history');
              }}
              className="w-full px-4 py-3.5 rounded-2xl bg-bg-card border border-border-discrete hover:border-gold/40 hover:bg-bg-secondary/50 active:scale-[0.99] transition-all flex items-center justify-between gap-3 text-left shadow-sm"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-bg-secondary border border-border-discrete flex items-center justify-center text-neutral-300 shrink-0">
                  <History className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <span className="text-sm font-semibold text-text-primary block truncate">
                    Histórico de mensagens
                  </span>
                  <p className="text-[11.5px] text-[#A3A3A3] truncate">
                    Registros de confirmações, lembretes e avisos
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {logs.length > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-bg-secondary border border-border-discrete text-[10px] font-semibold text-neutral-400">
                    {logs.length}
                  </span>
                )}
                <ChevronRight className="w-4 h-4 text-neutral-500" />
              </div>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ================= 2. SUBTELAS DEDICADAS COM BOTÃO DE VOLTAR =================
  const meta = sectionMeta[activeSection];
  const isWideSubscreen = activeSection === 'services';

  return (
    <div
      className={`${
        isWideSubscreen ? 'max-w-5xl' : 'max-w-2xl'
      } mx-auto pb-8 space-y-4 animate-fadeIn`}
    >
      {/* Barra Superior da Subtela */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => openSection(null)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-bg-card hover:bg-bg-secondary border border-border-discrete hover:border-gold/50 text-xs font-semibold text-text-primary hover:text-gold transition-all active:scale-95 shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Ajustes</span>
          </button>

          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-bold font-display text-text-primary truncate">
              {meta.title}
            </h2>
            <p className="text-[11px] text-[#A3A3A3] truncate hidden sm:block">
              {meta.subtitle}
            </p>
          </div>
        </div>

        {activeSection === 'site' && onPreviewSite && (
          <button
            type="button"
            onClick={onPreviewSite}
            className="px-3 py-1.5 rounded-xl bg-bg-card hover:bg-bg-secondary border border-border-discrete hover:border-gold/50 text-xs font-semibold text-gold flex items-center gap-1.5 shrink-0 transition-all"
          >
            <span className="hidden sm:inline">Visualizar site</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </button>
        )}

        {activeSection === 'whatsapp' && (
          <button
            type="button"
            onClick={refreshStatus}
            disabled={isLoadingStatus}
            className="p-2 rounded-xl bg-bg-card hover:bg-bg-secondary border border-border-discrete text-neutral-400 hover:text-gold transition-all shrink-0"
            title="Atualizar status"
          >
            <RefreshCw className={`w-4 h-4 ${isLoadingStatus ? 'animate-spin text-gold' : ''}`} />
          </button>
        )}

        {activeSection === 'history' && (
          <button
            type="button"
            onClick={loadLogs}
            disabled={isLoadingLogs}
            className="p-2 rounded-xl bg-bg-card hover:bg-bg-secondary border border-border-discrete text-neutral-400 hover:text-gold transition-all shrink-0"
            title="Atualizar histórico"
          >
            <RefreshCw className={`w-4 h-4 ${isLoadingLogs ? 'animate-spin text-gold' : ''}`} />
          </button>
        )}
      </div>

      {/* SUBTELA: SERVIÇOS */}
      {activeSection === 'services' && <AdminServices currentUser={currentUser} />}

      {/* SUBTELA: HORÁRIOS */}
      {activeSection === 'hours' && <AdminHours currentUser={currentUser} />}

      {/* SUBTELA 1: PERSONALIZAR MEU SITE */}
      {activeSection === 'site' && (
        <SiteCustomizationSection
          currentUser={currentUser}
          onPreviewSite={onPreviewSite}
          embedded
        />
      )}

      {/* SUBTELA 2: PAGAMENTOS */}
      {activeSection === 'payments' && (
        <PaymentSettingsSection
          currentUser={currentUser}
          embedded
          onSaved={refreshPixSummary}
        />
      )}

      {/* SUBTELA 3: POLÍTICA DE CANCELAMENTO */}
      {activeSection === 'cancellation' && (
        <form
          onSubmit={handleSaveCancellationPolicy}
          className="bg-bg-card border border-border-discrete rounded-2xl p-4 sm:p-6 space-y-4"
        >
          <p className="text-xs text-[#A3A3A3]">
            Defina a antecedência mínima para que o cliente possa cancelar um agendamento pela Área do Cliente.
          </p>

          {policySaved && (
            <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center gap-2 text-xs text-emerald-300">
              <Check className="w-4 h-4 text-emerald-400 stroke-[2.5]" />
              <span>Política de cancelamento salva!</span>
            </div>
          )}

          <div className="space-y-2">
            {CANCELLATION_POLICY_OPTIONS.map((option) => {
              const isSelected = cancelNoticeMinutes === option.minutes;
              return (
                <button
                  key={option.minutes}
                  type="button"
                  onClick={() => setCancelNoticeMinutes(option.minutes)}
                  className={`w-full px-3.5 py-3 rounded-xl border text-left transition-all flex items-center justify-between gap-3 ${
                    isSelected
                      ? 'bg-gold/10 border-gold shadow-gold-sm'
                      : 'bg-bg-secondary/50 border-border-discrete hover:border-gold/40'
                  }`}
                >
                  <span
                    className={`text-xs sm:text-sm font-semibold ${
                      isSelected ? 'text-gold-light' : 'text-text-primary'
                    }`}
                  >
                    {option.label}
                  </span>
                  <span
                    className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 transition-all ${
                      isSelected
                        ? 'bg-gold border-gold text-black'
                        : 'border-border-discrete bg-bg-card'
                    }`}
                  >
                    {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex justify-end pt-2 border-t border-border-discrete/60">
            <button
              type="submit"
              className="w-full sm:w-auto py-2.5 px-5 rounded-xl text-xs font-bold bg-gradient-to-r from-gold via-gold-light to-gold text-black shadow-gold-sm hover:opacity-95 active:scale-[0.98] transition-all flex items-center justify-center gap-2"
            >
              <Save className="w-4 h-4 stroke-[2.5]" />
              <span>Salvar política</span>
            </button>
          </div>
        </form>
      )}

      {/* SUBTELA 4: INTEGRAÇÃO COM WHATSAPP (APENAS CONEXÃO E PAREAMENTO) */}
      {activeSection === 'whatsapp' && (
        <div className="bg-bg-card border border-border-discrete rounded-2xl p-4 sm:p-6 space-y-4">
          {/* Status discreto */}
          <div className="flex items-center justify-between gap-3 pb-3 border-b border-border-discrete/60">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[#25D366]/15 border border-[#25D366]/30 flex items-center justify-center text-[#25D366] shrink-0">
                <MessageCircle className="w-5 h-5" />
              </div>
              <div>
                <span className="text-sm font-bold text-text-primary block">
                  Status da conexão
                </span>
                <span className="text-[11px] text-[#A3A3A3]">
                  Conta vinculada a {currentUser.name}
                </span>
              </div>
            </div>

            {isLoadingStatus ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-bg-secondary text-neutral-400">
                <Loader2 className="w-3 h-3 animate-spin" />
                <span>Verificando</span>
              </span>
            ) : connectionState.connected ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-[#25D366]/15 border border-[#25D366]/35 text-[#25D366]">
                <span className="w-2 h-2 rounded-full bg-[#25D366]" />
                <span>Conectado</span>
              </span>
            ) : pairingCode ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-500/15 border border-amber-500/35 text-amber-400">
                <Loader2 className="w-3 h-3 animate-spin" />
                <span>Aguardando</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-bg-secondary border border-border-discrete text-neutral-400">
                <span className="w-2 h-2 rounded-full bg-neutral-600" />
                <span>Desconectado</span>
              </span>
            )}
          </div>

          {errorMessage && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 flex items-start gap-2 text-xs text-rose-300">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* ESTADO 1: CONECTADO */}
          {connectionState.connected ? (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-bg-secondary/60 border border-[#25D366]/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-[#25D366]/15 text-[#25D366] flex items-center justify-center shrink-0">
                    <CheckCircle2 className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="text-sm font-bold text-text-primary">
                      WhatsApp conectado
                    </p>
                    <p className="text-xs text-[#A3A3A3]">
                      Pronto para enviar confirmações e lembretes automáticos.
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={isDisconnecting}
                  onClick={handleDisconnect}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-rose-400 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 active:scale-95 transition-all flex items-center justify-center gap-1.5 shrink-0"
                >
                  {isDisconnecting ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Desconectando...</span>
                    </>
                  ) : (
                    <>
                      <XCircle className="w-3.5 h-3.5" />
                      <span>Desconectar WhatsApp</span>
                    </>
                  )}
                </button>
              </div>

              <button
                type="button"
                onClick={() => openSection('automations')}
                className="w-full py-2.5 px-4 rounded-xl text-xs font-semibold bg-bg-secondary hover:bg-neutral-800 border border-border-discrete hover:border-gold/40 text-gold flex items-center justify-between transition-colors"
              >
                <span>Configurar mensagens automáticas e lembretes</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          ) : pairingCode ? (
            /* ESTADO 2: CÓDIGO DE PAREAMENTO */
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-bg-secondary/70 border border-gold/50 text-center space-y-3">
                <span className="text-[11px] text-[#A3A3A3] uppercase tracking-widest font-semibold block">
                  Código de pareamento
                </span>

                <div className="font-mono text-2xl sm:text-3xl font-extrabold tracking-[0.25em] text-[#25D366] bg-black/60 py-3 px-4 rounded-xl border border-[#25D366]/35 select-all">
                  {pairingCode}
                </div>

                <div className="flex flex-col sm:flex-row items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopyCode}
                    disabled={isPairingLoading}
                    className={`w-full sm:w-auto px-5 py-2.5 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition-all disabled:opacity-50 ${
                      isCopied
                        ? 'bg-emerald-500 text-black'
                        : 'bg-gold hover:bg-gold-light text-black shadow-gold-sm active:scale-95'
                    }`}
                  >
                    {isCopied ? (
                      <>
                        <Check className="w-4 h-4 stroke-[3]" />
                        <span>Código copiado!</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-4 h-4" />
                        <span>Copiar código</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={requestFreshPairingCode}
                    disabled={isPairingLoading}
                    className="w-full sm:w-auto px-4 py-2.5 rounded-xl font-semibold text-xs flex items-center justify-center gap-1.5 bg-bg-card hover:bg-neutral-800 text-text-primary border border-border-discrete hover:border-gold/50 transition-all active:scale-95 disabled:opacity-50"
                  >
                    {isPairingLoading ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-gold" />
                        <span>Gerando...</span>
                      </>
                    ) : (
                      <>
                        <RefreshCw className="w-3.5 h-3.5 text-gold" />
                        <span>Gerar novo código</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className="space-y-1.5 text-xs bg-bg-secondary/40 p-3.5 rounded-xl border border-border-discrete/70">
                <span className="font-semibold text-text-primary block">
                  Como conectar pelo celular:
                </span>
                <ol className="list-decimal list-inside space-y-1 text-[#BDBDBD] leading-relaxed text-[11.5px]">
                  <li>Abra o <strong>WhatsApp</strong> e acesse <strong>Aparelhos conectados</strong>.</li>
                  <li>Toque em <strong>Conectar um aparelho</strong>.</li>
                  <li>Selecione <strong>Conectar com número de telefone</strong>.</li>
                  <li>Digite o código acima e aguarde a atualização automática.</li>
                </ol>
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleCancelPairing}
                  className="px-4 py-2 rounded-xl text-xs text-neutral-400 hover:text-white bg-bg-secondary hover:bg-neutral-800 transition-colors"
                >
                  Cancelar ou alterar número
                </button>
              </div>
            </div>
          ) : (
            /* ESTADO 3: FORMULÁRIO DE CONEXÃO */
            <form onSubmit={handleRequestPairing} className="space-y-4">
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-text-primary">
                  Número do seu WhatsApp
                </label>
                <p className="text-[11.5px] text-[#A3A3A3]">
                  Conecte usando apenas o celular, sem precisar escanear QR Code.
                </p>

                <div className="flex items-center gap-2 max-w-sm pt-1">
                  <div className="px-3 py-2.5 rounded-xl bg-bg-secondary border border-border-discrete text-xs font-bold text-gold shrink-0 select-none">
                    +55
                  </div>
                  <input
                    type="tel"
                    required
                    placeholder="(11) 98765-4321"
                    value={phoneInput}
                    onChange={(e) => setPhoneInput(whatsappService.formatPhoneInput(e.target.value))}
                    className="flex-1 px-3.5 py-2.5 rounded-xl bg-bg-secondary border border-border-discrete text-xs text-text-primary font-semibold focus:outline-none focus:border-gold placeholder:text-neutral-500"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={isPairingLoading || phoneInput.replace(/\D/g, '').length < 10}
                className="w-full sm:w-auto py-2.5 px-5 rounded-xl font-bold text-xs bg-[#25D366] hover:bg-[#20bd5a] text-black shadow-md flex items-center justify-center gap-2 transition-all active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {isPairingLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin stroke-[2.5]" />
                    <span>Gerando código...</span>
                  </>
                ) : (
                  <>
                    <Smartphone className="w-4 h-4 stroke-[2.5]" />
                    <span>Conectar meu WhatsApp</span>
                  </>
                )}
              </button>
            </form>
          )}
        </div>
      )}

      {/* SUBTELA 5: MENSAGENS AUTOMÁTICAS (CONFIRMAÇÃO + LEMBRETES + ANTECEDÊNCIA) */}
      {activeSection === 'automations' && (
        <form
          onSubmit={handleSaveAutomations}
          className="bg-bg-card border border-border-discrete rounded-2xl p-4 sm:p-6 space-y-5"
        >
          {!connectionState.connected && (
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 flex items-center justify-between gap-3 text-xs">
              <span className="text-amber-200">
                WhatsApp desconectado. Conecte seu número para ativar os envios automáticos.
              </span>
              <button
                type="button"
                onClick={() => openSection('whatsapp')}
                className="px-3 py-1.5 rounded-lg bg-gold text-black font-bold text-[11px] shrink-0"
              >
                Conectar
              </button>
            </div>
          )}

          {automationsSaved && (
            <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center gap-2 text-xs text-emerald-300">
              <Check className="w-4 h-4 text-emerald-400 stroke-[2.5]" />
              <span>Configurações de mensagens salvas!</span>
            </div>
          )}

          {/* 1. Confirmação automática de agendamento */}
          <div
            className={`flex items-center justify-between gap-3 pb-4 border-b border-border-discrete/60 ${
              !connectionState.connected ? 'opacity-50' : ''
            }`}
          >
            <div>
              <h4 className="text-xs sm:text-sm font-bold text-text-primary flex items-center gap-2">
                <Send className="w-4 h-4 text-gold shrink-0" />
                <span>Confirmação de agendamento</span>
              </h4>
              <p className="text-[11.5px] text-[#A3A3A3] mt-0.5">
                Envia os detalhes automaticamente assim que o cliente agenda.
              </p>
            </div>

            <button
              type="button"
              disabled={!connectionState.connected}
              onClick={() => setAutoSend(!autoSend)}
              aria-label="Ativar ou desativar confirmação automática"
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none disabled:cursor-not-allowed ${
                autoSend && connectionState.connected ? 'bg-[#25D366]' : 'bg-neutral-800'
              }`}
            >
              <span
                className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-lg transition duration-200 ${
                  autoSend && connectionState.connected ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          {/* 2. Lembretes automáticos + Antecedência */}
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h4 className="text-xs sm:text-sm font-bold text-text-primary flex items-center gap-2">
                  <Bell className="w-4 h-4 text-[#25D366] shrink-0" />
                  <span>Lembretes automáticos</span>
                </h4>
                <p className="text-[11.5px] text-[#A3A3A3] mt-0.5">
                  Lembra o cliente antes do atendimento mesmo com o painel fechado.
                </p>
              </div>

              <button
                type="button"
                onClick={() => setAutoReminderEnabled(!autoReminderEnabled)}
                aria-label="Ativar ou desativar lembretes automáticos"
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none ${
                  autoReminderEnabled ? 'bg-[#25D366]' : 'bg-neutral-800'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-lg transition duration-200 ${
                    autoReminderEnabled ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            <div
              className={`space-y-2 transition-opacity ${
                autoReminderEnabled ? 'opacity-100' : 'opacity-45 pointer-events-none'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-neutral-300">
                  Antecedência do lembrete
                </span>
                {scheduledReminderCount > 0 && (
                  <span className="text-[11px] text-[#25D366] font-semibold">
                    {scheduledReminderCount === 1
                      ? '1 programado'
                      : `${scheduledReminderCount} programados`}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {REMINDER_LEAD_OPTIONS.map((opt) => {
                  const isSelected = reminderLeadMinutes === opt.minutes;
                  return (
                    <button
                      key={opt.minutes}
                      type="button"
                      onClick={() => setReminderLeadMinutes(opt.minutes)}
                      className={`py-2.5 px-3 rounded-xl border text-xs font-semibold transition-all flex items-center justify-center gap-1.5 ${
                        isSelected
                          ? 'bg-gold/15 border-gold text-gold-light shadow-gold-sm'
                          : 'bg-bg-secondary border-border-discrete text-neutral-300 hover:border-gold/40'
                      }`}
                    >
                      {isSelected && <Check className="w-3.5 h-3.5 text-[#25D366] stroke-[3] shrink-0" />}
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="flex justify-end pt-3 border-t border-border-discrete/60">
            <button
              type="submit"
              disabled={isSavingAutomations}
              className="w-full sm:w-auto py-2.5 px-5 rounded-xl text-xs font-bold bg-gradient-to-r from-gold via-gold-light to-gold text-black shadow-gold-sm hover:opacity-95 active:scale-[0.98] transition-all flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {isSavingAutomations ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Salvando...</span>
                </>
              ) : (
                <>
                  <Save className="w-4 h-4 stroke-[2.5]" />
                  <span>Salvar configurações</span>
                </>
              )}
            </button>
          </div>
        </form>
      )}

      {/* SUBTELA 6: HISTÓRICO DE MENSAGENS COM FILTROS POR TIPO E STATUS */}
      {activeSection === 'history' && (
        <div className="bg-bg-card border border-border-discrete rounded-2xl overflow-hidden">
          {/* Barra de Filtros Compacta */}
          <div className="p-3.5 sm:p-4 border-b border-border-discrete/70 grid grid-cols-2 gap-2">
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as MessageTypeFilter)}
              aria-label="Filtrar por tipo de mensagem"
              className="w-full bg-bg-secondary border border-border-discrete rounded-xl px-3 py-2 text-xs text-text-primary focus:outline-none focus:border-gold"
            >
              <option value="all">Todos os tipos</option>
              <option value="confirmation">Confirmação</option>
              <option value="reminder">Lembrete</option>
              <option value="cancellation">Cancelamento</option>
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as MessageStatusFilter)}
              aria-label="Filtrar por status de envio"
              className="w-full bg-bg-secondary border border-border-discrete rounded-xl px-3 py-2 text-xs text-text-primary focus:outline-none focus:border-gold"
            >
              <option value="all">Todos os status</option>
              <option value="enviado">Enviado</option>
              <option value="desconectado">Não conectado</option>
              <option value="falha">Falha</option>
            </select>
          </div>

          {/* Lista Compacta de Registros */}
          <div className="p-3 sm:p-4">
            {filteredLogs.length === 0 ? (
              <div className="py-10 text-center text-xs text-neutral-500">
                Nenhuma mensagem encontrada para os filtros selecionados.
              </div>
            ) : (
              <div className="divide-y divide-border-discrete/40">
                {filteredLogs.map((log) => {
                  const dateObj = new Date(log.timestamp);
                  const timeStr = dateObj.toLocaleTimeString('pt-BR', {
                    hour: '2-digit',
                    minute: '2-digit',
                  });
                  const dateStr = dateObj.toLocaleDateString('pt-BR');
                  const msgType = classifyLogType(log);
                  const typeLabel =
                    msgType === 'reminder'
                      ? 'Lembrete'
                      : msgType === 'cancellation'
                      ? 'Cancelamento'
                      : 'Confirmação';

                  return (
                    <div
                      key={log.id}
                      className="py-2.5 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-bold text-text-primary truncate">
                            {log.clientName}
                          </span>
                          <span className="px-1.5 py-0.2 rounded bg-bg-secondary border border-border-discrete text-[9.5px] text-gold font-semibold">
                            {typeLabel}
                          </span>
                        </div>
                        <p className="text-[10.5px] text-[#A3A3A3] truncate mt-0.5">
                          {formatHumanLogDetails(log)}
                        </p>
                        <span className="text-[10px] text-neutral-500 block mt-0.5">
                          {dateStr} às {timeStr} • {log.clientPhone}
                        </span>
                      </div>

                      <span
                        className={`px-2 py-0.5 rounded-full text-[9.5px] font-bold shrink-0 border ${
                          log.status === 'enviado'
                            ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/35'
                            : log.status === 'desconectado'
                            ? 'bg-neutral-800 text-neutral-400 border-neutral-700'
                            : 'bg-rose-500/15 text-rose-400 border-rose-500/35'
                        }`}
                      >
                        {log.status === 'enviado'
                          ? 'Enviado'
                          : log.status === 'desconectado'
                          ? 'Não conectado'
                          : 'Falha'}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
