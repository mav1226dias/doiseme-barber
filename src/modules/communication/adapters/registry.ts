import type { CommProvider, CommunicationProviderAdapter } from '../types.js';
import { evolutionV2Adapter } from './evolutionAdapter.js';
import { metaCloudOfficialAdapter } from './metaCloudAdapter.js';

const adapterMap = new Map<CommProvider, CommunicationProviderAdapter>([
  ['evolution', evolutionV2Adapter],
  ['meta_cloud', metaCloudOfficialAdapter]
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
