import crypto from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { SEGMENTS, getSegment, isDeliverySegment } from './segments.js';
import { buildDemoVirtualStoreConfig } from './virtualStoreDemo.js';
import { buildDemoDigitalMenuConfig } from './digitalMenuDemo.js';
import {
  getVirtualStoreFromConfig,
  type VirtualStoreOrder
} from './virtualStore.js';
import {
  getDigitalMenuFromConfig,
  type DigitalMenuOrder
} from './digitalMenu.js';
import { commRepository } from '../modules/communication/storage/commRepository.js';
import type {
  CommChannelRecord,
  CommContact,
  CommConversation,
  CommMessage,
  CommSettings
} from '../modules/communication/types.js';

export interface ShowcaseNicheBlueprint {
  brandName: string;
  address: string;
  instagram: string;
  professionals: Array<{ name: string; commissionPct: number }>;
  clients: Array<{ name: string; phone: string }>;
  packages: Array<{ clientIndex: number; packageName: string; totalQuantity: number; remainingQuantity: number; pricePaid: number }>;
  expenses: Array<{ description: string; category: string; amount: number; barberIndex?: number }>;
}

const DEFAULT_CLIENTS: Array<{ name: string; phone: string }> = [
  { name: 'Mariana Costa', phone: '41999000101' },
  { name: 'Beatriz Almeida', phone: '41999000102' },
  { name: 'Fernanda Lopes', phone: '41999000103' },
  { name: 'Patrícia Oliveira', phone: '41999000104' },
  { name: 'Lucas Ferreira', phone: '41999000105' },
  { name: 'Rafael Mendes', phone: '41999000106' }
];

export const SHOWCASE_NICHE_BLUEPRINTS: Record<string, ShowcaseNicheBlueprint> = {
  beauty_salon: {
    brandName: 'Studio Bella · Salão & Estética',
    address: 'Rua XV de Novembro, 1420 · Centro, Curitiba - PR',
    instagram: '@studiobella.demo',
    professionals: [
      { name: 'Ana Clara Silva', commissionPct: 40 },
      { name: 'Júlia Mendes', commissionPct: 35 },
      { name: 'Camila Rocha', commissionPct: 35 }
    ],
    clients: DEFAULT_CLIENTS,
    packages: [
      { clientIndex: 0, packageName: 'Cronograma Capilar (4 sessões)', totalQuantity: 4, remainingQuantity: 2, pricePaid: 480 },
      { clientIndex: 1, packageName: 'Pacote Escova Mensal (4x)', totalQuantity: 4, remainingQuantity: 3, pricePaid: 320 }
    ],
    expenses: [
      { description: 'Reposição de Coloração & Descolorante', category: 'supplies', amount: 1180 },
      { description: 'Aluguel e Condomínio do Salão', category: 'fixed', amount: 1850 },
      { description: 'Vale adiantamento semanal', category: 'draw', amount: 450, barberIndex: 0 }
    ]
  },
  barbershop: {
    brandName: 'Barbearia Imperial · Demo',
    address: 'Av. Batel, 980 · Batel, Curitiba - PR',
    instagram: '@barbeariaimperial.demo',
    professionals: [
      { name: 'Gabriel Martins', commissionPct: 50 },
      { name: 'Thiago Ribeiro', commissionPct: 45 },
      { name: 'Bruno Carvalho', commissionPct: 45 }
    ],
    clients: [
      { name: 'Lucas Ferreira', phone: '41999000105' },
      { name: 'Rafael Mendes', phone: '41999000106' },
      { name: 'Matheus Souza', phone: '41999000107' },
      { name: 'Pedro Henrique', phone: '41999000108' },
      { name: 'Felipe Azevedo', phone: '41999000109' },
      { name: 'Gustavo Nogueira', phone: '41999000110' }
    ],
    packages: [
      { clientIndex: 0, packageName: 'Clube Corte + Barba Mensal (4x)', totalQuantity: 4, remainingQuantity: 2, pricePaid: 280 },
      { clientIndex: 1, packageName: 'Pacote Barboterapia (5 sessões)', totalQuantity: 5, remainingQuantity: 4, pricePaid: 250 }
    ],
    expenses: [
      { description: 'Pomadas, Lâminas e Toalhas', category: 'supplies', amount: 640 },
      { description: 'Aluguel Ponto Comercial', category: 'fixed', amount: 1650 },
      { description: 'Vale adiantamento', category: 'draw', amount: 300, barberIndex: 0 }
    ]
  },
  aesthetics: {
    brandName: 'Clínica Lumière · Estética Avançada',
    address: 'Rua Padre Chagas, 285 · Moinhos de Vento, Porto Alegre - RS',
    instagram: '@clinicalumiere.demo',
    professionals: [
      { name: 'Dra. Fernanda Costa', commissionPct: 40 },
      { name: 'Marina Dias', commissionPct: 35 },
      { name: 'Helena Duarte', commissionPct: 35 }
    ],
    clients: DEFAULT_CLIENTS,
    packages: [
      { clientIndex: 0, packageName: 'Drenagem Linfática (10 sessões)', totalQuantity: 10, remainingQuantity: 6, pricePaid: 1450 },
      { clientIndex: 2, packageName: 'Protocolo Peeling + LED (5 sessões)', totalQuantity: 5, remainingQuantity: 3, pricePaid: 1180 }
    ],
    expenses: [
      { description: 'Dermocosméticos e Ácidos Profissionais', category: 'supplies', amount: 2200 },
      { description: 'Locação Clínica', category: 'fixed', amount: 2900 },
      { description: 'Adiantamento de comissão', category: 'draw', amount: 600, barberIndex: 1 }
    ]
  },
  lash_design: {
    brandName: 'Atelier Olhar Sublime · Lash & Brow',
    address: 'Av. Trompowsky, 310 · Centro, Florianópolis - SC',
    instagram: '@olharsublime.demo',
    professionals: [
      { name: 'Bruna Alves', commissionPct: 50 },
      { name: 'Letícia Souza', commissionPct: 40 },
      { name: 'Amanda Lima', commissionPct: 40 }
    ],
    clients: DEFAULT_CLIENTS,
    packages: [
      { clientIndex: 0, packageName: 'Plano Manutenção 15 dias (4x)', totalQuantity: 4, remainingQuantity: 2, pricePaid: 460 },
      { clientIndex: 1, packageName: 'Combo Lash + Brow Lamination (3x)', totalQuantity: 3, remainingQuantity: 2, pricePaid: 690 }
    ],
    expenses: [
      { description: 'Fios Fadvan, Cola Elite e Higienizador', category: 'supplies', amount: 690 },
      { description: 'Aluguel Sala Studio', category: 'fixed', amount: 1450 },
      { description: 'Vale quinzenal', category: 'draw', amount: 350, barberIndex: 1 }
    ]
  },
  makeup: {
    brandName: 'Maison Glamour · Maquiagem & Noivas',
    address: 'Alameda Dr. Carlos de Carvalho, 890 · Batel, Curitiba - PR',
    instagram: '@maisonglamour.demo',
    professionals: [
      { name: 'Rafaela Nunes', commissionPct: 45 },
      { name: 'Larissa Prado', commissionPct: 40 },
      { name: 'Isabela Teixeira', commissionPct: 40 }
    ],
    clients: DEFAULT_CLIENTS,
    packages: [
      { clientIndex: 0, packageName: 'Pacote Noiva + 2 Madrinhas', totalQuantity: 3, remainingQuantity: 2, pricePaid: 1350 },
      { clientIndex: 3, packageName: 'Combo Formatura + Prévia (2x)', totalQuantity: 2, remainingQuantity: 1, pricePaid: 420 }
    ],
    expenses: [
      { description: 'Bases, Pincéis e Produtos Importados', category: 'supplies', amount: 980 },
      { description: 'Locação Atelier', category: 'fixed', amount: 1550 },
      { description: 'Vale adiantamento', category: 'draw', amount: 300, barberIndex: 1 }
    ]
  },
  tattoo: {
    brandName: 'Black Ink · Tattoo & Piercing',
    address: 'Rua Augusta, 1620 · Consolação, São Paulo - SP',
    instagram: '@blackink.demo',
    professionals: [
      { name: 'Diego Tavares', commissionPct: 55 },
      { name: 'Cauã Mendes', commissionPct: 50 },
      { name: 'Nina Duarte', commissionPct: 50 }
    ],
    clients: DEFAULT_CLIENTS,
    packages: [
      { clientIndex: 4, packageName: 'Fechamento de Braço (4 sessões)', totalQuantity: 4, remainingQuantity: 2, pricePaid: 2600 },
      { clientIndex: 5, packageName: 'Projeto Costas Autoral (3 sessões)', totalQuantity: 3, remainingQuantity: 2, pricePaid: 2100 }
    ],
    expenses: [
      { description: 'Cartuchos, Tintas e Biossegurança', category: 'supplies', amount: 1290 },
      { description: 'Aluguel Studio', category: 'fixed', amount: 2100 },
      { description: 'Adiantamento de sessão', category: 'draw', amount: 500, barberIndex: 0 }
    ]
  },
  nutrition: {
    brandName: 'NutriVida · Nutrição Clínica & Esportiva',
    address: 'Av. Paulista, 1180 · Bela Vista, São Paulo - SP',
    instagram: '@nutrivida.demo',
    professionals: [
      { name: 'Dra. Carolina Neves', commissionPct: 50 },
      { name: 'Dr. Henrique Paiva', commissionPct: 45 },
      { name: 'Dra. Luiza Moreira', commissionPct: 45 }
    ],
    clients: DEFAULT_CLIENTS,
    packages: [
      { clientIndex: 0, packageName: 'Acompanhamento Trimestral (4 consultas)', totalQuantity: 4, remainingQuantity: 3, pricePaid: 920 },
      { clientIndex: 4, packageName: 'Programa Performance Esportiva (6x)', totalQuantity: 6, remainingQuantity: 4, pricePaid: 1480 }
    ],
    expenses: [
      { description: 'Manutenção Bioimpedância InBody', category: 'supplies', amount: 450 },
      { description: 'Aluguel Consultório', category: 'fixed', amount: 2200 },
      { description: 'Repasse consultoria', category: 'draw', amount: 400, barberIndex: 1 }
    ]
  },
  psychology: {
    brandName: 'Espaço Mente Serena · Psicologia',
    address: 'Rua Oscar Freire, 540 · Jardins, São Paulo - SP',
    instagram: '@menteserena.demo',
    professionals: [
      { name: 'Dra. Sofia Alencar', commissionPct: 50 },
      { name: 'Dr. Eduardo Ramos', commissionPct: 50 },
      { name: 'Dra. Vitória Campos', commissionPct: 45 }
    ],
    clients: DEFAULT_CLIENTS,
    packages: [
      { clientIndex: 0, packageName: 'Plano Psicoterapia Mensal (4 sessões)', totalQuantity: 4, remainingQuantity: 2, pricePaid: 720 },
      { clientIndex: 1, packageName: 'Terapia de Casal (6 sessões)', totalQuantity: 6, remainingQuantity: 4, pricePaid: 1680 }
    ],
    expenses: [
      { description: 'Materiais Terapêuticos e Plataforma', category: 'supplies', amount: 320 },
      { description: 'Aluguel Salas Clínicas', category: 'fixed', amount: 2300 },
      { description: 'Repasse semanal', category: 'draw', amount: 450, barberIndex: 1 }
    ]
  },
  pilates: {
    brandName: 'Core Studio · Pilates & Movimento',
    address: 'Rua Gonçalves Dias, 710 · Funcionários, Belo Horizonte - MG',
    instagram: '@corepilates.demo',
    professionals: [
      { name: 'Ft. Aline Peixoto', commissionPct: 45 },
      { name: 'Ft. Renata Silveira', commissionPct: 40 },
      { name: 'Ft. João Pedro Cruz', commissionPct: 40 }
    ],
    clients: DEFAULT_CLIENTS,
    packages: [
      { clientIndex: 0, packageName: 'Plano Pilates 2x/semana (8 aulas)', totalQuantity: 8, remainingQuantity: 5, pricePaid: 680 },
      { clientIndex: 2, packageName: 'Pacote Reabilitação Postural (10x)', totalQuantity: 10, remainingQuantity: 7, pricePaid: 980 }
    ],
    expenses: [
      { description: 'Manutenção Cadillac e Reformer', category: 'supplies', amount: 520 },
      { description: 'Aluguel Studio', category: 'fixed', amount: 2400 },
      { description: 'Vale adiantamento', category: 'draw', amount: 350, barberIndex: 1 }
    ]
  },
  personal_trainer: {
    brandName: 'Apex Performance · Personal Studio',
    address: 'Av. Beira Mar Norte, 1450 · Florianópolis - SC',
    instagram: '@apexperformance.demo',
    professionals: [
      { name: 'Prof. Rodrigo Bastos', commissionPct: 50 },
      { name: 'Prof. Tatiane Rezende', commissionPct: 45 },
      { name: 'Prof. Vinícius Prado', commissionPct: 45 }
    ],
    clients: DEFAULT_CLIENTS,
    packages: [
      { clientIndex: 4, packageName: 'Pacote 12 Treinos Personalizados', totalQuantity: 12, remainingQuantity: 8, pricePaid: 1200 },
      { clientIndex: 0, packageName: 'Consultoria + 8 Treinos VIP', totalQuantity: 8, remainingQuantity: 5, pricePaid: 890 }
    ],
    expenses: [
      { description: 'Acessórios e Manutenção Equipamentos', category: 'supplies', amount: 610 },
      { description: 'Aluguel Espaço Fitness', category: 'fixed', amount: 2150 },
      { description: 'Adiantamento de comissão', category: 'draw', amount: 400, barberIndex: 1 }
    ]
  },
  photography: {
    brandName: 'Atelier Lumina · Studio de Fotografia',
    address: 'Rua Mourato Coelho, 840 · Pinheiros, São Paulo - SP',
    instagram: '@atelierlumina.demo',
    professionals: [
      { name: 'Clara Monteiro', commissionPct: 50 },
      { name: 'André Vasconcelos', commissionPct: 45 },
      { name: 'Bárbara Freitas', commissionPct: 40 }
    ],
    clients: DEFAULT_CLIENTS,
    packages: [
      { clientIndex: 0, packageName: 'Combo Gestante + Newborn (2 ensaios)', totalQuantity: 2, remainingQuantity: 1, pricePaid: 1380 },
      { clientIndex: 3, packageName: 'Pacote Posicionamento Trimestral (3x)', totalQuantity: 3, remainingQuantity: 2, pricePaid: 1150 }
    ],
    expenses: [
      { description: 'Cenários, Fundos e Iluminação', category: 'supplies', amount: 890 },
      { description: 'Aluguel Estúdio Fotográfico', category: 'fixed', amount: 2500 },
      { description: 'Adiantamento freelancer', category: 'draw', amount: 500, barberIndex: 1 }
    ]
  },
  video_production: {
    brandName: 'CineFrame · Produtora 4K',
    address: 'Av. Faria Lima, 2100 · Itaim Bibi, São Paulo - SP',
    instagram: '@cineframe.demo',
    professionals: [
      { name: 'Marcelo Braga', commissionPct: 50 },
      { name: 'Beatriz Salles', commissionPct: 45 },
      { name: 'Caio Nogueira', commissionPct: 45 }
    ],
    clients: DEFAULT_CLIENTS,
    packages: [
      { clientIndex: 4, packageName: 'Pacote Mensal 8 Reels Comerciais', totalQuantity: 4, remainingQuantity: 2, pricePaid: 3200 },
      { clientIndex: 5, packageName: 'Série Institucional + Drone (3 diárias)', totalQuantity: 3, remainingQuantity: 2, pricePaid: 4200 }
    ],
    expenses: [
      { description: 'Locações de Lentes e Baterias Drone', category: 'supplies', amount: 1120 },
      { description: 'Aluguel Estúdio / Ilha Edição', category: 'fixed', amount: 2800 },
      { description: 'Repasse diária captação', category: 'draw', amount: 700, barberIndex: 1 }
    ]
  },
  architecture: {
    brandName: 'Forma & Traço · Arquitetura e Interiores',
    address: 'Rua Visconde de Pirajá, 412 · Ipanema, Rio de Janeiro - RJ',
    instagram: '@formaetraco.demo',
    professionals: [
      { name: 'Arq. Lívia Santana', commissionPct: 45 },
      { name: 'Arq. Daniel Queiroz', commissionPct: 45 },
      { name: 'Des. Paula Moura', commissionPct: 40 }
    ],
    clients: DEFAULT_CLIENTS,
    packages: [
      { clientIndex: 1, packageName: 'Acompanhamento de Obra (6 visitas)', totalQuantity: 6, remainingQuantity: 4, pricePaid: 1800 },
      { clientIndex: 3, packageName: 'Consultoria Ambientes Integrados (3x)', totalQuantity: 3, remainingQuantity: 2, pricePaid: 820 }
    ],
    expenses: [
      { description: 'Plotagens, Amostras e Licenças 3D', category: 'supplies', amount: 740 },
      { description: 'Aluguel Escritório', category: 'fixed', amount: 2650 },
      { description: 'Repasse projeto', category: 'draw', amount: 550, barberIndex: 1 }
    ]
  },
  auto_detailing: {
    brandName: 'Apex Detail · Estética Automotiva 9H',
    address: 'Av. das Torres, 2340 · Curitiba - PR',
    instagram: '@apexdetail.demo',
    professionals: [
      { name: 'Eduardo Machado', commissionPct: 45 },
      { name: 'Guilherme Costa', commissionPct: 40 },
      { name: 'Renan Batista', commissionPct: 40 }
    ],
    clients: DEFAULT_CLIENTS,
    packages: [
      { clientIndex: 4, packageName: 'Plano Lavagem Detalhada Mensal (4x)', totalQuantity: 4, remainingQuantity: 3, pricePaid: 580 },
      { clientIndex: 5, packageName: 'Manutenção Vitrificação 9H (3x)', totalQuantity: 3, remainingQuantity: 2, pricePaid: 750 }
    ],
    expenses: [
      { description: 'Vitrificadores, Compostos e Microfibras', category: 'supplies', amount: 1420 },
      { description: 'Locação Galpão Box', category: 'fixed', amount: 2450 },
      { description: 'Vale adiantamento', category: 'draw', amount: 400, barberIndex: 1 }
    ]
  },
  woodwork: {
    brandName: 'Ateliê Carvalho · Marcenaria Sob Medida',
    address: 'Rua João Negrão, 1980 · Rebouças, Curitiba - PR',
    instagram: '@ateliecarvalho.demo',
    professionals: [
      { name: 'Roberto Almeida', commissionPct: 45 },
      { name: 'Sérgio Teixeira', commissionPct: 40 },
      { name: 'Marcos Vinícius', commissionPct: 40 }
    ],
    clients: DEFAULT_CLIENTS,
    packages: [
      { clientIndex: 1, packageName: 'Visitas Técnicas & Medição Obra (3x)', totalQuantity: 3, remainingQuantity: 2, pricePaid: 420 },
      { clientIndex: 5, packageName: 'Plano Manutenção Ferragens (2x)', totalQuantity: 2, remainingQuantity: 1, pricePaid: 460 }
    ],
    expenses: [
      { description: 'Corrediças Blum, Dobradiças e Fitamento', category: 'supplies', amount: 1650 },
      { description: 'Locação Marcenaria', category: 'fixed', amount: 2600 },
      { description: 'Vale semanal', category: 'draw', amount: 450, barberIndex: 1 }
    ]
  },
  pet_shop: {
    brandName: 'Pet Care Boutique · Banho & Tosa',
    address: 'Rua Padre Anchieta, 1120 · Bigorrilho, Curitiba - PR',
    instagram: '@petcareboutique.demo',
    professionals: [
      { name: 'Bianca Ferraz', commissionPct: 45 },
      { name: 'Natália Gomes', commissionPct: 40 },
      { name: 'Vitor Prado', commissionPct: 40 }
    ],
    clients: [
      { name: 'Mariana (Thor · Golden)', phone: '41999000101' },
      { name: 'Beatriz (Mel · Shih Tzu)', phone: '41999000102' },
      { name: 'Fernanda (Luna · Spitz)', phone: '41999000103' },
      { name: 'Patrícia (Bob · Pug)', phone: '41999000104' },
      { name: 'Lucas (Max · Border Collie)', phone: '41999000105' },
      { name: 'Rafael (Nina · Poodle)', phone: '41999000106' }
    ],
    packages: [
      { clientIndex: 0, packageName: 'Pacote 4 Banhos + Hidratação', totalQuantity: 4, remainingQuantity: 2, pricePaid: 290 },
      { clientIndex: 1, packageName: 'Clube Banho + Tosa Higiênica (4x)', totalQuantity: 4, remainingQuantity: 3, pricePaid: 260 }
    ],
    expenses: [
      { description: 'Shampoos Hipoalergênicos e Perfumes Pet', category: 'supplies', amount: 580 },
      { description: 'Aluguel Loja Pet', category: 'fixed', amount: 1950 },
      { description: 'Vale adiantamento', category: 'draw', amount: 300, barberIndex: 1 }
    ]
  },
  delivery: {
    brandName: 'Brasa Artesanal · Delivery & Cardápio',
    address: 'Rua Vicente Machado, 740 · Batel, Curitiba - PR',
    instagram: '@brasaartesanal.demo',
    professionals: [
      { name: 'Chef Ricardo Alves', commissionPct: 35 },
      { name: 'Ana Paula Cozinha', commissionPct: 30 },
      { name: 'Diego Entregas', commissionPct: 25 }
    ],
    clients: DEFAULT_CLIENTS,
    packages: [],
    expenses: [
      { description: 'Insumos Carnes Blend & Pães Brioche', category: 'supplies', amount: 2340 },
      { description: 'Aluguel Cozinha & Balcão', category: 'fixed', amount: 2100 },
      { description: 'Repasse entregas semana', category: 'draw', amount: 420, barberIndex: 2 }
    ]
  }
};

function getBrazilDateKey(offsetDays = 0): string {
  const dt = new Date(Date.now() + offsetDays * 86_400_000);
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  });
  return formatter.format(dt);
}

function addMinutesToClock(startClock: string, minutesToAdd: number): string {
  const [h, m] = startClock.split(':').map((n) => Number(n) || 0);
  const total = h * 60 + m + minutesToAdd;
  const hh = String(Math.floor(total / 60) % 24).padStart(2, '0');
  const mm = String(total % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function buildShowcaseDemoStoreWithOrders(
  baseConfig: Record<string, any>,
  shop: { id: string; name: string; slug: string; whatsapp?: string | null; primary_color?: string | null }
): Record<string, any> {
  const withCatalog = buildDemoVirtualStoreConfig(baseConfig, shop);
  const store = getVirtualStoreFromConfig(withCatalog, shop);
  const existingOrders = Array.isArray(store.orders) ? store.orders : [];
  if (existingOrders.length > 0) {
    return withCatalog;
  }

  const now = Date.now();
  const p0 = store.products[0];
  const p1 = store.products[1] || p0;
  const p2 = store.products[2] || p0;
  if (!p0) return withCatalog;

  const findCatName = (catId: string | null) =>
    store.categories.find((c) => c.id === catId)?.name || 'Produtos';

  const sampleOrders: VirtualStoreOrder[] = [
    {
      id: crypto.randomUUID(),
      orderNumber: '#1001',
      customerName: 'Mariana Costa',
      customerPhone: '41999000101',
      customerNotes: 'Retirar junto com o atendimento de sábado.',
      source: 'vitrine',
      paymentMethod: 'pix',
      status: 'paid',
      items: [
        {
          productId: p0.id,
          productName: p0.name,
          categoryId: p0.categoryId,
          categoryName: findCatName(p0.categoryId),
          quantity: 2,
          unitPrice: p0.price,
          subtotal: Number((p0.price * 2).toFixed(2))
        }
      ],
      itemsCount: 2,
      totalAmount: Number((p0.price * 2).toFixed(2)),
      createdAt: new Date(now - 2 * 3600_000).toISOString(),
      updatedAt: new Date(now - 2 * 3600_000).toISOString()
    },
    {
      id: crypto.randomUUID(),
      orderNumber: '#1002',
      customerName: 'Beatriz Almeida',
      customerPhone: '41999000102',
      customerNotes: 'Pagamento confirmado via Pix.',
      source: 'vitrine',
      paymentMethod: 'cartao',
      status: 'delivered',
      items: [
        {
          productId: p1.id,
          productName: p1.name,
          categoryId: p1.categoryId,
          categoryName: findCatName(p1.categoryId),
          quantity: 1,
          unitPrice: p1.price,
          subtotal: p1.price
        },
        {
          productId: p2.id,
          productName: p2.name,
          categoryId: p2.categoryId,
          categoryName: findCatName(p2.categoryId),
          quantity: 1,
          unitPrice: p2.price,
          subtotal: p2.price
        }
      ],
      itemsCount: 2,
      totalAmount: Number((p1.price + p2.price).toFixed(2)),
      createdAt: new Date(now - 26 * 3600_000).toISOString(),
      updatedAt: new Date(now - 24 * 3600_000).toISOString()
    },
    {
      id: crypto.randomUUID(),
      orderNumber: '#1003',
      customerName: 'Lucas Ferreira',
      customerPhone: '41999000105',
      customerNotes: 'Confirmar disponibilidade via WhatsApp.',
      source: 'vitrine',
      paymentMethod: 'whatsapp',
      status: 'pending',
      items: [
        {
          productId: p1.id,
          productName: p1.name,
          categoryId: p1.categoryId,
          categoryName: findCatName(p1.categoryId),
          quantity: 1,
          unitPrice: p1.price,
          subtotal: p1.price
        }
      ],
      itemsCount: 1,
      totalAmount: p1.price,
      createdAt: new Date(now - 35 * 60_000).toISOString(),
      updatedAt: new Date(now - 35 * 60_000).toISOString()
    }
  ];

  return {
    ...withCatalog,
    _virtualStore: {
      ...store,
      layout: {
        ...store.layout,
        enabled: true,
        showPublicButton: true
      },
      orders: sampleOrders,
      nextOrderSeq: 1004,
      updatedAt: new Date().toISOString()
    }
  };
}

export function buildShowcaseDemoMenuWithOrders(
  baseConfig: Record<string, any>,
  shop: { id: string; name: string; slug: string; whatsapp?: string | null; primary_color?: string | null }
): Record<string, any> {
  const withMenu = buildDemoDigitalMenuConfig(baseConfig, shop, { overwrite: false });
  const menu = getDigitalMenuFromConfig(withMenu, shop);
  const existingOrders = Array.isArray(menu.orders) ? menu.orders : [];
  if (existingOrders.length > 0) {
    return withMenu;
  }

  const now = Date.now();
  const i0 = menu.items[0];
  const i1 = menu.items[1] || i0;
  const i2 = menu.items[2] || i0;
  if (!i0) return withMenu;

  const findCat = (catId: string | null) =>
    menu.categories.find((c) => c.id === catId)?.name || 'Cardápio';

  const deliveryFee = Number(menu.layout.deliveryFee || 7);

  const t1Created = new Date(now - 22 * 60_000).toISOString();
  const t1Updated = new Date(now - 10 * 60_000).toISOString();
  const t2Created = new Date(now - 55 * 60_000).toISOString();
  const t2Updated = new Date(now - 15 * 60_000).toISOString();
  const t3Created = new Date(now - 4 * 3600_000).toISOString();
  const t3Updated = new Date(now - 3 * 3600_000).toISOString();

  const sampleOrders: DigitalMenuOrder[] = [
    {
      id: crypto.randomUUID(),
      orderNumber: '#2001',
      trackingToken: crypto.randomBytes(8).toString('hex'),
      customerName: 'Fernanda Lopes',
      customerPhone: '41999000103',
      fulfillmentType: 'delivery',
      deliveryAddress: {
        street: 'Rua Comendador Araújo',
        number: '520',
        neighborhood: 'Batel',
        complement: 'Apto 804',
        reference: 'Portaria 24h'
      },
      paymentMethod: 'pix',
      changeFor: null,
      notes: 'Mandar maionese verde extra, por favor.',
      source: 'cardapio',
      status: 'preparing',
      statusHistory: {
        pending: t1Created,
        preparing: t1Updated
      },
      estimatedDeliveryTime: menu.layout.estimatedDeliveryTime || '35-45 min',
      estimatedDeliveryStart: new Date(now + 20 * 60_000).toISOString(),
      estimatedDeliveryEnd: new Date(now + 35 * 60_000).toISOString(),
      items: [
        {
          itemId: i0.id,
          itemName: i0.name,
          categoryId: i0.categoryId,
          categoryName: findCat(i0.categoryId),
          quantity: 2,
          unitPrice: i0.promoPrice ?? i0.price,
          addonsTotal: 0,
          subtotal: Number(((i0.promoPrice ?? i0.price) * 2).toFixed(2)),
          selectedAddons: [],
          notes: ''
        }
      ],
      itemsCount: 2,
      subtotal: Number(((i0.promoPrice ?? i0.price) * 2).toFixed(2)),
      deliveryFee,
      totalAmount: Number(((i0.promoPrice ?? i0.price) * 2 + deliveryFee).toFixed(2)),
      createdAt: t1Created,
      updatedAt: t1Updated
    },
    {
      id: crypto.randomUUID(),
      orderNumber: '#2002',
      trackingToken: crypto.randomBytes(8).toString('hex'),
      customerName: 'Rafael Mendes',
      customerPhone: '41999000106',
      fulfillmentType: 'delivery',
      deliveryAddress: {
        street: 'Av. Sete de Setembro',
        number: '3100',
        neighborhood: 'Água Verde',
        complement: 'Casa 2',
        reference: 'Próximo à praça'
      },
      paymentMethod: 'cartao_credito',
      changeFor: null,
      notes: '',
      source: 'cardapio',
      status: 'out_for_delivery',
      statusHistory: {
        pending: t2Created,
        preparing: new Date(now - 40 * 60_000).toISOString(),
        out_for_delivery: t2Updated
      },
      estimatedDeliveryTime: menu.layout.estimatedDeliveryTime || '35-45 min',
      estimatedDeliveryStart: new Date(now + 5 * 60_000).toISOString(),
      estimatedDeliveryEnd: new Date(now + 15 * 60_000).toISOString(),
      items: [
        {
          itemId: i1.id,
          itemName: i1.name,
          categoryId: i1.categoryId,
          categoryName: findCat(i1.categoryId),
          quantity: 1,
          unitPrice: i1.promoPrice ?? i1.price,
          addonsTotal: 0,
          subtotal: Number((i1.promoPrice ?? i1.price).toFixed(2)),
          selectedAddons: [],
          notes: ''
        },
        {
          itemId: i2.id,
          itemName: i2.name,
          categoryId: i2.categoryId,
          categoryName: findCat(i2.categoryId),
          quantity: 1,
          unitPrice: i2.promoPrice ?? i2.price,
          addonsTotal: 0,
          subtotal: Number((i2.promoPrice ?? i2.price).toFixed(2)),
          selectedAddons: [],
          notes: ''
        }
      ],
      itemsCount: 2,
      subtotal: Number(((i1.promoPrice ?? i1.price) + (i2.promoPrice ?? i2.price)).toFixed(2)),
      deliveryFee,
      totalAmount: Number(((i1.promoPrice ?? i1.price) + (i2.promoPrice ?? i2.price) + deliveryFee).toFixed(2)),
      createdAt: t2Created,
      updatedAt: t2Updated
    },
    {
      id: crypto.randomUUID(),
      orderNumber: '#2003',
      trackingToken: crypto.randomBytes(8).toString('hex'),
      customerName: 'Patrícia Oliveira',
      customerPhone: '41999000104',
      fulfillmentType: 'pickup',
      deliveryAddress: null,
      paymentMethod: 'pix',
      changeFor: null,
      notes: 'Retirada no balcão',
      source: 'cardapio',
      status: 'delivered',
      statusHistory: {
        pending: t3Created,
        preparing: new Date(now - 3.5 * 3600_000).toISOString(),
        delivered: t3Updated
      },
      estimatedDeliveryTime: '20 min',
      estimatedDeliveryStart: null,
      estimatedDeliveryEnd: null,
      items: [
        {
          itemId: i0.id,
          itemName: i0.name,
          categoryId: i0.categoryId,
          categoryName: findCat(i0.categoryId),
          quantity: 1,
          unitPrice: i0.promoPrice ?? i0.price,
          addonsTotal: 0,
          subtotal: Number((i0.promoPrice ?? i0.price).toFixed(2)),
          selectedAddons: [],
          notes: ''
        }
      ],
      itemsCount: 1,
      subtotal: Number((i0.promoPrice ?? i0.price).toFixed(2)),
      deliveryFee: 0,
      totalAmount: Number((i0.promoPrice ?? i0.price).toFixed(2)),
      createdAt: t3Created,
      updatedAt: t3Updated
    }
  ];

  return {
    ...withMenu,
    _digitalMenu: {
      ...menu,
      layout: {
        ...menu.layout,
        enabled: true,
        showPublicButton: true,
        isOpen: true
      },
      orders: sampleOrders,
      nextOrderSeq: 2004,
      updatedAt: new Date().toISOString()
    }
  };
}

export async function seedShowcaseCommunicationHub(params: {
  shopId: string;
  shopName: string;
  shopSlug: string;
  actorUserId: string;
}): Promise<{ seeded: boolean; warning?: string }> {
  const { shopId, shopName, shopSlug, actorUserId } = params;
  try {
    const now = new Date();
    const nowIso = now.toISOString();

    const existingSettings = await commRepository.getSettings(shopId);
    const settingsRecord: CommSettings = {
      organization_id: shopId,
      timezone: 'America/Sao_Paulo',
      quiet_hours_enabled: false,
      quiet_hours_start: '22:00',
      quiet_hours_end: '08:00',
      max_automated_messages_per_contact_per_day: 6,
      human_takeover_default_pause_minutes: 60,
      allow_staff_takeover: true,
      auto_resume_bot_after_pause: true,
      official_module_enabled: true,
      official_module_status: 'enabled',
      official_module_updated_by: actorUserId,
      official_module_updated_at: nowIso,
      created_at: existingSettings?.created_at || nowIso,
      updated_at: nowIso
    };
    await commRepository.upsertSettings(settingsRecord);

    const existingChannels = await commRepository.listChannels(shopId);
    let primaryChannel = existingChannels.find((c) => c.provider === 'meta_cloud') || existingChannels[0];

    if (!primaryChannel) {
      const demoPhoneSuffix = String(Math.floor(1000 + Math.random() * 8999));
      const metaChannel: CommChannelRecord = {
        id: crypto.randomUUID(),
        organization_id: shopId,
        provider: 'meta_cloud',
        display_name: `${shopName} · WhatsApp Oficial (Demo)`,
        phone_e164: `554199901${demoPhoneSuffix}`,
        status: 'connected',
        last_error_code: null,
        last_error_message: null,
        last_checked_at: nowIso,
        external_instance_id: null,
        meta_waba_id: '1892054355486062',
        meta_phone_number_id: `900000${demoPhoneSuffix}`,
        coexistence_eligible: true,
        credentials_encrypted: null,
        webhook_secret_hash: null,
        risk_ack_accepted_at: null,
        risk_ack_user_id: null,
        risk_ack_version: null,
        created_at: nowIso,
        updated_at: nowIso
      };
      primaryChannel = await commRepository.upsertChannel(metaChannel);
    }

    const existingConvs = await commRepository.listConversations(shopId, 10);
    if (existingConvs.length === 0 && primaryChannel) {
      const contact1: CommContact = await commRepository.upsertContact({
        id: crypto.randomUUID(),
        organization_id: shopId,
        phone_e164: '5541999000101',
        name: 'Mariana Costa',
        email: null,
        client_id: null,
        source_product: 'appointments',
        opt_in_status: 'opted_in',
        consent_source: 'whatsapp_inbound',
        consent_at: nowIso,
        opted_out_at: null,
        opt_out_reason: null,
        suppressed: false,
        suppressed_at: null,
        metadata_json: { demo: true },
        created_at: nowIso,
        updated_at: nowIso
      });

      const conv1: CommConversation = await commRepository.upsertConversation({
        id: crypto.randomUUID(),
        organization_id: shopId,
        channel_id: primaryChannel.id,
        contact_id: contact1.id,
        control_state: 'BOT_ACTIVE',
        assigned_user_id: null,
        human_paused_until: null,
        takeover_reason: null,
        source_product: 'appointments',
        last_inbound_at: new Date(now.getTime() - 12 * 60_000).toISOString(),
        last_outbound_at: new Date(now.getTime() - 11 * 60_000).toISOString(),
        last_message_at: new Date(now.getTime() - 11 * 60_000).toISOString(),
        unread_count: 0,
        created_at: nowIso,
        updated_at: nowIso
      });

      const demoMessages: Array<{ dir: 'inbound' | 'outbound'; actor: 'contact' | 'automation'; offsetMin: number; body: string }> = [
        {
          dir: 'inbound',
          actor: 'contact',
          offsetMin: 15,
          body: 'Oi, boa noite! Quero agendar um horário'
        },
        {
          dir: 'outbound',
          actor: 'automation',
          offsetMin: 14,
          body:
            `Olá, Mariana! Seja bem-vindo(a) a *${shopName}* 👋\n\n` +
            `Como posso ajudar você agora? Responda com o número da opção:\n` +
            `1️⃣ Agendar horário\n` +
            `2️⃣ Ver serviços e valores\n` +
            `3️⃣ Horário de funcionamento e endereço\n` +
            `4️⃣ Falar com um atendente\n\n` +
            `Link rápido: /b/${shopSlug}`
        },
        {
          dir: 'inbound',
          actor: 'contact',
          offsetMin: 12,
          body: '1'
        },
        {
          dir: 'outbound',
          actor: 'automation',
          offsetMin: 11,
          body:
            `✅ *Agendamento Confirmado!*\n\n` +
            `🏢 *Local:* ${shopName}\n` +
            `📅 *Data:* Hoje\n` +
            `⏰ *Horário:* 14:30 às 16:00\n\n` +
            `Se precisar remarcar ou tirar dúvidas, responda *atendente*.`
        }
      ];

      for (let i = 0; i < demoMessages.length; i++) {
        const m = demoMessages[i];
        const ts = new Date(now.getTime() - m.offsetMin * 60_000).toISOString();
        const msgRecord: CommMessage = {
          id: crypto.randomUUID(),
          organization_id: shopId,
          conversation_id: conv1.id,
          channel_id: primaryChannel.id,
          contact_id: contact1.id,
          provider: primaryChannel.provider,
          external_message_id: null,
          direction: m.dir,
          message_type: 'text',
          body: m.body,
          template_name: null,
          template_category: null,
          status: m.dir === 'inbound' ? 'received' : 'delivered',
          error_code: null,
          error_message: null,
          actor_type: m.actor,
          actor_user_id: null,
          idempotency_key: `showcase_demo_${shopId}_${i}`,
          metadata_json: { demo: true },
          created_at: ts,
          updated_at: ts
        };
        await commRepository.insertMessageIdempotent(msgRecord);
      }
    }

    return { seeded: true };
  } catch (err: any) {
    console.warn('[SHOWCASE_COMM_SEED_WARN]', err?.message || err);
    return { seeded: false, warning: err?.message || 'Comm tables not migrated yet' };
  }
}

export async function seedShowcaseNicheOperationalData(params: {
  supabase: SupabaseClient;
  shopId: string;
  segmentId: string;
  shopSlug: string;
  existingConfig: Record<string, any>;
  defaultSettings: Record<string, any>;
  saveRawShopConfig: (shopId: string, config: Record<string, any>) => Promise<void>;
}): Promise<{
  segmentId: string;
  brandName: string;
  professionalsCount: number;
  servicesCount: number;
  clientsCount: number;
  appointmentsCount: number;
}> {
  const { supabase, shopId, shopSlug, existingConfig, defaultSettings, saveRawShopConfig } = params;
  const preset = getSegment(params.segmentId);
  const blueprint = SHOWCASE_NICHE_BLUEPRINTS[preset.id] || SHOWCASE_NICHE_BLUEPRINTS.beauty_salon;

  // 1. Update barbershop brand identity & theme for the active niche
  const bookingLayoutJson = JSON.stringify({
    layout: 'grid',
    primaryColor: preset.defaultColors.primary,
    backgroundColor: preset.defaultColors.secondary,
    textColor: '#ffffff'
  });

  const shopUpdatePayload: Record<string, any> = {
    name: blueprint.brandName,
    segment: preset.id,
    primary_color: preset.defaultColors.primary,
    secondary_color: preset.defaultColors.secondary,
    address: blueprint.address,
    instagram: blueprint.instagram,
    whatsapp: '5541999000100',
    phone: '5541999000100',
    booking_layout: bookingLayoutJson
  };

  const { error: updateErr } = await supabase
    .from('barbershops')
    .update(shopUpdatePayload)
    .eq('id', shopId);
  if (updateErr && /column|schema cache/i.test(updateErr.message || '')) {
    await supabase
      .from('barbershops')
      .update({
        name: blueprint.brandName,
        segment: preset.id,
        primary_color: preset.defaultColors.primary,
        secondary_color: preset.defaultColors.secondary,
        booking_layout: bookingLayoutJson
      })
      .eq('id', shopId);
  }

  // 2. Clean previous demo operational rows strictly scoped to this showcase shopId
  await supabase.from('appointments').delete().eq('barbershop_id', shopId);
  await supabase.from('finances').delete().eq('barbershop_id', shopId);
  await supabase.from('client_packages').delete().eq('barbershop_id', shopId);
  await supabase.from('services').delete().eq('barbershop_id', shopId);
  await supabase.from('barbers').delete().eq('barbershop_id', shopId);
  await supabase.from('clients').delete().eq('barbershop_id', shopId);

  // 3. Insert fictional professionals
  const createdBarbers: Array<{ id: string; name: string; commissionPct: number }> = [];
  for (const prof of blueprint.professionals) {
    const id = crypto.randomUUID();
    const insertData: Record<string, any> = {
      id,
      barbershop_id: shopId,
      name: prof.name,
      commission_percentage: prof.commissionPct,
      active: true
    };
    const { error: bErr } = await supabase.from('barbers').insert(insertData);
    if (bErr && /commission_percentage|column|schema cache/i.test(bErr.message || '')) {
      delete insertData.commission_percentage;
      await supabase.from('barbers').insert(insertData);
    }
    createdBarbers.push({ id, name: prof.name, commissionPct: prof.commissionPct });
  }

  // 4. Insert fictional services (fallback services when in Delivery niche so Agenda/Services stay populated if revisited)
  const rawServices =
    preset.suggestedServices.length > 0
      ? preset.suggestedServices
      : [
          { name: 'Atendimento Consultivo / Evento', durationMinutes: 60, price: 150 },
          { name: 'Degustação & Cardápio Personalizado', durationMinutes: 45, price: 120 },
          { name: 'Montagem de Combo Corporativo', durationMinutes: 90, price: 320 }
        ];

  const createdServices: Array<{ id: string; name: string; durationMinutes: number; price: number }> = [];
  for (const srv of rawServices) {
    const id = crypto.randomUUID();
    const { error: sErr } = await supabase.from('services').insert({
      id,
      barbershop_id: shopId,
      name: srv.name,
      duration_minutes: srv.durationMinutes,
      price: srv.price,
      active: true
    });
    if (!sErr) {
      createdServices.push({
        id,
        name: srv.name,
        durationMinutes: srv.durationMinutes,
        price: srv.price
      });
    }
  }

  // 5. Insert fictional clients
  const createdClients: Array<{ id: string; name: string; phone: string }> = [];
  for (const cl of blueprint.clients) {
    const id = crypto.randomUUID();
    const { error: cErr } = await supabase.from('clients').insert({
      id,
      barbershop_id: shopId,
      name: cl.name,
      phone: cl.phone
    });
    if (!cErr) {
      createdClients.push({ id, name: cl.name, phone: cl.phone });
    }
  }

  // 6. Insert realistic appointments across today & current month (guarantees healthy Net Profit > R$ 6.000 in ALL 17 niches!)
  const todayStr = getBrazilDateKey(0);
  const oldReturnDateStr = getBrazilDateKey(-25); // triggers inactive client return campaign!

  const [todayYearStr, todayMonthStr, todayDayStr] = todayStr.split('-');
  const todayDayNum = Math.max(1, Number(todayDayStr) || 1);
  const currentMonthPastDates: string[] = [];
  for (let d = todayDayNum - 1; d >= 1; d--) {
    currentMonthPastDates.push(`${todayYearStr}-${todayMonthStr}-${String(d).padStart(2, '0')}`);
  }
  const historyDates = currentMonthPastDates.length > 0 ? currentMonthPastDates : [todayStr];

  const nonDrawExpenses = blueprint.expenses
    .filter((e) => e.category !== 'draw')
    .reduce((acc, e) => acc + (Number(e.amount) || 0), 0);

  // Target >= R$ 9.500 conservative net profit (even under worst-case 50% commission fallback)
  // so every single niche displays a strong, realistic monthly profit comfortably above R$ 6.000
  const TARGET_CONSERVATIVE_NET_PROFIT = 9500;

  let appointmentsCount = 0;
  if (createdBarbers.length > 0 && createdServices.length > 0 && createdClients.length > 0) {
    type PlannedAppointment = {
      date: string;
      startTime: string;
      barberIdx: number;
      serviceIdx: number;
      clientIdx: number;
      status: 'completed' | 'scheduled';
      notes?: string;
    };

    // Today's live agenda (clean, realistic 5-slot schedule)
    const schedulePlan: PlannedAppointment[] = [
      {
        date: todayStr,
        startTime: '09:00',
        barberIdx: 0,
        serviceIdx: 0,
        clientIdx: 0,
        status: 'completed'
      },
      {
        date: todayStr,
        startTime: '11:00',
        barberIdx: 0,
        serviceIdx: 1 % createdServices.length,
        clientIdx: 1 % createdClients.length,
        status: 'scheduled',
        notes: 'Agendado automaticamente pelo Bot WhatsApp · Lembrete 24h ativo.'
      },
      {
        date: todayStr,
        startTime: '14:30',
        barberIdx: 1 % createdBarbers.length,
        serviceIdx: 2 % createdServices.length,
        clientIdx: 2 % createdClients.length,
        status: 'scheduled',
        notes: 'Confirmado via link público /b/' + shopSlug
      },
      {
        date: todayStr,
        startTime: '10:00',
        barberIdx: 1 % createdBarbers.length,
        serviceIdx: 0,
        clientIdx: 3 % createdClients.length,
        status: 'completed'
      },
      {
        date: todayStr,
        startTime: '15:00',
        barberIdx: 2 % createdBarbers.length,
        serviceIdx: 1 % createdServices.length,
        clientIdx: 4 % createdClients.length,
        status: 'scheduled'
      }
    ];

    // Track conservative net profit accumulated by completed appointments in the current month
    let monthCompletedRevenue = 0;
    let monthConservativeCommission = 0;
    const addCompletedMetrics = (barberIdx: number, serviceIdx: number) => {
      const barber = createdBarbers[barberIdx] || createdBarbers[0];
      const service = createdServices[serviceIdx] || createdServices[0];
      const price = Math.max(0, Number(service.price) || 0);
      const worstCaseRate = Math.max(Number(barber.commissionPct) || 40, 50);
      monthCompletedRevenue += price;
      monthConservativeCommission += (price * worstCaseRate) / 100;
    };

    for (const item of schedulePlan) {
      if (item.status === 'completed') {
        addCompletedMetrics(item.barberIdx, item.serviceIdx);
      }
    }

    // Sort service indices by price descending so combos/main packages drive realistic healthy revenue
    // while still mixing in every service across the catalog
    const sortedServiceIndices = createdServices
      .map((s, idx) => ({ idx, price: Number(s.price) || 0 }))
      .sort((a, b) => b.price - a.price)
      .map((x) => x.idx);
    const topServicePool = sortedServiceIndices.slice(0, Math.max(1, Math.ceil(sortedServiceIndices.length / 2)));

    // Generate realistic completed appointments across the current month until conservative net profit >= R$ 9.500
    const timeSlots = ['09:00', '10:00', '11:00', '13:30', '14:30', '15:30', '16:30', '17:30', '18:30'];
    let seq = 0;
    const MAX_MONTHLY_SEED_APPOINTMENTS = 360;
    while (
      monthCompletedRevenue - monthConservativeCommission - nonDrawExpenses < TARGET_CONSERVATIVE_NET_PROFIT &&
      seq < MAX_MONTHLY_SEED_APPOINTMENTS
    ) {
      const date = historyDates[seq % historyDates.length];
      const barberIdx = seq % createdBarbers.length;
      const useTopPool = seq % 3 !== 2;
      const serviceIdx = useTopPool
        ? topServicePool[seq % topServicePool.length]
        : sortedServiceIndices[seq % sortedServiceIndices.length];
      const clientIdx = seq % createdClients.length;
      const startTime = timeSlots[Math.floor(seq / historyDates.length) % timeSlots.length];

      schedulePlan.push({
        date,
        startTime,
        barberIdx,
        serviceIdx,
        clientIdx,
        status: 'completed'
      });
      addCompletedMetrics(barberIdx, serviceIdx);
      seq += 1;
    }

    // Add 1 historical appointment 25 days ago so Inactive Client Return campaign stays populated
    schedulePlan.push({
      date: oldReturnDateStr,
      startTime: '15:00',
      barberIdx: 0,
      serviceIdx: 0,
      clientIdx: 5 % createdClients.length,
      status: 'completed'
    });

    const rowsWithNotes: Array<Record<string, any>> = schedulePlan.map((item) => {
      const barber = createdBarbers[item.barberIdx] || createdBarbers[0];
      const service = createdServices[item.serviceIdx] || createdServices[0];
      const client = createdClients[item.clientIdx] || createdClients[0];
      const endTime = addMinutesToClock(item.startTime, service.durationMinutes);
      return {
        id: crypto.randomUUID(),
        barbershop_id: shopId,
        barber_id: barber.id,
        service_id: service.id,
        client_id: client.id,
        date: item.date,
        start_time: item.startTime,
        end_time: endTime,
        status: item.status,
        ...(item.notes ? { notes: item.notes } : {})
      };
    });

    // Batch insert in chunks of 100 for fast execution
    const CHUNK_SIZE = 100;
    let stripNotes = false;
    for (let i = 0; i < rowsWithNotes.length; i += CHUNK_SIZE) {
      const slice = rowsWithNotes.slice(i, i + CHUNK_SIZE);
      const payload = stripNotes
        ? slice.map(({ notes: _n, ...rest }) => rest)
        : slice;

      let res = await supabase.from('appointments').insert(payload);
      if (res.error && !stripNotes && /notes|column|schema cache/i.test(res.error.message || '')) {
        stripNotes = true;
        const stripped = slice.map(({ notes: _n, ...rest }) => rest);
        res = await supabase.from('appointments').insert(stripped);
      }
      if (!res.error) {
        appointmentsCount += slice.length;
      }
    }
  }

  // 7. Insert realistic expenses & draws
  for (const exp of blueprint.expenses) {
    const barberId =
      exp.barberIndex !== undefined && createdBarbers[exp.barberIndex]
        ? createdBarbers[exp.barberIndex].id
        : null;
    await supabase.from('finances').insert({
      id: crypto.randomUUID(),
      barbershop_id: shopId,
      type: 'expense',
      description: exp.description,
      amount: exp.amount,
      category: exp.category,
      date: todayStr,
      barber_id: barberId
    });
  }

  // 8. Insert realistic client packages
  for (const pkg of blueprint.packages) {
    const client = createdClients[pkg.clientIndex] || createdClients[0];
    if (!client) continue;
    await supabase.from('client_packages').insert({
      id: crypto.randomUUID(),
      barbershop_id: shopId,
      client_name: client.name,
      client_whatsapp: client.phone,
      package_name: pkg.packageName,
      total_quantity: pkg.totalQuantity,
      remaining_quantity: pkg.remainingQuantity,
      price_paid: pkg.pricePaid
    });
  }

  // 9. Preserve / enrich shop_settings.config with _showcaseMode, Store, Digital Menu, Onboarding Completed & Bot Config
  const shopCtx = {
    id: shopId,
    name: blueprint.brandName,
    slug: shopSlug,
    whatsapp: '5541999000100',
    primary_color: preset.defaultColors.primary
  };

  let nextConfig: Record<string, any> = {
    ...defaultSettings,
    ...existingConfig,
    _showcaseMode: true,
    _scheduleConfirmed: true,
    _shareConfirmed: true,
    _onboarding: {
      status: 'completed',
      currentStep: null,
      completedSteps: ['niche', 'hours', 'professionals', 'services', 'public_link', 'return_period'],
      skippedSteps: [],
      soloOperation: false,
      nicheConfirmed: true,
      publicLinkReviewed: true,
      returnPeriodReviewed: true,
      startedAt: new Date().toISOString(),
      completedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    },
    _botInternalAccess: {
      enabled: true,
      allowSelfChatSlashCommands: true,
      authorizedNumbers: [
        {
          id: 'demo-owner-1',
          name: 'Gestora Demo',
          phoneE164: '5541999000100',
          role: 'manager',
          active: true,
          createdAt: new Date().toISOString()
        }
      ]
    },
    _inactiveWhatsApp: {
      enabled: true,
      templateMode: 'rotate',
      selectedTemplateIds: ['saudade_sutil', 'retorno_recomendado'],
      customIntroMessage: ''
    }
  };

  nextConfig = buildShowcaseDemoStoreWithOrders(nextConfig, shopCtx);
  nextConfig = buildShowcaseDemoMenuWithOrders(nextConfig, shopCtx);

  await saveRawShopConfig(shopId, nextConfig);

  return {
    segmentId: preset.id,
    brandName: blueprint.brandName,
    professionalsCount: createdBarbers.length,
    servicesCount: createdServices.length,
    clientsCount: createdClients.length,
    appointmentsCount
  };
}

export function isValidShowcaseSegment(segmentId: unknown): segmentId is string {
  const clean = String(segmentId || '').trim().toLowerCase();
  return Boolean(clean && Object.prototype.hasOwnProperty.call(SEGMENTS, clean));
}

export function isShowcaseDelivery(segmentId: string): boolean {
  return isDeliverySegment(segmentId);
}
