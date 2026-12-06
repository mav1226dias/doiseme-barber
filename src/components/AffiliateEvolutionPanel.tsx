import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Link2,
  Loader2,
  MessageCircle,
  Plug,
  QrCode,
  RefreshCw,
  Save,
  Send,
  Server,
  Unplug,
  Users,
  Wifi,
  WifiOff,
  XCircle
} from 'lucide-react';
import { toast } from 'sonner';

interface EvoDispatchLog {
  id: string;
  phone: string;
  recipientName: string;
  preview: string;
  status: 'sent' | 'failed';
  messageId?: string;
  error?: string;
  createdAt: string;
}

interface EvoStateResponse {
  mode: 'platform' | 'custom';
  configured: boolean;
  platformAvailable: boolean;
  instanceName: string;
  apiUrl: string;
  hasApiKey: boolean;
  apiKeyMasked: string;
  connectionStatus: 'connected' | 'connecting' | 'disconnected';
  connectedPhone: string | null;
  reachable: boolean;
  logs: EvoDispatchLog[];
}

interface AffiliateEvolutionPanelProps {
  token: string;
  affiliateCode: string;
  lashSalesUrl: string;
  referralUrl: string;
}

function formatDateTime(iso?: string | null) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function parseBatchContacts(raw: string): Array<{ name: string; phone: string }> {
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const contacts: Array<{ name: string; phone: string }> = [];
  for (const line of lines) {
    const sepMatch = line.split(/[;,\t|]/).map((p) => p.trim()).filter(Boolean);
    if (sepMatch.length >= 2) {
      const firstDigits = sepMatch[0].replace(/\D/g, '');
      const secondDigits = sepMatch[1].replace(/\D/g, '');
      if (secondDigits.length >= 10) {
        contacts.push({ name: sepMatch[0], phone: secondDigits });
      } else if (firstDigits.length >= 10) {
        contacts.push({ name: sepMatch[1], phone: firstDigits });
      }
      continue;
    }

    const digits = line.replace(/\D/g, '');
    if (digits.length >= 10) {
      const nameOnly = line.replace(/[0-9()+\-.\s]/g, '').trim();
      contacts.push({ name: nameOnly || 'tudo bem', phone: digits });
    }
  }
  return contacts;
}

export default function AffiliateEvolutionPanel({
  token,
  affiliateCode,
  lashSalesUrl,
  referralUrl
}: AffiliateEvolutionPanelProps) {
  const [loading, setLoading] = useState(true);
  const [evoState, setEvoState] = useState<EvoStateResponse | null>(null);

  // Config inputs
  const [mode, setMode] = useState<'platform' | 'custom'>('platform');
  const [instanceName, setInstanceName] = useState('');
  const [apiUrl, setApiUrl] = useState('');
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [pairingPhone, setPairingPhone] = useState('');
  const [savingConfig, setSavingConfig] = useState(false);
  const [testingConn, setTestingConn] = useState(false);
  const [connectingQr, setConnectingQr] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [qrBase64, setQrBase64] = useState<string | null>(null);
  const [pairingCode, setPairingCode] = useState<string | null>(null);
  const [copiedPairing, setCopiedPairing] = useState(false);

  // Messaging workspace
  const [sendMode, setSendMode] = useState<'single' | 'batch'>('single');
  const [singleName, setSingleName] = useState('');
  const [singlePhone, setSinglePhone] = useState('');
  const [singleMessage, setSingleMessage] = useState('');
  const [sendingSingle, setSendingSingle] = useState(false);

  const [batchRaw, setBatchRaw] = useState('');
  const [batchTemplate, setBatchTemplate] = useState(
    `Oi {nome}! Tudo bem? Vi seu trabalho como lash designer e queria te mostrar o DoisemePRO: agenda online 24h sem app e sem senha, confirmação automática no WhatsApp e alerta quando a cliente passa 20 dias sem voltar pra manutenção.\n\nDá para testar 7 dias grátis sem cartão por aqui:\n{link}`
  );
  const [sendingBatch, setSendingBatch] = useState(false);

  const templates = useMemo(
    () => [
      {
        id: 'maos-ocupadas',
        label: 'Mãos ocupadas na pinça',
        text: `Oi! Tudo bem? Vi seu trabalho como lash designer e lembrei de uma ferramenta feita para quem atende sozinha com as mãos ocupadas: link de agendamento 24h sem app e sem senha, confirmação e lembrete automático no WhatsApp e alerta quando a cliente passa 20 dias sem retornar pra manutenção.\n\nVocê pode testar 7 dias grátis por aqui:\n${lashSalesUrl}`
      },
      {
        id: 'faltas-retorno',
        label: 'Evitar faltas & retorno 20d',
        text: `Oi! Tudo bem? Queria te apresentar o DoisemePRO para lash designers: ele confirma os horários no automático, envia lembretes antes da sessão e avisa quando a cliente some por 15 a 20 dias sem agendar manutenção.\n\nEvitar 2 faltas no mês já paga o sistema (plano Individual R$ 79,90/mês). Dá para testar 7 dias grátis aqui:\n${lashSalesUrl}`
      },
      {
        id: 'demo-15min',
        label: 'Convite Demo 15 min',
        text: `Oi! Tudo bem? Você ainda organiza seus horários de cílios respondendo uma por uma no WhatsApp?\n\nPosso te mostrar em uma demonstração rápida de 15 minutos aqui no WhatsApp como funciona a agenda 24h com lembrete automático e controle de manutenção. Aqui tem os detalhes e o teste grátis de 7 dias:\n${lashSalesUrl}`
      }
    ],
    [lashSalesUrl]
  );

  useEffect(() => {
    if (!singleMessage && lashSalesUrl) {
      setSingleMessage(templates[0].text);
    }
  }, [lashSalesUrl, singleMessage, templates]);

  const authHeaders = useMemo(
    () => ({
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest'
    }),
    [token]
  );

  const fetchEvolutionState = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const res = await fetch('/api/affiliate/me/evolution', {
          headers: {
            Authorization: `Bearer ${token}`,
            'X-Requested-With': 'XMLHttpRequest'
          }
        });
        const data = await res.json();
        if (!res.ok) {
          if (!silent) toast.error(data.error || 'Erro ao carregar Evolution API.');
          return;
        }
        setEvoState(data);
        if (!silent) {
          setMode(data.mode === 'custom' || !data.platformAvailable ? (data.mode || 'custom') : 'platform');
          setInstanceName(data.instanceName || `aff_${affiliateCode}`);
          setApiUrl(data.apiUrl || '');
        }
        if (data.connectionStatus === 'connected') {
          setQrBase64(null);
          setPairingCode(null);
        }
      } catch {
        if (!silent) toast.error('Falha de rede ao consultar Evolution API.');
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [token, affiliateCode]
  );

  useEffect(() => {
    fetchEvolutionState(false);
  }, [fetchEvolutionState]);

  // Poll connection state while QR/pairing code is active
  useEffect(() => {
    if (!qrBase64 && !pairingCode && evoState?.connectionStatus !== 'connecting') return;
    const interval = setInterval(() => {
      fetchEvolutionState(true);
    }, 5000);
    return () => clearInterval(interval);
  }, [qrBase64, pairingCode, evoState?.connectionStatus, fetchEvolutionState]);

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    try {
      const res = await fetch('/api/affiliate/me/evolution/config', {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify({
          mode,
          instanceName: instanceName.trim(),
          apiUrl: mode === 'custom' ? apiUrl.trim() : undefined,
          apiKey: mode === 'custom' && apiKeyInput.trim() ? apiKeyInput.trim() : undefined
        })
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Não foi possível salvar a configuração.');
        return;
      }
      setApiKeyInput('');
      toast.success('Configuração da Evolution API salva!');
      await fetchEvolutionState(false);
    } catch {
      toast.error('Erro de conexão ao salvar configuração.');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleTestServer = async () => {
    setTestingConn(true);
    try {
      const res = await fetch('/api/affiliate/me/evolution/test', {
        method: 'POST',
        headers: authHeaders
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        toast.error(data.message || data.error || 'Servidor Evolution API indisponível.');
        return;
      }
      toast.success(data.message || 'Servidor Evolution API online!');
      await fetchEvolutionState(true);
    } catch {
      toast.error('Erro de rede ao testar Evolution API.');
    } finally {
      setTestingConn(false);
    }
  };

  const handleConnect = async () => {
    setConnectingQr(true);
    try {
      const res = await fetch('/api/affiliate/me/evolution/connect', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          pairingPhone: pairingPhone.trim() || undefined
        })
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Não foi possível gerar QR Code.');
        return;
      }
      if (data.connectionStatus === 'connected') {
        toast.success('WhatsApp já está conectado nesta instância!');
        setQrBase64(null);
        setPairingCode(null);
      } else {
        setQrBase64(data.qrBase64 || null);
        setPairingCode(data.pairingCode || null);
        toast.success(
          data.pairingCode
            ? 'Código de pareamento gerado! Digite no WhatsApp.'
            : 'QR Code gerado! Escaneie pelo WhatsApp.'
        );
      }
      await fetchEvolutionState(true);
    } catch {
      toast.error('Erro ao solicitar conexão na Evolution API.');
    } finally {
      setConnectingQr(false);
    }
  };

  const handleDisconnect = async () => {
    setDisconnecting(true);
    try {
      const res = await fetch('/api/affiliate/me/evolution/disconnect', {
        method: 'POST',
        headers: authHeaders
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Erro ao desconectar instância.');
        return;
      }
      setQrBase64(null);
      setPairingCode(null);
      toast.success('WhatsApp desconectado da instância.');
      await fetchEvolutionState(true);
    } catch {
      toast.error('Erro de rede ao desconectar.');
    } finally {
      setDisconnecting(false);
    }
  };

  const handleSendSingle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!singlePhone.trim() || !singleMessage.trim()) {
      toast.error('Preencha o número do WhatsApp e a mensagem.');
      return;
    }
    setSendingSingle(true);
    try {
      const res = await fetch('/api/affiliate/me/evolution/send', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          phone: singlePhone.trim(),
          recipientName: singleName.trim(),
          message: singleMessage.trim()
        })
      });
      const data = await res.json();
      if (Array.isArray(data.logs)) {
        setEvoState((prev) => (prev ? { ...prev, logs: data.logs } : prev));
      }
      if (!res.ok) {
        toast.error(data.error || 'Falha ao enviar mensagem pelo WhatsApp.');
        return;
      }
      toast.success('Mensagem enviada via Evolution API!');
      setSinglePhone('');
      setSingleName('');
    } catch {
      toast.error('Erro de conexão ao enviar mensagem.');
    } finally {
      setSendingSingle(false);
    }
  };

  const parsedBatchContacts = useMemo(() => parseBatchContacts(batchRaw), [batchRaw]);

  const handleSendBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (parsedBatchContacts.length === 0) {
      toast.error('Cole ao menos um contato válido com DDD (ex: Ana Lash, 11999999999).');
      return;
    }
    if (parsedBatchContacts.length > 25) {
      toast.error('Limite de 25 contatos por lote para proteger seu WhatsApp.');
      return;
    }
    setSendingBatch(true);
    try {
      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      const res = await fetch('/api/affiliate/me/evolution/send-batch', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          contacts: parsedBatchContacts,
          template: batchTemplate.trim(),
          origin
        })
      });
      const data = await res.json();
      if (Array.isArray(data.logs)) {
        setEvoState((prev) => (prev ? { ...prev, logs: data.logs } : prev));
      }
      if (!res.ok) {
        toast.error(data.error || 'Erro ao processar envio em lista.');
        return;
      }
      toast.success(`Lote concluído: ${data.sent} enviada(s), ${data.failed} falha(s).`);
      if (data.sent > 0) setBatchRaw('');
    } catch {
      toast.error('Erro de conexão durante o disparo em lista.');
    } finally {
      setSendingBatch(false);
    }
  };

  const qrImageSrc = useMemo(() => {
    if (!qrBase64) return null;
    if (qrBase64.startsWith('data:image')) return qrBase64;
    return `data:image/png;base64,${qrBase64}`;
  }, [qrBase64]);

  const isConnected = evoState?.connectionStatus === 'connected';
  const isConnecting = evoState?.connectionStatus === 'connecting';

  if (loading && !evoState) {
    return (
      <div className="bg-[#121212] border border-white/10 rounded-2xl p-10 flex flex-col items-center justify-center gap-3 text-zinc-400">
        <Loader2 className="w-6 h-6 animate-spin text-[#D4AF37]" />
        <p className="text-xs">Carregando interface Evolution API...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Status Strip */}
      <div className="bg-[#121212] border border-white/10 rounded-2xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${
              isConnected
                ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400'
                : isConnecting
                ? 'bg-amber-500/15 border-amber-500/30 text-amber-300'
                : 'bg-white/5 border-white/10 text-zinc-400'
            }`}
          >
            {isConnected ? <Wifi className="w-5 h-5" /> : <WifiOff className="w-5 h-5" />}
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold text-white">WhatsApp · Evolution API</h2>
              <span
                className={`text-xs font-semibold ${
                  isConnected ? 'text-emerald-400' : isConnecting ? 'text-amber-300' : 'text-zinc-400'
                }`}
              >
                {isConnected
                  ? `• Conectado${evoState?.connectedPhone ? ` (${evoState.connectedPhone})` : ''}`
                  : isConnecting
                  ? '• Aguardando leitura do QR Code'
                  : '• Desconectado'}
              </span>
            </div>
            <p className="text-xs text-zinc-400 mt-1">
              Conecte seu WhatsApp via Evolution API e envie abordagens direto para lash designers com o link da página especial <span className="font-mono text-[#D4AF37]">/lash/{affiliateCode}</span>.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => fetchEvolutionState(false)}
          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border border-white/10 bg-white/5 text-zinc-200 hover:bg-white/10 transition-colors whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Atualizar Status
        </button>
      </div>

      {/* Main 5/7 Split: Evolution Setup & QR | Message Dispatcher */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Evolution API Server & QR Connection */}
        <div className="lg:col-span-5 bg-[#121212] border border-white/10 rounded-2xl p-5 sm:p-6 space-y-5">
          <div className="flex items-center gap-2">
            <Server className="w-4 h-4 text-[#D4AF37]" />
            <h3 className="text-sm font-bold text-white">Conexão Evolution API</h3>
          </div>

          <form onSubmit={handleSaveConfig} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-zinc-400 mb-1.5">Servidor Evolution API</label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setMode('platform')}
                  disabled={!evoState?.platformAvailable}
                  className={`px-3 py-2.5 rounded-xl text-xs font-semibold border text-left transition-colors disabled:opacity-40 ${
                    mode === 'platform'
                      ? 'bg-[#D4AF37]/15 border-[#D4AF37] text-[#D4AF37]'
                      : 'bg-black/40 border-white/10 text-zinc-400 hover:text-white'
                  }`}
                >
                  <div>Plataforma</div>
                  <div className="text-[11px] font-normal opacity-80 mt-0.5">
                    {evoState?.platformAvailable ? 'Pronto p/ usar' : 'Não configurado'}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setMode('custom')}
                  className={`px-3 py-2.5 rounded-xl text-xs font-semibold border text-left transition-colors ${
                    mode === 'custom'
                      ? 'bg-[#D4AF37]/15 border-[#D4AF37] text-[#D4AF37]'
                      : 'bg-black/40 border-white/10 text-zinc-400 hover:text-white'
                  }`}
                >
                  <div>Minha Evolution</div>
                  <div className="text-[11px] font-normal opacity-80 mt-0.5">URL + API Key</div>
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-400 mb-1.5">Nome da Instância</label>
              <input
                type="text"
                value={instanceName}
                onChange={(e) => setInstanceName(e.target.value)}
                placeholder={`aff_${affiliateCode}`}
                className="w-full bg-black/50 border border-white/10 rounded-xl px-3.5 py-2.5 text-sm font-mono text-white placeholder:text-zinc-600 focus:border-[#D4AF37] outline-none"
              />
            </div>

            {mode === 'custom' && (
              <>
                <div>
                  <label className="block text-xs font-medium text-zinc-400 mb-1.5">URL da Evolution API</label>
                  <input
                    type="url"
                    required
                    value={apiUrl}
                    onChange={(e) => setApiUrl(e.target.value)}
                    placeholder="https://evo.seudominio.com"
                    className="w-full bg-black/50 border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-600 focus:border-[#D4AF37] outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                    API Key {evoState?.hasApiKey && evoState?.mode === 'custom' ? `(Salva: ${evoState.apiKeyMasked})` : '*'}
                  </label>
                  <input
                    type="password"
                    value={apiKeyInput}
                    onChange={(e) => setApiKeyInput(e.target.value)}
                    placeholder={evoState?.hasApiKey ? 'Deixe vazio para manter a chave atual' : 'Cole sua Global ou Instance API Key'}
                    className="w-full bg-black/50 border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-600 focus:border-[#D4AF37] outline-none"
                  />
                </div>
              </>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="submit"
                disabled={savingConfig}
                className="flex-1 inline-flex items-center justify-center gap-1.5 bg-[#D4AF37] text-black font-bold py-2.5 px-4 rounded-xl text-xs hover:bg-[#e2be4a] transition-colors disabled:opacity-50 whitespace-nowrap"
              >
                {savingConfig ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                Salvar Configuração
              </button>
              <button
                type="button"
                onClick={handleTestServer}
                disabled={testingConn}
                className="inline-flex items-center justify-center gap-1.5 border border-white/15 bg-white/5 text-white font-semibold py-2.5 px-3.5 rounded-xl text-xs hover:bg-white/10 transition-colors disabled:opacity-50 whitespace-nowrap"
              >
                {testingConn ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plug className="w-3.5 h-3.5" />}
                Testar
              </button>
            </div>
          </form>

          {/* QR Code / Pairing Area */}
          <div className="pt-4 border-t border-white/10 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-zinc-300">Pareamento do WhatsApp</span>
              {isConnected && (
                <button
                  type="button"
                  onClick={handleDisconnect}
                  disabled={disconnecting}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-red-400 hover:text-red-300 disabled:opacity-50"
                >
                  <Unplug className="w-3.5 h-3.5" />
                  {disconnecting ? 'Desconectando...' : 'Desconectar'}
                </button>
              )}
            </div>

            {!isConnected && (
              <>
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">
                    Opcional: WhatsApp com DDD para gerar Código de Pareamento (ou deixe vazio para QR Code)
                  </label>
                  <input
                    type="text"
                    value={pairingPhone}
                    onChange={(e) => setPairingPhone(e.target.value)}
                    placeholder="Ex: 11999999999"
                    className="w-full bg-black/50 border border-white/10 rounded-xl px-3.5 py-2 text-xs text-white placeholder:text-zinc-600 focus:border-[#D4AF37] outline-none tabular-nums"
                  />
                </div>

                <button
                  type="button"
                  onClick={handleConnect}
                  disabled={connectingQr}
                  className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white transition-colors disabled:opacity-50"
                >
                  {connectingQr ? <Loader2 className="w-4 h-4 animate-spin" /> : <QrCode className="w-4 h-4" />}
                  {connectingQr
                    ? 'Conectando instância...'
                    : pairingPhone.trim()
                    ? 'Gerar Código de Pareamento'
                    : 'Gerar QR Code WhatsApp'}
                </button>
              </>
            )}

            {qrImageSrc && !isConnected && (
              <div className="bg-white rounded-xl p-4 flex flex-col items-center gap-2.5 text-center">
                <img
                  src={qrImageSrc}
                  alt="QR Code Evolution API"
                  className="w-52 h-52 object-contain"
                />
                <p className="text-xs font-medium text-zinc-700">
                  Abra o WhatsApp &gt; Dispositivos Conectados &gt; Conectar um dispositivo
                </p>
              </div>
            )}

            {pairingCode && !isConnected && (
              <div className="bg-black/60 border border-emerald-500/30 rounded-xl p-4 text-center space-y-2">
                <p className="text-[11px] uppercase tracking-wider text-emerald-300 font-semibold">
                  Código de Pareamento WhatsApp
                </p>
                <div className="text-2xl font-mono font-bold tracking-[0.2em] text-white">
                  {pairingCode}
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await navigator.clipboard?.writeText(pairingCode);
                    setCopiedPairing(true);
                    setTimeout(() => setCopiedPairing(false), 2000);
                    toast.success('Código copiado!');
                  }}
                  className="inline-flex items-center gap-1.5 text-xs text-[#D4AF37] hover:underline"
                >
                  {copiedPairing ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedPairing ? 'Copiado!' : 'Copiar código'}
                </button>
              </div>
            )}

            {isConnected && (
              <div className="bg-emerald-500/10 border border-emerald-500/25 rounded-xl p-3.5 text-xs text-emerald-200 flex items-center gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>
                  Instância <strong>{evoState?.instanceName}</strong> conectada e pronta para enviar mensagens via WhatsApp.
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Right: Single & Batch WhatsApp Sender */}
        <div className="lg:col-span-7 bg-[#121212] border border-white/10 rounded-2xl p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <MessageCircle className="w-4 h-4 text-emerald-400" />
              <h3 className="text-sm font-bold text-white">Enviar Mensagens via WhatsApp</h3>
            </div>

            <div className="inline-flex items-center bg-black/50 border border-white/10 rounded-xl p-1">
              <button
                type="button"
                onClick={() => setSendMode('single')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                  sendMode === 'single' ? 'bg-white/10 text-white' : 'text-zinc-400 hover:text-white'
                }`}
              >
                <Send className="w-3.5 h-3.5" />
                Individual (1-a-1)
              </button>
              <button
                type="button"
                onClick={() => setSendMode('batch')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                  sendMode === 'batch' ? 'bg-white/10 text-white' : 'text-zinc-400 hover:text-white'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                Lista (até 25)
              </button>
            </div>
          </div>

          {/* Ready-made Lash Designer Templates */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400">
              <span>Roteiros prontos para Lash Designers (com seu link `/lash/{affiliateCode}`):</span>
              <button
                type="button"
                onClick={() => {
                  const linkToInsert = lashSalesUrl || referralUrl;
                  if (sendMode === 'single') {
                    setSingleMessage((prev) => `${prev}${prev.endsWith('\n') || !prev ? '' : '\n'}${linkToInsert}`);
                  } else {
                    setBatchTemplate((prev) => `${prev}${prev.includes('{link}') ? '' : '\n{link}'}`);
                  }
                  toast.success('Link da página Lash inserido!');
                }}
                className="inline-flex items-center gap-1 text-[#D4AF37] hover:underline font-medium"
              >
                <Link2 className="w-3.5 h-3.5" />
                Inserir link Lash
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {templates.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => {
                    if (sendMode === 'single') {
                      setSingleMessage(tpl.text);
                    } else {
                      setBatchTemplate(
                        tpl.text
                          .replace(/^Oi!/, 'Oi {nome}!')
                          .split(lashSalesUrl)
                          .join('{link}')
                      );
                    }
                    toast.success(`Roteiro "${tpl.label}" aplicado!`);
                  }}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium bg-white/5 border border-white/10 text-zinc-200 hover:border-[#D4AF37]/50 hover:text-white transition-colors"
                >
                  {tpl.label}
                </button>
              ))}
            </div>
          </div>

          {sendMode === 'single' ? (
            <form onSubmit={handleSendSingle} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                    WhatsApp da Lash Designer (com DDD) *
                  </label>
                  <input
                    type="text"
                    required
                    value={singlePhone}
                    onChange={(e) => setSinglePhone(e.target.value)}
                    placeholder="Ex: 11999999999"
                    className="w-full bg-black/50 border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-600 focus:border-[#D4AF37] outline-none tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                    Nome do Contato (opcional)
                  </label>
                  <input
                    type="text"
                    value={singleName}
                    onChange={(e) => setSingleName(e.target.value)}
                    placeholder="Ex: Camila Studio Lash"
                    className="w-full bg-black/50 border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-600 focus:border-[#D4AF37] outline-none"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between text-xs text-zinc-400 mb-1.5">
                  <label>Mensagem *</label>
                  <span className="tabular-nums">{singleMessage.length} / 4000</span>
                </div>
                <textarea
                  rows={6}
                  required
                  maxLength={4000}
                  value={singleMessage}
                  onChange={(e) => setSingleMessage(e.target.value)}
                  className="w-full bg-black/50 border border-white/10 rounded-xl px-3.5 py-3 text-sm text-white placeholder:text-zinc-600 focus:border-[#D4AF37] outline-none leading-relaxed"
                />
              </div>

              <button
                type="submit"
                disabled={sendingSingle}
                className="w-full inline-flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold py-3 px-5 rounded-xl text-sm transition-colors disabled:opacity-50"
              >
                {sendingSingle ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                {sendingSingle ? 'Enviando pelo WhatsApp...' : 'Enviar Mensagem via Evolution API'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleSendBatch} className="space-y-4">
              <div>
                <div className="flex items-center justify-between text-xs text-zinc-400 mb-1.5">
                  <label>Lista de Contatos (1 por linha: Nome, WhatsApp com DDD)</label>
                  <span
                    className={`font-semibold tabular-nums ${
                      parsedBatchContacts.length > 25 ? 'text-red-400' : 'text-[#D4AF37]'
                    }`}
                  >
                    {parsedBatchContacts.length} / 25 contatos válidos
                  </span>
                </div>
                <textarea
                  rows={4}
                  value={batchRaw}
                  onChange={(e) => setBatchRaw(e.target.value)}
                  placeholder={'Ana Lash, 11988887777\nStudio Júlia Cílios, 21977776666\n31966665555'}
                  className="w-full bg-black/50 border border-white/10 rounded-xl px-3.5 py-2.5 text-xs font-mono text-white placeholder:text-zinc-600 focus:border-[#D4AF37] outline-none"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-xs text-zinc-400 mb-1.5">
                  <label>Mensagem do Lote (use {'{nome}'} e {'{link}'})</label>
                  <span className="text-[11px] text-zinc-500">{'{link}'} = /lash/{affiliateCode}</span>
                </div>
                <textarea
                  rows={5}
                  required
                  maxLength={4000}
                  value={batchTemplate}
                  onChange={(e) => setBatchTemplate(e.target.value)}
                  className="w-full bg-black/50 border border-white/10 rounded-xl px-3.5 py-3 text-sm text-white placeholder:text-zinc-600 focus:border-[#D4AF37] outline-none leading-relaxed"
                />
              </div>

              <button
                type="submit"
                disabled={sendingBatch || parsedBatchContacts.length === 0 || parsedBatchContacts.length > 25}
                className="w-full inline-flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold py-3 px-5 rounded-xl text-sm transition-colors disabled:opacity-50"
              >
                {sendingBatch ? <Loader2 className="w-4 h-4 animate-spin" /> : <Users className="w-4 h-4" />}
                {sendingBatch
                  ? 'Enviando lote com intervalo de segurança...'
                  : `Enviar para ${parsedBatchContacts.length || 0} contato(s) via Evolution API`}
              </button>
            </form>
          )}
        </div>
      </div>

      {/* Recent Dispatch History */}
      <div className="bg-[#121212] border border-white/10 rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-white">Histórico de Envios WhatsApp</h3>
            <p className="text-xs text-zinc-400">Últimas mensagens disparadas por este perfil via Evolution API.</p>
          </div>
          <span className="text-xs text-zinc-400 tabular-nums">
            {evoState?.logs?.length || 0} registro(s)
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-white/10 text-[11px] uppercase tracking-wider text-zinc-400">
                <th className="py-3 px-5">Horário</th>
                <th className="py-3 px-4">Destinatário</th>
                <th className="py-3 px-4">Mensagem</th>
                <th className="py-3 px-5 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5 text-xs">
              {!evoState?.logs || evoState.logs.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-8 px-5 text-center text-zinc-500">
                    Nenhuma mensagem enviada ainda. Conecte seu WhatsApp acima para iniciar os disparos.
                  </td>
                </tr>
              ) : (
                evoState.logs.map((log) => (
                  <tr key={log.id} className="hover:bg-white/[0.02]">
                    <td className="py-3 px-5 text-zinc-400 tabular-nums whitespace-nowrap">
                      {formatDateTime(log.createdAt)}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-white">{log.recipientName}</div>
                      <div className="text-[11px] font-mono text-zinc-400">{log.phone}</div>
                    </td>
                    <td className="py-3 px-4 text-zinc-300 max-w-md truncate">{log.preview}</td>
                    <td className="py-3 px-5 text-right whitespace-nowrap">
                      {log.status === 'sent' ? (
                        <span className="inline-flex items-center gap-1 text-emerald-400 font-semibold">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Enviada
                        </span>
                      ) : (
                        <span
                          className="inline-flex items-center gap-1 text-red-400 font-semibold"
                          title={log.error || 'Falha no envio'}
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          Falhou
                        </span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
