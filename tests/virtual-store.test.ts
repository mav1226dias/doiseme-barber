import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_STORE_BUTTON_LABEL,
  adjustStoreProductStock,
  canAccessVirtualStorePanel,
  computeStoreDashboardMetrics,
  createStoreOrder,
  deleteStoreCategory,
  deleteStoreOrder,
  deleteStoreProduct,
  filterStoreOrders,
  getPublicStoreSummary,
  getPublicStorefrontPayload,
  getVirtualStoreFromConfig,
  parseVirtualStoreEnabledShops,
  parseVirtualStoreRolloutFlag,
  updateStoreOrderStatus,
  updateVirtualStoreLayout,
  upsertStoreCategory,
  upsertStoreProduct
} from '../src/lib/virtualStore.js';
import {
  applyOnboardingPatch,
  mergeSettingsPreservingMetadata
} from '../src/lib/onboarding.js';

const mockShop = {
  id: 'shop-master-1',
  name: 'Studio Doiseme',
  slug: 'studio-doiseme',
  primary_color: '#D4AF37',
  whatsapp: '11999998888'
};

describe('Loja Virtual — Configuração de Layout e Botão Opcional Público', () => {
  it('inicia desativada por padrão com rótulo "Acessar a loja virtual"', () => {
    const store = getVirtualStoreFromConfig({}, mockShop);
    assert.equal(store.layout.enabled, false);
    assert.equal(store.layout.showPublicButton, false);
    assert.equal(store.layout.buttonLabel, DEFAULT_STORE_BUTTON_LABEL);

    const summary = getPublicStoreSummary({}, mockShop);
    assert.equal(summary.enabled, false);
    assert.equal(summary.showPublicButton, false);
  });

  it('salva logo, banner, cores e controla exibição opcional do botão na página pública', () => {
    let rawConfig: Record<string, any> = {};
    rawConfig = updateVirtualStoreLayout(
      rawConfig,
      {
        enabled: true,
        showPublicButton: true,
        buttonLabel: 'Acessar a loja virtual',
        storeName: 'Loja Oficial Doiseme',
        logoUrl: '/uploads/logo-loja.png',
        bannerUrl: '/uploads/banner-loja.jpg',
        primaryColor: '#10b981',
        backgroundColor: '#0f172a',
        surfaceColor: '#1e293b',
        textColor: '#f8fafc'
      },
      mockShop
    );

    const store = getVirtualStoreFromConfig(rawConfig, mockShop);
    assert.equal(store.layout.enabled, true);
    assert.equal(store.layout.showPublicButton, true);
    assert.equal(store.layout.logoUrl, '/uploads/logo-loja.png');
    assert.equal(store.layout.primaryColor, '#10B981');
    assert.equal(store.layout.backgroundColor, '#0F172A');

    const summary = getPublicStoreSummary(rawConfig, mockShop);
    assert.equal(summary.showPublicButton, true);
    assert.equal(summary.buttonLabel, 'Acessar a loja virtual');

    // Desativar botão opcional mantém a loja ativa mas oculta o botão da página pública
    rawConfig = updateVirtualStoreLayout(rawConfig, { showPublicButton: false }, mockShop);
    const summaryNoBtn = getPublicStoreSummary(rawConfig, mockShop);
    assert.equal(summaryNoBtn.enabled, true);
    assert.equal(summaryNoBtn.showPublicButton, false);
  });
});

describe('Loja Virtual — Categorias com foto e Produtos com estoque/valores', () => {
  it('cadastra categoria com foto visual, vincula produto completo e preserva produto ao excluir categoria', () => {
    let rawConfig: Record<string, any> = {};

    const catRes = upsertStoreCategory(
      rawConfig,
      {
        name: 'Cuidados Capilares',
        description: 'Linha profissional para manutenção em casa',
        imageUrl: '/uploads/cat-capilar.webp'
      },
      null,
      mockShop
    );
    rawConfig = catRes.nextConfig;
    assert.equal(catRes.category.name, 'Cuidados Capilares');
    assert.equal(catRes.category.imageUrl, '/uploads/cat-capilar.webp');

    const prodRes = upsertStoreProduct(
      rawConfig,
      {
        name: 'Pomada Matte 100g',
        description: 'Fixação seca de longa duração',
        price: 59.9,
        stock: 12,
        imageUrl: '/uploads/pomada.jpg',
        categoryId: catRes.category.id
      },
      null,
      mockShop
    );
    rawConfig = prodRes.nextConfig;
    assert.equal(prodRes.product.name, 'Pomada Matte 100g');
    assert.equal(prodRes.product.price, 59.9);
    assert.equal(prodRes.product.stock, 12);
    assert.equal(prodRes.product.imageUrl, '/uploads/pomada.jpg');
    assert.equal(prodRes.product.categoryId, catRes.category.id);

    // Ajuste rápido de estoque não fica negativo
    rawConfig = adjustStoreProductStock(rawConfig, prodRes.product.id, -5, mockShop).nextConfig;
    assert.equal(getVirtualStoreFromConfig(rawConfig, mockShop).products[0].stock, 7);

    rawConfig = adjustStoreProductStock(rawConfig, prodRes.product.id, -99, mockShop).nextConfig;
    assert.equal(getVirtualStoreFromConfig(rawConfig, mockShop).products[0].stock, 0);

    // Excluir categoria desvincula produto sem apagá-lo
    rawConfig = deleteStoreCategory(rawConfig, catRes.category.id, mockShop);
    const afterDelCat = getVirtualStoreFromConfig(rawConfig, mockShop);
    assert.equal(afterDelCat.categories.length, 0);
    assert.equal(afterDelCat.products.length, 1);
    assert.equal(afterDelCat.products[0].categoryId, null);

    // Excluir produto
    rawConfig = deleteStoreProduct(rawConfig, prodRes.product.id, mockShop);
    assert.equal(getVirtualStoreFromConfig(rawConfig, mockShop).products.length, 0);
  });

  it('rejeita preço negativo ou estoque inválido', () => {
    assert.throws(() =>
      upsertStoreProduct({}, { name: 'Item', price: -10, stock: 5 }, null, mockShop)
    );
    assert.throws(() =>
      upsertStoreProduct({}, { name: 'Item', price: 20, stock: -1 }, null, mockShop)
    );
    assert.throws(() =>
      upsertStoreProduct({}, { name: 'Item', price: 20, stock: 2.5 }, null, mockShop)
    );
  });

  it('preserva _virtualStore ao salvar horários ou atualizar onboarding', () => {
    let rawConfig: Record<string, any> = {};
    rawConfig = updateVirtualStoreLayout(rawConfig, { enabled: true, showPublicButton: true }, mockShop);
    rawConfig = upsertStoreProduct(
      rawConfig,
      { name: 'Óleo para Barba', description: 'Hidratação intensa', price: 45, stock: 8, imageUrl: '/uploads/oleo.png' },
      null,
      mockShop
    ).nextConfig;

    // Salvar horários em /api/admin/settings não pode apagar _virtualStore
    rawConfig = mergeSettingsPreservingMetadata(rawConfig, {
      monday: { open: '09:00', close: '19:00', isClosed: false }
    });
    // Atualizar onboarding também não pode apagar _virtualStore
    rawConfig = applyOnboardingPatch(rawConfig, { nicheConfirmed: true });

    const payload = getPublicStorefrontPayload(rawConfig, mockShop);
    assert.equal(payload.layout.enabled, true);
    assert.equal(payload.products.length, 1);
    assert.equal(payload.products[0].name, 'Óleo para Barba');
  });
});

describe('Loja Virtual — Liberação pelo Painel Master por estabelecimento específico', () => {
  it('interpreta flag global e lista de estabelecimentos liberados com segurança', () => {
    assert.equal(parseVirtualStoreRolloutFlag(null), false);
    assert.equal(parseVirtualStoreRolloutFlag('false'), false);
    assert.equal(parseVirtualStoreRolloutFlag('true'), true);

    assert.deepEqual(parseVirtualStoreEnabledShops(null), []);
    assert.deepEqual(parseVirtualStoreEnabledShops('invalido'), []);
    assert.deepEqual(
      parseVirtualStoreEnabledShops(JSON.stringify(['shop-2', 'shop-5', 'shop-2', ''])),
      ['shop-2', 'shop-5']
    );
  });

  it('libera acesso apenas aos estabelecimentos escolhidos (e sempre ao Master)', () => {
    const enabledShopIds = ['shop-2'];

    // Master sempre acessa
    assert.equal(
      canAccessVirtualStorePanel({ role: 'master', barbershopId: 'shop-1', enabledForAll: false, enabledShopIds }),
      true
    );

    // Estabelecimento específico liberado acessa
    assert.equal(
      canAccessVirtualStorePanel({ role: 'admin', barbershopId: 'shop-2', enabledForAll: false, enabledShopIds }),
      true
    );

    // Outro estabelecimento não listado continua bloqueado
    assert.equal(
      canAccessVirtualStorePanel({ role: 'admin', barbershopId: 'shop-3', enabledForAll: false, enabledShopIds }),
      false
    );

    // Profissional (barber) nunca acessa mesmo que o estabelecimento esteja liberado
    assert.equal(
      canAccessVirtualStorePanel({ role: 'barber', barbershopId: 'shop-2', enabledForAll: false, enabledShopIds }),
      false
    );

    // Liberação global opcional libera outros admins
    assert.equal(
      canAccessVirtualStorePanel({ role: 'admin', barbershopId: 'shop-3', enabledForAll: true, enabledShopIds: [] }),
      true
    );
  });
});

describe('Loja Virtual — Privacidade de estoque na vitrine, Pedidos e Dashboard', () => {
  it('oculta quantidade numérica de estoque na vitrine e expõe apenas disponibilidade (inStock)', () => {
    let rawConfig: Record<string, any> = updateVirtualStoreLayout({}, { enabled: true }, mockShop);
    rawConfig = upsertStoreProduct(
      rawConfig,
      { name: 'Pomada Matte', price: 50, stock: 14 },
      null,
      mockShop
    ).nextConfig;
    rawConfig = upsertStoreProduct(
      rawConfig,
      { name: 'Balm Esgotado', price: 42, stock: 0 },
      null,
      mockShop
    ).nextConfig;

    const payload = getPublicStorefrontPayload(rawConfig, mockShop);
    assert.equal(payload.products.length, 2);
    const available = payload.products.find((p) => p.name === 'Pomada Matte') as any;
    const soldOut = payload.products.find((p) => p.name === 'Balm Esgotado') as any;

    assert.equal(available.inStock, true);
    assert.equal(available.stock, undefined);
    assert.equal(soldOut.inStock, false);
    assert.equal(soldOut.stock, undefined);
  });

  it('registra pedidos, deduz estoque, restaura ao cancelar e calcula gráficos por hoje, semana, mês e data específica', () => {
    let rawConfig: Record<string, any> = updateVirtualStoreLayout({}, { enabled: true }, mockShop);
    const catBarba = upsertStoreCategory(rawConfig, { name: 'Barba' }, null, mockShop);
    rawConfig = catBarba.nextConfig;
    const catVest = upsertStoreCategory(rawConfig, { name: 'Vestuário' }, null, mockShop);
    rawConfig = catVest.nextConfig;

    const prod1 = upsertStoreProduct(
      rawConfig,
      { name: 'Óleo de Barba', price: 60, stock: 10, categoryId: catBarba.category.id },
      null,
      mockShop
    );
    rawConfig = prod1.nextConfig;

    const prod2 = upsertStoreProduct(
      rawConfig,
      { name: 'Camiseta Heavy', price: 120, stock: 5, categoryId: catVest.category.id },
      null,
      mockShop
    );
    rawConfig = prod2.nextConfig;

    // Pedido de hoje (quarta-feira 2026-11-18)
    const ordToday = createStoreOrder(
      rawConfig,
      {
        customerName: 'Lucas Silva',
        customerPhone: '11988887777',
        paymentMethod: 'pix',
        status: 'paid',
        createdAt: '2026-11-18T14:30:00-03:00',
        items: [{ productId: prod1.product.id, quantity: 2 }]
      },
      mockShop
    );
    rawConfig = ordToday.nextConfig;
    assert.equal(ordToday.order.orderNumber, 'LJ-1001');
    assert.equal(ordToday.order.totalAmount, 120);
    assert.equal(
      getVirtualStoreFromConfig(rawConfig, mockShop).products.find((p) => p.id === prod1.product.id)?.stock,
      8
    );

    // Pedido da mesma semana (segunda-feira 2026-11-16)
    const ordWeek = createStoreOrder(
      rawConfig,
      {
        customerName: 'Pedro Souza',
        paymentMethod: 'cartao',
        status: 'pending',
        createdAt: '2026-11-16T11:00:00-03:00',
        items: [{ productId: prod2.product.id, quantity: 1 }]
      },
      mockShop
    );
    rawConfig = ordWeek.nextConfig;

    // Pedido do mesmo mês, semana anterior (2026-11-05)
    const ordMonth = createStoreOrder(
      rawConfig,
      {
        customerName: 'Marcos Lima',
        paymentMethod: 'whatsapp',
        status: 'delivered',
        createdAt: '2026-11-05T16:15:00-03:00',
        items: [{ productId: prod1.product.id, quantity: 1 }]
      },
      mockShop
    );
    rawConfig = ordMonth.nextConfig;

    // Cancelar pedido da semana restaura estoque e exclui do faturamento válido
    rawConfig = updateStoreOrderStatus(rawConfig, ordWeek.order.id, 'cancelled', mockShop).nextConfig;
    assert.equal(
      getVirtualStoreFromConfig(rawConfig, mockShop).products.find((p) => p.id === prod2.product.id)?.stock,
      5
    );

    // Reativar pedido da semana deduz estoque novamente
    rawConfig = updateStoreOrderStatus(rawConfig, ordWeek.order.id, 'confirmed', mockShop).nextConfig;
    assert.equal(
      getVirtualStoreFromConfig(rawConfig, mockShop).products.find((p) => p.id === prod2.product.id)?.stock,
      4
    );

    const allOrders = getVirtualStoreFromConfig(rawConfig, mockShop).orders;
    const refDate = '2026-11-18';

    // Filtro: Hoje
    const todayOrders = filterStoreOrders(allOrders, { period: 'today', referenceDate: refDate });
    assert.equal(todayOrders.length, 1);
    assert.equal(todayOrders[0].customerName, 'Lucas Silva');

    // Filtro: Esta semana (seg 16 a dom 22)
    const weekOrders = filterStoreOrders(allOrders, { period: 'week', referenceDate: refDate });
    assert.equal(weekOrders.length, 2);

    // Filtro: Este mês (novembro 2026)
    const monthOrders = filterStoreOrders(allOrders, { period: 'month', referenceDate: refDate });
    assert.equal(monthOrders.length, 3);

    // Filtro: Data específica (2026-11-05)
    const specificOrders = filterStoreOrders(allOrders, {
      period: 'date',
      date: '2026-11-05',
      referenceDate: refDate
    });
    assert.equal(specificOrders.length, 1);
    assert.equal(specificOrders[0].customerName, 'Marcos Lima');

    // Métricas e séries do dashboard no mês
    const monthMetrics = computeStoreDashboardMetrics(allOrders, {
      period: 'month',
      referenceDate: refDate
    });
    assert.equal(monthMetrics.summary.ordersCount, 3);
    assert.equal(monthMetrics.summary.totalRevenue, 300); // 120 + 120 + 60
    assert.equal(monthMetrics.summary.paidRevenue, 180); // paid 120 + delivered 60
    assert.equal(monthMetrics.summary.pendingRevenue, 120); // confirmed 120
    assert.equal(monthMetrics.summary.averageTicket, 100);
    assert.equal(monthMetrics.categoryBreakdown.length, 2);
    assert.equal(monthMetrics.revenueSeries.length, 30); // Novembro tem 30 dias

    // Exclusão de pedido
    rawConfig = deleteStoreOrder(rawConfig, ordMonth.order.id, mockShop);
    assert.equal(getVirtualStoreFromConfig(rawConfig, mockShop).orders.length, 2);
  });
});


