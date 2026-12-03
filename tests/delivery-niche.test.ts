import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DELIVERY_SEGMENT_ID,
  SEGMENTS,
  canAssignDeliverySegment,
  getSegment,
  getSelectableSegmentsForUser,
  isDeliverySegment
} from '../src/lib/segments.js';
import {
  canAccessDigitalMenuPanel,
  getDigitalMenuFromConfig
} from '../src/lib/digitalMenu.js';
import { buildDemoDigitalMenuConfig } from '../src/lib/digitalMenuDemo.js';
import { computeOnboardingSnapshot } from '../src/lib/onboarding.js';
import { getHomePathForRole, getLoginPathForSegment } from '../src/lib/auth.js';

test('Delivery segment e aliases são resolvidos corretamente sem quebrar nichos existentes', () => {
  assert.ok(SEGMENTS[DELIVERY_SEGMENT_ID]);
  assert.equal(getSegment('delivery').id, 'delivery');
  assert.equal(getSegment('delivery').category, 'food');
  assert.equal(getSegment('restaurante').id, 'delivery');
  assert.equal(getSegment('hamburgueria').id, 'delivery');
  assert.equal(getSegment('pizzaria').id, 'delivery');
  assert.equal(getSegment('lanchonete').id, 'delivery');
  assert.equal(getSegment('acaiteria').id, 'delivery');
  assert.equal(getSegment('cardápio').id, 'delivery');

  assert.equal(isDeliverySegment('delivery'), true);
  assert.equal(isDeliverySegment('pizzaria'), true);
  assert.equal(isDeliverySegment('barbershop'), false);
  assert.equal(isDeliverySegment(null), false);
});

test('canAccessDigitalMenuPanel libera automaticamente para nicho delivery e preserva bloqueio nos outros nichos', () => {
  assert.equal(
    canAccessDigitalMenuPanel({
      role: 'admin',
      barbershopId: 'shop-del-1',
      segment: 'delivery',
      enabledForAll: false,
      enabledShopIds: []
    }),
    true
  );

  assert.equal(
    canAccessDigitalMenuPanel({
      role: 'barber',
      barbershopId: 'shop-del-1',
      segment: 'delivery',
      enabledForAll: true,
      enabledShopIds: ['shop-del-1']
    }),
    false
  );

  assert.equal(
    canAccessDigitalMenuPanel({
      role: 'admin',
      barbershopId: 'shop-barber-1',
      segment: 'barbershop',
      enabledForAll: false,
      enabledShopIds: []
    }),
    false
  );

  assert.equal(
    canAccessDigitalMenuPanel({
      role: 'admin',
      barbershopId: 'shop-barber-1',
      segment: 'barbershop',
      enabledForAll: false,
      enabledShopIds: ['shop-barber-1']
    }),
    true
  );
});

test('Cadastro inicial de Delivery gera cardápio ativo e onboarding aponta para Cardápio Digital', () => {
  const shop = {
    id: 'shop-delivery-new',
    name: 'Brasa Burger Delivery',
    slug: 'brasa-burger',
    segment: 'delivery',
    whatsapp: '11988887777',
    primary_color: '#EA580C'
  };

  const config = buildDemoDigitalMenuConfig(
    {
      _onboarding: {
        status: 'completed',
        completedSteps: ['niche', 'hours', 'public_link'],
        skippedSteps: [],
        nicheConfirmed: true,
        publicLinkReviewed: true
      },
      _scheduleConfirmed: true,
      _shareConfirmed: true
    },
    shop,
    { overwrite: true }
  );

  const menu = getDigitalMenuFromConfig(config, shop);
  assert.equal(menu.layout.enabled, true);
  assert.equal(menu.layout.isOpen, true);
  assert.ok(menu.categories.length > 0);
  assert.ok(menu.items.length > 0);

  const snapshot = computeOnboardingSnapshot({
    shop,
    rawConfig: config,
    activeServicesCount: 0,
    activeProfessionalsCount: 0
  });

  assert.equal(snapshot.segmentId, 'delivery');
  assert.equal(snapshot.readiness.hasServices, true);
  assert.equal(snapshot.readiness.hasProfessionals, true);
  assert.equal(snapshot.readiness.bookingReady, true);
  const menuStep = snapshot.steps.find((s) => s.id === 'services');
  assert.equal(menuStep?.path, '/admin/cardapio/itens');
});

test('Roteamento pós-login e logout separa Delivery (/admin/cardapio/dashboard e /delivery/login) dos demais nichos', () => {
  assert.equal(getHomePathForRole('admin', 'delivery'), '/admin/cardapio/dashboard');
  assert.equal(getHomePathForRole('admin', 'barbershop'), '/admin');
  assert.equal(getHomePathForRole('master', 'delivery'), '/admin');
  assert.equal(getHomePathForRole('barber', 'delivery'), '/admin/agenda');

  assert.equal(getLoginPathForSegment('delivery'), '/delivery/login');
  assert.equal(getLoginPathForSegment('pizzaria'), '/delivery/login');
  assert.equal(getLoginPathForSegment('barbershop'), '/admin/login');
});

test('Perfil Delivery fica bloqueado para outros nichos e liberado apenas para Painel Master e perfis criados como Delivery', () => {
  // Não-delivery tentando migrar para delivery ou aliases -> bloqueado
  for (const alias of ['delivery', 'pizzaria', 'restaurante', 'hamburgueria', 'cardápio', 'food']) {
    const res = canAssignDeliverySegment({
      role: 'admin',
      isMaster: false,
      currentSegment: 'barbershop',
      targetSegment: alias
    });
    assert.equal(res.allowed, false, `Alias "${alias}" deveria ser bloqueado para admin não-delivery`);
    assert.ok(res.reason && res.reason.length > 0);
  }

  // Profissional (barber) tentando mudar para delivery -> bloqueado
  assert.equal(
    canAssignDeliverySegment({
      role: 'barber',
      isMaster: false,
      currentSegment: 'barbershop',
      targetSegment: 'delivery'
    }).allowed,
    false
  );

  // Role master sem isMaster autorizado (spoof) -> bloqueado
  assert.equal(
    canAssignDeliverySegment({
      role: 'master',
      isMaster: false,
      currentSegment: 'barbershop',
      targetSegment: 'delivery'
    }).allowed,
    false
  );

  // Perfil criado como delivery salvando seus dados normalmente (sem trocar nicho) -> liberado
  assert.equal(
    canAssignDeliverySegment({
      role: 'admin',
      isMaster: false,
      currentSegment: 'delivery',
      targetSegment: 'delivery'
    }).allowed,
    true
  );
  assert.equal(
    canAssignDeliverySegment({
      role: 'admin',
      isMaster: false,
      currentSegment: 'delivery',
      targetSegment: undefined
    }).allowed,
    true
  );

  // Perfil delivery não-master tentando trocar para outro nicho sem Master -> bloqueado
  assert.equal(
    canAssignDeliverySegment({
      role: 'admin',
      isMaster: false,
      currentSegment: 'delivery',
      targetSegment: 'barbershop'
    }).allowed,
    false
  );

  // Painel Master pode converter qualquer conta para Delivery ou de volta
  assert.equal(
    canAssignDeliverySegment({
      role: 'master',
      isMaster: true,
      currentSegment: 'barbershop',
      targetSegment: 'delivery'
    }).allowed,
    true
  );
  assert.equal(
    canAssignDeliverySegment({
      role: 'master',
      isMaster: true,
      currentSegment: 'delivery',
      targetSegment: 'barbershop'
    }).allowed,
    true
  );

  // Nichos comuns continuam alternando entre si normalmente
  assert.equal(
    canAssignDeliverySegment({
      role: 'admin',
      isMaster: false,
      currentSegment: 'barbershop',
      targetSegment: 'psychology'
    }).allowed,
    true
  );
});

test('getSelectableSegmentsForUser oculta Delivery de outros usuários e libera para Master e perfis Delivery', () => {
  const nonDeliveryList = getSelectableSegmentsForUser({
    isMaster: false,
    currentSegment: 'barbershop'
  });
  assert.equal(nonDeliveryList.some((s) => s.id === 'delivery'), false);
  assert.equal(nonDeliveryList.length, Object.keys(SEGMENTS).length - 1);

  const deliveryList = getSelectableSegmentsForUser({
    isMaster: false,
    currentSegment: 'delivery'
  });
  assert.equal(deliveryList.length, 1);
  assert.equal(deliveryList[0].id, 'delivery');

  const masterList = getSelectableSegmentsForUser({
    isMaster: true,
    currentSegment: 'barbershop'
  });
  assert.equal(masterList.some((s) => s.id === 'delivery'), true);
  assert.equal(masterList.length, Object.keys(SEGMENTS).length);
});
