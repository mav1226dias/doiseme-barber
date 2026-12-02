import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import api from '../src/lib/api.js';
import {
  assertValidCommunicationOverview,
  canCreateOfficialMetaChannel,
  communicationApi,
  DEFAULT_QR_TTL_MS,
  extractCommApiError,
  extractPairingCodeFromResult,
  extractQrTtlMsFromResult,
  extractSafeQrDataUrl,
  extractWebhookNoticeFromResult,
  formatPhoneDisplay,
  isValidCommunicationOverview,
  resolveChannelDisplayState,
  resolveProviderTabSummary,
  type CommChannelPublicView,
  type CommPermissions,
  type CommSettings,
  type CommunicationOverview,
  type ProviderOverviewItem,
  type StorageBackendStatus
} from '../src/lib/communicationHub.js';

const basePermissions: CommPermissions = {
  role: 'admin',
  canViewOverview: true,
  canManageSettings: true,
  canManageChannels: true,
  canAcceptRiskNotice: true,
  canManageContacts: true,
  canManageConsentAndOptOut: true,
  canViewConversations: true,
  canHandleHumanTakeover: true,
  canViewEvents: true,
  canViewAuditLogs: true,
  canManageOfficialModuleAccess: false
};

const baseSettings: CommSettings = {
  organization_id: 'org-1',
  timezone: 'America/Sao_Paulo',
  quiet_hours_enabled: false,
  quiet_hours_start: '22:00',
  quiet_hours_end: '08:00',
  max_automated_messages_per_contact_per_day: 3,
  human_takeover_default_pause_minutes: 60,
  allow_staff_takeover: true,
  auto_resume_bot_after_pause: false,
  official_module_enabled: false,
  official_module_status: 'disabled',
  official_module_updated_by: null,
  official_module_updated_at: null,
  created_at: '2026-12-01T10:00:00.000Z',
  updated_at: '2026-12-01T10:00:00.000Z'
};

const readyStorage: StorageBackendStatus = {
  mode: 'supabase',
  isProductionOrVercel: true,
  hasServiceRoleKey: true,
  tables: [{ table: 'comm_channels', ready: true }]
};

const evoConfiguredProvider: ProviderOverviewItem = {
  provider: 'evolution',
  catalog: {
    provider: 'evolution',
    label: 'Evolution API',
    classification: 'Conexão não oficial',
    hasConnectionLicenseFee: false,
    licenseFeeSummary: 'Sem mensalidade adicional de licença.',
    infrastructureAndOperationalCostsNotice: 'Custos de VPS/infraestrutura podem existir.',
    riskDisclaimer: 'Sujeito a banimento.',
    secondaryNumberRecommendation: 'Use número secundário.',
    requiresRiskAcknowledgement: true,
    coexistenceNotice: null,
    requiresOfficialModuleAccess: false
  },
  adapterConfigured: true,
  missingRequirements: [],
  accessEnabled: true
};

const metaDisabledProvider: ProviderOverviewItem = {
  provider: 'meta_cloud',
  catalog: {
    provider: 'meta_cloud',
    label: 'WhatsApp Cloud API Oficial',
    classification: 'API oficial da Meta',
    hasConnectionLicenseFee: true,
    licenseFeeSummary: 'Mensalidade separada das tarifas Meta.',
    infrastructureAndOperationalCostsNotice: 'Sem cobrança nesta etapa.',
    riskDisclaimer: null,
    secondaryNumberRecommendation: null,
    requiresRiskAcknowledgement: false,
    coexistenceNotice: 'Coexistência não garantida para todos os números.',
    requiresOfficialModuleAccess: true
  },
  adapterConfigured: false,
  missingRequirements: ['META_APP_ID', 'META_APP_SECRET'],
  accessEnabled: false,
  officialModuleStatus: 'disabled'
};

function makeChannel(overrides: Partial<CommChannelPublicView> = {}): CommChannelPublicView {
  return {
    id: 'ch-1',
    organization_id: 'org-1',
    provider: 'evolution',
    display_name: 'Secundário',
    phone_e164: '5511988887777',
    status: 'disconnected',
    last_error_code: null,
    last_error_message: null,
    last_checked_at: null,
    external_instance_id: 'inst-1',
    meta_waba_id: null,
    meta_phone_number_id: null,
    coexistence_eligible: null,
    has_credentials: false,
    has_webhook_secret: false,
    risk_ack_accepted_at: null,
    risk_ack_version: null,
    created_at: '2026-12-01T10:00:00.000Z',
    updated_at: '2026-12-01T10:00:00.000Z',
    ...overrides
  };
}

describe('Communication Hub UI Helpers (Stage 2)', () => {
  it('distinguishes "no_channel" from an existing channel with status "disconnected"', () => {
    const emptySummary = resolveProviderTabSummary({
      provider: 'evolution',
      providerInfo: evoConfiguredProvider,
      channels: [],
      storage: readyStorage
    });
    assert.equal(emptySummary.state, 'no_channel');
    assert.equal(emptySummary.label, 'Nenhum canal cadastrado');

    const disconnectedChannel = makeChannel({ status: 'disconnected' });
    const withDisconnectedSummary = resolveProviderTabSummary({
      provider: 'evolution',
      providerInfo: evoConfiguredProvider,
      channels: [disconnectedChannel],
      storage: readyStorage
    });
    assert.equal(withDisconnectedSummary.state, 'disconnected');
    assert.equal(withDisconnectedSummary.label, 'Desconectado');
  });

  it('reports configuration_pending when provider env or Meta module access is missing', () => {
    const metaSummary = resolveProviderTabSummary({
      provider: 'meta_cloud',
      providerInfo: metaDisabledProvider,
      channels: [],
      storage: readyStorage
    });
    assert.equal(metaSummary.state, 'configuration_pending');
    assert.deepEqual(metaSummary.missingRequirements, ['META_APP_ID', 'META_APP_SECRET']);

    const storagePendingSummary = resolveProviderTabSummary({
      provider: 'evolution',
      providerInfo: evoConfiguredProvider,
      channels: [],
      storage: {
        ...readyStorage,
        tables: [{ table: 'comm_channels', ready: false, error: 'PGRST205' }]
      }
    });
    assert.equal(storagePendingSummary.state, 'configuration_pending');
    assert.equal(storagePendingSummary.hasStoragePending, true);
  });

  it('authorizes official Meta channel creation ONLY when backend enables module AND user canManageChannels', () => {
    assert.equal(
      canCreateOfficialMetaChannel({ settings: baseSettings, permissions: basePermissions }),
      false
    );

    // Suspended status must block even if boolean were stale
    assert.equal(
      canCreateOfficialMetaChannel({
        settings: { ...baseSettings, official_module_enabled: true, official_module_status: 'suspended' },
        permissions: basePermissions
      }),
      false
    );

    // Enabled module but barber (canManageChannels: false) must remain blocked
    assert.equal(
      canCreateOfficialMetaChannel({
        settings: { ...baseSettings, official_module_enabled: true, official_module_status: 'enabled' },
        permissions: { ...basePermissions, role: 'barber', canManageChannels: false }
      }),
      false
    );

    // Enabled + admin/master permission -> allowed
    assert.equal(
      canCreateOfficialMetaChannel({
        settings: { ...baseSettings, official_module_enabled: true, official_module_status: 'enabled' },
        permissions: basePermissions
      }),
      true
    );
  });

  it('surfaces real backend connected/error states without faking connection', () => {
    const connected = resolveChannelDisplayState(
      makeChannel({ status: 'connected' }),
      evoConfiguredProvider
    );
    assert.equal(connected.state, 'connected');

    const errored = resolveChannelDisplayState(
      makeChannel({ status: 'error', last_error_code: 'PROVIDER_TIMEOUT' }),
      evoConfiguredProvider
    );
    assert.equal(errored.state, 'error');

    const pendingIntegration = resolveChannelDisplayState(
      makeChannel({ status: 'disconnected', last_error_code: 'ADAPTER_INTEGRATION_PENDING' }),
      evoConfiguredProvider
    );
    assert.equal(pendingIntegration.state, 'disconnected');

    assert.equal(formatPhoneDisplay('5511988887777'), '+55 (11) 98888-7777');
    assert.equal(formatPhoneDisplay(null), 'Não informado');
  });

  it('validates real QR data URLs strictly and renders connecting state honestly (Stage 3)', () => {
    const validPng =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    assert.equal(
      extractSafeQrDataUrl({
        ok: true,
        code: 'EVOLUTION_QR_READY',
        userMessage: 'ok',
        details: { qrBase64: validPng }
      }),
      validPng
    );

    // Reject unsafe or malformed QR payloads
    const unsafeValues = [
      'javascript:alert(1)',
      'data:text/html;base64,PHNjcmlwdD4=',
      'https://evil.example.com/qr.png',
      'data:image/svg+xml;base64,PHN2Zz4=',
      ''
    ];
    for (const unsafe of unsafeValues) {
      assert.equal(
        extractSafeQrDataUrl({
          ok: true,
          code: 'EVOLUTION_QR_READY',
          userMessage: 'ok',
          details: { qrBase64: unsafe }
        }),
        null,
        `Expected unsafe QR value to be rejected: ${unsafe}`
      );
    }

    assert.equal(
      extractPairingCodeFromResult({
        ok: true,
        code: 'EVOLUTION_QR_READY',
        userMessage: 'ok',
        details: { pairingCode: 'ABCD-1234' }
      }),
      'ABCD-1234'
    );

    assert.equal(
      extractWebhookNoticeFromResult({
        ok: true,
        code: 'EVOLUTION_QR_READY',
        userMessage: 'ok',
        details: { webhookNotice: 'Configure URL HTTPS pública.' }
      }),
      'Configure URL HTTPS pública.'
    );

    const connecting = resolveChannelDisplayState(
      makeChannel({ status: 'connecting' }),
      evoConfiguredProvider
    );
    assert.equal(connecting.state, 'connecting');
    assert.equal(connecting.label, 'Aguardando leitura do QR Code');

    // QR TTL extraction bounds
    assert.equal(extractQrTtlMsFromResult(null), DEFAULT_QR_TTL_MS);
    assert.equal(
      extractQrTtlMsFromResult({
        ok: true,
        code: 'EVOLUTION_QR_READY',
        userMessage: 'ok',
        details: { qrTtlSeconds: 45 }
      }),
      45_000
    );
    assert.equal(
      extractQrTtlMsFromResult({
        ok: true,
        code: 'EVOLUTION_QR_READY',
        userMessage: 'ok',
        details: { qrTtlSeconds: 999 }
      }),
      120_000
    );
    assert.equal(
      extractQrTtlMsFromResult({
        ok: true,
        code: 'EVOLUTION_QR_READY',
        userMessage: 'ok',
        details: { qrTtlSeconds: 3 }
      }),
      15_000
    );

    // Nested ProviderActionResult error extraction on 409/502 send-text responses
    const axiosLike409 = {
      isAxiosError: true,
      response: {
        status: 409,
        data: {
          result: {
            ok: false,
            code: 'MESSAGE_TIMEOUT_UNCERTAIN',
            userMessage: 'Entrega incerta por timeout.'
          }
        }
      }
    };
    const extracted = extractCommApiError(axiosLike409, 'Fallback');
    assert.equal(extracted.status, 409);
    assert.equal(extracted.code, 'MESSAGE_TIMEOUT_UNCERTAIN');
    assert.equal(extracted.message, 'Entrega incerta por timeout.');
  });

  it('renders honest Meta Cloud API channel states (Stage 4)', () => {
    const metaEnabledProvider: ProviderOverviewItem = {
      ...metaDisabledProvider,
      adapterConfigured: true,
      missingRequirements: [],
      accessEnabled: true,
      officialModuleStatus: 'enabled'
    };

    const missingPhoneId = resolveChannelDisplayState(
      makeChannel({
        provider: 'meta_cloud',
        external_instance_id: null,
        meta_phone_number_id: null,
        status: 'disconnected'
      }),
      metaEnabledProvider
    );
    assert.equal(missingPhoneId.state, 'configuration_pending');

    const readyDisconnected = resolveChannelDisplayState(
      makeChannel({
        provider: 'meta_cloud',
        external_instance_id: null,
        meta_phone_number_id: '104829104829104',
        has_credentials: true,
        status: 'disconnected'
      }),
      metaEnabledProvider
    );
    assert.equal(readyDisconnected.state, 'disconnected');

    const connected = resolveChannelDisplayState(
      makeChannel({
        provider: 'meta_cloud',
        external_instance_id: null,
        meta_phone_number_id: '104829104829104',
        has_credentials: true,
        status: 'connected'
      }),
      metaEnabledProvider
    );
    assert.equal(connected.state, 'connected');

    const suspended = resolveChannelDisplayState(
      makeChannel({
        provider: 'meta_cloud',
        external_instance_id: null,
        meta_phone_number_id: '104829104829104',
        status: 'suspended'
      }),
      metaEnabledProvider
    );
    assert.equal(suspended.state, 'suspended');
  });

  it('rejects malformed or HTML overview payloads before rendering CommunicationHub', () => {
    const validOverview: CommunicationOverview = {
      organizationId: 'org-1',
      permissions: basePermissions,
      settings: baseSettings,
      encryptionKeyConfigured: true,
      storage: readyStorage,
      providers: [evoConfiguredProvider, metaDisabledProvider],
      channels: [makeChannel()],
      foundationNotice: 'OK'
    };

    assert.equal(isValidCommunicationOverview(validOverview), true);
    assert.deepEqual(assertValidCommunicationOverview(validOverview), validOverview);

    const invalidPayloads: unknown[] = [
      null,
      undefined,
      '<!doctype html><html><body>SPA Fallback</body></html>',
      {},
      { organizationId: 'org-1', channels: [] }, // missing providers
      {
        organizationId: 'org-1',
        permissions: basePermissions,
        settings: baseSettings,
        providers: [evoConfiguredProvider],
        channels: [],
        storage: { mode: 'supabase' } // missing storage.tables
      }
    ];

    for (const payload of invalidPayloads) {
      assert.equal(isValidCommunicationOverview(payload), false);
      assert.throws(
        () => assertValidCommunicationOverview(payload),
        (err: unknown) => {
          const parsed = extractCommApiError(err, 'Fallback');
          assert.equal(parsed.code, 'COMM_INVALID_OVERVIEW_RESPONSE');
          assert.equal(parsed.status, 502);
          return true;
        }
      );
    }

    // resolveProviderTabSummary must also stay resilient if passed undefined arrays at runtime
    const defensiveSummary = resolveProviderTabSummary({
      provider: 'evolution',
      providerInfo: null,
      channels: undefined as unknown as CommChannelPublicView[],
      storage: { mode: 'supabase', isProductionOrVercel: true, hasServiceRoleKey: true, tables: undefined as unknown as StorageBackendStatus['tables'] }
    });
    assert.equal(defensiveSummary.state, 'no_channel');
  });

  it('rejects malformed or HTML 200 responses across communicationApi list, diagnostics, and reconnect calls instead of masking errors', async () => {
    const prevAdapter = api.defaults.adapter;
    const prevLocalStorage = (globalThis as Record<string, unknown>).localStorage;
    (globalThis as Record<string, unknown>).localStorage = {
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {}
    };

    try {
      // Simulate HTML SPA fallback returned with HTTP 200 on list endpoints
      api.defaults.adapter = async (config) => ({
        data: '<!doctype html><html><body>Fallback</body></html>',
        status: 200,
        statusText: 'OK',
        headers: {},
        config
      });

      await assert.rejects(
        () => communicationApi.listContacts(),
        (err: unknown) => {
          const parsed = extractCommApiError(err, 'Fallback');
          assert.equal(parsed.code, 'COMM_INVALID_API_RESPONSE');
          assert.equal(parsed.status, 502);
          return true;
        }
      );

      await assert.rejects(
        () => communicationApi.listConversations(),
        (err: unknown) => {
          assert.equal(extractCommApiError(err, 'Fallback').code, 'COMM_INVALID_API_RESPONSE');
          return true;
        }
      );

      await assert.rejects(
        () => communicationApi.listMessages('conv-1'),
        (err: unknown) => {
          assert.equal(extractCommApiError(err, 'Fallback').code, 'COMM_INVALID_API_RESPONSE');
          return true;
        }
      );

      await assert.rejects(
        () => communicationApi.diagnoseChannel('ch-1'),
        (err: unknown) => {
          assert.equal(extractCommApiError(err, 'Fallback').code, 'COMM_INVALID_API_RESPONSE');
          return true;
        }
      );

      // Simulate valid reload after transient failure
      let attempt = 0;
      const validOverview: CommunicationOverview = {
        organizationId: 'org-1',
        permissions: basePermissions,
        settings: baseSettings,
        encryptionKeyConfigured: true,
        storage: readyStorage,
        providers: [evoConfiguredProvider],
        channels: [makeChannel()],
        foundationNotice: 'OK'
      };
      api.defaults.adapter = async (config) => {
        attempt += 1;
        if (attempt === 1) {
          const response = {
            data: { error: 'Migração pendente no Supabase.', code: 'COMM_MIGRATION_REQUIRED' },
            status: 503,
            statusText: 'Service Unavailable',
            headers: {},
            config
          };
          const err = new Error('Request failed with status code 503') as Error & {
            isAxiosError: boolean;
            response: typeof response;
          };
          err.isAxiosError = true;
          err.response = response;
          throw err;
        }
        return {
          data: validOverview,
          status: 200,
          statusText: 'OK',
          headers: {},
          config
        };
      };

      await assert.rejects(
        () => communicationApi.fetchOverview(),
        (err: unknown) => {
          const parsed = extractCommApiError(err, 'Fallback');
          assert.equal(parsed.code, 'COMM_MIGRATION_REQUIRED');
          assert.equal(parsed.status, 503);
          return true;
        }
      );

      const reloaded = await communicationApi.fetchOverview();
      assert.equal(reloaded.organizationId, 'org-1');
      assert.equal(reloaded.channels.length, 1);

      // Valid diagnoseChannel and reconnectChannel contract responses
      api.defaults.adapter = async (config) => {
        if (config.url?.endsWith('/diagnose')) {
          return {
            data: {
              diagnostics: {
                channelId: 'ch-1',
                provider: 'evolution',
                checkedAt: '2026-12-02T10:00:00.000Z',
                overallStatus: 'healthy',
                instanceName: 'comm_org1_ch1',
                channelStatus: 'connected',
                liveState: 'open',
                webhookReady: true,
                checks: [
                  {
                    key: 'backend_config',
                    label: 'Configuração',
                    status: 'ok',
                    message: 'OK'
                  }
                ],
                recommendedAction: 'Tudo certo.'
              }
            },
            status: 200,
            statusText: 'OK',
            headers: {},
            config
          };
        }
        return {
          data: {
            result: { ok: true, code: 'EVOLUTION_RECONNECTED', userMessage: 'Reconectado' },
            channel: makeChannel({ status: 'connected' })
          },
          status: 200,
          statusText: 'OK',
          headers: {},
          config
        };
      };

      const diag = await communicationApi.diagnoseChannel('ch-1');
      assert.equal(diag.overallStatus, 'healthy');
      assert.equal(diag.checks.length, 1);

      const reconnected = await communicationApi.reconnectChannel('ch-1');
      assert.equal(reconnected.result.ok, true);
      assert.equal(reconnected.channel.status, 'connected');
    } finally {
      api.defaults.adapter = prevAdapter;
      if (prevLocalStorage === undefined) {
        delete (globalThis as Record<string, unknown>).localStorage;
      } else {
        (globalThis as Record<string, unknown>).localStorage = prevLocalStorage;
      }
    }
  });
});
