import {
  getDigitalMenuFromConfig,
  type DigitalMenuAddonGroup,
  type DigitalMenuCategory,
  type DigitalMenuItem
} from './digitalMenu.js';
import type { ShopStoreContext } from './virtualStore.js';

export const DIGITAL_MENU_DEMO_VERSION = 3;

const IMG = {
  banner: '/assets/menu-demo/banner-burger.jpg',
  burger: '/assets/menu-demo/smash-burger.jpg',
  fries: '/assets/menu-demo/fries-portion.jpg',
  drink: '/assets/menu-demo/cold-drink.jpg',
  hotdog: '/assets/menu-demo/hotdog-artisan.jpg',
  dessert: '/assets/menu-demo/dessert-shake.jpg'
};

const BURGER_DONENESS_GROUP: DigitalMenuAddonGroup = {
  id: 'mgrp_ponto_carne',
  title: 'Ponto da carne',
  required: true,
  minSelect: 1,
  maxSelect: 1,
  options: [
    { id: 'mopt_ponto_mal', name: 'Mal passado', price: 0, available: true },
    { id: 'mopt_ponto_ao', name: 'Ao ponto (recomendado)', price: 0, available: true },
    { id: 'mopt_ponto_bem', name: 'Bem passado', price: 0, available: true }
  ]
};

const BURGER_BREAD_GROUP: DigitalMenuAddonGroup = {
  id: 'mgrp_tipo_pao',
  title: 'Escolha o pão',
  required: true,
  minSelect: 1,
  maxSelect: 1,
  options: [
    { id: 'mopt_pao_brioche', name: 'Pão Brioche na manteiga', price: 0, available: true },
    { id: 'mopt_pao_australiano', name: 'Pão Australiano', price: 2.0, available: true },
    { id: 'mopt_pao_gergelim', name: 'Pão Tradicional com gergelim', price: 0, available: true }
  ]
};

const BURGER_EXTRAS_GROUP: DigitalMenuAddonGroup = {
  id: 'mgrp_extras_lanche',
  title: 'Turbine seu lanche (opcional)',
  required: false,
  minSelect: 0,
  maxSelect: 5,
  options: [
    { id: 'mopt_ext_bacon', name: 'Bacon crocante extra', price: 6.0, available: true },
    { id: 'mopt_ext_cheddar', name: 'Cheddar cremoso extra', price: 5.5, available: true },
    { id: 'mopt_ext_blend', name: 'Hambúrguer extra 150g', price: 11.0, available: true },
    { id: 'mopt_ext_cebola', name: 'Cebola caramelizada', price: 4.0, available: true },
    { id: 'mopt_ext_ovo', name: 'Ovo na chapa', price: 3.5, available: true },
    { id: 'mopt_ext_maionese', name: 'Pote maionese verde da casa', price: 4.0, available: true }
  ]
};

const COMBO_DRINK_GROUP: DigitalMenuAddonGroup = {
  id: 'mgrp_bebida_combo',
  title: 'Escolha sua bebida do combo',
  required: true,
  minSelect: 1,
  maxSelect: 1,
  options: [
    { id: 'mopt_beb_cola', name: 'Refrigerante Cola Lata 350ml', price: 0, available: true },
    { id: 'mopt_beb_zero', name: 'Refrigerante Cola Zero 350ml', price: 0, available: true },
    { id: 'mopt_beb_guarana', name: 'Guaraná Lata 350ml', price: 0, available: true },
    { id: 'mopt_beb_suco', name: 'Suco Natural de Laranja 400ml', price: 3.5, available: true }
  ]
};

const FRIES_SAUCE_GROUP: DigitalMenuAddonGroup = {
  id: 'mgrp_molho_porcao',
  title: 'Escolha até 2 molhos inclusos',
  required: false,
  minSelect: 0,
  maxSelect: 2,
  options: [
    { id: 'mopt_mol_verde', name: 'Maionese verde artesanal', price: 0, available: true },
    { id: 'mopt_mol_bbq', name: 'Barbecue defumado', price: 0, available: true },
    { id: 'mopt_mol_bacon', name: 'Maionese de bacon', price: 0, available: true },
    { id: 'mopt_mol_cheddar', name: 'Cheddar extra', price: 5.0, available: true }
  ]
};

const PORTION_EXTRAS_GROUP: DigitalMenuAddonGroup = {
  id: 'mgrp_extras_porcao',
  title: 'Turbine sua porção',
  required: false,
  minSelect: 0,
  maxSelect: 3,
  options: [
    { id: 'mopt_pext_bacon', name: 'Bacon em cubos extra', price: 6.5, available: true },
    { id: 'mopt_pext_cheddar', name: 'Dobro de cheddar cremoso', price: 7.0, available: true },
    { id: 'mopt_pext_catupiry', name: 'Catupiry original', price: 7.5, available: true }
  ]
};

const HOTDOG_EXTRAS_GROUP: DigitalMenuAddonGroup = {
  id: 'mgrp_extras_hotdog',
  title: 'Adicionais do Hot Dog',
  required: false,
  minSelect: 0,
  maxSelect: 4,
  options: [
    { id: 'mopt_hd_salsicha', name: 'Salsicha artesanal extra', price: 6.0, available: true },
    { id: 'mopt_hd_bacon', name: 'Bacon crocante', price: 5.5, available: true },
    { id: 'mopt_hd_pure', name: 'Purê cremoso extra', price: 4.0, available: true },
    { id: 'mopt_hd_palha', name: 'Batata palha extra crocante', price: 3.0, available: true }
  ]
};

const SHAKE_FLAVOR_GROUP: DigitalMenuAddonGroup = {
  id: 'mgrp_sabor_shake',
  title: 'Escolha o sabor',
  required: true,
  minSelect: 1,
  maxSelect: 1,
  options: [
    { id: 'mopt_sh_ovomaltine', name: 'Ovomaltine Crocante', price: 0, available: true },
    { id: 'mopt_sh_nutella', name: 'Nutella com Avelã', price: 3.0, available: true },
    { id: 'mopt_sh_morango', name: 'Morango com Leite Ninho', price: 0, available: true },
    { id: 'mopt_sh_oreo', name: 'Cookies & Cream (Oreo)', price: 2.0, available: true }
  ]
};

const DESSERT_TOPPING_GROUP: DigitalMenuAddonGroup = {
  id: 'mgrp_cobertura_doce',
  title: 'Coberturas extras (opcional)',
  required: false,
  minSelect: 0,
  maxSelect: 3,
  options: [
    { id: 'mopt_cob_chantilly', name: 'Chantilly extra', price: 3.0, available: true },
    { id: 'mopt_cob_nutella', name: 'Calda de Nutella', price: 5.0, available: true },
    { id: 'mopt_cob_sorvete', name: 'Bola extra de sorvete de creme', price: 6.5, available: true }
  ]
};

const DRINK_ICE_GROUP: DigitalMenuAddonGroup = {
  id: 'mgrp_gelo_limao',
  title: 'Copo com gelo e limão?',
  required: false,
  minSelect: 0,
  maxSelect: 1,
  options: [
    { id: 'mopt_copo_gelo', name: 'Enviar copo com gelo', price: 0, available: true },
    { id: 'mopt_copo_gelolimao', name: 'Enviar copo com gelo e limão', price: 0, available: true }
  ]
};

export function buildDemoDigitalMenuConfig(
  rawConfig: Record<string, any> | null | undefined,
  shop?: ShopStoreContext | null,
  options: { overwrite?: boolean } = {}
): Record<string, any> {
  const base = rawConfig && typeof rawConfig === 'object' ? { ...rawConfig } : {};
  const existing = getDigitalMenuFromConfig(base, shop);
  const now = new Date().toISOString();

  const demoCategories: DigitalMenuCategory[] = [
    {
      id: 'mcat_combos',
      name: 'Combos Especiais',
      description: 'Lanche artesanal + batata crocante + bebida gelada com desconto especial.',
      active: true,
      order: 0,
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'mcat_artesanal',
      name: 'Hambúrgueres Artesanais',
      description: 'Pão brioche selado na manteiga e blend bovino fresco feito na chapa.',
      active: true,
      order: 1,
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'mcat_hotdogs',
      name: 'Hot Dogs & Chapa',
      description: 'Prensados e gourmet no pão brioche com queijo derretido e bacon.',
      active: true,
      order: 2,
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'mcat_porcoes',
      name: 'Porções & Acompanhamentos',
      description: 'Crocantes e quentinhas para dividir ou acompanhar seu pedido.',
      active: true,
      order: 3,
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'mcat_sobremesas',
      name: 'Sobremesas & Milk-Shakes',
      description: 'Brownies artesanais e milk-shakes super cremosos para fechar com chave de ouro.',
      active: true,
      order: 4,
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'mcat_bebidas',
      name: 'Bebidas Geladas',
      description: 'Refrigerantes, sucos naturais e águas sempre bem gelados.',
      active: true,
      order: 5,
      createdAt: now,
      updatedAt: now
    }
  ];

  const demoItems: DigitalMenuItem[] = [
    // COMBOS (3)
    {
      id: 'mitem_combo_duplo',
      categoryId: 'mcat_combos',
      name: 'Combo Duplo Smash Bacon',
      description: '2x smash 100g, dobro de cheddar cremoso, bacon crocante, cebola caramelizada, batata frita individual + bebida lata.',
      price: 49.9,
      promoPrice: 42.9,
      imageUrl: IMG.burger,
      serves: 'Serve 1 pessoa',
      featured: true,
      active: true,
      available: true,
      addonGroups: [COMBO_DRINK_GROUP, BURGER_DONENESS_GROUP, BURGER_EXTRAS_GROUP],
      order: 0,
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'mitem_combo_casal',
      categoryId: 'mcat_combos',
      name: 'Combo Casal Artesanal (2 Lanches + Batata G)',
      description: '2 hambúrgueres artesanais 150g com cheddar e maionese verde + 1 batata cheddar & bacon G + 2 bebidas lata.',
      price: 94.9,
      promoPrice: 82.9,
      imageUrl: IMG.banner,
      serves: 'Serve 2 pessoas',
      featured: true,
      active: true,
      available: true,
      addonGroups: [BURGER_DONENESS_GROUP, COMBO_DRINK_GROUP, FRIES_SAUCE_GROUP],
      order: 1,
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'mitem_combo_dog',
      categoryId: 'mcat_combos',
      name: 'Combo Hot Dog Gourmet + Fritas + Lata',
      description: 'Hot dog artesanal no pão brioche com cheddar, bacon e batata palha + batata individual + bebida lata.',
      price: 41.9,
      promoPrice: 36.9,
      imageUrl: IMG.hotdog,
      serves: 'Serve 1 pessoa',
      featured: false,
      active: true,
      available: true,
      addonGroups: [COMBO_DRINK_GROUP, HOTDOG_EXTRAS_GROUP],
      order: 2,
      createdAt: now,
      updatedAt: now
    },

    // HAMBÚRGUERES ARTESANAIS (5)
    {
      id: 'mitem_classic_smash',
      categoryId: 'mcat_artesanal',
      name: 'Classic Smash Cheddar',
      description: 'Pão brioche, 2 blends smash 90g selados na chapa, queijo cheddar derretido, picles artesanal e molho especial.',
      price: 29.9,
      promoPrice: null,
      imageUrl: IMG.burger,
      serves: 'Serve 1 pessoa',
      featured: true,
      active: true,
      available: true,
      addonGroups: [BURGER_BREAD_GROUP, BURGER_DONENESS_GROUP, BURGER_EXTRAS_GROUP],
      order: 3,
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'mitem_bacon_supreme',
      categoryId: 'mcat_artesanal',
      name: 'Bacon Supreme 180g',
      description: 'Blend angus 180g suculento, tiras generosas de bacon crocante, queijo prato, cebola roxa caramelizada e barbecue defumado.',
      price: 36.9,
      promoPrice: 32.9,
      imageUrl: IMG.burger,
      serves: 'Serve 1 pessoa',
      featured: true,
      active: true,
      available: true,
      addonGroups: [BURGER_BREAD_GROUP, BURGER_DONENESS_GROUP, BURGER_EXTRAS_GROUP],
      order: 4,
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'mitem_house_salad',
      categoryId: 'mcat_artesanal',
      name: 'House Salad Fresh',
      description: 'Pão brioche, blend 150g, queijo muçarela maçaricado, alface americana crocante, tomate italiano e maionese verde da casa.',
      price: 28.9,
      promoPrice: null,
      imageUrl: IMG.burger,
      serves: 'Serve 1 pessoa',
      featured: false,
      active: true,
      available: true,
      addonGroups: [BURGER_BREAD_GROUP, BURGER_DONENESS_GROUP, BURGER_EXTRAS_GROUP],
      order: 5,
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'mitem_triplo_cheddar',
      categoryId: 'mcat_artesanal',
      name: 'Triplo Monster Cheddar',
      description: '3 blends smash 90g, 3 camadas de cheddar derretido, bacon fatiado e molho defumado no pão australiano.',
      price: 44.9,
      promoPrice: 39.9,
      imageUrl: IMG.burger,
      serves: 'Serve 1 pessoa (grande)',
      featured: false,
      active: true,
      available: true,
      addonGroups: [BURGER_DONENESS_GROUP, BURGER_EXTRAS_GROUP],
      order: 6,
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'mitem_gorgonzola_mel',
      categoryId: 'mcat_artesanal',
      name: 'Gorgonzola & Cebola Crispy',
      description: 'Blend 180g na brasa, creme de queijo gorgonzola, cebola crispy crocante, rúcula fresca e toque de mel picante.',
      price: 38.9,
      promoPrice: null,
      imageUrl: IMG.burger,
      serves: 'Serve 1 pessoa',
      featured: false,
      active: true,
      available: true,
      addonGroups: [BURGER_BREAD_GROUP, BURGER_DONENESS_GROUP, BURGER_EXTRAS_GROUP],
      order: 7,
      createdAt: now,
      updatedAt: now
    },

    // HOT DOGS & CHAPA (2)
    {
      id: 'mitem_hotdog_bacon',
      categoryId: 'mcat_hotdogs',
      name: 'Hot Dog Gourmet Cheddar & Bacon',
      description: 'Pão brioche tostado na manteiga, salsicha artesanal defumada, creme de cheddar, bacon crocante, cebola caramelizada e batata palha.',
      price: 26.9,
      promoPrice: 23.9,
      imageUrl: IMG.hotdog,
      serves: 'Serve 1 pessoa',
      featured: true,
      active: true,
      available: true,
      addonGroups: [HOTDOG_EXTRAS_GROUP, FRIES_SAUCE_GROUP],
      order: 8,
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'mitem_hotdog_duplo',
      categoryId: 'mcat_hotdogs',
      name: 'Dogão Prensado Completo',
      description: '2 salsichas artesanais, purê cremoso, vinagrete fresco, catupiry original, milho, batata palha e maionese da casa.',
      price: 29.9,
      promoPrice: null,
      imageUrl: IMG.hotdog,
      serves: 'Serve 1 pessoa',
      featured: false,
      active: true,
      available: true,
      addonGroups: [HOTDOG_EXTRAS_GROUP, FRIES_SAUCE_GROUP],
      order: 9,
      createdAt: now,
      updatedAt: now
    },

    // PORÇÕES & ACOMPANHAMENTOS (3)
    {
      id: 'mitem_batata_cheddar',
      categoryId: 'mcat_porcoes',
      name: 'Batata Cheddar & Bacon (G)',
      description: '400g de batatas crocantes cobertas com cheddar cremoso derretido, bacon em cubos e cebolinha fresca.',
      price: 31.9,
      promoPrice: 27.9,
      imageUrl: IMG.fries,
      serves: 'Serve 2 a 3 pessoas',
      featured: true,
      active: true,
      available: true,
      addonGroups: [FRIES_SAUCE_GROUP, PORTION_EXTRAS_GROUP],
      order: 10,
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'mitem_batata_individual',
      categoryId: 'mcat_porcoes',
      name: 'Batata Frita Crocante (Individual)',
      description: '180g de batatas sequinhas temperadas com páprica defumada e sal fino.',
      price: 15.9,
      promoPrice: null,
      imageUrl: IMG.fries,
      serves: 'Serve 1 pessoa',
      featured: false,
      active: true,
      available: true,
      addonGroups: [FRIES_SAUCE_GROUP],
      order: 11,
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'mitem_batata_rustica',
      categoryId: 'mcat_porcoes',
      name: 'Batata Rústica com Alecrim & Alho',
      description: '350g de batatas rústicas com casca, finalizadas com alecrim fresco, alho confitado e maionese verde.',
      price: 25.9,
      promoPrice: null,
      imageUrl: IMG.fries,
      serves: 'Serve 2 pessoas',
      featured: false,
      active: true,
      available: true,
      addonGroups: [FRIES_SAUCE_GROUP, PORTION_EXTRAS_GROUP],
      order: 12,
      createdAt: now,
      updatedAt: now
    },

    // SOBREMESAS & MILK-SHAKES (2)
    {
      id: 'mitem_milkshake_500',
      categoryId: 'mcat_sobremesas',
      name: 'Milk-Shake Cremoso 500ml',
      description: 'Batido na hora com sorvete artesanal super cremoso, calda especial e chantilly.',
      price: 22.9,
      promoPrice: 19.9,
      imageUrl: IMG.dessert,
      serves: '500ml',
      featured: false,
      active: true,
      available: true,
      addonGroups: [SHAKE_FLAVOR_GROUP, DESSERT_TOPPING_GROUP],
      order: 13,
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'mitem_brownie_sundae',
      categoryId: 'mcat_sobremesas',
      name: 'Brownie Belga com Sorvete',
      description: 'Brownie quentinho de chocolate meio amargo com casquinha crocante, bola de sorvete de creme e calda quente.',
      price: 24.9,
      promoPrice: null,
      imageUrl: IMG.dessert,
      serves: 'Serve 1 pessoa',
      featured: false,
      active: true,
      available: true,
      addonGroups: [DESSERT_TOPPING_GROUP],
      order: 14,
      createdAt: now,
      updatedAt: now
    },

    // BEBIDAS GELADAS (3)
    {
      id: 'mitem_cola_lata',
      categoryId: 'mcat_bebidas',
      name: 'Refrigerante Cola Lata 350ml',
      description: 'Bem gelado, pronto para acompanhar seu pedido.',
      price: 7.0,
      promoPrice: null,
      imageUrl: IMG.drink,
      serves: '350ml',
      featured: false,
      active: true,
      available: true,
      addonGroups: [DRINK_ICE_GROUP],
      order: 15,
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'mitem_guarana_lata',
      categoryId: 'mcat_bebidas',
      name: 'Guaraná Lata 350ml',
      description: 'Tradicional guaraná gelado em lata 350ml.',
      price: 6.5,
      promoPrice: null,
      imageUrl: IMG.drink,
      serves: '350ml',
      featured: false,
      active: true,
      available: true,
      addonGroups: [DRINK_ICE_GROUP],
      order: 16,
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'mitem_suco_laranja',
      categoryId: 'mcat_bebidas',
      name: 'Suco Natural de Laranja 400ml',
      description: 'Espremido na hora, 100% fruta sem conservantes.',
      price: 10.9,
      promoPrice: null,
      imageUrl: IMG.drink,
      serves: '400ml',
      featured: false,
      active: true,
      available: true,
      addonGroups: [DRINK_ICE_GROUP],
      order: 17,
      createdAt: now,
      updatedAt: now
    }
  ];

  let finalCategories: DigitalMenuCategory[];
  let finalItems: DigitalMenuItem[];

  if (options.overwrite) {
    finalCategories = demoCategories;
    finalItems = demoItems;
  } else {
    const normalizeKey = (s: string) =>
      String(s || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim();

    const demoCatOrderMap = new Map(demoCategories.map((c) => [c.id, c.order]));
    const existingCatsById = new Map(existing.categories.map((c) => [c.id, c]));
    const existingCatsByName = new Set(existing.categories.map((c) => normalizeKey(c.name)));
    const mergedCats: DigitalMenuCategory[] = existing.categories.map((c) => {
      const targetOrder = demoCatOrderMap.get(c.id);
      return targetOrder !== undefined ? { ...c, order: targetOrder } : c;
    });
    for (const demoCat of demoCategories) {
      if (!existingCatsById.has(demoCat.id) && !existingCatsByName.has(normalizeKey(demoCat.name))) {
        mergedCats.push({ ...demoCat });
      }
    }
    finalCategories = mergedCats.sort((a, b) => a.order - b.order);

    // Clean up legacy v1 duplicate IDs if v2 counterpart exists
    const LEGACY_V1_ALIAS: Record<string, string> = {
      mitem_smash_classico: 'mitem_classic_smash',
      mitem_salad_house: 'mitem_house_salad'
    };
    const existingIds = new Set(existing.items.map((it) => it.id));
    const dedupedExistingItems = existing.items.filter((it) => {
      const replacementId = LEGACY_V1_ALIAS[it.id];
      if (replacementId && existingIds.has(replacementId)) {
        return false;
      }
      return true;
    });

    const existingItemsById = new Map(dedupedExistingItems.map((it) => [it.id, it]));
    const existingItemsByName = new Set(dedupedExistingItems.map((it) => normalizeKey(it.name)));
    const mergedItems: DigitalMenuItem[] = dedupedExistingItems.map((it) => {
      const canonicalId = LEGACY_V1_ALIAS[it.id] || it.id;
      const demoMatch = demoItems.find((d) => d.id === canonicalId || normalizeKey(d.name) === normalizeKey(it.name));
      if (demoMatch && it.addonGroups.length === 0 && demoMatch.addonGroups.length > 0) {
        return { ...it, addonGroups: demoMatch.addonGroups, updatedAt: now };
      }
      return it;
    });
    for (const demoIt of demoItems) {
      if (!existingItemsById.has(demoIt.id) && !existingItemsByName.has(normalizeKey(demoIt.name))) {
        mergedItems.push({ ...demoIt, order: mergedItems.length });
      }
    }
    finalItems = mergedItems;
  }

  base._digitalMenu = {
    ...existing,
    _demoSeeded: true,
    _demoSeedVersion: DIGITAL_MENU_DEMO_VERSION,
    layout: {
      ...existing.layout,
      enabled: true,
      showPublicButton: true,
      bannerUrl: existing.layout.bannerUrl || IMG.banner,
      isOpen: true,
      estimatedDeliveryTime: existing.layout.estimatedDeliveryTime || '35-50 min',
      deliveryFee: existing.layout.deliveryFee ?? 6.0,
      freeDeliveryAbove: existing.layout.freeDeliveryAbove ?? 80.0,
      minOrderValue: existing.layout.minOrderValue ?? 20.0
    },
    categories: finalCategories,
    items: finalItems,
    updatedAt: now
  };

  return base;
}
