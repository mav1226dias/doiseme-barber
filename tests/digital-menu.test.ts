import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAnotaAiWhatsappMessage,
  buildWhatsappCustomMessageUrl,
  buildWhatsappMenuOrderUrl,
  canAccessDigitalMenuPanel,
  computeDigitalMenuDashboardMetrics,
  computeEstimatedDeliveryWindow,
  createDefaultDigitalMenu,
  createDigitalMenuOrder,
  deleteDigitalMenuOrder,
  deleteMenuCategory,
  deleteMenuItem,
  filterDigitalMenuOrders,
  getDigitalMenuFromConfig,
  getPublicDigitalMenuPayload,
  getPublicDigitalMenuSummary,
  getPublicTrackedOrderPayload,
  parseEstimatedMinutes,
  updateDigitalMenuLayout,
  updateDigitalMenuOrderStatus,
  upsertMenuCategory,
  upsertMenuItem
} from '../src/lib/digitalMenu.js';
import { buildDemoDigitalMenuConfig } from '../src/lib/digitalMenuDemo.js';
import { mergeSettingsPreservingMetadata } from '../src/lib/onboarding.js';
import {
  createStoreOrder,
  updateVirtualStoreLayout,
  upsertStoreProduct
} from '../src/lib/virtualStore.js';
import { nicheDb } from '../src/db/nicheDb.js';

const MOCK_SHOP = {
  id: 'shop-1',
  name: 'Revoada Lanches',
  slug: 'revoada-lanches',
  whatsapp: '11999998888'
};

test('default layout and public summary reflect enabled/open status safely', () => {
  const def = createDefaultDigitalMenu(MOCK_SHOP);
  assert.equal(def.layout.enabled, false);
  assert.equal(def.layout.isOpen, true);
  assert.equal(def.layout.menuName, 'Revoada Lanches');

  let cfg = updateDigitalMenuLayout(
    {},
    { enabled: true, showPublicButton: true, deliveryFee: 7.5, freeDeliveryAbove: 80, minOrderValue: 25 },
    MOCK_SHOP
  );
  const summary = getPublicDigitalMenuSummary(cfg, MOCK_SHOP);
  assert.equal(summary.enabled, true);
  assert.equal(summary.showPublicButton, true);
  assert.equal(summary.isOpen, true);

  cfg = updateDigitalMenuLayout(cfg, { isOpen: false }, MOCK_SHOP);
  assert.equal(getPublicDigitalMenuSummary(cfg, MOCK_SHOP).isOpen, false);
});

test('category and item CRUD + server-side order pricing with promo, addons, delivery fee and validations', () => {
  let cfg = updateDigitalMenuLayout(
    {},
    { enabled: true, isOpen: true, deliveryFee: 8, freeDeliveryAbove: 90, minOrderValue: 25 },
    MOCK_SHOP
  );

  const catRes = upsertMenuCategory(cfg, { name: 'Hambúrgueres', description: 'Na brasa' }, null, MOCK_SHOP);
  cfg = catRes.nextConfig;
  assert.equal(catRes.category.name, 'Hambúrgueres');

  const itemRes = upsertMenuItem(
    cfg,
    {
      name: 'Smash Duplo',
      description: 'Dois blends e cheddar',
      price: 38,
      promoPrice: 32,
      categoryId: catRes.category.id,
      featured: true,
      addonGroups: [
        {
          id: 'grp_ponto',
          title: 'Ponto da carne',
          required: true,
          minSelect: 1,
          maxSelect: 1,
          options: [
            { id: 'opt_ponto', name: 'Ao ponto', price: 0, available: true },
            { id: 'opt_bem', name: 'Bem passado', price: 0, available: true }
          ]
        },
        {
          id: 'grp_extras',
          title: 'Adicionais',
          required: false,
          minSelect: 0,
          maxSelect: 3,
          options: [
            { id: 'opt_bacon', name: 'Bacon crocante', price: 5.5, available: true },
            { id: 'opt_cheddar', name: 'Cheddar extra', price: 4.5, available: true }
          ]
        }
      ]
    },
    null,
    MOCK_SHOP
  );
  cfg = itemRes.nextConfig;
  const burgerId = itemRes.item.id;

  // Rejects missing required addon group
  assert.throws(() => {
    createDigitalMenuOrder(
      cfg,
      {
        customerName: 'Lucas Silva',
        customerPhone: '11988887777',
        fulfillmentType: 'delivery',
        deliveryAddress: { street: 'Rua das Flores', number: '100', neighborhood: 'Centro' },
        paymentMethod: 'pix',
        items: [{ itemId: burgerId, quantity: 1 }]
      },
      MOCK_SHOP
    );
  }, /obrigatórias/i);

  // Calculates promo price + addons + delivery fee on server
  const order1 = createDigitalMenuOrder(
    cfg,
    {
      customerName: 'Lucas Silva',
      customerPhone: '11988887777',
      fulfillmentType: 'delivery',
      deliveryAddress: { street: 'Rua das Flores', number: '100', neighborhood: 'Centro' },
      paymentMethod: 'dinheiro',
      changeFor: 100,
      items: [
        {
          itemId: burgerId,
          quantity: 1,
          selectedAddons: [
            { groupId: 'grp_ponto', optionId: 'opt_ponto', quantity: 1 },
            { groupId: 'grp_extras', optionId: 'opt_bacon', quantity: 2 }
          ],
          notes: 'Sem cebola'
        }
      ]
    },
    MOCK_SHOP,
    '2026-04-10T22:15:00.000Z'
  );
  cfg = order1.nextConfig;

  // 32 (promo) + 2 * 5.50 (bacon) = 43.00 subtotal + 8.00 delivery = 51.00
  assert.equal(order1.order.subtotal, 43);
  assert.equal(order1.order.deliveryFee, 8);
  assert.equal(order1.order.totalAmount, 51);
  assert.equal(order1.order.orderNumber, 'CD-1001');

  // Reaches free delivery above 90 -> deliveryFee = 0
  const order2 = createDigitalMenuOrder(
    cfg,
    {
      customerName: 'Marina Costa',
      customerPhone: '11977776666',
      fulfillmentType: 'delivery',
      deliveryAddress: { street: 'Av Brasil', number: '45', neighborhood: 'Jardins' },
      paymentMethod: 'pix',
      items: [
        {
          itemId: burgerId,
          quantity: 3,
          selectedAddons: [{ groupId: 'grp_ponto', optionId: 'opt_bem', quantity: 1 }]
        }
      ]
    },
    MOCK_SHOP,
    '2026-04-10T23:00:00.000Z'
  );
  cfg = order2.nextConfig;
  assert.equal(order2.order.subtotal, 96);
  assert.equal(order2.order.deliveryFee, 0);
  assert.equal(order2.order.totalAmount, 96);

  // WhatsApp receipt formatting and safe https://wa.me/ URL
  const msg = buildAnotaAiWhatsappMessage(order1.order, 'Revoada Lanches');
  assert.match(msg, /#CD-1001/);
  assert.match(msg, /2x Bacon crocante/);
  assert.match(msg, /Sem cebola/);
  assert.match(msg, /Troco para:/);
  const waUrl = buildWhatsappMenuOrderUrl(order1.order, 'Revoada Lanches', '11999998888');
  assert.ok(waUrl.startsWith('https://wa.me/5511999998888?text='));

  // Order status update & dashboard metrics
  const updated = updateDigitalMenuOrderStatus(cfg, order1.order.id, 'delivered', MOCK_SHOP);
  cfg = updated.nextConfig;
  assert.equal(updated.order.status, 'delivered');

  const menu = getDigitalMenuFromConfig(cfg, MOCK_SHOP);
  const metricsToday = computeDigitalMenuDashboardMetrics(menu.orders, {
    period: 'date',
    date: '2026-04-10',
    referenceDate: '2026-04-10'
  });
  assert.equal(metricsToday.summary.ordersCount, 2);
  assert.equal(metricsToday.summary.totalRevenue, 147);
  assert.equal(metricsToday.summary.deliveryFeesTotal, 8);
  assert.equal(metricsToday.summary.itemsSold, 4);
  assert.equal(metricsToday.topItems[0].itemName, 'Smash Duplo');

  // Delete order, item, and category cleanly
  cfg = deleteDigitalMenuOrder(cfg, order2.order.id, MOCK_SHOP);
  assert.equal(getDigitalMenuFromConfig(cfg, MOCK_SHOP).orders.length, 1);
  cfg = deleteMenuItem(cfg, burgerId, MOCK_SHOP);
  assert.equal(getDigitalMenuFromConfig(cfg, MOCK_SHOP).items.length, 0);
  cfg = deleteMenuCategory(cfg, catRes.category.id, MOCK_SHOP);
  assert.equal(getDigitalMenuFromConfig(cfg, MOCK_SHOP).categories.length, 0);
});

test('closed store rejects public orders while allowing manual admin orders', () => {
  let cfg = updateDigitalMenuLayout({}, { enabled: true, isOpen: false }, MOCK_SHOP);
  const itemRes = upsertMenuItem(cfg, { name: 'Refrigerante Lata', price: 7 }, null, MOCK_SHOP);
  cfg = itemRes.nextConfig;

  assert.throws(() => {
    createDigitalMenuOrder(
      cfg,
      {
        customerName: 'João',
        customerPhone: '11999990000',
        fulfillmentType: 'pickup',
        paymentMethod: 'pix',
        items: [{ itemId: itemRes.item.id, quantity: 1 }]
      },
      MOCK_SHOP
    );
  }, /fechado/i);

  const manual = createDigitalMenuOrder(
    cfg,
    {
      customerName: 'Balcão',
      customerPhone: '',
      fulfillmentType: 'pickup',
      paymentMethod: 'dinheiro',
      source: 'manual',
      items: [{ itemId: itemRes.item.id, quantity: 2 }]
    },
    MOCK_SHOP
  );
  assert.equal(manual.order.totalAmount, 14);
});

test('date filters isolate today, week, month, and specific dates correctly', () => {
  let cfg = updateDigitalMenuLayout({}, { enabled: true, isOpen: true, deliveryFee: 0, minOrderValue: 0 }, MOCK_SHOP);
  const itemRes = upsertMenuItem(cfg, { name: 'Batata Frita', price: 20 }, null, MOCK_SHOP);
  cfg = itemRes.nextConfig;

  const dates = [
    '2026-04-15T20:00:00.000Z', // Wednesday (reference today)
    '2026-04-13T20:00:00.000Z', // Monday (same week)
    '2026-04-02T20:00:00.000Z', // Earlier in April (same month)
    '2026-03-10T20:00:00.000Z'  // Previous month
  ];
  for (const iso of dates) {
    cfg = createDigitalMenuOrder(
      cfg,
      {
        customerName: 'Cliente',
        customerPhone: '11999999999',
        fulfillmentType: 'pickup',
        paymentMethod: 'pix',
        createdAt: iso,
        items: [{ itemId: itemRes.item.id, quantity: 1 }]
      },
      MOCK_SHOP,
      iso
    ).nextConfig;
  }

  const orders = getDigitalMenuFromConfig(cfg, MOCK_SHOP).orders;
  assert.equal(filterDigitalMenuOrders(orders, { period: 'today', referenceDate: '2026-04-15' }).length, 1);
  assert.equal(filterDigitalMenuOrders(orders, { period: 'week', referenceDate: '2026-04-15' }).length, 2);
  assert.equal(filterDigitalMenuOrders(orders, { period: 'month', referenceDate: '2026-04-15' }).length, 3);
  assert.equal(filterDigitalMenuOrders(orders, { period: 'date', date: '2026-03-10', referenceDate: '2026-04-15' }).length, 1);
  assert.equal(filterDigitalMenuOrders(orders, { period: 'all', referenceDate: '2026-04-15' }).length, 4);
});

test('demo seeder is idempotent, preserves custom items on merge, and preserves _digitalMenu across settings merges', () => {
  const seededConfig = buildDemoDigitalMenuConfig({}, MOCK_SHOP);
  const payload = getPublicDigitalMenuPayload(seededConfig, MOCK_SHOP);
  assert.equal(payload.categories.length, 6);
  assert.equal(payload.items.length, 18);
  assert.ok(payload.items.some((it) => it.addonGroups.length >= 2));

  // Add a custom item and re-seed with overwrite: false -> custom item is preserved
  const withCustom = upsertMenuItem(
    seededConfig,
    { name: 'Lanche Especial da Casa', price: 49.9, categoryId: payload.categories[0].id },
    null,
    MOCK_SHOP
  ).nextConfig;
  const reseededConfig = buildDemoDigitalMenuConfig(withCustom, MOCK_SHOP, { overwrite: false });
  const reseededMenu = getDigitalMenuFromConfig(reseededConfig, MOCK_SHOP);
  assert.equal(reseededMenu.categories.length, 6);
  assert.equal(reseededMenu.items.length, 19);
  assert.ok(reseededMenu.items.some((it) => it.name === 'Lanche Especial da Casa'));

  // Overwrite resets to exact 18 demo items
  const overwrittenConfig = buildDemoDigitalMenuConfig(reseededConfig, MOCK_SHOP, { overwrite: true });
  const overwrittenMenu = getDigitalMenuFromConfig(overwrittenConfig, MOCK_SHOP);
  assert.equal(overwrittenMenu.categories.length, 6);
  assert.equal(overwrittenMenu.items.length, 18);

  const merged = mergeSettingsPreservingMetadata(seededConfig, { themeColor: '#000000' });
  assert.equal(getDigitalMenuFromConfig(merged, MOCK_SHOP).items.length, 18);
});

test('Master per-shop and global rollout permissions for Digital Menu', () => {
  assert.equal(
    canAccessDigitalMenuPanel({ role: 'master', barbershopId: 'shop-1', enabledForAll: false, enabledShopIds: [] }),
    true
  );
  assert.equal(
    canAccessDigitalMenuPanel({ role: 'admin', barbershopId: 'shop-2', enabledForAll: false, enabledShopIds: [] }),
    false
  );
  assert.equal(
    canAccessDigitalMenuPanel({ role: 'admin', barbershopId: 'shop-2', enabledForAll: false, enabledShopIds: ['shop-2'] }),
    true
  );
  assert.equal(
    canAccessDigitalMenuPanel({ role: 'admin', barbershopId: 'shop-3', enabledForAll: false, enabledShopIds: ['shop-2'] }),
    false
  );
  assert.equal(
    canAccessDigitalMenuPanel({ role: 'admin', barbershopId: 'shop-3', enabledForAll: true, enabledShopIds: [] }),
    true
  );
  assert.equal(
    canAccessDigitalMenuPanel({ role: 'barber', barbershopId: 'shop-2', enabledForAll: true, enabledShopIds: ['shop-2'] }),
    false
  );
});

test('order tracking computes delivery window, records statusHistory stages, omits PII, and builds WhatsApp URL', () => {
  assert.deepEqual(parseEstimatedMinutes('35-50 min'), { min: 35, max: 50 });
  assert.deepEqual(parseEstimatedMinutes('40 min'), { min: 40, max: 40 });
  assert.deepEqual(parseEstimatedMinutes('1h - 1h30'), { min: 60, max: 90 });

  const win = computeEstimatedDeliveryWindow('2026-04-10T22:00:00.000Z', '30-45 min');
  assert.equal(win.startIso, '2026-04-10T22:30:00.000Z');
  assert.equal(win.endIso, '2026-04-10T22:45:00.000Z');

  let cfg = updateDigitalMenuLayout(
    {},
    { enabled: true, isOpen: true, estimatedDeliveryTime: '30-45 min', deliveryFee: 5, minOrderValue: 0 },
    MOCK_SHOP
  );
  const itemRes = upsertMenuItem(cfg, { name: 'Smash Bacon', price: 32 }, null, MOCK_SHOP);
  cfg = itemRes.nextConfig;

  const created = createDigitalMenuOrder(
    cfg,
    {
      customerName: 'Carlos Eduardo Silva',
      customerPhone: '11999887766',
      fulfillmentType: 'delivery',
      deliveryAddress: { street: 'Rua Secreta', number: '999', neighborhood: 'Centro', complement: 'Apto 12' },
      paymentMethod: 'pix',
      items: [{ itemId: itemRes.item.id, quantity: 1 }]
    },
    MOCK_SHOP,
    '2026-04-10T22:00:00.000Z'
  );
  cfg = created.nextConfig;
  assert.ok(created.order.trackingToken.length >= 16);
  assert.equal(created.order.estimatedDeliveryStart, '2026-04-10T22:30:00.000Z');
  assert.equal(created.order.estimatedDeliveryEnd, '2026-04-10T22:45:00.000Z');

  const s1 = updateDigitalMenuOrderStatus(cfg, created.order.id, 'confirmed', MOCK_SHOP, '2026-04-10T22:03:00.000Z');
  cfg = s1.nextConfig;
  const s2 = updateDigitalMenuOrderStatus(
    cfg,
    created.order.id,
    'preparing',
    MOCK_SHOP,
    '2026-04-10T22:08:00.000Z',
    { estimatedDeliveryTime: '40-55 min' }
  );
  cfg = s2.nextConfig;
  const s3 = updateDigitalMenuOrderStatus(cfg, created.order.id, 'out_for_delivery', MOCK_SHOP, '2026-04-10T22:25:00.000Z');
  cfg = s3.nextConfig;

  assert.equal(s3.order.status, 'out_for_delivery');
  assert.equal(s3.order.statusHistory.confirmed, '2026-04-10T22:03:00.000Z');
  assert.equal(s3.order.statusHistory.preparing, '2026-04-10T22:08:00.000Z');
  assert.equal(s3.order.statusHistory.out_for_delivery, '2026-04-10T22:25:00.000Z');
  assert.equal(s3.order.estimatedDeliveryTime, '40-55 min');
  assert.equal(s3.order.estimatedDeliveryEnd, '2026-04-10T22:55:00.000Z');

  const publicPayload = getPublicTrackedOrderPayload(s3.order);
  assert.equal(publicPayload.customerFirstName, 'Carlos');
  assert.equal(publicPayload.neighborhood, 'Centro');
  assert.equal((publicPayload as any).customerPhone, undefined);
  assert.equal((publicPayload as any).deliveryAddress, undefined);
  assert.equal((publicPayload as any).trackingToken, undefined);

  const customWa = buildWhatsappCustomMessageUrl('11999998888', 'Olá! Qual a previsão?');
  assert.ok(customWa.startsWith('https://wa.me/5511999998888?text='));
});

test('dedicated nicheDb tables persist complete digital menu and virtual store orders with tenant isolation', () => {
  const testShopA = '__test_orders_shop_a__';
  const testShopB = '__test_orders_shop_b__';
  nicheDb.deleteShopData(testShopA);
  nicheDb.deleteShopData(testShopB);

  try {
    // 1. Digital Menu complete order with addons, address, delivery window, statusHistory, and trackingToken
    let menuCfg = updateDigitalMenuLayout(
      {},
      { enabled: true, isOpen: true, estimatedDeliveryTime: '25-40 min', deliveryFee: 6, minOrderValue: 0 },
      MOCK_SHOP
    );
    const itemRes = upsertMenuItem(
      menuCfg,
      {
        name: 'X-Revoada Completo',
        price: 34,
        addonGroups: [
          {
            id: 'grp_extras',
            title: 'Adicionais',
            required: false,
            minSelect: 0,
            maxSelect: 3,
            options: [{ id: 'opt_bacon', name: 'Bacon Crocante', price: 5.5, available: true }]
          }
        ]
      },
      null,
      MOCK_SHOP
    );
    menuCfg = itemRes.nextConfig;

    const createdMenu = createDigitalMenuOrder(
      menuCfg,
      {
        customerName: 'Mariana Souza',
        customerPhone: '11988887777',
        fulfillmentType: 'delivery',
        deliveryAddress: {
          street: 'Av. Paulista',
          number: '1500',
          neighborhood: 'Bela Vista',
          complement: 'Sala 4',
          reference: 'Perto do metrô'
        },
        paymentMethod: 'dinheiro',
        changeFor: 50,
        notes: 'Sem cebola',
        items: [
          {
            itemId: itemRes.item.id,
            quantity: 1,
            selectedAddons: [{ groupId: 'grp_extras', optionId: 'opt_bacon', quantity: 1 }],
            notes: 'Ponto da carne ao ponto'
          }
        ]
      },
      MOCK_SHOP,
      '2026-04-16T21:00:00.000Z'
    );

    nicheDb.upsertDigitalMenuOrder(testShopA, createdMenu.order);

    const savedByShopA = nicheDb.getDigitalMenuOrdersByShop(testShopA);
    assert.equal(savedByShopA.length, 1);
    const reloaded = savedByShopA[0];
    assert.equal(reloaded.orderNumber, createdMenu.order.orderNumber);
    assert.equal(reloaded.trackingToken, createdMenu.order.trackingToken);
    assert.equal(reloaded.customerName, 'Mariana Souza');
    assert.equal(reloaded.deliveryAddress?.street, 'Av. Paulista');
    assert.equal(reloaded.deliveryAddress?.neighborhood, 'Bela Vista');
    assert.equal(reloaded.changeFor, 50);
    assert.equal(reloaded.items.length, 1);
    assert.equal(reloaded.items[0].selectedAddons.length, 1);
    assert.equal(reloaded.items[0].selectedAddons[0].optionName, 'Bacon Crocante');
    assert.equal(reloaded.totalAmount, 45.5);
    assert.equal(reloaded.estimatedDeliveryStart, createdMenu.order.estimatedDeliveryStart);
    assert.equal(reloaded.estimatedDeliveryEnd, createdMenu.order.estimatedDeliveryEnd);

    // Lookup by orderNumber and tenant isolation
    const foundA = nicheDb.getDigitalMenuOrderByNumberOrId(testShopA, createdMenu.order.orderNumber);
    assert.ok(foundA);
    assert.equal(foundA?.id, createdMenu.order.id);
    assert.equal(nicheDb.getDigitalMenuOrderByNumberOrId(testShopB, createdMenu.order.orderNumber), null);
    assert.equal(nicheDb.getDigitalMenuOrdersByShop(testShopB).length, 0);

    // Status update upsert preserves all fields
    const updated = updateDigitalMenuOrderStatus(
      createdMenu.nextConfig,
      createdMenu.order.id,
      'preparing',
      MOCK_SHOP,
      '2026-04-16T21:05:00.000Z'
    );
    nicheDb.upsertDigitalMenuOrder(testShopA, updated.order);
    const afterUpdate = nicheDb.getDigitalMenuOrderByNumberOrId(testShopA, createdMenu.order.id);
    assert.equal(afterUpdate?.status, 'preparing');
    assert.equal(afterUpdate?.statusHistory.preparing, '2026-04-16T21:05:00.000Z');
    assert.equal(afterUpdate?.items[0].selectedAddons[0].optionName, 'Bacon Crocante');

    // Delete respects tenant isolation
    assert.equal(nicheDb.deleteDigitalMenuOrder(testShopB, createdMenu.order.id), false);
    assert.equal(nicheDb.deleteDigitalMenuOrder(testShopA, createdMenu.order.id), true);
    assert.equal(nicheDb.getDigitalMenuOrdersByShop(testShopA).length, 0);

    // 2. Virtual Store complete order persistence
    let storeCfg = updateVirtualStoreLayout({}, { enabled: true }, MOCK_SHOP);
    const prodRes = upsertStoreProduct(storeCfg, { name: 'Pomada Matte', price: 45, stock: 10 }, null, MOCK_SHOP);
    storeCfg = prodRes.nextConfig;
    const createdStore = createStoreOrder(
      storeCfg,
      {
        customerName: 'Lucas Almeida',
        customerPhone: '11977776666',
        customerNotes: 'Retirar hoje à tarde',
        paymentMethod: 'pix',
        source: 'vitrine',
        status: 'pending',
        items: [{ productId: prodRes.product.id, quantity: 2 }]
      },
      MOCK_SHOP
    );
    nicheDb.upsertVirtualStoreOrder(testShopA, createdStore.order);
    const savedStoreOrders = nicheDb.getVirtualStoreOrdersByShop(testShopA);
    assert.equal(savedStoreOrders.length, 1);
    assert.equal(savedStoreOrders[0].orderNumber, createdStore.order.orderNumber);
    assert.equal(savedStoreOrders[0].items.length, 1);
    assert.equal(savedStoreOrders[0].items[0].quantity, 2);
    assert.equal(savedStoreOrders[0].totalAmount, 90);
    assert.equal(nicheDb.getVirtualStoreOrdersByShop(testShopB).length, 0);
    assert.equal(nicheDb.deleteVirtualStoreOrder(testShopA, createdStore.order.id), true);
    assert.equal(nicheDb.getVirtualStoreOrdersByShop(testShopA).length, 0);
  } finally {
    nicheDb.deleteShopData(testShopA);
    nicheDb.deleteShopData(testShopB);
  }
});
