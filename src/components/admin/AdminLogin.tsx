import React, { useState } from 'react';
import { 
  Lock, 
  Mail, 
  Eye, 
  EyeOff, 
  ArrowRight, 
  ShieldCheck, 
  ArrowLeft,
  AlertCircle,
  UserCheck
} from 'lucide-react';
import profileLogo from '../../assets/profile-logo.jpg';
import { barbershopData } from '../../data/barbershopData';
import { authService, DEMO_BARBER_ACCOUNTS } from '../../services/authService';

interface AdminLoginProps {
  onLoginSuccess: () => void;
  onExit: () => void;
}

export const AdminLogin: React.FC<AdminLoginProps> = ({ onLoginSuccess, onExit }) => {
  const [email, setEmail] = useState('carlos@barberstudio.com');
  const [password, setPassword] = useState('carlos123');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleSelectBarberDemo = (accountEmail: string, accountPass: string) => {
    setEmail(accountEmail);
    setPassword(accountPass);
    setErrorMessage(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setIsLoading(true);

    try {
      const res = await authService.login(email, password, rememberMe);
      if (res.success) {
        onLoginSuccess();
      } else {
        setErrorMessage(res.error || 'Credenciais inválidas. Verifique os dados e tente novamente.');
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
                  src={profileLogo}
                  alt={barbershopData.name}
                  className="w-full h-full object-cover rounded-full"
                />
              </div>
              <div className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-black border border-gold/60 flex items-center justify-center text-gold shadow-md">
                <ShieldCheck className="w-3.5 h-3.5" />
              </div>
            </div>

            <h1 className="text-xl sm:text-2xl font-bold font-display text-text-primary tracking-tight">
              {barbershopData.name}
            </h1>
            <p className="text-xs text-gold font-medium mt-0.5 uppercase tracking-wider">
              Login Individual do Profissional
            </p>
            <p className="text-[11px] text-[#A3A3A3] mt-1 max-w-xs">
              Acesse sua agenda exclusiva, controle seus atendimentos e acompanhe seu faturamento
            </p>
          </div>

          {/* Barber Quick Selector Pills */}
          <div className="mb-5 space-y-2">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-[#A3A3A3] block text-center">
              Selecione seu perfil demonstrativo:
            </span>

            <div className="grid grid-cols-2 gap-2">
              {Object.values(DEMO_BARBER_ACCOUNTS).map((barber) => {
                const isSelected = email === barber.email;
                return (
                  <button
                    key={barber.id}
                    type="button"
                    onClick={() => handleSelectBarberDemo(barber.email, barber.defaultPass)}
                    className={`p-2.5 rounded-xl border flex items-center gap-2 text-left transition-all ${
                      isSelected
                        ? 'bg-gold/15 border-gold shadow-gold-sm text-text-primary'
                        : 'bg-bg-secondary/60 border-border-discrete text-[#A3A3A3] hover:border-gold/30'
                    }`}
                  >
                    <img
                      src={barber.imageUrl}
                      alt={barber.name}
                      className="w-8 h-8 rounded-lg object-cover shrink-0 border border-border-discrete/50"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold truncate text-text-primary">
                        {barber.name.split(' ')[0]}
                      </p>
                      <span className="text-[9.5px] text-gold truncate block">
                        {barber.role}
                      </span>
                    </div>
                    {isSelected && (
                      <UserCheck className="w-3.5 h-3.5 text-gold shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>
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
                  placeholder="barbeiro@barberstudio.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full bg-bg-secondary border border-border-discrete focus:border-gold rounded-xl pl-10 pr-4 py-3 text-xs text-text-primary placeholder:text-neutral-500 focus:outline-none transition-colors"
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
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full bg-bg-secondary border border-border-discrete focus:border-gold rounded-xl pl-10 pr-11 py-3 text-xs text-text-primary placeholder:text-neutral-500 focus:outline-none transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(prev => !prev)}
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

          {/* Quick Credential Helper Note */}
          <div className="mt-5 pt-3.5 border-t border-border-discrete/40 text-center text-[10.5px] text-[#A3A3A3] space-y-0.5">
            <p>Carlos Silva: <code className="text-gold">carlos@barberstudio.com</code> / <code className="text-gold">carlos123</code></p>
            <p>Rafael Mendes: <code className="text-gold">rafael@barberstudio.com</code> / <code className="text-gold">rafael123</code></p>
          </div>
        </div>
      </div>

      {/* Footer Note */}
      <footer className="text-center text-[10px] text-neutral-500 z-10">
        <p>© 2026 {barbershopData.name} • Painel Individual do Barbeiro</p>
      </footer>
    </div>
  );
};
