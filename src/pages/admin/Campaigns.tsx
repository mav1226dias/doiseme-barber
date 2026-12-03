import React, { useState, useEffect, useCallback, useRef } from 'react';
import { 
  Target, Plus, MessageCircle, Trash2, Calendar, 
  Bell, AlertCircle, Megaphone, Users, Clock, Send, Sparkles,
  CheckSquare, Square, PauseCircle, PlayCircle, RefreshCw, Save, ShieldCheck
} from 'lucide-react';
import { toast } from 'sonner';
import ConfirmModal from '../../components/ConfirmModal';
import { useBusinessConfig } from '../../hooks/useBusinessConfig';
import { DEFAULT_RETURN_DAYS } from '../../lib/onboarding';

const FALLBACK_WA_INTROS = [
  (name: string) =>
    `Olá, ${name}! 😊 Já faz algum tempo desde o seu último atendimento e estamos sentindo sua falta por aqui!`,
  (name: string) =>
    `Oi, ${name}! ✨ Nossa agenda está aberta esta semana — vamos agendar o seu próximo horário?`,
  (name: string) =>
    `${name}, faz um tempinho que você não aparece por aqui! 💫 Separamos alguns horários especiais esperando por você.`,
  (name: string) =>
    `Oi, ${name}! 👋 Não deixe seus cuidados para depois — já liberamos novas opções de horário na agenda!`
];

interface InactiveTemplateItem {
  id: string;
  label: string;
  title: string;
  introTemplate: string;
}

interface InactiveWhatsAppConfigState {
  enabled: boolean;
  templateMode: 'rotate' | 'custom';
  selectedTemplateIds: string[];
  customIntroMessage: string;
  cooldownDays: number;
}

interface InactiveQueueSummary {
  channelReady: boolean;
  channelProvider: string | null;
  intervalMs: number;
  pendingCount: number;
  processedCount: number;
  failedCount: number;
  lastSentAt: string | null;
  nextEligibleAt: string | null;
  waitMs: number;
  pendingItems: Array<{
    id: string;
    clientName: string;
    phoneE164: string;
    templateLabel: string | null;
    status: string;
    scheduledFor: string | null;
    processedAt: string | null;
    lastError: string | null;
  }>;
  recentItems: Array<{
    id: string;
    clientName: string;
    phoneE164: string;
    templateLabel: string | null;
    status: string;
    scheduledFor: string | null;
    processedAt: string | null;
    lastError: string | null;
  }>;
}

export default function Campaigns() {
  const { terms } = useBusinessConfig();
  const [activeTab, setActiveTab] = useState<'campaigns' | 'notifications'>('campaigns');
  
  // Campaigns State
  const [campaigns, setCampaigns] = useState<any[]>([]);
  const [clients, setClients] = useState<any[]>([]);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [activeCampaign, setActiveCampaign] = useState<any | null>(null);
  const [deleteCampaignId, setDeleteCampaignId] = useState<string | null>(null);
  const [deletingCampaign, setDeletingCampaign] = useState(false);

  // Form State
  const [name, setName] = useState('');
  const [messageTemplate, setMessageTemplate] = useState('Olá (cliente), estamos com novidades...');
  const [daysActive, setDaysActive] = useState(7);

  // Notifications State
  const [notifications, setNotifications] = useState<any[]>([]);
  const [inactiveClients, setInactiveClients] = useState<any[]>([]);
  const [returnDays, setReturnDays] = useState<number>(DEFAULT_RETURN_DAYS);
  const [loadingInactive, setLoadingInactive] = useState(false);

  // Inactive WhatsApp Re-engagement State
  const [inactiveConfig, setInactiveConfig] = useState<InactiveWhatsAppConfigState>({
    enabled: false,
    templateMode: 'rotate',
    selectedTemplateIds: ['saudade', 'agenda_aberta', 'tempo_para_voce', 'retorno_programado', 'convite_especial'],
    customIntroMessage: '',
    cooldownDays: 30
  });
  const [inactiveTemplates, setInactiveTemplates] = useState<InactiveTemplateItem[]>([]);
  const [inactiveQueue, setInactiveQueue] = useState<InactiveQueueSummary | null>(null);
  const [inactivePreview, setInactivePreview] = useState<{ body: string; templateLabel: string } | null>(null);
  const [savingInactiveConfig, setSavingInactiveConfig] = useState(false);
  const [dispatchingBatch, setDispatchingBatch] = useState(false);
  const [dispatchingClientId, setDispatchingClientId] = useState<string | null>(null);
  const [cancellingQueue, setCancellingQueue] = useState(false);
  const [countdownSec, setCountdownSec] = useState<number>(0);
  const processingTickRef = useRef(false);

  const fetchCampaignsAndClients = async () => {
    const token = localStorage.getItem('token');
    
    // Fetch Campaigns
    fetch(`/api/admin/campaigns`, { headers: { 'Authorization': `Bearer ${token}` } })
      .then(async res => {
        const text = await res.text();
        return text ? JSON.parse(text) : [];
      })
      .then(data => setCampaigns(Array.isArray(data) ? data : []))
      .catch(console.error);

    // Fetch Clients for the lists
    fetch(`/api/admin/clients`, { headers: { 'Authorization': `Bearer ${token}` } })
      .then(async res => {
        const text = await res.text();
        return text ? JSON.parse(text) : [];
      })
      .then(data => setClients(Array.isArray(data) ? data : []))
      .catch(console.error);
  };

  const fetchInactiveWhatsAppState = useCallback(async () => {
    const token = localStorage.getItem('token');
    try {
      const res = await fetch('/api/admin/inactive-clients/whatsapp-config', {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data?.config) setInactiveConfig(data.config);
      if (Array.isArray(data?.templates)) setInactiveTemplates(data.templates);
      if (data?.queue) setInactiveQueue(data.queue);
      if (data?.samplePreview) setInactivePreview(data.samplePreview);
    } catch (err) {
      console.error('Erro ao buscar config de inativos:', err);
    }
  }, []);

  const fetchNotificationsAndInactive = async () => {
    const token = localStorage.getItem('token');
    
    fetch('/api/admin/notifications', {
      headers: { 'Authorization': `Bearer ${token}` }
    })
      .then(async res => {
        const text = await res.text();
        return text ? JSON.parse(text) : [];
      })
      .then(data => {
        if (Array.isArray(data)) setNotifications(data);
      })
      .catch(console.error);
      
    setLoadingInactive(true);
    fetch('/api/admin/inactive-clients', {
      headers: { 'Authorization': `Bearer ${token}` }
    })
      .then(async res => {
        const headerDays = Number(res.headers.get('X-Return-Days'));
        if (Number.isFinite(headerDays) && headerDays >= 1) {
          setReturnDays(headerDays);
        }
        const text = await res.text();
        return text ? JSON.parse(text) : [];
      })
      .then(data => {
        if (Array.isArray(data)) setInactiveClients(data);
      })
      .catch(console.error)
      .finally(() => setLoadingInactive(false));

    fetchInactiveWhatsAppState();
  };

  useEffect(() => {
    fetchCampaignsAndClients();
    fetchNotificationsAndInactive();
  }, [fetchInactiveWhatsAppState]);

  const handleSaveInactiveConfig = async (overrideCfg?: InactiveWhatsAppConfigState) => {
    const cfgToSave = overrideCfg || inactiveConfig;
    if (cfgToSave.templateMode === 'rotate' && cfgToSave.selectedTemplateIds.length === 0) {
      toast.error('Selecione pelo menos 1 mensagem pré-programada para alternar.');
      return;
    }
    if (cfgToSave.templateMode === 'custom' && !cfgToSave.customIntroMessage.trim()) {
      toast.error('Digite a mensagem inicial personalizada.');
      return;
    }

    setSavingInactiveConfig(true);
    const token = localStorage.getItem('token');
    try {
      const res = await fetch('/api/admin/inactive-clients/whatsapp-config', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify(cfgToSave)
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data?.error || 'Erro ao salvar configurações');
      } else {
        if (data?.config) setInactiveConfig(data.config);
        if (data?.samplePreview) setInactivePreview(data.samplePreview);
        toast.success('Configurações de reengajamento salvas');
      }
    } catch {
      toast.error('Erro de conexão ao salvar configurações');
    } finally {
      setSavingInactiveConfig(false);
    }
  };

  const handleDispatchInactive = async (clientId?: string) => {
    if (clientId) {
      setDispatchingClientId(clientId);
    } else {
      setDispatchingBatch(true);
    }
    const token = localStorage.getItem('token');
    try {
      const res = await fetch('/api/admin/inactive-clients/dispatch', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify(clientId ? { clientIds: [clientId], bypassCooldown: true } : {})
      });
      const data = await res.json();
      if (data?.queue) setInactiveQueue(data.queue);

      if (!res.ok) {
        toast.error(data?.error || 'Não foi possível iniciar o envio');
        return;
      }

      const batch = data?.batch;
      if (batch?.queuedCount === 0) {
        const skippedOptOut = batch?.skippedReasons?.CONTACT_OPTED_OUT || 0;
        const skippedCooldown = batch?.skippedReasons?.RECENTLY_CONTACTED_COOLDOWN || 0;
        const skippedAlready = batch?.skippedReasons?.ALREADY_QUEUED || 0;
        if (skippedAlready > 0) {
          toast.info('Clientes já estão na fila de disparo.');
        } else if (skippedCooldown > 0) {
          toast.info(`Clientes já receberam mensagem nos últimos ${inactiveConfig.cooldownDays} dias.`);
        } else if (skippedOptOut > 0) {
          toast.info('Contato optou por não receber mensagens (SAIR).');
        } else {
          toast.info('Nenhum cliente elegível para disparo.');
        }
      } else if (batch?.dispatchedFirst) {
        toast.success(
          batch.pendingCount > 0
            ? `1ª mensagem enviada! Restam ${batch.pendingCount} na fila (intervalo de 1 min).`
            : 'Mensagem com opções de agendamento enviada no WhatsApp!'
        );
      } else if (batch?.firstDispatchError) {
        toast.warning(`Fila criada (${batch.queuedCount}), mas primeiro envio aguardando: ${batch.firstDispatchError}`);
      } else {
        toast.success(`${batch.queuedCount} cliente(s) adicionado(s) à fila (1 envio/minuto).`);
      }
    } catch {
      toast.error('Erro de conexão ao iniciar disparo de WhatsApp');
    } finally {
      setDispatchingBatch(false);
      setDispatchingClientId(null);
    }
  };

  const handleProcessNextQueueItem = useCallback(async () => {
    if (processingTickRef.current) return;
    processingTickRef.current = true;
    const token = localStorage.getItem('token');
    try {
      const res = await fetch('/api/admin/inactive-clients/process-queue', {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data?.queue) setInactiveQueue(data.queue);
      if (data?.result?.dispatched) {
        toast.success(
          `WhatsApp enviado para ${data.result.clientName || 'cliente'} (${data.result.templateLabel || 'modelo rotativo'})`
        );
      }
    } catch (err) {
      console.error('Erro ao processar fila:', err);
    } finally {
      processingTickRef.current = false;
    }
  }, []);

  const handleCancelQueue = async () => {
    setCancellingQueue(true);
    const token = localStorage.getItem('token');
    try {
      const res = await fetch('/api/admin/inactive-clients/cancel-queue', {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}` }
      });
      const data = await res.json();
      if (data?.queue) setInactiveQueue(data.queue);
      toast.success(`Fila interrompida (${data?.cancelledCount || 0} envio(s) cancelado(s)).`);
    } catch {
      toast.error('Erro ao interromper fila');
    } finally {
      setCancellingQueue(false);
    }
  };

  // Live 1-minute countdown & queue runner while panel is open
  useEffect(() => {
    if (!inactiveQueue || inactiveQueue.pendingCount <= 0 || !inactiveQueue.channelReady) {
      setCountdownSec(0);
      return;
    }

    const computeRemainingMs = () => {
      if (inactiveQueue.nextEligibleAt) {
        return Math.max(0, Date.parse(inactiveQueue.nextEligibleAt) - Date.now());
      }
      return Math.max(0, inactiveQueue.waitMs || 0);
    };

    setCountdownSec(Math.ceil(computeRemainingMs() / 1000));

    const secInterval = setInterval(() => {
      setCountdownSec(Math.ceil(computeRemainingMs() / 1000));
    }, 1000);

    const dispatchTimeout = setTimeout(() => {
      handleProcessNextQueueItem();
    }, Math.max(1200, computeRemainingMs() + 400));

    return () => {
      clearInterval(secInterval);
      clearTimeout(dispatchTimeout);
    };
  }, [
    inactiveQueue?.pendingCount,
    inactiveQueue?.nextEligibleAt,
    inactiveQueue?.channelReady,
    handleProcessNextQueueItem
  ]);

  const toggleTemplateSelection = (templateId: string) => {
    setInactiveConfig((prev) => {
      const exists = prev.selectedTemplateIds.includes(templateId);
      const nextIds = exists
        ? prev.selectedTemplateIds.filter((id) => id !== templateId)
        : [...prev.selectedTemplateIds, templateId];
      return {
        ...prev,
        selectedTemplateIds: nextIds
      };
    });
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    const token = localStorage.getItem('token');
    try {
      const res = await fetch('/api/admin/campaigns', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ name, messageTemplate, daysActive })
      });
      if (res.ok) {
        setIsModalOpen(false);
        setName('');
        setMessageTemplate('Olá (cliente), estamos com novidades...');
        setDaysActive(7);
        fetchCampaignsAndClients();
      } else {
        alert('Erro ao criar campanha');
      }
    } catch (err) {
      alert('Erro de rede na criação');
    }
    setLoading(false);
  };

  const handleDelete = (id: string) => {
    setDeleteCampaignId(id);
  };

  const handleConfirmDelete = async () => {
    if (!deleteCampaignId) return;
    setDeletingCampaign(true);
    const token = localStorage.getItem('token');
    try {
      const res = await fetch(`/api/admin/campaigns/${deleteCampaignId}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        if (activeCampaign && activeCampaign.id === deleteCampaignId) setActiveCampaign(null);
        setDeleteCampaignId(null);
        toast.success('Campanha apagada');
        fetchCampaignsAndClients();
      } else {
        toast.error('Erro ao apagar campanha');
      }
    } catch {
      toast.error('Erro de conexão ao apagar campanha');
    } finally {
      setDeletingCampaign(false);
    }
  };

  const getNotificationData = (messageStr: string) => {
    try {
      if (messageStr.startsWith('{')) {
        return JSON.parse(messageStr);
      }
    } catch(e) { }
    return { text: messageStr };
  };

  const unreadNotificationsCount = notifications.filter(n => !n.read).length;

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-gray-900 dark:text-gray-100 font-serif">
            Marketing & Mensagens
          </h1>
          <p className="text-gray-500 dark:text-gray-400 mt-1">
            Central de comunicação, disparos de WhatsApp e avisos inteligentes
          </p>
        </div>

        {activeTab === 'campaigns' && (
          <button 
            onClick={() => setIsModalOpen(true)}
            className="flex items-center gap-2 bg-black dark:bg-[#D4AF37] text-white dark:text-black px-5 py-2.5 rounded-xl font-bold hover:opacity-90 transition-all shadow-sm active:scale-95 text-sm self-start sm:self-auto"
          >
            <Plus className="w-4 h-4" /> Nova Campanha
          </button>
        )}
      </div>

      {/* Tabs */}
      <div className="flex border-b border-gray-200 dark:border-zinc-800 gap-4">
        <button
          onClick={() => setActiveTab('campaigns')}
          className={`flex items-center gap-2 py-3 px-4 font-bold text-sm border-b-2 transition-all ${
            activeTab === 'campaigns'
              ? 'border-black dark:border-[#D4AF37] text-black dark:text-[#D4AF37]'
              : 'border-transparent text-gray-500 hover:text-gray-900 dark:hover:text-gray-300'
          }`}
        >
          <Megaphone className="w-4 h-4" />
          <span>Campanhas de WhatsApp</span>
          <span className="text-[10px] px-2 py-0.5 rounded-full bg-gray-100 dark:bg-zinc-800 text-gray-600 dark:text-gray-400 font-mono">
            {campaigns.length}
          </span>
        </button>

        <button
          onClick={() => setActiveTab('notifications')}
          className={`flex items-center gap-2 py-3 px-4 font-bold text-sm border-b-2 transition-all ${
            activeTab === 'notifications'
              ? 'border-black dark:border-[#D4AF37] text-black dark:text-[#D4AF37]'
              : 'border-transparent text-gray-500 hover:text-gray-900 dark:hover:text-gray-300'
          }`}
        >
          <Bell className="w-4 h-4" />
          <span>Notificações & Alertas</span>
          {unreadNotificationsCount > 0 ? (
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-red-500 text-white font-mono font-bold">
              {unreadNotificationsCount}
            </span>
          ) : (
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-gray-100 dark:bg-zinc-800 text-gray-600 dark:text-gray-400 font-mono">
              {notifications.length}
            </span>
          )}
        </button>
      </div>

      {/* TAB 1: CAMPANHAS */}
      {activeTab === 'campaigns' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Campaigns List */}
          <div className="lg:col-span-1 space-y-4">
            <h2 className="font-bold text-gray-900 dark:text-gray-100 text-base">Campanhas Criadas</h2>
            {campaigns.length === 0 ? (
              <div className="p-8 border border-dashed border-gray-300 dark:border-zinc-700 rounded-2xl text-center text-gray-500 dark:text-gray-400">
                <Target className="w-8 h-8 mx-auto mb-3 opacity-40 text-[#D4AF37]" />
                <p className="text-sm font-medium">Nenhuma campanha ativa.</p>
                <p className="text-xs text-gray-400 mt-1">Clique em "Nova Campanha" para criar disparos personalizados.</p>
              </div>
            ) : (
              campaigns.map(camp => {
                let data: any = {};
                try {
                  data = JSON.parse(camp.message);
                } catch(e) {
                  data = { template: camp.message };
                }
                const isActive = activeCampaign?.id === camp.id;
                
                return (
                  <div 
                    key={camp.id}
                    onClick={() => setActiveCampaign(camp)}
                    className={`p-4 rounded-2xl border cursor-pointer transition-all ${
                      isActive 
                        ? 'bg-[#D4AF37]/10 border-[#D4AF37] ring-1 ring-[#D4AF37]' 
                        : 'bg-white dark:bg-zinc-900 border-gray-200 dark:border-zinc-800 hover:border-[#D4AF37]/50 shadow-sm'
                    }`}
                  >
                    <div className="flex justify-between items-start mb-2">
                      <h3 className="font-bold text-gray-900 dark:text-gray-100 text-sm line-clamp-1">{camp.title}</h3>
                      <button 
                        onClick={(e) => { e.stopPropagation(); handleDelete(camp.id); }} 
                        className="text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 p-1 rounded-lg transition-colors"
                        title="Excluir campanha"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="text-xs text-gray-500 dark:text-gray-400 flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5" /> 
                      Expira em: {data.expiresAt ? new Date(data.expiresAt).toLocaleDateString('pt-BR') : 'Sem data'}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Campaign Execution Area */}
          <div className="lg:col-span-2">
            {activeCampaign ? (
              <div className="bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 rounded-2xl p-6 shadow-sm space-y-6">
                <div>
                  <h2 className="text-xl font-bold font-serif text-gray-900 dark:text-gray-100">
                    Disparo: {activeCampaign.title}
                  </h2>
                  <p className="text-xs text-gray-500 mt-1">
                    Envie a mensagem diretamente via WhatsApp com o nome do cliente preenchido.
                  </p>
                </div>

                <div className="bg-gray-50 dark:bg-zinc-800/60 p-4 rounded-xl border border-gray-100 dark:border-zinc-700">
                  <p className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-2">
                    Modelo da Mensagem
                  </p>
                  <p className="text-gray-800 dark:text-gray-200 font-mono text-xs whitespace-pre-wrap leading-relaxed">
                    {(() => {
                      try {
                        return JSON.parse(activeCampaign.message).template || activeCampaign.message;
                      } catch {
                        return activeCampaign.message;
                      }
                    })()}
                  </p>
                </div>

                <div className="border border-gray-200 dark:border-zinc-800 rounded-xl overflow-hidden">
                  <div className="bg-gray-50 dark:bg-zinc-800/80 px-4 py-3 border-b border-gray-200 dark:border-zinc-800 font-medium text-xs text-gray-600 dark:text-gray-300 flex items-center justify-between">
                    <span className="font-bold uppercase tracking-wider">Base de Contatos ({clients.length})</span>
                    <span className="text-[11px] text-gray-500">1 clique para abrir o WhatsApp</span>
                  </div>
                  <div className="max-h-[500px] overflow-y-auto divide-y divide-gray-100 dark:divide-zinc-800">
                    {clients.length === 0 ? (
                      <div className="p-8 text-center text-gray-500 text-sm">Nenhum cliente cadastrado no momento.</div>
                    ) : (
                      clients.map(c => {
                        let template = '';
                        try {
                          template = JSON.parse(activeCampaign.message).template || '';
                        } catch {
                          template = activeCampaign.message || '';
                        }
                        const messageBody = template.replace(/\(cliente\)/gi, c.name || 'Cliente');
                        const rawPhone = (c.phone || '').replace(/\D/g, '');
                        const cleanPhone = rawPhone.startsWith('55') ? rawPhone : `55${rawPhone}`;
                        const whatsappUrl = `https://wa.me/${cleanPhone}?text=${encodeURIComponent(messageBody)}`;

                        return (
                          <div key={c.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-gray-50 dark:hover:bg-zinc-800/40 transition-colors">
                            <div>
                              <div className="font-bold text-gray-900 dark:text-gray-100 text-sm">{c.name || 'Sem nome'}</div>
                              <div className="text-xs text-gray-500 font-mono">{c.phone || 'Sem telefone'}</div>
                            </div>
                            
                            <a 
                              href={whatsappUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex flex-shrink-0 items-center justify-center gap-2 bg-[#25D366] text-white px-4 py-2 rounded-xl text-xs font-bold hover:bg-[#20bd5a] transition-all active:scale-95 shadow-sm"
                            >
                              <MessageCircle className="w-4 h-4" /> Enviar Mensagem
                            </a>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div className="h-full min-h-[350px] border border-dashed border-gray-300 dark:border-zinc-700 rounded-2xl flex flex-col items-center justify-center text-gray-500 dark:text-gray-400 p-8 text-center bg-white dark:bg-zinc-900/50">
                <MessageCircle className="w-12 h-12 mb-4 opacity-30 text-[#D4AF37]" />
                <h3 className="font-bold text-gray-800 dark:text-gray-200 mb-1">Selecione uma campanha</h3>
                <p className="text-xs text-gray-400 max-w-sm">
                  Escolha uma campanha na coluna ao lado para visualizar a prévia e começar os disparos para seus clientes.
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: NOTIFICAÇÕES & ALERTAS */}
      {activeTab === 'notifications' && (
        <div className="space-y-8">
          {/* Feed de Notificações */}
          <div className="space-y-4">
            <h2 className="text-lg font-bold text-gray-900 dark:text-gray-100 flex items-center gap-2">
              <Bell className="w-5 h-5 text-[#D4AF37]" /> Histórico de Agendamentos & Avisos
            </h2>
            <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-gray-200 dark:border-zinc-800 shadow-sm overflow-hidden">
              <div className="divide-y divide-gray-100 dark:divide-zinc-800">
                {(notifications || []).map(notif => {
                  const data = getNotificationData(notif.message);
                  let whatsappUrl = '';
                  
                  if (data.clientPhone || notif.phone) {
                    const rawPhone = (data.clientPhone || notif.phone).replace(/\D/g, '');
                    const cleanPhone = rawPhone.startsWith('55') ? rawPhone : `55${rawPhone}`;
                    if (data.clientName && data.date && data.time && data.barberName) {
                      const msg = `Olá ${data.clientName}, seu agendamento foi marcado para as ${data.time} com ${data.barberName}. Estamos te aguardando!`;
                      whatsappUrl = `https://wa.me/${cleanPhone}?text=${encodeURIComponent(msg)}`;
                    } else {
                      whatsappUrl = `https://wa.me/${cleanPhone}`;
                    }
                  }

                  return (
                    <div key={notif.id} className={`p-5 flex items-start gap-4 transition-colors ${notif.read ? 'bg-white dark:bg-zinc-900' : 'bg-amber-50/40 dark:bg-amber-950/20'}`}>
                      <div className="w-9 h-9 rounded-full bg-amber-100 dark:bg-amber-900/30 flex items-center justify-center flex-shrink-0 mt-0.5 text-amber-700 dark:text-amber-400">
                        <Bell className="w-4 h-4" />
                      </div>
                      <div className="flex-1">
                        <div className="flex items-center justify-between mb-1">
                          <h4 className="font-bold text-sm text-gray-900 dark:text-gray-100">
                            {notif.type === 'new_appointment' ? 'Novo Agendamento Confirmado' : 'Aviso do Sistema'}
                          </h4>
                          <span className="text-xs text-gray-400">
                            {new Date(notif.createdAt || notif.created_at || new Date()).toLocaleDateString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        </div>
                        <p className="text-gray-600 dark:text-gray-400 text-xs mb-3">{data.text}</p>
                        
                        {whatsappUrl && (
                          <a 
                            href={whatsappUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 bg-[#25D366] text-white px-3 py-1.5 rounded-lg text-xs font-bold hover:bg-[#20bd5a] transition-all"
                          >
                            <MessageCircle className="w-3.5 h-3.5" /> Lembrar no WhatsApp
                          </a>
                        )}
                      </div>
                    </div>
                  );
                })}
                {(!notifications || notifications.length === 0) && (
                  <div className="text-center py-12 text-gray-500 dark:text-gray-400 text-sm">
                    Nenhuma notificação registrada recentemente.
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Automação: Clientes inativos via WhatsApp (1 msg/min + rotação pré-programada + opções de agendamento) */}
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-gray-900 dark:text-gray-100 flex items-center gap-2">
                  <AlertCircle className="w-5 h-5 text-red-500" />
                  Recuperação de {terms.clientPlural} Inativos ({`> ${returnDays} dias`})
                </h2>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                  Disparo espaçado de 1 em 1 minuto com mensagens variadas e opções interativas de agendamento.
                </p>
              </div>

              {inactiveQueue?.channelReady ? (
                <div className="flex flex-wrap items-center gap-2">
                  {inactiveQueue.pendingCount > 0 && (
                    <button
                      onClick={handleCancelQueue}
                      disabled={cancellingQueue}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-300 hover:bg-red-200 dark:hover:bg-red-900/50 transition-all"
                    >
                      <PauseCircle className="w-4 h-4" />
                      {cancellingQueue ? 'Parando...' : `Parar fila (${inactiveQueue.pendingCount})`}
                    </button>
                  )}
                  <button
                    onClick={() => handleDispatchInactive()}
                    disabled={dispatchingBatch || inactiveClients.length === 0}
                    className="inline-flex items-center gap-2 bg-black dark:bg-[#D4AF37] text-white dark:text-black px-4 py-2 rounded-xl text-xs font-bold hover:opacity-90 transition-all shadow-sm disabled:opacity-50"
                  >
                    <Send className="w-4 h-4" />
                    {dispatchingBatch
                      ? 'Enfileirando...'
                      : `Enviar p/ inativos (1 msg/min)`}
                  </button>
                </div>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-[11px] font-medium px-3 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-900/40">
                  <Clock className="w-3.5 h-3.5" />
                  Conecte o WhatsApp na Central de Comunicação para envio automático (1/min)
                </span>
              )}
            </div>

            {/* Painel de Configuração Pré-Programada & Fila 1 min */}
            <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-gray-200 dark:border-zinc-800 shadow-sm p-5 space-y-5">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-gray-100 dark:border-zinc-800">
                <label className="flex items-center gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={inactiveConfig.enabled}
                    onChange={(e) => {
                      const next = { ...inactiveConfig, enabled: e.target.checked };
                      setInactiveConfig(next);
                      handleSaveInactiveConfig(next);
                    }}
                    className="w-4 h-4 accent-[#D4AF37] rounded"
                  />
                  <div>
                    <span className="text-sm font-bold text-gray-900 dark:text-gray-100 block">
                      Ativar recuperação automática em segundo plano
                    </span>
                    <span className="text-xs text-gray-500 dark:text-gray-400">
                      Envia automaticamente 1 mensagem por minuto alternando os modelos com as opções de agendamento.
                    </span>
                  </div>
                </label>

                <div className="flex items-center gap-3">
                  <label className="text-xs font-medium text-gray-600 dark:text-gray-300 flex items-center gap-2">
                    <span>Repetir após:</span>
                    <select
                      value={inactiveConfig.cooldownDays}
                      onChange={(e) =>
                        setInactiveConfig((prev) => ({
                          ...prev,
                          cooldownDays: Number(e.target.value) || 30
                        }))
                      }
                      className="border border-gray-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 rounded-lg px-2.5 py-1.5 text-xs font-bold"
                    >
                      <option value={15}>15 dias</option>
                      <option value={30}>30 dias</option>
                      <option value={45}>45 dias</option>
                      <option value={60}>60 dias</option>
                      <option value={90}>90 dias</option>
                    </select>
                  </label>
                  <button
                    onClick={() => handleSaveInactiveConfig()}
                    disabled={savingInactiveConfig}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-gray-100 dark:bg-zinc-800 text-gray-800 dark:text-gray-200 hover:bg-gray-200 dark:hover:bg-zinc-700 transition-colors"
                  >
                    <Save className="w-3.5 h-3.5" />
                    {savingInactiveConfig ? 'Salvando...' : 'Salvar'}
                  </button>
                </div>
              </div>

              {/* Status da Fila de 1 min */}
              {inactiveQueue && (inactiveQueue.pendingCount > 0 || inactiveQueue.processedCount > 0 || inactiveQueue.failedCount > 0) && (
                <div className="p-4 rounded-xl bg-gray-50 dark:bg-zinc-800/60 border border-gray-200 dark:border-zinc-700 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-3 text-xs">
                      <span className="font-bold text-gray-900 dark:text-gray-100 flex items-center gap-1.5">
                        <Clock className="w-4 h-4 text-[#D4AF37]" />
                        Fila de Disparo (1 min entre envios)
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-900/30 text-amber-800 dark:text-amber-300 font-bold">
                        {inactiveQueue.pendingCount} pendente(s)
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-900/30 text-emerald-800 dark:text-emerald-300 font-bold">
                        {inactiveQueue.processedCount} enviado(s)
                      </span>
                      {inactiveQueue.failedCount > 0 && (
                        <span className="px-2 py-0.5 rounded-md bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-300 font-bold">
                          {inactiveQueue.failedCount} falha(s)
                        </span>
                      )}
                    </div>

                    {inactiveQueue.pendingCount > 0 && inactiveQueue.channelReady && (
                      <div className="flex items-center gap-2 text-xs text-gray-600 dark:text-gray-300">
                        <span className="font-mono font-bold text-[#B8860B] dark:text-[#D4AF37]">
                          {countdownSec > 0 ? `Próximo em ${countdownSec}s` : 'Processando...'}
                        </span>
                        <button
                          onClick={handleProcessNextQueueItem}
                          className="p-1.5 rounded-lg hover:bg-gray-200 dark:hover:bg-zinc-700 transition-colors"
                          title="Verificar fila agora"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>

                  {inactiveQueue.pendingItems.length > 0 && (
                    <div className="text-[11px] text-gray-500 dark:text-gray-400">
                      Próximos da fila: {inactiveQueue.pendingItems.slice(0, 4).map((p) => `${p.clientName} (${p.templateLabel || 'Rotativo'})`).join(' • ')}
                      {inactiveQueue.pendingItems.length > 4 ? ` +${inactiveQueue.pendingItems.length - 4}` : ''}
                    </div>
                  )}
                </div>
              )}

              {/* Seleção de Mensagens Pré-Programadas */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <div className="space-y-3">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setInactiveConfig((p) => ({ ...p, templateMode: 'rotate' }))}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                        inactiveConfig.templateMode === 'rotate'
                          ? 'bg-black dark:bg-[#D4AF37] text-white dark:text-black'
                          : 'bg-gray-100 dark:bg-zinc-800 text-gray-600 dark:text-gray-300'
                      }`}
                    >
                      Alternar pré-programadas
                    </button>
                    <button
                      type="button"
                      onClick={() => setInactiveConfig((p) => ({ ...p, templateMode: 'custom' }))}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                        inactiveConfig.templateMode === 'custom'
                          ? 'bg-black dark:bg-[#D4AF37] text-white dark:text-black'
                          : 'bg-gray-100 dark:bg-zinc-800 text-gray-600 dark:text-gray-300'
                      }`}
                    >
                      Personalizar abertura
                    </button>
                  </div>

                  {inactiveConfig.templateMode === 'rotate' ? (
                    <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                      {inactiveTemplates.map((tpl) => {
                        const checked = inactiveConfig.selectedTemplateIds.includes(tpl.id);
                        return (
                          <button
                            key={tpl.id}
                            type="button"
                            onClick={() => toggleTemplateSelection(tpl.id)}
                            className={`w-full text-left p-3 rounded-xl border transition-all flex items-start gap-2.5 ${
                              checked
                                ? 'bg-[#D4AF37]/10 border-[#D4AF37]/60'
                                : 'bg-gray-50/70 dark:bg-zinc-800/40 border-gray-200 dark:border-zinc-800 opacity-70'
                            }`}
                          >
                            {checked ? (
                              <CheckSquare className="w-4 h-4 text-[#B8860B] dark:text-[#D4AF37] flex-shrink-0 mt-0.5" />
                            ) : (
                              <Square className="w-4 h-4 text-gray-400 flex-shrink-0 mt-0.5" />
                            )}
                            <div className="min-w-0">
                              <div className="text-xs font-bold text-gray-900 dark:text-gray-100">{tpl.title}</div>
                              <div className="text-[11px] text-gray-600 dark:text-gray-400 mt-0.5 line-clamp-2">
                                {tpl.introTemplate}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <p className="text-xs text-gray-500 dark:text-gray-400">
                        Use <span className="font-mono font-bold text-gray-800 dark:text-gray-200">{'{{firstName}}'}</span> para o primeiro nome. As opções numéricas de agendamento são adicionadas automaticamente abaixo do seu texto.
                      </p>
                      <textarea
                        rows={4}
                        value={inactiveConfig.customIntroMessage}
                        onChange={(e) =>
                          setInactiveConfig((p) => ({ ...p, customIntroMessage: e.target.value }))
                        }
                        placeholder="Ex: Olá, {{firstName}}! Estamos sentindo sua falta por aqui. Nossa agenda da semana já está aberta!"
                        className="w-full border border-gray-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-gray-900 dark:text-white rounded-xl p-3 text-xs outline-none focus:border-[#D4AF37]"
                      />
                    </div>
                  )}
                </div>

                {/* Preview garantindo que as opções de agendamento SEMPRE acompanham a mensagem */}
                <div className="bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-200/80 dark:border-emerald-900/40 rounded-xl p-4 space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold text-emerald-900 dark:text-emerald-300">
                    <span className="flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4" />
                      Prévia enviada ao cliente (sempre com opções)
                    </span>
                    {inactivePreview?.templateLabel && (
                      <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-900/40">
                        {inactivePreview.templateLabel}
                      </span>
                    )}
                  </div>
                  <pre className="text-[11px] text-gray-800 dark:text-gray-200 whitespace-pre-wrap font-sans leading-relaxed max-h-56 overflow-y-auto">
                    {inactivePreview?.body ||
                      'Olá, Mariana! 😊 Estamos sentindo sua falta!\n\nComo prefere continuar? Responda com o número da opção:\n1️⃣ Agendar horário agora (automático por aqui)\n2️⃣ Ver serviços e valores\n3️⃣ Horário de funcionamento e endereço\n4️⃣ Falar com um atendente'}
                  </pre>
                </div>
              </div>
            </div>

            <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-gray-200 dark:border-zinc-800 shadow-sm p-6">
              {loadingInactive ? (
                <p className="text-gray-500 text-sm animate-pulse">Buscando {terms.clientPlural.toLowerCase()} inativos...</p>
              ) : inactiveClients.length > 0 ? (
                <div className="space-y-3">
                  {inactiveClients.map((client, idx) => {
                    const rawPhone = (client.phone || '').replace(/\D/g, '');
                    const cleanPhone = rawPhone.startsWith('55') ? rawPhone : `55${rawPhone}`;
                    const firstName = String(client.name || 'Cliente').trim().split(/\s+/)[0] || 'Cliente';
                    const introBuilder = FALLBACK_WA_INTROS[idx % FALLBACK_WA_INTROS.length];
                    const msg = `${introBuilder(firstName)}\n\nComo prefere continuar? Responda com o número da opção:\n1️⃣ Agendar horário agora\n2️⃣ Ver ${terms.servicePlural.toLowerCase()} e valores\n3️⃣ Horário de funcionamento e endereço\n4️⃣ Falar com um atendente`;
                    const whatsappUrl = `https://wa.me/${cleanPhone}?text=${encodeURIComponent(msg)}`;

                    return (
                      <div key={client.id || idx} className="flex flex-col sm:flex-row sm:items-center justify-between p-4 bg-red-50/50 dark:bg-red-950/20 border border-red-100 dark:border-red-900/30 rounded-xl gap-4">
                        <div>
                          <div className="font-bold text-red-900 dark:text-red-300 text-sm">{client.name}</div>
                          <div className="text-xs text-red-700/80 dark:text-red-400/80 mt-0.5">
                            Último atendimento: {client.lastDate} {client.lastBarberName ? `com ${client.lastBarberName}` : ''}
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          {inactiveQueue?.channelReady && client.id && (
                            <button
                              type="button"
                              onClick={() => handleDispatchInactive(client.id)}
                              disabled={dispatchingClientId === client.id}
                              className="inline-flex items-center justify-center gap-2 bg-black dark:bg-[#D4AF37] text-white dark:text-black px-4 py-2 rounded-xl text-xs font-bold hover:opacity-90 transition-all whitespace-nowrap active:scale-95 shadow-sm disabled:opacity-50"
                            >
                              <PlayCircle className="w-4 h-4" />
                              {dispatchingClientId === client.id ? 'Enviando...' : 'Enviar via Bot (com opções)'}
                            </button>
                          )}
                          <a 
                            href={whatsappUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center justify-center gap-2 bg-[#25D366] text-white px-4 py-2 rounded-xl text-xs font-bold hover:bg-[#20bd5a] transition-all whitespace-nowrap active:scale-95 shadow-sm"
                          >
                            <MessageCircle className="w-4 h-4" /> Reengajar no WhatsApp
                          </a>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="text-center py-6 text-gray-500 text-sm">
                  Nenhum registro em {terms.clientPlural.toLowerCase()} está inativo há mais de {returnDays} dias no momento.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal Criar Campanha */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="bg-white dark:bg-zinc-900 rounded-2xl w-full max-w-lg overflow-hidden shadow-2xl border border-gray-100 dark:border-zinc-800">
            <div className="p-6 border-b border-gray-100 dark:border-zinc-800 flex justify-between items-center">
              <h2 className="text-xl font-bold font-serif text-gray-900 dark:text-gray-100">Criar Nova Campanha</h2>
              <button onClick={() => setIsModalOpen(false)} className="text-gray-400 hover:text-gray-600">✕</button>
            </div>
            <form onSubmit={handleCreate} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1 uppercase tracking-wider">
                  Nome da Campanha
                </label>
                <input 
                  type="text" 
                  required
                  placeholder="Ex: Promoção Volta às Aulas / Especial do Mês"
                  value={name}
                  onChange={e => setName(e.target.value)}
                  className="w-full border border-gray-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-gray-900 dark:text-white rounded-xl p-3 text-sm outline-none focus:border-[#D4AF37]"
                />
              </div>
              
              <div>
                <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1 uppercase tracking-wider">
                  Mensagem Base
                </label>
                <p className="text-xs text-gray-500 dark:text-gray-400 mb-2">
                  Utilize o marcador <span className="font-mono bg-gray-100 dark:bg-zinc-700 px-1.5 py-0.5 rounded text-red-500 font-bold">(cliente)</span> para substituir dinamicamente pelo nome de cada cliente.
                </p>
                <textarea 
                  required
                  rows={4}
                  value={messageTemplate}
                  onChange={e => setMessageTemplate(e.target.value)}
                  className="w-full border border-gray-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-gray-900 dark:text-white rounded-xl p-3 text-sm outline-none focus:border-[#D4AF37]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1 uppercase tracking-wider">
                  Duração Ativa (Dias)
                </label>
                <input 
                  type="number" 
                  min="1"
                  max="60"
                  required
                  value={daysActive}
                  onChange={e => setDaysActive(Number(e.target.value))}
                  className="w-full border border-gray-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-gray-900 dark:text-white rounded-xl p-3 text-sm outline-none focus:border-[#D4AF37]"
                />
              </div>
              
              <div className="flex gap-3 pt-4">
                <button 
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="flex-1 px-4 py-3 bg-gray-100 dark:bg-zinc-800 text-gray-700 dark:text-gray-300 rounded-xl font-bold text-xs hover:bg-gray-200 dark:hover:bg-zinc-700 transition-colors"
                >
                  Cancelar
                </button>
                <button 
                  type="submit"
                  disabled={loading}
                  className="flex-1 px-4 py-3 bg-black dark:bg-[#D4AF37] text-white dark:text-black rounded-xl font-bold text-xs hover:opacity-90 transition-all disabled:opacity-50"
                >
                  {loading ? 'Salvando...' : 'Salvar Campanha'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteCampaignId)}
        title="Apagar campanha?"
        description="Tem certeza? A campanha será apagada do painel (isso não afeta mensagens já enviadas)."
        confirmLabel="Apagar Campanha"
        loading={deletingCampaign}
        onConfirm={handleConfirmDelete}
        onCancel={() => !deletingCampaign && setDeleteCampaignId(null)}
      />
    </div>
  );
}
