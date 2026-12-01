import React, { useState, useEffect } from 'react';
import { QrCode, Check, AlertTriangle, Save } from 'lucide-react';
import { AdminUser } from '../../services/authService';
import {
  pixPaymentService,
  PIX_KEY_TYPE_OPTIONS,
  PixKeyType,
} from '../../services/pixPaymentService';

interface PaymentSettingsSectionProps {
  currentUser: AdminUser;
  embedded?: boolean;
  onSaved?: () => void;
}

export const PaymentSettingsSection: React.FC<PaymentSettingsSectionProps> = ({
  currentUser,
  embedded = false,
  onSaved,
}) => {
  const barberId = currentUser.barberId || 'carlos-silva';

  const [enabled, setEnabled] = useState(false);
  const [pixKeyType, setPixKeyType] = useState<PixKeyType>('telefone');
  const [pixKey, setPixKey] = useState('');
  const [receiverName, setReceiverName] = useState('');
  const [receiverCity, setReceiverCity] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSaved, setIsSaved] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    let active = true;

    const applySettings = (saved: ReturnType<typeof pixPaymentService.getSettings>) => {
      setEnabled(saved.enabled);
      setPixKeyType(saved.pixKeyType);
      setPixKey(saved.pixKey);
      setReceiverName(saved.receiverName);
      setReceiverCity(saved.receiverCity);
    };

    applySettings(pixPaymentService.getSettings(barberId));
    setErrorMessage(null);
    setIsSaved(false);

    pixPaymentService.fetchSettings(barberId).then(({ settings, error }) => {
      if (!active) return;
      applySettings(settings);
      if (error) setErrorMessage(error);
    });

    return () => {
      active = false;
    };
  }, [barberId]);

  const currentPlaceholder =
    PIX_KEY_TYPE_OPTIONS.find((o) => o.id === pixKeyType)?.placeholder || '';

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    setErrorMessage(null);
    setIsSaved(false);
    setIsSaving(true);

    try {
      const res = await pixPaymentService.saveSettings(barberId, {
        enabled,
        pixKeyType,
        pixKey,
        receiverName,
        receiverCity,
      });

      if (!res.success) {
        setErrorMessage(res.error || 'Verifique os dados informados.');
        return;
      }

      setIsSaved(true);
      if (onSaved) onSaved();
      setTimeout(() => setIsSaved(false), 3000);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="bg-bg-card border border-border-discrete rounded-2xl overflow-hidden">
      {/* Cabeçalho (oculto quando já exibido pela subtela) */}
      {!embedded && (
        <div className="p-4 sm:p-6 border-b border-border-discrete flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-gold/15 border border-gold/30 flex items-center justify-center text-gold shrink-0">
              <QrCode className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-base font-bold text-text-primary">
                  Configurações de pagamento
                </h3>
                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10.5px] font-bold border ${
                    enabled
                      ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-400'
                      : 'bg-neutral-800/80 border-border-discrete text-neutral-400'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      enabled ? 'bg-emerald-400' : 'bg-neutral-500'
                    }`}
                  />
                  <span>{enabled ? 'PIX antecipado ativo' : 'Desativado'}</span>
                </span>
              </div>
              <p className="text-xs text-[#A3A3A3] mt-0.5">
                Pagamento antecipado opcional via PIX para {currentUser.name}.
              </p>
            </div>
          </div>
        </div>
      )}

      <form onSubmit={handleSave} className="p-4 sm:p-6 space-y-5">
        {errorMessage && (
          <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 flex items-start gap-2.5 text-xs text-rose-300">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
            <span>{errorMessage}</span>
          </div>
        )}

        {isSaved && (
          <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center gap-2.5 text-xs text-emerald-300">
            <Check className="w-4 h-4 shrink-0 text-emerald-400 stroke-[2.5]" />
            <span>Configurações de pagamento salvas com sucesso!</span>
          </div>
        )}

        {/* Switch Ativar / Desativar */}
        <div className="p-4 rounded-2xl bg-bg-secondary/70 border border-border-discrete flex items-center justify-between gap-3">
          <div>
            <h4 className="text-xs sm:text-sm font-bold text-text-primary">
              Permitir pagamento antecipado via PIX
            </h4>
            <p className="text-[11px] sm:text-xs text-neutral-400 mt-0.5">
              Quando ativo, o cliente poderá escolher entre pagar no estabelecimento ou antecipadamente via PIX. A confirmação do recebimento permanece 100% manual por você.
            </p>
          </div>

          <button
            type="button"
            onClick={() => setEnabled(!enabled)}
            aria-label="Ativar ou desativar pagamento antecipado via PIX"
            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
              enabled ? 'bg-gold' : 'bg-neutral-800'
            }`}
          >
            <span
              className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-lg ring-0 transition duration-200 ease-in-out ${
                enabled ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>

        {/* Campos de Recebimento PIX */}
        <div className={`grid grid-cols-1 sm:grid-cols-2 gap-3.5 transition-opacity ${enabled ? 'opacity-100' : 'opacity-65'}`}>
          <div>
            <label className="block text-xs font-semibold text-text-primary mb-1.5">
              Tipo de chave PIX
            </label>
            <select
              value={pixKeyType}
              onChange={(e) => setPixKeyType(e.target.value as PixKeyType)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-bg-secondary border border-border-discrete text-xs text-text-primary focus:outline-none focus:border-gold"
            >
              {PIX_KEY_TYPE_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-text-primary mb-1.5">
              Chave PIX
            </label>
            <input
              type="text"
              value={pixKey}
              onChange={(e) => setPixKey(e.target.value)}
              placeholder={currentPlaceholder}
              className="w-full px-3.5 py-2.5 rounded-xl bg-bg-secondary border border-border-discrete text-xs text-text-primary focus:outline-none focus:border-gold placeholder:text-neutral-500"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-text-primary mb-1.5">
              Nome do recebedor
            </label>
            <input
              type="text"
              maxLength={25}
              value={receiverName}
              onChange={(e) => setReceiverName(e.target.value)}
              placeholder="Ex: Carlos Silva"
              className="w-full px-3.5 py-2.5 rounded-xl bg-bg-secondary border border-border-discrete text-xs text-text-primary focus:outline-none focus:border-gold placeholder:text-neutral-500"
            />
            <span className="text-[10px] text-neutral-500 mt-1 block">
              Máximo 25 caracteres (padrão PIX Banco Central).
            </span>
          </div>

          <div>
            <label className="block text-xs font-semibold text-text-primary mb-1.5">
              Cidade do recebedor
            </label>
            <input
              type="text"
              maxLength={15}
              value={receiverCity}
              onChange={(e) => setReceiverCity(e.target.value)}
              placeholder="Ex: Sao Paulo"
              className="w-full px-3.5 py-2.5 rounded-xl bg-bg-secondary border border-border-discrete text-xs text-text-primary focus:outline-none focus:border-gold placeholder:text-neutral-500"
            />
            <span className="text-[10px] text-neutral-500 mt-1 block">
              Máximo 15 caracteres (padrão PIX Banco Central).
            </span>
          </div>
        </div>

        {/* Botão Salvar */}
        <div className="flex justify-end pt-3 border-t border-border-discrete/60">
          <button
            type="submit"
            className="w-full sm:w-auto py-2.5 px-5 rounded-xl text-xs font-bold bg-gradient-to-r from-gold via-gold-light to-gold text-black shadow-gold-sm hover:opacity-95 active:scale-[0.98] transition-all flex items-center justify-center gap-2"
          >
            <Save className="w-4 h-4 stroke-[2.5]" />
            <span>Salvar configurações</span>
          </button>
        </div>
      </form>
    </div>
  );
};
