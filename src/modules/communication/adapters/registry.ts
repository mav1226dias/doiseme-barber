import type {
  CommChannelRecord,
  CommProvider,
  CommunicationProviderAdapter,
  ProviderActionResult
} from '../types.js';
import { formatUserFriendlyCommError } from '../core/providerCatalog.js';
import { evolutionV2Adapter } from './evolutionAdapter.js';

function foundationSendBlocked(provider: CommProvider): ProviderActionResult {
  const err = formatUserFriendlyCommError('SEND_NOT_ENABLED_IN_FOUNDATION');
  return {
    ok: false,
    code: err.code,
    userMessage: err.message,
    details: { provider, stage: 'foundation' }
  };
}

/**
 * Foundation adapter for Meta WhatsApp Cloud API (official).
 * Real Embedded Signup, webhook HMAC verification, and messaging are implemented in Stage 4 (Prompt 5).
 */
const metaCloudFoundationAdapter: CommunicationProviderAdapter = {
  provider: 'meta_cloud',
  isOfficial: true,

  async getReadiness() {
    const missing: string[] = [];
    if (!String(process.env.META_APP_ID || '').trim()) missing.push('META_APP_ID');
    if (!String(process.env.META_APP_SECRET || '').trim()) missing.push('META_APP_SECRET');
    if (!String(process.env.META_WEBHOOK_VERIFY_TOKEN || '').trim()) {
      missing.push('META_WEBHOOK_VERIFY_TOKEN');
    }
    if (!String(process.env.META_GRAPH_API_VERSION || '').trim()) {
      missing.push('META_GRAPH_API_VERSION');
    }
    return {
      configured: missing.length === 0,
      missingRequirements: missing
    };
  },

  async initiateConnection(channel: CommChannelRecord): Promise<ProviderActionResult> {
    const readiness = await this.getReadiness();
    if (!readiness.configured) {
      return {
        ok: false,
        code: 'META_CONFIG_INCOMPLETE',
        userMessage: `Configuração externa da Meta pendente no servidor: ${readiness.missingRequirements.join(', ')}.`,
        status: 'disconnected',
        details: { missingRequirements: readiness.missingRequirements }
      };
    }
    return {
      ok: false,
      code: 'ADAPTER_INTEGRATION_PENDING',
      userMessage:
        'O fluxo oficial de onboarding/Embedded Signup da Meta será habilitado na Etapa 4.',
      status: channel.status
    };
  },

  async checkConnectionStatus(channel: CommChannelRecord): Promise<ProviderActionResult> {
    return {
      ok: false,
      code: 'ADAPTER_INTEGRATION_PENDING',
      userMessage:
        'A verificação ativa do adaptador WhatsApp Cloud API oficial será habilitada na Etapa 4.',
      status: channel.status
    };
  },

  async disconnect(channel: CommChannelRecord): Promise<ProviderActionResult> {
    return {
      ok: true,
      code: 'LOCAL_STATE_DISCONNECTED',
      userMessage: 'Canal oficial marcado como desconectado na fundação da Central.',
      status: 'disconnected',
      details: { channelId: channel.id }
    };
  },

  async sendText() {
    return foundationSendBlocked('meta_cloud');
  },

  async sendTemplate() {
    return foundationSendBlocked('meta_cloud');
  }
};

const adapterMap = new Map<CommProvider, CommunicationProviderAdapter>([
  ['evolution', evolutionV2Adapter],
  ['meta_cloud', metaCloudFoundationAdapter]
]);

export function getProviderAdapter(provider: CommProvider): CommunicationProviderAdapter {
  const adapter = adapterMap.get(provider);
  if (!adapter) {
    throw new Error(`Adaptador de comunicação desconhecido: ${provider}`);
  }
  return adapter;
}

export function registerProviderAdapter(adapter: CommunicationProviderAdapter): void {
  adapterMap.set(adapter.provider, adapter);
}

export function listRegisteredProviders(): CommProvider[] {
  return Array.from(adapterMap.keys());
}
