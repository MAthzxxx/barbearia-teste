import React, { useState, useEffect } from 'react';
import {
  Lock,
  Mail,
  Eye,
  EyeOff,
  ArrowRight,
  ShieldCheck,
  ArrowLeft,
  AlertCircle,
} from 'lucide-react';
import profileLogo from '../../assets/profile-logo.jpg';
import { AdminUser, authService } from '../../services/authService';
import { siteConfigService, DEFAULT_BARBERSHOP_ID } from '../../services/siteConfigService';

interface AdminLoginProps {
  onLoginSuccess: (user: AdminUser) => void;
  onExit: () => void;
}

export const AdminLogin: React.FC<AdminLoginProps> = ({ onLoginSuccess, onExit }) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [shopBrand, setShopBrand] = useState(() => {
    const cfg = siteConfigService.getMergedBarbershopConfig(DEFAULT_BARBERSHOP_ID);
    return { name: cfg.name, logoUrl: cfg.logoUrl || '' };
  });

  useEffect(() => {
    const syncBrand = () => {
      const cfg = siteConfigService.getMergedBarbershopConfig(DEFAULT_BARBERSHOP_ID);
      setShopBrand({ name: cfg.name, logoUrl: cfg.logoUrl || '' });
    };
    syncBrand();
    void siteConfigService.fetchSettings(DEFAULT_BARBERSHOP_ID);
    window.addEventListener('barberstudio_site_config_updated', syncBrand);
    return () => {
      window.removeEventListener('barberstudio_site_config_updated', syncBrand);
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setIsLoading(true);

    try {
      const res = await authService.login(email, password, rememberMe);
      if (res.success && res.user) {
        onLoginSuccess(res.user);
      } else {
        setErrorMessage(
          res.error || 'E-mail ou senha incorretos. Verifique seus dados e tente novamente.'
        );
      }
    } catch {
      setErrorMessage('Ocorreu um erro ao processar o login. Tente novamente.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-bg-main text-text-primary selection:bg-gold selection:text-black flex flex-col justify-between p-4 sm:p-6 relative overflow-hidden">
      {/* Subtle Background Glows */}
      <div className="absolute top-1/4 left-1/2 -translate-x-1/2 w-96 h-96 bg-gold/5 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute bottom-10 left-10 w-64 h-64 bg-amber-500/5 rounded-full blur-2xl pointer-events-none" />

      {/* Top Back Link */}
      <div className="max-w-md w-full mx-auto flex items-center justify-between z-10">
        <button
          type="button"
          onClick={onExit}
          className="text-xs text-[#A3A3A3] hover:text-gold transition-colors flex items-center gap-1.5 py-1.5 px-3 rounded-xl bg-bg-secondary/60 hover:bg-bg-card border border-border-discrete/70"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Voltar ao site público</span>
        </button>

        <span className="text-[10px] uppercase tracking-widest text-gold-light/60 font-semibold">
          Área do Barbeiro
        </span>
      </div>

      {/* Main Login Card */}
      <div className="max-w-md w-full mx-auto my-auto z-10 py-4">
        <div className="bg-bg-card border border-border-discrete rounded-3xl shadow-2xl p-6 sm:p-8 relative overflow-hidden">
          {/* Top Gold Accent */}
          <div className="absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r from-transparent via-gold to-transparent" />

          {/* Header: Logo, Name & Badge */}
          <div className="flex flex-col items-center text-center mb-5">
            <div className="relative mb-3">
              <div className="w-20 h-20 rounded-full border-2 border-gold shadow-gold-md overflow-hidden bg-black flex items-center justify-center p-0.5">
                <img
                  src={shopBrand.logoUrl || profileLogo}
                  alt={shopBrand.name}
                  className="w-full h-full object-cover rounded-full"
                />
              </div>
              <div className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-black border border-gold/60 flex items-center justify-center text-gold shadow-md">
                <ShieldCheck className="w-3.5 h-3.5" />
              </div>
            </div>

            <h1 className="text-xl sm:text-2xl font-bold font-display text-text-primary tracking-tight">
              {shopBrand.name}
            </h1>
            <p className="text-xs text-gold font-medium mt-0.5 uppercase tracking-wider">
              Login Individual do Profissional
            </p>
            <p className="text-[11px] text-[#A3A3A3] mt-1 max-w-xs">
              Acesse sua agenda exclusiva, controle seus atendimentos e acompanhe seu faturamento
            </p>
          </div>

          {/* Error Alert */}
          {errorMessage && (
            <div className="mb-4 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2 animate-in fade-in duration-200">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* Login Form */}
          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Email Field */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-text-primary block px-0.5">
                E-mail do barbeiro
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-[#A3A3A3] absolute left-3.5 top-3.5 pointer-events-none" />
                <input
                  type="email"
                  required
                  autoComplete="email"
                  disabled={isLoading}
                  placeholder="seu@email.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full bg-bg-secondary border border-border-discrete focus:border-gold rounded-xl pl-10 pr-4 py-3 text-xs text-text-primary placeholder:text-neutral-500 focus:outline-none transition-colors disabled:opacity-60"
                />
              </div>
            </div>

            {/* Password Field */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-text-primary block px-0.5">
                Senha de acesso
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-[#A3A3A3] absolute left-3.5 top-3.5 pointer-events-none" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  disabled={isLoading}
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full bg-bg-secondary border border-border-discrete focus:border-gold rounded-xl pl-10 pr-11 py-3 text-xs text-text-primary placeholder:text-neutral-500 focus:outline-none transition-colors disabled:opacity-60"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-3.5 top-3.5 text-[#A3A3A3] hover:text-gold transition-colors"
                  aria-label={showPassword ? 'Ocultar senha' : 'Exibir senha'}
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            {/* Remember Me Option (Checked by default) */}
            <div className="flex items-center justify-between pt-1">
              <label className="flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  disabled={isLoading}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="w-4 h-4 rounded bg-bg-secondary border-border-discrete text-gold focus:ring-0 focus:ring-offset-0 cursor-pointer accent-[#C9A45C]"
                />
                <span className="text-xs text-[#D4D4D4] font-medium">
                  Manter conectado
                </span>
              </label>

              <span className="text-[10px] text-gold/80 bg-gold/10 px-2 py-0.5 rounded-full border border-gold/20">
                Sessão Segura
              </span>
            </div>

            {/* Submit Button */}
            <button
              type="submit"
              disabled={isLoading}
              className="w-full mt-2 py-3.5 px-4 rounded-xl font-bold text-xs sm:text-sm bg-gradient-to-r from-gold via-gold-light to-gold text-black flex items-center justify-center gap-2 shadow-gold-md hover:scale-[1.01] active:scale-[0.98] transition-all disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
            >
              {isLoading ? (
                <span>Autenticando...</span>
              ) : (
                <>
                  <span>Entrar no painel</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>
        </div>
      </div>

      {/* Footer Note */}
      <footer className="text-center text-[10px] text-neutral-500 z-10">
        <p>© 2026 {shopBrand.name} • Painel Individual do Barbeiro</p>
      </footer>
    </div>
  );
};
