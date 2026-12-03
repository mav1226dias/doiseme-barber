import { useState, FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  UtensilsCrossed,
  Eye,
  EyeOff,
  ArrowRight,
  ArrowLeft,
  KeyRound,
  LogIn,
  Check,
  ChefHat,
  MessageCircle,
  BarChart3
} from 'lucide-react';
import deliveryHeroImg from '../../assets/images/delivery_hero_kitchen_1796264282343.jpg';
import {
  getSessionAuth,
  getHomePathForRole,
  clearSessionStorage,
  readStoredUserSegment
} from '../../lib/auth';
import { isDeliverySegment } from '../../lib/segments';
import {
  getRememberedEmail,
  saveRememberedEmail,
  clearRememberedEmail,
  supportsPasswordCredentialApi,
  storeBrowserPasswordCredential,
  requestSavedBrowserCredential
} from '../../lib/browserCredentials';

function readStoredUserLabel(): string | null {
  try {
    const raw = localStorage.getItem('user');
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed?.name || parsed?.email || null;
  } catch {
    return null;
  }
}

export default function DeliveryLogin() {
  const [email, setEmail] = useState(() => getRememberedEmail('delivery') || getRememberedEmail('admin'));
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [heroImgError, setHeroImgError] = useState(false);
  const [activeSession, setActiveSession] = useState(() => {
    const session = getSessionAuth();
    return session.isAuthenticated ? session : null;
  });
  const [storedUserName] = useState(() => readStoredUserLabel());
  const canUseCredentialPicker = supportsPasswordCredentialApi();
  const navigate = useNavigate();

  const handleUseSavedCredential = async () => {
    const cred = await requestSavedBrowserCredential();
    if (cred) {
      setEmail(cred.email);
      setPassword(cred.password);
    }
  };

  const handleSwitchAccount = () => {
    clearSessionStorage();
    setActiveSession(null);
  };

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setIsLoading(true);

    const controller = new AbortController();
    const id = setTimeout(() => controller.abort(), 10000);

    try {
      const cleanEmail = email.trim();
      const cleanPassword = password.trim();
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
        body: JSON.stringify({
          email: cleanEmail,
          password: cleanPassword,
          rememberMe
        }),
        signal: controller.signal
      });
      clearTimeout(id);

      const contentType = res.headers.get('content-type');
      let data: any;

      if (contentType && contentType.includes('application/json')) {
        data = await res.json();
      } else {
        const text = await res.text();
        console.error('Non-JSON response:', text.substring(0, 500));
        data = { error: 'O servidor retornou uma resposta inválida. Tente novamente.' };
      }

      if (res.ok) {
        const loggedRole = data.user?.role || 'admin';
        const loggedSegment = data.user?.segment;
        const canAccessDeliveryPortal =
          loggedRole === 'master' ||
          (loggedRole === 'admin' && isDeliverySegment(loggedSegment));

        if (!canAccessDeliveryPortal) {
          clearSessionStorage();
          await fetch('/api/auth/logout', {
            method: 'POST',
            credentials: 'include',
            headers: { 'X-Requested-With': 'XMLHttpRequest' }
          }).catch(() => {});
          setError(
            'Esta conta não foi criada como Delivery. O perfil Delivery é exclusivo para estabelecimentos Delivery e Painel Master. Utilize o login de Agendamentos em /admin/login.'
          );
          return;
        }

        if (rememberMe) {
          saveRememberedEmail('delivery', cleanEmail);
          await storeBrowserPasswordCredential({
            email: cleanEmail,
            password: cleanPassword,
            name: data.user?.name
          });
        } else {
          clearRememberedEmail('delivery');
        }

        try {
          localStorage.setItem('token', data.token);
          if (data.user) {
            localStorage.setItem('user', JSON.stringify(data.user));
          }
          if (data.subscriptionExpired) {
            navigate('/admin/assinatura');
          } else {
            navigate(getHomePathForRole(loggedRole, loggedSegment));
          }
        } catch (storageErr) {
          console.error('Storage error (iframe blocked cookies?):', storageErr);
          setError(
            "O seu navegador está bloqueando o salvamento da sessão (Cookies/Storage). Utilize o botão de 'Abrir em Nova Aba' para acessar o painel!"
          );
        }
      } else {
        setError(data.error || 'E-mail ou senha inválidos.');
      }
    } catch (err: any) {
      clearTimeout(id);
      if (err.name === 'AbortError') {
        setError('O servidor demorou muito para responder. Verifique sua conexão e tente novamente.');
      } else {
        setError(err.message || 'Erro ao conectar ao servidor.');
      }
    } finally {
      setIsLoading(false);
    }
  };

  const activeSegment = readStoredUserSegment();
  const activeSessionAllowedInDelivery = Boolean(
    activeSession &&
      (activeSession.role === 'master' ||
        (activeSession.role === 'admin' && isDeliverySegment(activeSegment)))
  );
  const activeRedirectPath = activeSession
    ? getHomePathForRole(activeSession.role, activeSegment)
    : '/admin/cardapio/dashboard';

  return (
    <div className="min-h-screen bg-[#0B0907] text-white flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 rounded-3xl overflow-hidden border border-white/10 bg-[#130F0C] shadow-2xl">
        {/* Left Editorial Culinary Column */}
        <div className="hidden lg:flex lg:col-span-6 relative flex-col justify-between p-8 bg-[#1A120C]">
          {!heroImgError && (
            <img
              src={deliveryHeroImg}
              alt="Cozinha do restaurante preparando pedidos de delivery"
              referrerPolicy="no-referrer"
              onError={() => setHeroImgError(true)}
              className="absolute inset-0 w-full h-full object-cover opacity-35"
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-[#0B0907] via-[#0B0907]/75 to-[#1A120C]/65" />

          <div className="relative z-10 flex items-center justify-between gap-4">
            <Link to="/delivery" className="flex items-center gap-2.5">
              <UtensilsCrossed className="w-7 h-7 text-[#FB923C]" />
              <span className="font-serif text-xl font-bold tracking-[0.12em] uppercase text-white">
                Doiseme <span className="font-sans text-xs font-extrabold text-[#FB923C]">Delivery</span>
              </span>
            </Link>
            <Link
              to="/delivery"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/15 bg-black/40 text-xs font-medium text-zinc-200 hover:text-white transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Sobre o Delivery
            </Link>
          </div>

          <div className="relative z-10 space-y-6 my-auto py-8">
            <div className="space-y-3">
              <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#FB923C]">
                Portal da Cozinha &amp; Cardápio
              </p>
              <h2 className="font-serif text-3xl font-bold leading-tight text-white text-balance">
                Seus pedidos, cardápio e WhatsApp em uma única tela.
              </h2>
              <p className="text-sm text-zinc-300 leading-relaxed">
                Gerencie itens e adicionais, acompanhe pedidos em preparo e atualize seus clientes sem taxas de
                intermediação.
              </p>
            </div>

            <div className="space-y-3 pt-2">
              <div className="flex items-center gap-3 text-xs text-zinc-200">
                <ChefHat className="w-4 h-4 text-[#FB923C] shrink-0" />
                <span>Painel de produção em tempo real (Confirmar, Preparar, Entrega)</span>
              </div>
              <div className="flex items-center gap-3 text-xs text-zinc-200">
                <MessageCircle className="w-4 h-4 text-[#FB923C] shrink-0" />
                <span>Notificações automáticas de status direto no WhatsApp do cliente</span>
              </div>
              <div className="flex items-center gap-3 text-xs text-zinc-200">
                <BarChart3 className="w-4 h-4 text-[#FB923C] shrink-0" />
                <span>Relatórios de receita, ticket médio e entrega vs retirada</span>
              </div>
            </div>
          </div>

          <div className="relative z-10 pt-4 border-t border-white/10 flex items-center justify-between text-xs text-zinc-400">
            <span>Zero comissão por pedido</span>
            <Link to="/admin/login" className="hover:text-white underline underline-offset-4">
              Acesso de Agendamentos
            </Link>
          </div>
        </div>

        {/* Right Form Column */}
        <div className="lg:col-span-6 p-6 sm:p-10 flex flex-col justify-center">
          <div className="flex items-center justify-between mb-6 lg:hidden">
            <Link
              to="/delivery"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/10 bg-white/[0.03] text-xs font-medium text-zinc-300 hover:text-white transition-colors whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Voltar para Delivery
            </Link>
            <Link
              to="/admin/login"
              className="text-xs text-zinc-400 hover:text-white transition-colors whitespace-nowrap"
            >
              Portal Agendamentos
            </Link>
          </div>

          <div className="mb-7 text-center lg:text-left">
            <div className="inline-flex lg:hidden items-center justify-center w-12 h-12 rounded-2xl bg-[#EA580C]/15 border border-[#EA580C]/30 mb-3">
              <UtensilsCrossed className="w-6 h-6 text-[#FB923C]" />
            </div>
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#FB923C]">
              Acesso do Estabelecimento
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold text-white font-serif tracking-tight mt-1">
              Entrar no Doiseme Delivery
            </h1>
            <p className="text-xs sm:text-sm text-zinc-400 mt-1">
              Acesse o painel do seu Cardápio Digital e gerencie seus pedidos.
            </p>
          </div>

          {activeSession && (
            <div className="mb-6 p-4 rounded-2xl border border-[#EA580C]/40 bg-[#EA580C]/10 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#FB923C]">
                    {activeSessionAllowedInDelivery
                      ? 'Sessão ativa encontrada'
                      : 'Sessão ativa (Portal de Agendamentos)'}
                  </p>
                  <p className="text-sm font-semibold text-white truncate mt-0.5">
                    {storedUserName || activeSession.email || 'Conta conectada'}
                  </p>
                  {storedUserName && activeSession.email && (
                    <p className="text-xs text-zinc-400 truncate">{activeSession.email}</p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={handleSwitchAccount}
                  className="text-xs text-zinc-400 hover:text-white underline shrink-0"
                >
                  Trocar conta
                </button>
              </div>
              <button
                type="button"
                onClick={() => navigate(activeRedirectPath)}
                className="w-full inline-flex items-center justify-center gap-2 bg-[#EA580C] text-white font-bold text-sm py-2.5 px-4 rounded-xl hover:bg-[#F97316] transition-colors whitespace-nowrap"
              >
                <LogIn className="w-4 h-4" />
                {activeSessionAllowedInDelivery
                  ? 'Ir para Pedidos & Cardápio'
                  : 'Ir para Painel de Agendamentos'}
              </button>
            </div>
          )}

          {error && (
            <div className="bg-red-500/10 border border-red-500/50 text-red-400 p-3 rounded-xl text-sm text-center mb-6">
              {error}
            </div>
          )}

          <form method="post" autoComplete="on" onSubmit={handleLogin} className="space-y-4">
            <div>
              <label
                htmlFor="delivery-email"
                className="block text-xs text-zinc-400 mb-2 uppercase tracking-wider font-medium"
              >
                E-mail de acesso
              </label>
              <input
                id="delivery-email"
                name="email"
                type="email"
                inputMode="email"
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="cozinha@seudelivery.com"
                className="w-full bg-black/50 border border-white/10 rounded-xl p-3 text-white placeholder:text-zinc-600 focus:border-[#EA580C] outline-none transition-colors"
                required
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-2">
                <label
                  htmlFor="delivery-password"
                  className="block text-xs text-zinc-400 uppercase tracking-wider font-medium"
                >
                  Senha
                </label>
                <Link
                  to="/admin/recuperar-senha"
                  className="text-xs text-[#FB923C] hover:underline whitespace-nowrap"
                >
                  Esqueci minha senha
                </Link>
              </div>
              <div className="relative">
                <input
                  id="delivery-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full bg-black/50 border border-white/10 rounded-xl pl-3 pr-10 py-3 text-white placeholder:text-zinc-600 focus:border-[#EA580C] outline-none transition-colors"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white"
                  aria-label="Mostrar ou ocultar senha"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="flex flex-col gap-2.5 pt-1">
              <label className="flex items-center gap-2.5 cursor-pointer select-none">
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={rememberMe}
                  onClick={() => setRememberMe(!rememberMe)}
                  className={`w-4.5 h-4.5 rounded border flex items-center justify-center transition-colors shrink-0 ${
                    rememberMe
                      ? 'bg-[#EA580C] border-[#EA580C] text-white'
                      : 'border-white/25 bg-black/40 text-transparent'
                  }`}
                >
                  <Check className="w-3 h-3" />
                </button>
                <span className="text-xs text-zinc-300">
                  Manter conectado (30 dias) e salvar login no navegador
                </span>
              </label>

              {canUseCredentialPicker && (
                <button
                  type="button"
                  onClick={handleUseSavedCredential}
                  className="inline-flex items-center gap-1.5 self-start text-xs text-[#FB923C] hover:underline"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  Preencher com senha salva do navegador
                </button>
              )}
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="w-full bg-[#EA580C] text-white font-bold py-3.5 rounded-xl mt-2 hover:bg-[#F97316] transition-colors disabled:opacity-50"
            >
              {isLoading ? 'Entrando...' : 'Entrar no Painel Delivery'}
            </button>
          </form>

          <div className="mt-6 pt-6 border-t border-white/10 text-center space-y-3">
            <p className="text-xs text-zinc-400">
              Ainda não tem seu Cardápio Digital próprio?
            </p>
            <Link
              to="/delivery/cadastro"
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl border border-[#EA580C]/40 bg-[#EA580C]/10 text-[#FB923C] font-semibold text-sm hover:bg-[#EA580C]/20 transition-colors whitespace-nowrap"
            >
              Criar Cardápio Grátis (7 dias)
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
