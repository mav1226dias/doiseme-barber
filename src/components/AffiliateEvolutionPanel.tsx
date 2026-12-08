import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  Brain,
  Check,
  CheckCircle2,
  Copy,
  FileBarChart2,
  KeyRound,
  Link2,
  Loader2,
  MessageCircle,
  MessageSquare,
  PlayCircle,
  Plug,
  Plus,
  Power,
  QrCode,
  RefreshCw,
  Save,
  Send,
  Server,
  Smartphone,
  Sparkles,
  Trash2,
  Unplug,
  Upload,
  Users,
  Wifi,
  WifiOff,
  XCircle
} from 'lucide-react';
import { toast } from 'sonner';
import AffiliateWhatsAppChatView, {
  AffiliateLunaConfig,
  AffiliateWhatsAppSlot
} from './AffiliateWhatsAppChatView';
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

interface SlotSummaryItem {
  connectionStatus: 'connected' | 'connecting' | 'disconnected';
  connectedPhone: string | null;
  instanceName: string;
}

interface EvoStateResponse {
  slot: AffiliateWhatsAppSlot;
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
  slotsSummary?: {
    prospecting: SlotSummaryItem;
    coaching: SlotSummaryItem;
  };
}

interface LunaTrainingNote {
  id: string;
  instruction: string;
  source: 'whatsapp' | 'panel';
  createdAt: string;
}

interface CoachingState {
  museReportPhone: string;
  autoReplyCoaching: boolean;
  autoCreateAffiliatesByLuna: boolean;
  defaultSubAffiliateCommission: number;
  trainingNotes: LunaTrainingNote[];
  reportsHistory: Array<{
    id: string;
    text: string;
    sentToPhone: string | null;
    sentViaWhatsApp: boolean;
    createdAt: string;
  }>;
  updatedAt: string;
}

interface AffiliateEvolutionPanelProps {
  token: string;
  affiliateCode: string;
  lashSalesUrl: string;
  referralUrl: string;
  canManageSubAffiliates?: boolean;
  onSubAffiliateCreated?: () => void;
  externalChatRequest?: { phone: string; name: string; slot?: AffiliateWhatsAppSlot } | null;
  onClearExternalChatRequest?: () => void;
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
  referralUrl,
  canManageSubAffiliates = false,
  onSubAffiliateCreated,
  externalChatRequest,
  onClearExternalChatRequest
}: AffiliateEvolutionPanelProps) {
  const [activeSlot, setActiveSlot] = useState<AffiliateWhatsAppSlot>('prospecting');
  const [loading, setLoading] = useState(true);
  const [evoState, setEvoState] = useState<EvoStateResponse | null>(null);

  // Config inputs (per active WhatsApp slot)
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
  const [subTab, setSubTab] = useState<'chat' | 'contacts' | 'luna' | 'reports' | 'connection'>('chat');
  const initializedSlotRef = useRef<Record<string, boolean>>({});
  const [pendingChatToOpen, setPendingChatToOpen] = useState<{ phone: string; name: string } | null>(null);

  // Luna AI config & master switch
  const [luna, setLuna] = useState<AffiliateLunaConfig | null>(null);
  const [aiProviderConfigured, setAiProviderConfigured] = useState(true);
  const [savingLuna, setSavingLuna] = useState(false);
  const [togglingLuna, setTogglingLuna] = useState(false);
  const [lunaProspectingMode, setLunaProspectingMode] = useState<'micro_influencers_beauty' | 'lash_clients'>(
    'micro_influencers_beauty'
  );
  const [lunaOfferUrl, setLunaOfferUrl] = useState('');
  const [lunaBusinessType, setLunaBusinessType] = useState('lash_design');
  const [lunaCustomInstructions, setLunaCustomInstructions] = useState('');
  const autoSyncInFlightRef = useRef(false);
  const coachingSyncInFlightRef = useRef(false);

  // WhatsApp #2 Coaching & Reports state
  const [coaching, setCoaching] = useState<CoachingState | null>(null);
  const [liveReportText, setLiveReportText] = useState('');
  const [museReportPhoneInput, setMuseReportPhoneInput] = useState('');
  const [defaultSubCommInput, setDefaultSubCommInput] = useState(30);
  const [newTrainingInput, setNewTrainingInput] = useState('');
  const [savingCoaching, setSavingCoaching] = useState(false);
  const [addingTraining, setAddingTraining] = useState(false);
  const [sendingReport, setSendingReport] = useState(false);

  // Messaging workspace (quick sender in Conexão tab)
  const [sendMode, setSendMode] = useState<'single' | 'batch'>('single');
  const [singleName, setSingleName] = useState('');
  const [singlePhone, setSinglePhone] = useState('');
  const [singleMessage, setSingleMessage] = useState('');
  const [sendingSingle, setSendingSingle] = useState(false);

  const [batchRaw, setBatchRaw] = useState('');
  const [batchTemplate, setBatchTemplate] = useState(
    'Oi {nome}, tudo bem? Acompanhei seu trabalho na área da beleza e achei incrível o capricho no seu conteúdo ✨ Posso te fazer uma pergunta rápida?'
  );
  const [sendingBatch, setSendingBatch] = useState(false);

  const templates = useMemo(
    () => [
      {
        id: 'abertura-micro-influenciadora',
        label: '1ª Abordagem · Microinfluenciadora (elogio + abertura)',
        text: 'Oi! Tudo bem? Acompanhei seu trabalho na área da beleza feminina e achei incrível o capricho no seu conteúdo ✨ Posso te fazer uma pergunta rápida?'
      },
      {
        id: 'abertura-lash-studio',
        label: '1ª Abordagem · Lash / Estúdio (sem link)',
        text: 'Oi! Tudo bem? Vi seu trabalho como lash designer e achei lindo demais o acabamento ✨ Posso te fazer uma pergunta rápida sobre parcerias no seu nicho?'
      },
      {
        id: 'etapa2-pos-abertura',
        label: '2ª Mensagem · Após abertura (explica parceria + link)',
        text: `Que bom falar com você! Estamos selecionando criadoras de beleza feminina para uma parceria recorrente de até 40% indicando o DoisemePRO (agenda 24h com WhatsApp automático para lash, nails, salão e estética).\n\nOlha um exemplo da página pronta que você recebe com seu link exclusivo:\n${referralUrl || lashSalesUrl}\n\nSe curtir, te explico como liberar o seu acesso!`
      }
    ],
    [lashSalesUrl, referralUrl]
  );

  useEffect(() => {
    if (!singleMessage && (referralUrl || lashSalesUrl)) {
      setSingleMessage(templates[0].text);
    }
  }, [lashSalesUrl, referralUrl, singleMessage, templates]);

  // Handle external request to open a chat (e.g., from Network panel)
  useEffect(() => {
    if (!externalChatRequest?.phone) return;
    if (externalChatRequest.slot && externalChatRequest.slot !== activeSlot) {
      setActiveSlot(externalChatRequest.slot);
    }
    setPendingChatToOpen({ phone: externalChatRequest.phone, name: externalChatRequest.name });
    setSubTab('chat');
    onClearExternalChatRequest?.();
  }, [externalChatRequest, activeSlot, onClearExternalChatRequest]);

  const authHeaders = useMemo(
    () => ({
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest'
    }),
    [token]
  );

  const fetchEvolutionState = useCallback(
    async (silent = false, targetSlot: AffiliateWhatsAppSlot = activeSlot) => {
      if (!silent) setLoading(true);
      try {
        const res = await fetch(`/api/affiliate/me/evolution?slot=${encodeURIComponent(targetSlot)}`, {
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
          setMode(data.mode === 'custom' || !data.platformAvailable ? data.mode || 'custom' : 'platform');
          setInstanceName(
            data.instanceName ||
              (targetSlot === 'coaching' ? `aff_${affiliateCode}_coach` : `aff_${affiliateCode}`)
          );
          setApiUrl(data.apiUrl || '');
        }
        if (data.connectionStatus === 'connected') {
          setQrBase64(null);
          setPairingCode(null);
        }
        if (!initializedSlotRef.current[targetSlot]) {
          initializedSlotRef.current[targetSlot] = true;
          if (data.connectionStatus !== 'connected') {
            setSubTab('connection');
          } else {
            setSubTab('chat');
          }
        }
      } catch {
        if (!silent) toast.error('Falha de rede ao consultar Evolution API.');
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [token, affiliateCode, activeSlot]
  );

  const fetchLunaAndCoaching = useCallback(async () => {
    try {
      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      const [lunaRes, coachingRes] = await Promise.all([
        fetch(`/api/affiliate/me/evolution/luna?origin=${encodeURIComponent(origin)}`, {
          headers: {
            Authorization: `Bearer ${token}`,
            'X-Requested-With': 'XMLHttpRequest'
          }
        }),
        fetch(`/api/affiliate/me/evolution/coaching?origin=${encodeURIComponent(origin)}`, {
          headers: {
            Authorization: `Bearer ${token}`,
            'X-Requested-With': 'XMLHttpRequest'
          }
        })
      ]);
      const lunaData = await lunaRes.json().catch(() => ({}));
      if (lunaRes.ok && lunaData.luna) {
        setLuna(lunaData.luna);
        setLunaProspectingMode(
          lunaData.luna.prospectingMode === 'lash_clients' ? 'lash_clients' : 'micro_influencers_beauty'
        );
        setLunaOfferUrl(lunaData.luna.offerUrl || lashSalesUrl || '');
        setLunaBusinessType(lunaData.luna.businessType || 'lash_design');
        setLunaCustomInstructions(lunaData.luna.customInstructions || '');
      }
      if (typeof lunaData.aiProviderConfigured === 'boolean') {
        setAiProviderConfigured(lunaData.aiProviderConfigured);
      }

      const coachingData = await coachingRes.json().catch(() => ({}));
      if (coachingRes.ok && coachingData.coaching) {
        setCoaching(coachingData.coaching);
        setMuseReportPhoneInput(coachingData.coaching.museReportPhone || '');
        setDefaultSubCommInput(coachingData.coaching.defaultSubAffiliateCommission || 30);
        if (coachingData.reportText) {
          setLiveReportText(coachingData.reportText);
        }
      }
    } catch {
      // silent
    }
  }, [token, lashSalesUrl]);

  useEffect(() => {
    setQrBase64(null);
    setPairingCode(null);
    setPairingWarning(null);
    fetchEvolutionState(false, activeSlot);
  }, [activeSlot, fetchEvolutionState]);

  useEffect(() => {
    fetchLunaAndCoaching();
  }, [fetchLunaAndCoaching]);

  const handleSwitchSlot = (nextSlot: AffiliateWhatsAppSlot) => {
    if (nextSlot === activeSlot) return;
    setActiveSlot(nextSlot);
    if (nextSlot === 'coaching' && (subTab === 'contacts' || subTab === 'luna')) {
      setSubTab('chat');
    }
    if (nextSlot === 'prospecting' && subTab === 'reports') {
      setSubTab('chat');
    }
  };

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
          ? 'IA Luna ATIVADA no WhatsApp 1!'
          : 'IA Luna DESATIVADA no WhatsApp 1.'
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
          ? 'Resposta automática da Luna ativada no WhatsApp 1.'
          : 'Resposta automática pausada. Você pode acionar a Luna manualmente no chat.'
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
          prospectingMode: lunaProspectingMode,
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

  const handleSaveCoachingSettings = async (patch: Partial<CoachingState>) => {
    setSavingCoaching(true);
    try {
      const res = await fetch('/api/affiliate/me/evolution/coaching', {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify(patch)
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Erro ao salvar configurações do WhatsApp 2.');
        return;
      }
      if (data.coaching) {
        setCoaching(data.coaching);
        setMuseReportPhoneInput(data.coaching.museReportPhone || '');
        setDefaultSubCommInput(data.coaching.defaultSubAffiliateCommission || 30);
      }
      toast.success('Configurações da Central Luna ↔ Muse atualizadas!');
    } catch {
      toast.error('Erro de conexão ao salvar configurações.');
    } finally {
      setSavingCoaching(false);
    }
  };

  const handleAddTrainingRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTrainingInput.trim()) return;
    setAddingTraining(true);
    try {
      const res = await fetch('/api/affiliate/me/evolution/coaching/train', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          instruction: newTrainingInput.trim(),
          source: 'panel'
        })
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Erro ao salvar treinamento.');
        return;
      }
      if (data.coaching) setCoaching(data.coaching);
      setNewTrainingInput('');
      toast.success('Regra salva! A Luna já vai usar isso no WhatsApp 1.');
    } catch {
      toast.error('Erro de rede ao adicionar regra de treinamento.');
    } finally {
      setAddingTraining(false);
    }
  };

  const handleDeleteTrainingRule = async (noteId: string) => {
    try {
      const res = await fetch(`/api/affiliate/me/evolution/coaching/training/${encodeURIComponent(noteId)}`, {
        method: 'DELETE',
        headers: authHeaders
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Erro ao remover regra.');
        return;
      }
      if (data.coaching) setCoaching(data.coaching);
      toast.success('Regra removida do treinamento da Luna.');
    } catch {
      toast.error('Erro de rede ao remover regra.');
    }
  };

  const handleSendLiveReport = async (requireWhatsApp = false) => {
    setSendingReport(true);
    try {
      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      const res = await fetch('/api/affiliate/me/evolution/coaching/send-report', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          phone: museReportPhoneInput.trim() || undefined,
          requireWhatsApp,
          origin
        })
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Erro ao gerar/enviar relatório.');
        return;
      }
      if (data.reportText) setLiveReportText(data.reportText);
      if (data.coaching) setCoaching(data.coaching);
      if (data.sentViaWhatsApp) {
        toast.success('Relatório ao vivo enviado pelo WhatsApp 2!');
      } else if (data.sendError) {
        toast.warning(`Relatório atualizado na tela, mas falhou no WhatsApp 2: ${data.sendError}`);
      } else {
        toast.success('Relatório atualizado com os números ao vivo!');
      }
    } catch {
      toast.error('Erro de rede ao enviar relatório.');
    } finally {
      setSendingReport(false);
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
      fetchEvolutionState(true, activeSlot);
    }, 5000);
    return () => clearInterval(interval);
  }, [qrBase64, pairingCode, evoState?.connectionStatus, activeSlot, fetchEvolutionState]);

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
          slot: activeSlot,
          mode,
          instanceName: instanceName.trim(),
          apiUrl: mode === 'custom' ? apiUrl.trim() : undefined,
          apiKey: mode === 'custom' && apiKeyInput.trim() ? apiKeyInput.trim() : undefined
        })
      });
      const data = await res.json().catch(() => ({} as any));
      if (!res.ok) {
        toast.error(data?.error || 'Não foi possível salvar a configuração.');
        return;
      }
      setApiKeyInput('');
      toast.success(`Configuração do ${activeSlot === 'coaching' ? 'WhatsApp 2' : 'WhatsApp 1'} salva!`);
      await fetchEvolutionState(false, activeSlot);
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
        headers: authHeaders,
        body: JSON.stringify({ slot: activeSlot })
      });
      const data = await res.json().catch(() => ({} as any));
      if (!res.ok || !data?.ok) {
        toast.error(data?.message || data?.error || 'Servidor Evolution API indisponível.');
        return;
      }
      toast.success(data.message || 'Servidor Evolution API online!');
      await fetchEvolutionState(true, activeSlot);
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
          slot: activeSlot,
          mode: connectMode,
          forceReset: forceReset || connectMode === 'pairing',
          pairingPhone: connectMode === 'pairing' ? targetPhone : undefined,
          phoneNumber: connectMode === 'pairing' ? targetPhone : undefined
        })
      });
      const data = await res.json().catch(() => ({} as any));
      if (!res.ok) {
        const fallbackMsg =
          res.status === 502 || res.status === 504
            ? `Servidor da Evolution API indisponível ou demorou para responder (HTTP ${res.status}). Tente novamente em alguns segundos.`
            : 'Não foi possível gerar a conexão na Evolution API.';
        toast.error(data?.error || fallbackMsg);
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
      await fetchEvolutionState(true, activeSlot);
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
        headers: authHeaders,
        body: JSON.stringify({ slot: activeSlot })
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Erro ao desconectar instância.');
        return;
      }
      setQrBase64(null);
      setPairingCode(null);
      toast.success('WhatsApp desconectado da instância.');
      await fetchEvolutionState(true, activeSlot);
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
          slot: activeSlot,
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
      toast.error('Cole ao menos um contato válido com DDD (ex: Ana Beleza, 11999999999).');
      return;
    }
    if (parsedBatchContacts.length > 25) {
      toast.error('Limite de 25 contatos por lote.');
      return;
    }
    setSendingBatch(true);
    try {
      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      const res = await fetch('/api/affiliate/me/evolution/send-batch', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          slot: activeSlot,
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
  const prospectingSlotConnected = evoState?.slotsSummary?.prospecting?.connectionStatus === 'connected';
  const coachingSlotConnected = evoState?.slotsSummary?.coaching?.connectionStatus === 'connected';
  const lunaEnabled = Boolean(luna?.enabled);
  const lunaAutoReply = Boolean(luna?.autoReplyIncoming);
  const coachingAutoReply = coaching?.autoReplyCoaching !== false;

  // Background auto-sync for WhatsApp #1 (only when Luna auto-reply is explicitly active, safe 45s cadence)
  useEffect(() => {
    if (!prospectingSlotConnected || !lunaEnabled || !lunaAutoReply) return;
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
        if (res.ok) {
          if (data.luna) setLuna(data.luna);
          if (data.coaching) setCoaching(data.coaching);
          if (data.coachingRepliedCount > 0) {
            toast.success('Comando/treinamento aplicado na Luna via WhatsApp 1!');
          }
          if (data.repliedCount > 0) {
            toast.success(`Luna respondeu ${data.repliedCount} conversa(s) no WhatsApp 1.`);
          }
          if (
            (Array.isArray(data.replies) && data.replies.some((r: any) => r.createdAffiliateCode)) ||
            (Array.isArray(data.coachingEvents) && data.coachingEvents.some((e: any) => e.createdAffiliateCode))
          ) {
            onSubAffiliateCreated?.();
          }
        }
      } catch {
        // silent
      } finally {
        autoSyncInFlightRef.current = false;
      }
    };
    const interval = setInterval(runSync, 45000);
    return () => clearInterval(interval);
  }, [prospectingSlotConnected, lunaEnabled, lunaAutoReply, authHeaders, onSubAffiliateCreated]);

  // Background auto-sync for WhatsApp #2 (Luna <-> Muse coaching, reports & commands)
  useEffect(() => {
    if (!coachingSlotConnected || !coachingAutoReply) return;
    const runCoachingSync = async () => {
      if (coachingSyncInFlightRef.current) return;
      coachingSyncInFlightRef.current = true;
      try {
        const origin = typeof window !== 'undefined' ? window.location.origin : '';
        const res = await fetch('/api/affiliate/me/evolution/coaching/sync', {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({ origin })
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.repliedCount > 0) {
          if (data.coaching) setCoaching(data.coaching);
          toast.success(`Luna processou ${data.repliedCount} mensagem(ns) no WhatsApp 2!`);
          if (Array.isArray(data.events) && data.events.some((e: any) => e.createdAffiliateCode)) {
            onSubAffiliateCreated?.();
          }
        }
      } catch {
        // silent
      } finally {
        coachingSyncInFlightRef.current = false;
      }
    };
    const interval = setInterval(runCoachingSync, 45000);
    return () => clearInterval(interval);
  }, [coachingSlotConnected, coachingAutoReply, authHeaders, onSubAffiliateCreated]);

  if (loading && !evoState) {
    return (
      <div className="bg-[#121212] border border-white/10 rounded-2xl p-10 flex flex-col items-center justify-center gap-3 text-zinc-400">
        <Loader2 className="w-6 h-6 animate-spin text-[#D4AF37]" />
        <p className="text-xs">Carregando central de 2 WhatsApps (Evolution API)...</p>
      </div>
    );
  }

  const slot1Info = evoState?.slotsSummary?.prospecting;
  const slot2Info = evoState?.slotsSummary?.coaching;

  return (
    <div className="space-y-5">
      {/* Dual WhatsApp Selector (WhatsApp 1 Prospecção | WhatsApp 2 Relatórios & Treinamento Luna) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
        <button
          type="button"
          onClick={() => handleSwitchSlot('prospecting')}
          className={`text-left rounded-2xl p-4 border transition-all flex items-start justify-between gap-3 ${
            activeSlot === 'prospecting'
              ? 'bg-emerald-950/35 border-emerald-500/60 shadow-lg shadow-emerald-950/20'
              : 'bg-[#121212] border-white/10 hover:border-white/25'
          }`}
        >
          <div className="flex items-start gap-3 min-w-0">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${
                slot1Info?.connectionStatus === 'connected'
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-400'
                  : 'bg-white/5 border-white/10 text-zinc-400'
              }`}
            >
              {slot1Info?.connectionStatus === 'connected' ? (
                <Wifi className="w-5 h-5" />
              ) : (
                <WifiOff className="w-5 h-5" />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-bold text-white">WhatsApp 1 · Prospecção</span>
                <span
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                    slot1Info?.connectionStatus === 'connected'
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : 'bg-white/10 text-zinc-400'
                  }`}
                >
                  {slot1Info?.connectionStatus === 'connected' ? 'Conectado' : 'Desconectado'}
                </span>
              </div>
              <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
                Luna aborda microinfluenciadoras de beleza feminina e você supervisiona cada mensagem aqui no navegador.
              </p>
              {slot1Info?.connectedPhone && (
                <div className="text-[11px] font-mono text-emerald-300 mt-1">{slot1Info.connectedPhone}</div>
              )}
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => handleSwitchSlot('coaching')}
          className={`text-left rounded-2xl p-4 border transition-all flex items-start justify-between gap-3 ${
            activeSlot === 'coaching'
              ? 'bg-[#D4AF37]/12 border-[#D4AF37]/70 shadow-lg shadow-[#D4AF37]/10'
              : 'bg-[#121212] border-white/10 hover:border-white/25'
          }`}
        >
          <div className="flex items-start gap-3 min-w-0">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${
                slot2Info?.connectionStatus === 'connected'
                  ? 'bg-[#D4AF37]/20 border-[#D4AF37]/40 text-[#D4AF37]'
                  : 'bg-white/5 border-white/10 text-zinc-400'
              }`}
            >
              {slot2Info?.connectionStatus === 'connected' ? (
                <Brain className="w-5 h-5" />
              ) : (
                <WifiOff className="w-5 h-5" />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-bold text-white">WhatsApp 2 · Luna ↔ Muse</span>
                <span
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                    slot2Info?.connectionStatus === 'connected'
                      ? 'bg-[#D4AF37]/20 text-[#D4AF37]'
                      : 'bg-white/10 text-zinc-400'
                  }`}
                >
                  {slot2Info?.connectionStatus === 'connected' ? 'Conectado' : 'Desconectado'}
                </span>
              </div>
              <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
                Canal direto onde a Luna envia relatórios ao vivo e você treina a abordagem dela (também legível aqui).
              </p>
              {slot2Info?.connectedPhone && (
                <div className="text-[11px] font-mono text-[#D4AF37] mt-1">{slot2Info.connectedPhone}</div>
              )}
            </div>
          </div>
        </button>
      </div>

      {/* Top Status Strip + Master Luna ON/OFF Switch */}
      <div className="bg-[#121212] border border-white/10 rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm sm:text-base font-bold text-white">
              {activeSlot === 'coaching'
                ? 'WhatsApp 2 · Central de Relatórios e Treinamento da Luna'
                : 'WhatsApp 1 · Prospecção de Microinfluenciadoras (Beleza Feminina)'}
            </h2>
            <span
              className={`text-xs font-semibold ${
                isConnected ? 'text-emerald-400' : isConnecting ? 'text-amber-300' : 'text-zinc-400'
              }`}
            >
              {isConnected
                ? `• Online${evoState?.connectedPhone ? ` (${evoState.connectedPhone})` : ''}`
                : isConnecting
                ? '• Aguardando pareamento'
                : '• Desconectado'}
            </span>
          </div>
          <p className="text-xs text-zinc-400 mt-1">
            Instância ativa: <span className="font-mono text-zinc-200">{evoState?.instanceName}</span>
            {' · '}
            Regras de treinamento ativas na Luna:{' '}
            <span className="font-bold text-[#D4AF37]">{coaching?.trainingNotes?.length || 0}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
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
            <span>IA Luna (WhatsApp 1): {lunaEnabled ? 'ATIVADA' : 'DESATIVADA'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              fetchEvolutionState(false, activeSlot);
              fetchLunaAndCoaching();
            }}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border border-white/10 bg-white/5 text-zinc-200 hover:bg-white/10 transition-colors whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Atualizar
          </button>
        </div>
      </div>

      {/* Sub-Tabs Navigation for Active WhatsApp Slot */}
      <div className="flex flex-wrap items-center gap-2 bg-[#121212] border border-white/10 rounded-2xl p-1.5">
        <button
          type="button"
          onClick={() => setSubTab('chat')}
          className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-colors whitespace-nowrap ${
            subTab === 'chat'
              ? activeSlot === 'coaching'
                ? 'bg-[#D4AF37] text-black'
                : 'bg-emerald-600 text-white'
              : 'text-zinc-400 hover:text-white hover:bg-white/5'
          }`}
        >
          <MessageSquare className="w-3.5 h-3.5" />
          {activeSlot === 'coaching' ? 'Mensagens WhatsApp 2' : 'Conversas WhatsApp 1'}
        </button>

        {activeSlot === 'prospecting' ? (
          <>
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
              IA Luna &amp; Regras
              <span className={`w-2 h-2 rounded-full ${lunaEnabled ? 'bg-emerald-400' : 'bg-zinc-600'}`} />
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={() => setSubTab('reports')}
            className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-colors whitespace-nowrap ${
              subTab === 'reports'
                ? 'bg-[#D4AF37] text-black'
                : 'text-zinc-400 hover:text-white hover:bg-white/5'
            }`}
          >
            <FileBarChart2 className="w-3.5 h-3.5" />
            Relatórios &amp; Treinar Luna ({coaching?.trainingNotes?.length || 0})
          </button>
        )}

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
          Conexão &amp; Envios ({activeSlot === 'coaching' ? 'WPP 2' : 'WPP 1'})
        </button>
      </div>

      {/* Sub-Tab 1: Live WhatsApp Chat Inbox (Works for BOTH WhatsApp 1 & WhatsApp 2!) */}
      {subTab === 'chat' && (
        <AffiliateWhatsAppChatView
          token={token}
          slot={activeSlot}
          isConnected={isConnected}
          luna={luna}
          canManageSubAffiliates={canManageSubAffiliates}
          defaultSubAffiliateCommission={coaching?.defaultSubAffiliateCommission || 30}
          onLunaUpdated={(next) => setLuna(next)}
          onCoachingUpdated={(next) => setCoaching(next)}
          onSubAffiliateCreated={onSubAffiliateCreated}
          initialPhoneToOpen={pendingChatToOpen}
          onClearInitialPhone={() => setPendingChatToOpen(null)}
          onGoToConnection={() => setSubTab('connection')}
        />
      )}

      {/* Sub-Tab 2 (WPP 1): File Contacts Import & Luna / Manual Outreach */}
      {subTab === 'contacts' && activeSlot === 'prospecting' && (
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

      {/* Sub-Tab 3 (WPP 1): IA Luna Prospecting Control Center */}
      {subTab === 'luna' && activeSlot === 'prospecting' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: ON/OFF Switches, Auto-Create Sub-Affiliates & Paused Chats */}
          <div className="lg:col-span-5 space-y-5">
            <div className="bg-[#121212] border border-white/10 rounded-2xl p-5 space-y-4">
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
                  <h3 className="text-sm font-bold text-white">Controle da IA Luna (WhatsApp 1)</h3>
                  <p className="text-xs text-zinc-400">Prospecção focada em beleza feminina.</p>
                </div>
              </div>

              {!aiProviderConfigured && (
                <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-3 text-xs text-amber-200 leading-relaxed">
                  Chave Gemini não detectada no servidor. O modo de respostas inteligentes continua ativo via fallback seguro.
                </div>
              )}

              {/* Switch 1: Master Luna ON/OFF */}
              <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-black/40 border border-white/10">
                <div>
                  <div className="text-xs font-bold text-white">Ativar IA Luna no WhatsApp 1</div>
                  <p className="text-[11px] text-zinc-400 mt-0.5 leading-relaxed">
                    Permite que a Luna converse com microinfluenciadoras e dispare contatos importados.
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
                    Verifica novas respostas a cada 15s e responde aplicando os treinamentos do WhatsApp 2.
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

              {/* Switch 3: Allow Luna to auto-create sub-affiliates */}
              {canManageSubAffiliates && (
                <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-pink-950/20 border border-pink-500/25">
                  <div>
                    <div className="text-xs font-bold text-pink-200">Luna criar afiliados automaticamente</div>
                    <p className="text-[11px] text-zinc-400 mt-0.5 leading-relaxed">
                      Quando a microinfluenciadora aceitar e enviar nome + e-mail no WhatsApp 1, a Luna cria a conta (até 40%) e já manda acesso + links.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={savingCoaching}
                    onClick={() =>
                      handleSaveCoachingSettings({
                        autoCreateAffiliatesByLuna: !coaching?.autoCreateAffiliatesByLuna
                      })
                    }
                    className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-colors shrink-0 disabled:opacity-50 ${
                      coaching?.autoCreateAffiliatesByLuna
                        ? 'bg-pink-600 text-white hover:bg-pink-500'
                        : 'bg-white/10 text-zinc-300 hover:bg-white/20'
                    }`}
                  >
                    {coaching?.autoCreateAffiliatesByLuna ? 'ATIVADO' : 'MANUAL'}
                  </button>
                </div>
              )}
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
                <p className="text-xs text-zinc-500">Nenhuma conversa pausada no momento.</p>
              ) : (
                <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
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

          {/* Right: Luna Playbook & Mode */}
          <form
            onSubmit={handleSaveLunaSettings}
            className="lg:col-span-7 bg-[#121212] border border-white/10 rounded-2xl p-5 sm:p-6 space-y-4"
          >
            <div className="flex items-center gap-2">
              <Bot className="w-4 h-4 text-[#D4AF37]" />
              <h3 className="text-sm font-bold text-white">Abordagem da Luna no WhatsApp 1</h3>
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                Objetivo da prospecção
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setLunaProspectingMode('micro_influencers_beauty')}
                  className={`p-3 rounded-xl border text-left transition-colors ${
                    lunaProspectingMode === 'micro_influencers_beauty'
                      ? 'bg-pink-500/15 border-pink-400 text-white'
                      : 'bg-black/40 border-white/10 text-zinc-400 hover:text-white'
                  }`}
                >
                  <div className="text-xs font-bold">Microinfluenciadoras · Beleza Feminina</div>
                  <p className="text-[11px] opacity-80 mt-0.5">
                    Recruta afiliadas de lash, nails, salão e estética com comissão recorrente até 40%.
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => setLunaProspectingMode('lash_clients')}
                  className={`p-3 rounded-xl border text-left transition-colors ${
                    lunaProspectingMode === 'lash_clients'
                      ? 'bg-[#D4AF37]/15 border-[#D4AF37] text-white'
                      : 'bg-black/40 border-white/10 text-zinc-400 hover:text-white'
                  }`}
                >
                  <div className="text-xs font-bold">Venda Direta · Profissionais de Beleza</div>
                  <p className="text-[11px] opacity-80 mt-0.5">
                    Oferece o teste grátis de 7 dias do DoisemePRO direto para estúdios e salões.
                  </p>
                </button>
              </div>
            </div>

            {canManageSubAffiliates && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                    Comissão padrão sugerida pela Luna (5% a 40%)
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min={5}
                      max={40}
                      value={defaultSubCommInput}
                      onChange={(e) =>
                        setDefaultSubCommInput(Math.min(40, Math.max(5, Number(e.target.value) || 5)))
                      }
                      className="w-24 bg-black/50 border border-white/10 rounded-xl px-3 py-2 text-sm font-bold text-[#D4AF37] outline-none focus:border-[#D4AF37] tabular-nums"
                    />
                    <button
                      type="button"
                      disabled={savingCoaching}
                      onClick={() =>
                        handleSaveCoachingSettings({ defaultSubAffiliateCommission: defaultSubCommInput })
                      }
                      className="px-3 py-2 rounded-xl text-xs font-bold bg-white/10 text-white hover:bg-white/20 disabled:opacity-50"
                    >
                      Aplicar %
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                    Treinamentos ativos (/treinamento ou Painel)
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveSlot('coaching');
                      setSubTab('reports');
                    }}
                    className="w-full inline-flex items-center justify-between px-3.5 py-2 rounded-xl bg-black/50 border border-[#D4AF37]/30 text-xs text-[#D4AF37] font-semibold hover:bg-[#D4AF37]/10"
                  >
                    <span>{coaching?.trainingNotes?.length || 0} regra(s) aprendida(s)</span>
                    <span>Ver no WPP 2 →</span>
                  </button>
                </div>
              </div>
            )}

            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                <label className="text-xs font-medium text-zinc-300">
                  Link de exemplo / oferta usado pela Luna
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
              <div className="flex items-center justify-between text-xs text-zinc-400 mb-1.5">
                <label className="font-medium text-zinc-300">
                  Instruções extras de abordagem (opcional)
                </label>
                <span className="tabular-nums">{lunaCustomInstructions.length} / 1400</span>
              </div>
              <textarea
                rows={4}
                maxLength={1400}
                value={lunaCustomInstructions}
                onChange={(e) => setLunaCustomInstructions(e.target.value)}
                placeholder="Ex: Priorize criadoras de lash, nails e estética feminina com público engajado. Comece oferecendo 30% recorrente e suba até 40% para perfis maiores."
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

            <div className="pt-4 border-t border-white/10 space-y-3">
              <div className="flex items-center gap-2">
                <Brain className="w-4 h-4 text-[#D4AF37]" />
                <span className="text-xs font-bold text-white">
                  Treinar Luna com 1 só número (+55 53 98153-6614)
                </span>
              </div>
              <p className="text-[11px] text-zinc-400 leading-relaxed">
                Mande <span className="font-mono text-white">/treinamento seu prompt de correção</span> para o número{' '}
                <span className="font-mono text-[#D4AF37]">+55 53 98153-6614</span> (inclusive em &quot;Mensagens para mim&quot;) que a Luna salva na hora sem precisar do WhatsApp 2. Também aceita{' '}
                <span className="font-mono text-white">/limpar-treinamento</span>,{' '}
                <span className="font-mono text-white">/relatorio</span> e <span className="font-mono text-white">/ajuda</span>.
              </p>
              {coaching?.trainingNotes && coaching.trainingNotes.length > 0 && (
                <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                  {[...coaching.trainingNotes].reverse().map((note) => (
                    <div
                      key={note.id}
                      className="p-2.5 rounded-xl bg-black/50 border border-white/10 flex items-start justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="text-[11px] text-zinc-100 leading-relaxed">{note.instruction}</p>
                        <div className="text-[10px] text-zinc-500 mt-0.5">
                          {note.source === 'whatsapp' ? 'Via WhatsApp (/treinamento)' : 'Via Painel'} · {formatDateTime(note.createdAt)}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteTrainingRule(note.id)}
                        className="p-1 rounded-lg text-zinc-500 hover:text-red-400 hover:bg-red-500/10 shrink-0"
                        title="Remover regra"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </form>
        </div>
      )}

      {/* Sub-Tab (WPP 2): Live Reports & Luna Coaching / Training Hub */}
      {subTab === 'reports' && activeSlot === 'coaching' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Send Live Report & Coaching Settings */}
          <div className="lg:col-span-6 space-y-5">
            <div className="bg-[#121212] border border-[#D4AF37]/30 rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <FileBarChart2 className="w-4 h-4 text-[#D4AF37]" />
                  <h3 className="text-sm font-bold text-white">Relatório Ao Vivo (Luna → Muse)</h3>
                </div>
                <button
                  type="button"
                  onClick={() => handleSendLiveReport(false)}
                  disabled={sendingReport}
                  className="text-xs text-zinc-300 hover:text-white inline-flex items-center gap-1"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${sendingReport ? 'animate-spin' : ''}`} />
                  Atualizar
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-zinc-400 mb-1">
                    WhatsApp do Muse p/ receber relatórios
                  </label>
                  <input
                    type="tel"
                    value={museReportPhoneInput}
                    onChange={(e) => setMuseReportPhoneInput(e.target.value)}
                    placeholder="Ex: 11999998888"
                    className="w-full bg-black/60 border border-white/10 rounded-xl px-3 py-2 text-xs font-mono text-white placeholder:text-zinc-600 focus:border-[#D4AF37] outline-none tabular-nums"
                  />
                </div>
                <div className="flex items-end gap-2">
                  <button
                    type="button"
                    disabled={savingCoaching}
                    onClick={() => handleSaveCoachingSettings({ museReportPhone: museReportPhoneInput })}
                    className="flex-1 py-2 px-3 rounded-xl text-xs font-bold border border-white/15 bg-white/5 text-white hover:bg-white/10"
                  >
                    Salvar Número
                  </button>
                  <button
                    type="button"
                    disabled={sendingReport}
                    onClick={() => handleSendLiveReport(true)}
                    className="flex-1 py-2 px-3 rounded-xl text-xs font-bold bg-[#D4AF37] text-black hover:bg-[#e2be4a] disabled:opacity-50"
                  >
                    {sendingReport ? 'Enviando...' : 'Enviar no WPP 2'}
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-black/40 border border-white/10">
                <div>
                  <div className="text-xs font-bold text-white">Auto-ler treinamentos e comandos no WhatsApp 2</div>
                  <p className="text-[11px] text-zinc-400 mt-0.5">
                    Sempre que você mandar uma dica, pedir relatório ou usar /criar-afiliado no WhatsApp 2, a Luna responde e aplica na hora.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={savingCoaching}
                  onClick={() =>
                    handleSaveCoachingSettings({ autoReplyCoaching: !coachingAutoReply })
                  }
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold shrink-0 ${
                    coachingAutoReply ? 'bg-emerald-600 text-white' : 'bg-white/10 text-zinc-300'
                  }`}
                >
                  {coachingAutoReply ? 'ATIVO' : 'PAUSADO'}
                </button>
              </div>

              <div className="bg-black/60 border border-white/10 rounded-xl p-4 max-h-80 overflow-y-auto">
                <pre className="text-xs text-zinc-200 whitespace-pre-wrap font-sans leading-relaxed">
                  {liveReportText || 'Clique em "Atualizar" para gerar o relatório ao vivo da prospecção e da sua rede de afiliados.'}
                </pre>
              </div>
            </div>
          </div>

          {/* Right: Live Training Rules learned by Luna */}
          <div className="lg:col-span-6 space-y-5">
            <div className="bg-[#121212] border border-white/10 rounded-2xl p-5 space-y-4">
              <div className="flex items-center gap-2">
                <Brain className="w-4 h-4 text-[#D4AF37]" />
                <div>
                  <h3 className="text-sm font-bold text-white">Treinamento Contínuo da Luna</h3>
                  <p className="text-xs text-zinc-400">
                    Tudo o que você ensinar aqui ou pelo WhatsApp 2 é injetado automaticamente nas abordagens do WhatsApp 1.
                  </p>
                </div>
              </div>

              <form onSubmit={handleAddTrainingRule} className="flex gap-2">
                <input
                  type="text"
                  maxLength={800}
                  value={newTrainingInput}
                  onChange={(e) => setNewTrainingInput(e.target.value)}
                  placeholder="Ex: Na 1ª mensagem só faça um elogio ao perfil e peça abertura, sem enviar link nem comissão"
                  className="flex-1 bg-black/60 border border-white/10 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder:text-zinc-500 focus:border-[#D4AF37] outline-none"
                />
                <button
                  type="submit"
                  disabled={addingTraining || !newTrainingInput.trim()}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#D4AF37] text-black text-xs font-bold hover:bg-[#e2be4a] disabled:opacity-50 shrink-0"
                >
                  {addingTraining ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                  Treinar
                </button>
              </form>

              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {!coaching?.trainingNotes || coaching.trainingNotes.length === 0 ? (
                  <div className="p-4 rounded-xl bg-black/40 border border-white/5 text-xs text-zinc-500 text-center">
                    Nenhuma regra adicional ainda. Mande <span className="font-mono text-zinc-300">/treinamento ...</span> no WhatsApp +55 53 98153-6614 ou adicione acima!
                  </div>
                ) : (
                  [...coaching.trainingNotes].reverse().map((note) => (
                    <div
                      key={note.id}
                      className="p-3 rounded-xl bg-black/50 border border-white/10 flex items-start justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-xs text-zinc-100 leading-relaxed">{note.instruction}</p>
                        <div className="text-[10px] text-zinc-500 mt-1">
                          Origem: {note.source === 'whatsapp' ? 'WhatsApp (/treinamento)' : 'Painel'} · {formatDateTime(note.createdAt)}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteTrainingRule(note.id)}
                        className="p-1.5 rounded-lg text-zinc-500 hover:text-red-400 hover:bg-red-500/10 shrink-0"
                        title="Remover regra"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>

              <div className="p-3.5 rounded-xl bg-white/[0.03] border border-white/10 text-[11px] text-zinc-300 space-y-1.5">
                <div className="font-bold text-[#D4AF37]">Comandos que funcionam no WhatsApp 1 (+55 53 98153-6614) e no WhatsApp 2:</div>
                <p>• <span className="font-mono text-white">/treinamento prompt de correção</span> — ajusta a abordagem da Luna na hora (até em &quot;Mensagens para mim&quot;).</p>
                <p>• <span className="font-mono text-white">/limpar-treinamento</span> — limpa regras antigas e volta ao roteiro base sem link na 1ª mensagem.</p>
                <p>• <span className="font-mono text-white">/relatorio</span> — Luna envia relatório completo de prospecção e da rede.</p>
                <p>• <span className="font-mono text-white">/criar-afiliado Ana Silva | ana@email.com | 35% | 11999998888</span> — cria novo afiliado (até 40%) e devolve senha e links.</p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Sub-Tab 4: Evolution API Server Setup, 8-Digit Pairing Code, QR & Dispatch History */}
      {subTab === 'connection' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left: Evolution API Server & Pairing / QR Connection */}
            <div className="lg:col-span-5 bg-[#121212] border border-white/10 rounded-2xl p-5 sm:p-6 space-y-5">
              <div className="flex items-center gap-2">
                <Server className="w-4 h-4 text-[#D4AF37]" />
                <h3 className="text-sm font-bold text-white">
                  Conexão Evolution API · {activeSlot === 'coaching' ? 'WhatsApp 2 (Luna ↔ Muse)' : 'WhatsApp 1 (Prospecção)'}
                </h3>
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
                    placeholder={activeSlot === 'coaching' ? `aff_${affiliateCode}_coach` : `aff_${affiliateCode}`}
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

              {/* Pairing Code (8 digits) & QR Code Area */}
              <div className="pt-4 border-t border-white/10 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-zinc-200">
                    Conectar {activeSlot === 'coaching' ? 'WhatsApp 2' : 'WhatsApp 1'}
                  </span>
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
                            Número deste WhatsApp (com DDD) *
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
                          <li>Toque em <strong className="text-zinc-200">&quot;Conectar com número de telefone&quot;</strong> e digite o código.</li>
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
                            WhatsApp acusou &quot;código incorreto&quot;? Tente {withoutNinthDigit ? 'sem o 9º dígito' : 'com o 9º dígito'}:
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
                      Instância <strong>{evoState?.instanceName}</strong> conectada e pronta.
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
                  <h3 className="text-sm font-bold text-white">
                    Enviar Mensagens ({activeSlot === 'coaching' ? 'WhatsApp 2' : 'WhatsApp 1'})
                  </h3>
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

              {/* Ready-made Beauty Micro-Influencer & Lash Templates */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400">
                  <span>Roteiros prontos (Beleza Feminina &amp; Microinfluenciadoras):</span>
                  <button
                    type="button"
                    onClick={() => {
                      const linkToInsert = referralUrl || lashSalesUrl;
                      if (sendMode === 'single') {
                        setSingleMessage((prev) => `${prev}${prev.endsWith('\n') || !prev ? '' : '\n'}${linkToInsert}`);
                      } else {
                        setBatchTemplate((prev) => `${prev}${prev.includes('{link}') ? '' : '\n{link}'}`);
                      }
                      toast.success('Link inserido!');
                    }}
                    className="inline-flex items-center gap-1 text-[#D4AF37] hover:underline font-medium"
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    Inserir link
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
                              .split(referralUrl)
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
                        WhatsApp de destino (com DDD) *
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
                        placeholder="Ex: Camila Beleza"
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
                      rows={5}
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
                      placeholder={'Ana Lash, 11988887777\nJúlia Nails Creator, 21977776666\n31966665555'}
                      className="w-full bg-black/50 border border-white/10 rounded-xl px-3.5 py-2.5 text-xs font-mono text-white placeholder:text-zinc-600 focus:border-[#D4AF37] outline-none"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between text-xs text-zinc-400 mb-1.5">
                      <label>Mensagem do Lote (use {'{nome}'} e {'{link}'})</label>
                      <span className="text-[11px] text-zinc-500">{'{link}'} = seu link ativo</span>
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
                      ? 'Enviando lote...'
                      : `Enviar para ${parsedBatchContacts.length || 0} contato(s) via Evolution API`}
                  </button>
                </form>
              )}
            </div>
          </div>

          {/* Recent Dispatch History for Active Slot */}
          <div className="bg-[#121212] border border-white/10 rounded-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-white">
                  Histórico de Envios ({activeSlot === 'coaching' ? 'WhatsApp 2 · Luna ↔ Muse' : 'WhatsApp 1 · Prospecção'})
                </h3>
                <p className="text-xs text-zinc-400">Últimas mensagens disparadas nesta instância.</p>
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
                        Nenhuma mensagem enviada ainda nesta instância.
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
