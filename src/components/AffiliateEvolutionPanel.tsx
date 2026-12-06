import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  Check,
  CheckCircle2,
  Copy,
  KeyRound,
  Link2,
  Loader2,
  MessageCircle,
  MessageSquare,
  PlayCircle,
  Plug,
  Power,
  QrCode,
  RefreshCw,
  Save,
  Send,
  Server,
  Smartphone,
  Sparkles,
  Unplug,
  Upload,
  Users,
  Wifi,
  WifiOff,
  XCircle
} from 'lucide-react';
import { toast } from 'sonner';
import AffiliateWhatsAppChatView, { AffiliateLunaConfig } from './AffiliateWhatsAppChatView';
import AffiliateContactsUploadView from './AffiliateContactsUploadView';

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
  const [connectMode, setConnectMode] = useState<'pairing' | 'qr'>('pairing');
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
  const [pairedNumber, setPairedNumber] = useState<string | null>(null);
  const [pairingSecondsLeft, setPairingSecondsLeft] = useState<number>(0);
  const [pairingWarning, setPairingWarning] = useState<string | null>(null);
  const [showFallbackQr, setShowFallbackQr] = useState(false);
  const [copiedPairing, setCopiedPairing] = useState(false);

  // Sub-navigation inside WhatsApp panel
  const [subTab, setSubTab] = useState<'chat' | 'contacts' | 'luna' | 'connection'>('connection');
  const initializedTabRef = useRef(false);
  const [pendingChatToOpen, setPendingChatToOpen] = useState<{ phone: string; name: string } | null>(null);

  // Luna AI config & master switch
  const [luna, setLuna] = useState<AffiliateLunaConfig | null>(null);
  const [aiProviderConfigured, setAiProviderConfigured] = useState(true);
  const [savingLuna, setSavingLuna] = useState(false);
  const [togglingLuna, setTogglingLuna] = useState(false);
  const [lunaOfferUrl, setLunaOfferUrl] = useState('');
  const [lunaBusinessType, setLunaBusinessType] = useState('lash');
  const [lunaCustomInstructions, setLunaCustomInstructions] = useState('');
  const autoSyncInFlightRef = useRef(false);

  // Messaging workspace (quick sender in Conexão tab)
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
        if (!initializedTabRef.current) {
          initializedTabRef.current = true;
          if (data.connectionStatus === 'connected') {
            setSubTab('chat');
          }
        }
      } catch {
        if (!silent) toast.error('Falha de rede ao consultar Evolution API.');
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [token, affiliateCode]
  );

  const fetchLunaConfig = useCallback(async () => {
    try {
      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      const res = await fetch(`/api/affiliate/me/evolution/luna?origin=${encodeURIComponent(origin)}`, {
        headers: {
          Authorization: `Bearer ${token}`,
          'X-Requested-With': 'XMLHttpRequest'
        }
      });
      const data = await res.json();
      if (!res.ok) return;
      if (data.luna) {
        setLuna(data.luna);
        setLunaOfferUrl(data.luna.offerUrl || lashSalesUrl || '');
        setLunaBusinessType(data.luna.businessType || 'lash');
        setLunaCustomInstructions(data.luna.customInstructions || '');
      }
      if (typeof data.aiProviderConfigured === 'boolean') {
        setAiProviderConfigured(data.aiProviderConfigured);
      }
    } catch {
      // silent
    }
  }, [token, lashSalesUrl]);

  useEffect(() => {
    fetchEvolutionState(false);
    fetchLunaConfig();
  }, [fetchEvolutionState, fetchLunaConfig]);

  const handleToggleLunaMaster = async (nextEnabled: boolean) => {
    setTogglingLuna(true);
    try {
      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      const res = await fetch('/api/affiliate/me/evolution/luna', {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify({
          enabled: nextEnabled,
          origin
        })
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Erro ao alterar status da IA Luna.');
        return;
      }
      if (data.luna) setLuna(data.luna);
      toast.success(
        nextEnabled
          ? 'IA Luna ATIVADA! Agora você pode usar a Luna para responder chats e disparar contatos.'
          : 'IA Luna DESATIVADA. Nenhuma mensagem automática será enviada pela Luna.'
      );
    } catch {
      toast.error('Erro de rede ao alterar status da Luna.');
    } finally {
      setTogglingLuna(false);
    }
  };

  const handleToggleAutoReply = async (nextAutoReply: boolean) => {
    setSavingLuna(true);
    try {
      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      const res = await fetch('/api/affiliate/me/evolution/luna', {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify({
          autoReplyIncoming: nextAutoReply,
          origin
        })
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Erro ao atualizar resposta automática.');
        return;
      }
      if (data.luna) setLuna(data.luna);
      toast.success(
        nextAutoReply
          ? 'Resposta automática da Luna ativada para novas mensagens recebidas.'
          : 'Resposta automática pausada. Você ainda pode acionar a Luna manualmente no chat.'
      );
    } catch {
      toast.error('Erro de rede ao atualizar resposta automática.');
    } finally {
      setSavingLuna(false);
    }
  };

  const handleSaveLunaSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingLuna(true);
    try {
      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      const res = await fetch('/api/affiliate/me/evolution/luna', {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify({
          offerUrl: lunaOfferUrl.trim() || lashSalesUrl,
          businessType: lunaBusinessType,
          customInstructions: lunaCustomInstructions.trim(),
          origin
        })
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Não foi possível salvar configurações da Luna.');
        return;
      }
      if (data.luna) {
        setLuna(data.luna);
        setLunaOfferUrl(data.luna.offerUrl || lashSalesUrl);
      }
      toast.success('Configurações da IA Luna salvas!');
    } catch {
      toast.error('Erro de rede ao salvar configurações da Luna.');
    } finally {
      setSavingLuna(false);
    }
  };

  const handleReactivatePausedPhone = async (phone: string) => {
    setSavingLuna(true);
    try {
      const res = await fetch('/api/affiliate/me/evolution/luna', {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify({
          togglePhonePause: { phone, paused: false }
        })
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Erro ao reativar Luna neste contato.');
        return;
      }
      if (data.luna) setLuna(data.luna);
      toast.success(`Luna reativada para +${phone}.`);
    } catch {
      toast.error('Erro de rede ao reativar contato.');
    } finally {
      setSavingLuna(false);
    }
  };

  // Poll connection state while QR/pairing code is active
  useEffect(() => {
    if (!qrBase64 && !pairingCode && evoState?.connectionStatus !== 'connecting') return;
    const interval = setInterval(() => {
      fetchEvolutionState(true);
    }, 5000);
    return () => clearInterval(interval);
  }, [qrBase64, pairingCode, evoState?.connectionStatus, fetchEvolutionState]);

  // 60s validity countdown for WhatsApp 8-digit pairing code
  useEffect(() => {
    if (!pairingCode || pairingSecondsLeft <= 0) return;
    const timer = setInterval(() => {
      setPairingSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [pairingCode, pairingSecondsLeft]);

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

  const handleConnect = async (forceReset = false, overridePhone?: string) => {
    const targetPhone = (overridePhone !== undefined ? overridePhone : pairingPhone).trim();
    if (connectMode === 'pairing') {
      const digits = targetPhone.replace(/\D/g, '');
      if (digits.length < 10) {
        toast.error('Informe o número do WhatsApp com DDD (ex: 11999998888) para gerar o código.');
        return;
      }
      if (overridePhone !== undefined) {
        setPairingPhone(overridePhone);
      }
    }

    setConnectingQr(true);
    setPairingWarning(null);
    setShowFallbackQr(false);
    try {
      const res = await fetch('/api/affiliate/me/evolution/connect', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          mode: connectMode,
          forceReset: forceReset || connectMode === 'pairing',
          pairingPhone: connectMode === 'pairing' ? targetPhone : undefined,
          phoneNumber: connectMode === 'pairing' ? targetPhone : undefined
        })
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Não foi possível gerar a conexão na Evolution API.');
        return;
      }
      if (data.connectionStatus === 'connected') {
        toast.success('WhatsApp já está conectado nesta instância!');
        setQrBase64(null);
        setPairingCode(null);
        setPairedNumber(null);
        setPairingSecondsLeft(0);
        setPairingWarning(null);
      } else {
        setQrBase64(data.qrBase64 || null);
        setPairingCode(data.pairingCode || null);
        setPairedNumber(data.pairedNumber || null);
        if (data.pairingCode) {
          setPairingSecondsLeft(60);
          setPairingWarning(null);
          toast.success('Código novo gerado! Digite no WhatsApp em até 60 segundos.');
        } else if (connectMode === 'pairing') {
          setPairingSecondsLeft(0);
          setPairingWarning(
            data.warning ||
              'A Evolution API não devolveu o código de 8 dígitos nesta tentativa. Toque em "Limpar sessão e gerar código" abaixo.'
          );
          toast.error('Código de 8 dígitos não retornado pela Evolution API nesta tentativa.');
        } else if (data.qrBase64) {
          toast.success('QR Code gerado! Escaneie pelo WhatsApp.');
        } else {
          toast.info('Instância em modo de conexão. Tente novamente em instantes.');
        }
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
  const lunaEnabled = Boolean(luna?.enabled);
  const lunaAutoReply = Boolean(luna?.autoReplyIncoming);

  // Background auto-sync for Luna incoming replies while WhatsApp is connected and Luna ON + AutoReply ON
  useEffect(() => {
    if (!isConnected || !lunaEnabled || !lunaAutoReply) return;
    const runSync = async () => {
      if (autoSyncInFlightRef.current) return;
      autoSyncInFlightRef.current = true;
      try {
        const origin = typeof window !== 'undefined' ? window.location.origin : '';
        const res = await fetch('/api/affiliate/me/evolution/luna/sync', {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({ origin })
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.replied > 0) {
          toast.success(`Luna respondeu automaticamente ${data.replied} conversa(s) no WhatsApp.`);
        }
      } catch {
        // silent background check
      } finally {
        autoSyncInFlightRef.current = false;
      }
    };
    const interval = setInterval(runSync, 15000);
    return () => clearInterval(interval);
  }, [isConnected, lunaEnabled, lunaAutoReply, authHeaders]);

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
      {/* Top Status Strip + Master Luna ON/OFF Switch */}
      <div className="bg-[#121212] border border-white/10 rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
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
                  ? '• Aguardando pareamento'
                  : '• Desconectado'}
              </span>
            </div>
            <p className="text-xs text-zinc-400 mt-1">
              Visualize e responda conversas reais do WhatsApp, importe contatos via arquivo e ligue/desligue a IA Luna quando quiser. Link ativo:{' '}
              <span className="font-mono text-[#D4AF37]">/lash/{affiliateCode}</span>.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {/* Master Luna ON/OFF Control */}
          <button
            type="button"
            disabled={togglingLuna}
            onClick={() => handleToggleLunaMaster(!lunaEnabled)}
            className={`inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-xs font-bold border transition-colors whitespace-nowrap disabled:opacity-50 ${
              lunaEnabled
                ? 'bg-[#D4AF37] border-[#D4AF37] text-black hover:bg-[#e2be4a]'
                : 'bg-white/5 border-white/15 text-zinc-300 hover:bg-white/10 hover:text-white'
            }`}
          >
            {togglingLuna ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Power className="w-3.5 h-3.5" />
            )}
            <span>IA Luna: {lunaEnabled ? 'ATIVADA' : 'DESATIVADA'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              fetchEvolutionState(false);
              fetchLunaConfig();
            }}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border border-white/10 bg-white/5 text-zinc-200 hover:bg-white/10 transition-colors whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Atualizar
          </button>
        </div>
      </div>

      {/* Sub-Tabs Navigation */}
      <div className="flex flex-wrap items-center gap-2 bg-[#121212] border border-white/10 rounded-2xl p-1.5">
        <button
          type="button"
          onClick={() => setSubTab('chat')}
          className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-colors whitespace-nowrap ${
            subTab === 'chat'
              ? 'bg-emerald-600 text-white'
              : 'text-zinc-400 hover:text-white hover:bg-white/5'
          }`}
        >
          <MessageSquare className="w-3.5 h-3.5" />
          Conversas WhatsApp
        </button>

        <button
          type="button"
          onClick={() => setSubTab('contacts')}
          className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-colors whitespace-nowrap ${
            subTab === 'contacts'
              ? 'bg-[#D4AF37] text-black'
              : 'text-zinc-400 hover:text-white hover:bg-white/5'
          }`}
        >
          <Upload className="w-3.5 h-3.5" />
          Contatos (Arquivo)
        </button>

        <button
          type="button"
          onClick={() => setSubTab('luna')}
          className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-colors whitespace-nowrap ${
            subTab === 'luna'
              ? 'bg-[#D4AF37] text-black'
              : 'text-zinc-400 hover:text-white hover:bg-white/5'
          }`}
        >
          <Bot className="w-3.5 h-3.5" />
          IA Luna
          <span
            className={`w-2 h-2 rounded-full ${
              lunaEnabled ? 'bg-emerald-400' : 'bg-zinc-600'
            }`}
          />
        </button>

        <button
          type="button"
          onClick={() => setSubTab('connection')}
          className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-colors whitespace-nowrap ${
            subTab === 'connection'
              ? 'bg-white text-black'
              : 'text-zinc-400 hover:text-white hover:bg-white/5'
          }`}
        >
          <Server className="w-3.5 h-3.5" />
          Conexão &amp; Envios
        </button>
      </div>

      {/* Sub-Tab 1: Live WhatsApp Chat Inbox */}
      {subTab === 'chat' && (
        <AffiliateWhatsAppChatView
          token={token}
          isConnected={isConnected}
          luna={luna}
          onLunaUpdated={(next) => setLuna(next)}
          initialPhoneToOpen={pendingChatToOpen}
          onClearInitialPhone={() => setPendingChatToOpen(null)}
          onGoToConnection={() => setSubTab('connection')}
        />
      )}

      {/* Sub-Tab 2: File Contacts Import & Luna / Manual Outreach */}
      {subTab === 'contacts' && (
        <AffiliateContactsUploadView
          token={token}
          affiliateCode={affiliateCode}
          lashSalesUrl={lashSalesUrl}
          isConnected={isConnected}
          lunaEnabled={lunaEnabled}
          onEnableLuna={() => handleToggleLunaMaster(true)}
          onOpenChat={(phone, name) => {
            setPendingChatToOpen({ phone, name });
            setSubTab('chat');
          }}
          onLogsUpdated={(logs) =>
            setEvoState((prev) => (prev ? { ...prev, logs } : prev))
          }
        />
      )}

      {/* Sub-Tab 3: IA Luna Control Center */}
      {subTab === 'luna' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: ON/OFF Switches & Paused Chats */}
          <div className="lg:col-span-5 space-y-5">
            <div className="bg-[#121212] border border-white/10 rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div
                    className={`w-9 h-9 rounded-xl flex items-center justify-center border ${
                      lunaEnabled
                        ? 'bg-[#D4AF37]/15 border-[#D4AF37]/40 text-[#D4AF37]'
                        : 'bg-white/5 border-white/10 text-zinc-400'
                    }`}
                  >
                    <Sparkles className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-white">Controle da IA Luna</h3>
                    <p className="text-xs text-zinc-400">Ligue ou desligue a Luna quando quiser.</p>
                  </div>
                </div>
              </div>

              {!aiProviderConfigured && (
                <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-3 text-xs text-amber-200 leading-relaxed">
                  Chave de IA não detectada no servidor. Configure a chave Gemini/Groq no servidor para respostas generativas completas (enquanto isso, o fallback seguro continua disponível).
                </div>
              )}

              {/* Switch 1: Master Luna ON/OFF */}
              <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-black/40 border border-white/10">
                <div>
                  <div className="text-xs font-bold text-white">Ativar IA Luna neste perfil</div>
                  <p className="text-[11px] text-zinc-400 mt-0.5 leading-relaxed">
                    Permite usar a Luna para responder conversas, sugerir mensagens e disparar para contatos importados.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={togglingLuna}
                  onClick={() => handleToggleLunaMaster(!lunaEnabled)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-colors shrink-0 disabled:opacity-50 ${
                    lunaEnabled
                      ? 'bg-[#D4AF37] text-black hover:bg-[#e2be4a]'
                      : 'bg-white/10 text-zinc-300 hover:bg-white/20'
                  }`}
                >
                  {lunaEnabled ? 'LIGADA' : 'DESLIGADA'}
                </button>
              </div>

              {/* Switch 2: Auto-reply incoming WhatsApp messages */}
              <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-black/40 border border-white/10">
                <div>
                  <div className="text-xs font-bold text-white">Responder novas mensagens automaticamente</div>
                  <p className="text-[11px] text-zinc-400 mt-0.5 leading-relaxed">
                    Quando a Luna e o WhatsApp estiverem ligados, verifica novas mensagens recebidas a cada 15s e responde automaticamente (respeitando chats pausados e pedidos de parada).
                  </p>
                </div>
                <button
                  type="button"
                  disabled={savingLuna || !lunaEnabled}
                  onClick={() => handleToggleAutoReply(!lunaAutoReply)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-colors shrink-0 disabled:opacity-40 ${
                    lunaAutoReply && lunaEnabled
                      ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                      : 'bg-white/10 text-zinc-300 hover:bg-white/20'
                  }`}
                >
                  {lunaAutoReply && lunaEnabled ? 'AUTO ON' : 'MANUAL'}
                </button>
              </div>

              <div className="text-[11px] text-zinc-400 bg-white/[0.03] border border-white/5 rounded-xl p-3 space-y-1 leading-relaxed">
                <p className="font-semibold text-zinc-200">Como a Luna funciona aqui:</p>
                <p>• Na aba <strong className="text-white">Conversas WhatsApp</strong>, você pode pedir uma sugestão da Luna antes de enviar, mandar a Luna responder na hora ou pausar a Luna em um contato específico.</p>
                <p>• Na aba <strong className="text-white">Contatos (Arquivo)</strong>, você sobe sua planilha (.csv, .txt ou .vcf) e dispara abordagens personalizadas com a Luna ou no modo manual.</p>
                <p>• Se a cliente pedir para parar de receber mensagens, a Luna pausa aquele número automaticamente.</p>
              </div>
            </div>

            {/* Paused Phones */}
            <div className="bg-[#121212] border border-white/10 rounded-2xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold uppercase tracking-wider text-zinc-400">
                  Conversas com Luna Pausada
                </h4>
                <span className="text-xs text-zinc-400 tabular-nums">
                  {luna?.pausedPhones?.length || 0}
                </span>
              </div>
              {!luna?.pausedPhones || luna.pausedPhones.length === 0 ? (
                <p className="text-xs text-zinc-500">
                  Nenhuma conversa pausada no momento.
                </p>
              ) : (
                <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                  {luna.pausedPhones.map((phone) => (
                    <div
                      key={phone}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-xs"
                    >
                      <span className="font-mono text-zinc-200">+{phone}</span>
                      <button
                        type="button"
                        disabled={savingLuna}
                        onClick={() => handleReactivatePausedPhone(phone)}
                        className="inline-flex items-center gap-1 text-emerald-400 hover:text-emerald-300 font-semibold disabled:opacity-50"
                      >
                        <PlayCircle className="w-3.5 h-3.5" />
                        Reativar
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right: Luna Offer & Prompt Tuning */}
          <form
            onSubmit={handleSaveLunaSettings}
            className="lg:col-span-7 bg-[#121212] border border-white/10 rounded-2xl p-5 sm:p-6 space-y-4"
          >
            <div className="flex items-center gap-2">
              <Bot className="w-4 h-4 text-[#D4AF37]" />
              <h3 className="text-sm font-bold text-white">Configuração de Vendas da Luna</h3>
            </div>

            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                <label className="text-xs font-medium text-zinc-300">
                  Link de Oferta que a Luna envia nas conversas
                </label>
                <div className="flex items-center gap-2 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setLunaOfferUrl(lashSalesUrl)}
                    className="text-[#D4AF37] hover:underline font-medium"
                  >
                    Usar /lash/{affiliateCode}
                  </button>
                  <span className="text-zinc-600">•</span>
                  <button
                    type="button"
                    onClick={() => setLunaOfferUrl(referralUrl)}
                    className="text-zinc-400 hover:text-white hover:underline"
                  >
                    Usar /r/{affiliateCode}
                  </button>
                </div>
              </div>
              <input
                type="url"
                value={lunaOfferUrl}
                onChange={(e) => setLunaOfferUrl(e.target.value)}
                placeholder={lashSalesUrl}
                className="w-full bg-black/50 border border-white/10 rounded-xl px-3.5 py-2.5 text-sm font-mono text-white placeholder:text-zinc-600 focus:border-[#D4AF37] outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                Nicho principal de prospecção
              </label>
              <select
                value={lunaBusinessType}
                onChange={(e) => setLunaBusinessType(e.target.value)}
                className="w-full bg-black/50 border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-white focus:border-[#D4AF37] outline-none"
              >
                <option value="lash">Lash Designer / Extensão de Cílios</option>
                <option value="salao">Salão de Beleza</option>
                <option value="estetica">Clínica de Estética / Sobrancelha</option>
                <option value="barbearia">Barbearia</option>
                <option value="geral">Negócios de Beleza em Geral</option>
              </select>
            </div>

            <div>
              <div className="flex items-center justify-between text-xs text-zinc-400 mb-1.5">
                <label className="font-medium text-zinc-300">
                  Instruções extras para a Luna (opcional)
                </label>
                <span className="tabular-nums">{lunaCustomInstructions.length} / 1400</span>
              </div>
              <textarea
                rows={5}
                maxLength={1400}
                value={lunaCustomInstructions}
                onChange={(e) => setLunaCustomInstructions(e.target.value)}
                placeholder="Ex: Foque na dor da lash designer que trabalha com as mãos ocupadas na pinça, destaque o plano Individual de R$ 79,90 com 7 dias grátis e convide para demonstração rápida de 15 minutos no WhatsApp."
                className="w-full bg-black/50 border border-white/10 rounded-xl px-3.5 py-3 text-sm text-white placeholder:text-zinc-600 focus:border-[#D4AF37] outline-none leading-relaxed"
              />
            </div>

            <button
              type="submit"
              disabled={savingLuna}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 bg-[#D4AF37] hover:bg-[#e2be4a] text-black font-bold py-2.5 px-5 rounded-xl text-xs transition-colors disabled:opacity-50"
            >
              {savingLuna ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              Salvar Configurações da Luna
            </button>
          </form>
        </div>
      )}

      {/* Sub-Tab 4: Evolution API Server Setup, 8-Digit Pairing Code, QR & Dispatch History */}
      {subTab === 'connection' && (
        <div className="space-y-6">
          {/* Main 5/7 Split: Evolution Setup & QR | Quick Message Dispatcher */}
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

          {/* Pairing Code (8 digits) & QR Code Area — same flow as Bot */}
          <div className="pt-4 border-t border-white/10 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-zinc-200">Conectar WhatsApp</span>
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
                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-black/60 border border-white/10">
                  <button
                    type="button"
                    onClick={() => setConnectMode('pairing')}
                    className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold transition-colors ${
                      connectMode === 'pairing'
                        ? 'bg-[#D4AF37] text-black'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    <Smartphone className="w-3.5 h-3.5" />
                    Código (8 dígitos)
                  </button>
                  <button
                    type="button"
                    onClick={() => setConnectMode('qr')}
                    className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold transition-colors ${
                      connectMode === 'qr'
                        ? 'bg-[#D4AF37] text-black'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    <QrCode className="w-3.5 h-3.5" />
                    QR Code
                  </button>
                </div>

                {connectMode === 'pairing' ? (
                  <div className="space-y-3">
                    <div>
                      <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                        WhatsApp que vai enviar as mensagens (com DDD) *
                      </label>
                      <input
                        type="tel"
                        value={pairingPhone}
                        onChange={(e) => setPairingPhone(e.target.value)}
                        placeholder="Ex: 11999998888"
                        className="w-full bg-black/50 border border-white/10 rounded-xl px-3.5 py-2.5 text-sm font-mono text-white placeholder:text-zinc-600 focus:border-[#D4AF37] outline-none tabular-nums"
                      />
                    </div>

                    <button
                      type="button"
                      onClick={() => handleConnect(false)}
                      disabled={connectingQr}
                      className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-xs font-bold bg-[#D4AF37] hover:bg-[#e2be4a] text-black transition-colors disabled:opacity-50"
                    >
                      {connectingQr ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}
                      {connectingQr ? 'Gerando código...' : 'Gerar Código de 8 Dígitos'}
                    </button>

                    <ol className="text-[11px] text-zinc-400 space-y-1 list-decimal list-inside pt-0.5 leading-relaxed">
                      <li>Abra o <strong className="text-zinc-200">WhatsApp</strong> no celular.</li>
                      <li>Vá em <strong className="text-zinc-200">Dispositivos conectados → Conectar dispositivo</strong>.</li>
                      <li>Toque em <strong className="text-zinc-200">&quot;Conectar com número de telefone&quot;</strong> e digite o código abaixo.</li>
                    </ol>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleConnect(false)}
                    disabled={connectingQr}
                    className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white transition-colors disabled:opacity-50"
                  >
                    {connectingQr ? <Loader2 className="w-4 h-4 animate-spin" /> : <QrCode className="w-4 h-4" />}
                    {connectingQr ? 'Gerando QR Code...' : 'Gerar QR Code WhatsApp'}
                  </button>
                )}
              </>
            )}

            {pairingCode && !isConnected && (() => {
              const cleanRawCode = pairingCode.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
              const formattedDisplayCode =
                cleanRawCode.length === 8
                  ? `${cleanRawCode.slice(0, 4)}-${cleanRawCode.slice(4)}`
                  : pairingCode;
              const digitsPaired = String(pairedNumber || '').replace(/\D/g, '');
              const hasBrNinthDigit =
                digitsPaired.startsWith('55') && digitsPaired.length === 13 && digitsPaired[4] === '9';
              const withoutNinthDigit = hasBrNinthDigit
                ? `${digitsPaired.slice(0, 4)}${digitsPaired.slice(5)}`
                : null;
              const missingBrNinthDigit =
                digitsPaired.startsWith('55') && digitsPaired.length === 12;
              const withNinthDigit = missingBrNinthDigit
                ? `${digitsPaired.slice(0, 4)}9${digitsPaired.slice(4)}`
                : null;

              return (
                <div className="bg-[#D4AF37]/10 border border-[#D4AF37]/40 rounded-xl p-4 text-center space-y-3">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="uppercase tracking-wider text-[#D4AF37] font-bold">
                      Código de Pareamento
                    </span>
                    <span className={`font-mono font-bold tabular-nums ${pairingSecondsLeft > 0 ? 'text-emerald-300' : 'text-red-400'}`}>
                      {pairingSecondsLeft > 0 ? `Válido ~${pairingSecondsLeft}s` : 'Expirado — gere novo'}
                    </span>
                  </div>

                  <div className="text-3xl font-mono font-extrabold tracking-[0.2em] text-white tabular-nums">
                    {formattedDisplayCode}
                  </div>

                  {digitsPaired && (
                    <p className="text-[11px] text-zinc-300 font-mono">
                      Número pareado: <strong className="text-white">+{digitsPaired}</strong>
                    </p>
                  )}

                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        await navigator.clipboard?.writeText(cleanRawCode || pairingCode);
                        setCopiedPairing(true);
                        setTimeout(() => setCopiedPairing(false), 2000);
                        toast.success('Código copiado (8 dígitos limpos)! Cole no WhatsApp.');
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-white text-black text-xs font-bold hover:opacity-90"
                    >
                      {copiedPairing ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                      {copiedPairing ? 'Copiado!' : 'Copiar Código'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleConnect(true)}
                      disabled={connectingQr}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/15 bg-black/40 text-zinc-200 text-xs font-semibold hover:bg-black/60 disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${connectingQr ? 'animate-spin' : ''}`} />
                      Novo Código
                    </button>
                  </div>

                  {(withoutNinthDigit || withNinthDigit) && (
                    <div className="pt-2.5 border-t border-white/10 text-[11px] text-zinc-300 space-y-1.5">
                      <p className="text-zinc-400">
                        WhatsApp acusou &quot;código incorreto&quot;? Contas brasileiras antigas ou fora de SP/RJ muitas vezes ficam registradas no WhatsApp {withoutNinthDigit ? 'sem o 9º dígito' : 'com o 9º dígito'}:
                      </p>
                      <button
                        type="button"
                        disabled={connectingQr}
                        onClick={() => handleConnect(true, (withoutNinthDigit || withNinthDigit) as string)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-black/50 border border-[#D4AF37]/40 text-[#D4AF37] font-bold hover:bg-black/70 disabled:opacity-50"
                      >
                        <Smartphone className="w-3.5 h-3.5" />
                        {withoutNinthDigit
                          ? `Testar sem o 9º dígito (+${withoutNinthDigit})`
                          : `Testar com o 9º dígito (+${withNinthDigit})`}
                      </button>
                    </div>
                  )}
                </div>
              );
            })()}

            {pairingWarning && !pairingCode && !isConnected && connectMode === 'pairing' && (
              <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-3.5 space-y-2.5 text-xs text-amber-200">
                <p className="leading-relaxed">{pairingWarning}</p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleConnect(true)}
                    disabled={connectingQr}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#D4AF37] text-black font-bold hover:bg-[#e2be4a] disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${connectingQr ? 'animate-spin' : ''}`} />
                    Limpar sessão e gerar código
                  </button>
                  {qrImageSrc && (
                    <button
                      type="button"
                      onClick={() => setShowFallbackQr((v) => !v)}
                      className="text-zinc-300 hover:text-white underline text-[11px]"
                    >
                      {showFallbackQr ? 'Ocultar QR alternativo' : 'Mostrar QR alternativo'}
                    </button>
                  )}
                </div>
              </div>
            )}

            {qrImageSrc && !isConnected && (connectMode === 'qr' || showFallbackQr) && (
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
      )}
    </div>
  );
}
