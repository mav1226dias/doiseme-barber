export type MediaKitNicheId = 'beauty_salon' | 'aesthetics' | 'lash_design' | 'makeup';

export interface MediaKitBarber {
  id: string;
  name: string;
  specialty: string;
  count: number;
  revenue: number;
  commissionPct: number;
  draws: number;
}

export interface MediaKitAppointment {
  id: string;
  barberId: string;
  startTime: string;
  endTime: string;
  clientName: string;
  clientPhone: string;
  serviceName: string;
  servicePrice: number;
  status: 'completed' | 'scheduled';
  notes?: string;
}

export interface MediaKitExpense {
  id: string;
  description: string;
  category: 'draw' | 'fixed' | 'supplies';
  categoryLabel: string;
  barberName?: string;
  date: string;
  amount: number;
}

export interface MediaKitBookingService {
  id: string;
  name: string;
  durationMinutes: number;
  price: number;
}

export interface MediaKitChatMessage {
  id: string;
  sender: 'client' | 'bot';
  text: string;
  time: string;
}

export interface MediaKitProfile {
  id: MediaKitNicheId;
  nicheLabel: string;
  iconKey: 'sparkles' | 'heart' | 'eye' | 'gem';
  sidebarSublabel: string;
  shopName: string;
  ownerName: string;
  slug: string;
  badge: string;
  tagline: string;
  clientPlural: string;
  professionalSingular: string;
  professionalPlural: string;
  serviceSingular: string;
  servicePlural: string;
  recordButtonLabel: string;
  agendaDateHeading: string;
  stats: {
    totalRevenue: number;
    totalAppointments: number;
    totalExpenses: number;
    totalCommissions: number;
    totalDraws: number;
    netProfit: number;
  };
  barbers: MediaKitBarber[];
  appointments: MediaKitAppointment[];
  expenses: MediaKitExpense[];
  bookingServices: MediaKitBookingService[];
  bookingSelectedBarberIndex: number;
  bookingSelectedServiceIndex: number;
  bookingSlots: string[];
  bookingSelectedSlot: string;
  whatsappBookingContactName: string;
  whatsappBookingMessages: MediaKitChatMessage[];
  whatsappOwnerMessages: MediaKitChatMessage[];
}

export const MEDIA_KIT_NICHE_LIST: Array<{ id: MediaKitNicheId; label: string }> = [
  { id: 'beauty_salon', label: 'Salão de Beleza' },
  { id: 'aesthetics', label: 'Clínica de Estética' },
  { id: 'lash_design', label: 'Lash & Sobrancelhas' },
  { id: 'makeup', label: 'Studio de Maquiagem' }
];

export const MEDIA_KIT_PROFILES: Record<MediaKitNicheId, MediaKitProfile> = {
  beauty_salon: {
    id: 'beauty_salon',
    nicheLabel: 'Salão de Beleza',
    iconKey: 'sparkles',
    sidebarSublabel: 'Salão de Beleza',
    shopName: 'Studio Bella Hair',
    ownerName: 'Camila Ferreira',
    slug: 'studio-bella-hair',
    badge: 'Salão Premium',
    tagline: 'Mechas, coloração e terapia capilar',
    clientPlural: 'Clientes',
    professionalSingular: 'Profissional',
    professionalPlural: 'Profissionais',
    serviceSingular: 'Serviço',
    servicePlural: 'Serviços',
    recordButtonLabel: 'Ficha Capilar / Histórico',
    agendaDateHeading: 'Sábado, 05 de Dezembro',
    stats: {
      totalRevenue: 42850,
      totalAppointments: 194,
      totalExpenses: 6420,
      totalCommissions: 17140,
      totalDraws: 2400,
      netProfit: 19290
    },
    barbers: [
      {
        id: 'b1',
        name: 'Camila Ferreira',
        specialty: 'Mechas & Visagismo',
        count: 74,
        revenue: 18400,
        commissionPct: 45,
        draws: 900
      },
      {
        id: 'b2',
        name: 'Juliana Costa',
        specialty: 'Corte & Escova Modelada',
        count: 68,
        revenue: 13950,
        commissionPct: 40,
        draws: 850
      },
      {
        id: 'b3',
        name: 'Larissa Rocha',
        specialty: 'Tratamentos & Cronograma',
        count: 52,
        revenue: 10500,
        commissionPct: 40,
        draws: 650
      }
    ],
    appointments: [
      {
        id: 'a1',
        barberId: 'b1',
        startTime: '09:00',
        endTime: '11:30',
        clientName: 'Fernanda Lopes',
        clientPhone: '(41) 99812-4410',
        serviceName: 'Morena Iluminada + Tratamento',
        servicePrice: 460,
        status: 'completed'
      },
      {
        id: 'a2',
        barberId: 'b1',
        startTime: '13:30',
        endTime: '15:00',
        clientName: 'Patrícia Oliveira',
        clientPhone: '(41) 99741-2208',
        serviceName: 'Corte Bordado + Hidratação',
        servicePrice: 210,
        status: 'scheduled',
        notes: 'Prefere finalização com ondas leves'
      },
      {
        id: 'a3',
        barberId: 'b2',
        startTime: '10:00',
        endTime: '11:00',
        clientName: 'Mariana Souza',
        clientPhone: '(41) 99603-8812',
        serviceName: 'Escova Modelada + Nutrição',
        servicePrice: 145,
        status: 'completed'
      },
      {
        id: 'a4',
        barberId: 'b2',
        startTime: '14:00',
        endTime: '15:30',
        clientName: 'Beatriz Almeida',
        clientPhone: '(41) 99124-5501',
        serviceName: 'Coloração Raiz + Escova',
        servicePrice: 230,
        status: 'scheduled'
      },
      {
        id: 'a5',
        barberId: 'b3',
        startTime: '09:30',
        endTime: '10:45',
        clientName: 'Renata Cardoso',
        clientPhone: '(41) 99540-3321',
        serviceName: 'Terapia Capilar Detox',
        servicePrice: 190,
        status: 'completed'
      },
      {
        id: 'a6',
        barberId: 'b3',
        startTime: '15:00',
        endTime: '16:15',
        clientName: 'Aline Martins',
        clientPhone: '(41) 99877-1190',
        serviceName: 'Reconstrução Joico K-Pak',
        servicePrice: 240,
        status: 'scheduled',
        notes: 'Cliente do pacote mensal de cronograma'
      }
    ],
    expenses: [
      {
        id: 'e1',
        description: 'Reposição L’Oréal & Tonalizantes',
        category: 'supplies',
        categoryLabel: 'Insumos',
        date: '04/12',
        amount: 1850
      },
      {
        id: 'e2',
        description: 'Adiantamento de Comissão',
        category: 'draw',
        categoryLabel: 'Vale',
        barberName: 'Juliana Costa',
        date: '03/12',
        amount: 850
      },
      {
        id: 'e3',
        description: 'Aluguel + Condomínio Batel',
        category: 'fixed',
        categoryLabel: 'Despesa Fixa',
        date: '01/12',
        amount: 3200
      },
      {
        id: 'e4',
        description: 'Adiantamento de Comissão',
        category: 'draw',
        categoryLabel: 'Vale',
        barberName: 'Camila Ferreira',
        date: '01/12',
        amount: 900
      }
    ],
    bookingServices: [
      { id: 's1', name: 'Corte Feminino + Escova Modelada', durationMinutes: 60, price: 145 },
      { id: 's2', name: 'Morena Iluminada + Tratamento', durationMinutes: 150, price: 460 },
      { id: 's3', name: 'Terapia Capilar + Nutrição', durationMinutes: 75, price: 190 },
      { id: 's4', name: 'Coloração Raiz + Finalização', durationMinutes: 90, price: 230 }
    ],
    bookingSelectedBarberIndex: 0,
    bookingSelectedServiceIndex: 0,
    bookingSlots: ['09:00', '10:30', '13:30', '15:00', '16:30', '18:00'],
    bookingSelectedSlot: '15:00',
    whatsappBookingContactName: 'Studio Bella Hair · WhatsApp',
    whatsappBookingMessages: [
      { id: 'm1', sender: 'client', text: 'Oi! Quero agendar corte e escova para sábado à tarde', time: '10:12' },
      {
        id: 'm2',
        sender: 'bot',
        text: 'Olá! Bem-vinda ao *Studio Bella Hair* ✨\n\nEncontrei o serviço *Corte Feminino + Escova Modelada* (R$ 145,00 · 1h).\n\nCom qual profissional você prefere?\n1️⃣ Camila Ferreira\n2️⃣ Juliana Costa\n3️⃣ Larissa Rocha',
        time: '10:12'
      },
      { id: 'm3', sender: 'client', text: 'Pode ser com a Camila', time: '10:13' },
      {
        id: 'm4',
        sender: 'bot',
        text: 'Perfeito! Para *Sábado (05/12)* com *Camila Ferreira*, tenho esses horários livres:\n\n• 13:30\n• 15:00\n• 16:30\n\nQual horário fica melhor para você?',
        time: '10:13'
      },
      { id: 'm5', sender: 'client', text: '15:00 está ótimo!', time: '10:14' },
      {
        id: 'm6',
        sender: 'bot',
        text: '✅ *Agendamento Confirmado!*\n\n📌 *Serviço:* Corte Feminino + Escova Modelada\n👩🏻‍🎨 *Profissional:* Camila Ferreira\n📅 *Data:* Sábado, 05/12 às *15:00*\n💰 *Valor:* R$ 145,00\n\n_Enviaremos um lembrete automático 2 horas antes. Até lá!_',
        time: '10:14'
      }
    ],
    whatsappOwnerMessages: [
      { id: 'o1', sender: 'client', text: '/agenda', time: '08:05' },
      {
        id: 'o2',
        sender: 'bot',
        text: '📅 *Agenda de Hoje — Studio Bella Hair*\n\n• *09:00* — Fernanda Lopes · Morena Iluminada _(Camila)_\n• *09:30* — Renata Cardoso · Terapia Detox _(Larissa)_\n• *10:00* — Mariana Souza · Escova Modelada _(Juliana)_\n• *13:30* — Patrícia Oliveira · Corte Bordado _(Camila)_\n• *15:00* — Aline Martins · Reconstrução _(Larissa)_\n\nTotal previsto hoje: *R$ 1.475,00* (6 atendimentos)',
        time: '08:05'
      },
      { id: 'o3', sender: 'client', text: '/resultado', time: '08:06' },
      {
        id: 'o4',
        sender: 'bot',
        text: '📊 *Resumo Financeiro — Dezembro*\n\n💰 Faturamento bruto: *R$ 42.850,00*\n👥 Comissões da equipe: *R$ 17.140,00*\n🧾 Despesas lançadas: *R$ 6.420,00*\n✅ *Lucro líquido estimado:* *R$ 19.290,00*',
        time: '08:06'
      }
    ]
  },

  aesthetics: {
    id: 'aesthetics',
    nicheLabel: 'Clínica de Estética',
    iconKey: 'heart',
    sidebarSublabel: 'Estética Avançada',
    shopName: 'Clínica Lumina Estética',
    ownerName: 'Dra. Helena Duarte',
    slug: 'clinica-lumina',
    badge: 'Estética Facial & Corporal',
    tagline: 'Protocolos personalizados e rejuvenescimento',
    clientPlural: 'Pacientes',
    professionalSingular: 'Especialista',
    professionalPlural: 'Especialistas',
    serviceSingular: 'Procedimento',
    servicePlural: 'Procedimentos',
    recordButtonLabel: 'Prontuário / Anamnese',
    agendaDateHeading: 'Sábado, 05 de Dezembro',
    stats: {
      totalRevenue: 58400,
      totalAppointments: 142,
      totalExpenses: 9800,
      totalCommissions: 17520,
      totalDraws: 2100,
      netProfit: 31080
    },
    barbers: [
      {
        id: 'e1',
        name: 'Dra. Helena Duarte',
        specialty: 'Harmonização & Bioestimulador',
        count: 54,
        revenue: 28900,
        commissionPct: 35,
        draws: 1000
      },
      {
        id: 'e2',
        name: 'Bianca Nogueira',
        specialty: 'Limpeza de Pele & Peelings',
        count: 52,
        revenue: 16200,
        commissionPct: 30,
        draws: 600
      },
      {
        id: 'e3',
        name: 'Tainá Ribeiro',
        specialty: 'Drenagem & Corporal',
        count: 36,
        revenue: 13300,
        commissionPct: 30,
        draws: 500
      }
    ],
    appointments: [
      {
        id: 'ae1',
        barberId: 'e1',
        startTime: '09:00',
        endTime: '10:00',
        clientName: 'Cláudia Mendonça',
        clientPhone: '(41) 99881-3022',
        serviceName: 'Bioestimulador de Colágeno',
        servicePrice: 1450,
        status: 'completed'
      },
      {
        id: 'ae2',
        barberId: 'e1',
        startTime: '11:00',
        endTime: '12:00',
        clientName: 'Vanessa Moura',
        clientPhone: '(41) 99702-9914',
        serviceName: 'Toxina Botulínica Full Face',
        servicePrice: 1290,
        status: 'scheduled',
        notes: 'Retorno de avaliação incluso após 15 dias'
      },
      {
        id: 'ae3',
        barberId: 'e2',
        startTime: '09:30',
        endTime: '10:45',
        clientName: 'Gabriela Pires',
        clientPhone: '(41) 99210-4455',
        serviceName: 'Limpeza de Pele Premium + LED',
        servicePrice: 240,
        status: 'completed'
      },
      {
        id: 'ae4',
        barberId: 'e2',
        startTime: '14:00',
        endTime: '15:00',
        clientName: 'Débora Teixeira',
        clientPhone: '(41) 99654-7120',
        serviceName: 'Peeling de Diamante + Vitamina C',
        servicePrice: 280,
        status: 'scheduled'
      },
      {
        id: 'ae5',
        barberId: 'e3',
        startTime: '10:00',
        endTime: '11:00',
        clientName: 'Carolina Braga',
        clientPhone: '(41) 99502-6610',
        serviceName: 'Drenagem Linfática Método Renata',
        servicePrice: 210,
        status: 'completed'
      },
      {
        id: 'ae6',
        barberId: 'e3',
        startTime: '15:30',
        endTime: '16:30',
        clientName: 'Isabela Farias',
        clientPhone: '(41) 99180-2244',
        serviceName: 'Sessão Criofrequência Corporal',
        servicePrice: 320,
        status: 'scheduled',
        notes: 'Sessão 3/6 do pacote corporal'
      }
    ],
    expenses: [
      {
        id: 'ex1',
        description: 'Insumos Injetáveis & Dermocosméticos',
        category: 'supplies',
        categoryLabel: 'Insumos',
        date: '04/12',
        amount: 4200
      },
      {
        id: 'ex2',
        description: 'Aluguel Consultório + Esterilização',
        category: 'fixed',
        categoryLabel: 'Despesa Fixa',
        date: '02/12',
        amount: 3500
      },
      {
        id: 'ex3',
        description: 'Adiantamento de Comissão',
        category: 'draw',
        categoryLabel: 'Vale',
        barberName: 'Bianca Nogueira',
        date: '01/12',
        amount: 600
      }
    ],
    bookingServices: [
      { id: 'es1', name: 'Limpeza de Pele Premium + LED', durationMinutes: 75, price: 240 },
      { id: 'es2', name: 'Drenagem Linfática Corporal', durationMinutes: 60, price: 210 },
      { id: 'es3', name: 'Peeling Revitalizante + Vitamina C', durationMinutes: 60, price: 280 },
      { id: 'es4', name: 'Avaliação Harmonização Facial', durationMinutes: 45, price: 180 }
    ],
    bookingSelectedBarberIndex: 1,
    bookingSelectedServiceIndex: 0,
    bookingSlots: ['09:00', '10:30', '14:00', '15:30', '17:00', '18:30'],
    bookingSelectedSlot: '14:00',
    whatsappBookingContactName: 'Clínica Lumina · Atendimento',
    whatsappBookingMessages: [
      { id: 'am1', sender: 'client', text: 'Boa tarde! Gostaria de agendar uma limpeza de pele', time: '14:20' },
      {
        id: 'am2',
        sender: 'bot',
        text: 'Olá! Bem-vinda à *Clínica Lumina Estética* ✨\n\nNosso procedimento *Limpeza de Pele Premium + LED* dura 1h15 e custa *R$ 240,00*.\n\nHorários livres amanhã com *Bianca Nogueira*:\n• 09:00\n• 14:00\n• 16:30',
        time: '14:20'
      },
      { id: 'am3', sender: 'client', text: 'Quero às 14:00 por favor', time: '14:21' },
      {
        id: 'am4',
        sender: 'bot',
        text: '✅ *Procedimento Confirmado!*\n\n💆🏻‍♀️ *Procedimento:* Limpeza de Pele Premium + LED\n👩🏻‍⚕️ *Especialista:* Bianca Nogueira\n📅 *Data:* Sábado, 05/12 às *14:00*\n\n_Chegue 10 min antes para atualizar sua ficha de anamnese._',
        time: '14:21'
      }
    ],
    whatsappOwnerMessages: [
      { id: 'ao1', sender: 'client', text: '/agenda', time: '08:10' },
      {
        id: 'ao2',
        sender: 'bot',
        text: '📅 *Agenda de Hoje — Clínica Lumina*\n\n• *09:00* — Cláudia Mendonça · Bioestimulador _(Dra. Helena)_\n• *09:30* — Gabriela Pires · Limpeza de Pele _(Bianca)_\n• *10:00* — Carolina Braga · Drenagem _(Tainá)_\n• *11:00* — Vanessa Moura · Toxina Full Face _(Dra. Helena)_\n\nTotal previsto hoje: *R$ 3.790,00*',
        time: '08:10'
      },
      { id: 'ao3', sender: 'client', text: '/resultado', time: '08:11' },
      {
        id: 'ao4',
        sender: 'bot',
        text: '📊 *Resumo Financeiro — Dezembro*\n\n💰 Faturamento bruto: *R$ 58.400,00*\n👥 Comissões: *R$ 17.520,00*\n🧾 Despesas: *R$ 9.800,00*\n✅ *Lucro líquido:* *R$ 31.080,00*',
        time: '08:11'
      }
    ]
  },

  lash_design: {
    id: 'lash_design',
    nicheLabel: 'Lash & Sobrancelhas',
    iconKey: 'eye',
    sidebarSublabel: 'Lash Design',
    shopName: 'Olhar Perfeito Studio',
    ownerName: 'Amanda Vieira',
    slug: 'olhar-perfeito-lash',
    badge: 'Lash & Brow Studio',
    tagline: 'Extensão de cílios, brow lamination e design',
    clientPlural: 'Clientes',
    professionalSingular: 'Lash Designer',
    professionalPlural: 'Lash Designers',
    serviceSingular: 'Procedimento',
    servicePlural: 'Procedimentos',
    recordButtonLabel: 'Ficha de Mapping / Retorno',
    agendaDateHeading: 'Sábado, 05 de Dezembro',
    stats: {
      totalRevenue: 26900,
      totalAppointments: 168,
      totalExpenses: 3450,
      totalCommissions: 9415,
      totalDraws: 1200,
      netProfit: 14035
    },
    barbers: [
      {
        id: 'l1',
        name: 'Amanda Vieira',
        specialty: 'Volume Russo & Mega Volume',
        count: 72,
        revenue: 12600,
        commissionPct: 40,
        draws: 500
      },
      {
        id: 'l2',
        name: 'Letícia Gomes',
        specialty: 'Fio a Fio & Volume Brasileiro',
        count: 58,
        revenue: 8900,
        commissionPct: 35,
        draws: 400
      },
      {
        id: 'l3',
        name: 'Sofia Nunes',
        specialty: 'Brow Lamination & Henna',
        count: 38,
        revenue: 5400,
        commissionPct: 35,
        draws: 300
      }
    ],
    appointments: [
      {
        id: 'la1',
        barberId: 'l1',
        startTime: '09:00',
        endTime: '11:00',
        clientName: 'Júlia Monteiro',
        clientPhone: '(41) 99931-1102',
        serviceName: 'Volume Brasileiro (Aplicação)',
        servicePrice: 210,
        status: 'completed'
      },
      {
        id: 'la2',
        barberId: 'l1',
        startTime: '13:30',
        endTime: '15:00',
        clientName: 'Natália Rezende',
        clientPhone: '(41) 99814-7780',
        serviceName: 'Manutenção Volume Russo (20 dias)',
        servicePrice: 155,
        status: 'scheduled',
        notes: 'Mapping gatinho curvatura D · fios 9 a 13mm'
      },
      {
        id: 'la3',
        barberId: 'l2',
        startTime: '10:00',
        endTime: '11:30',
        clientName: 'Rafaela Tavares',
        clientPhone: '(41) 99420-8833',
        serviceName: 'Extensão Fio a Fio Clássico',
        servicePrice: 180,
        status: 'completed'
      },
      {
        id: 'la4',
        barberId: 'l2',
        startTime: '14:30',
        endTime: '16:00',
        clientName: 'Bruna Peixoto',
        clientPhone: '(41) 99765-2041',
        serviceName: 'Volume Egípcio 3D',
        servicePrice: 220,
        status: 'scheduled'
      },
      {
        id: 'la5',
        barberId: 'l3',
        startTime: '09:30',
        endTime: '10:30',
        clientName: 'Priscila Dias',
        clientPhone: '(41) 99312-9091',
        serviceName: 'Brow Lamination + Design',
        servicePrice: 160,
        status: 'completed'
      },
      {
        id: 'la6',
        barberId: 'l3',
        startTime: '15:00',
        endTime: '16:00',
        clientName: 'Luana Cavalcanti',
        clientPhone: '(41) 99201-5572',
        serviceName: 'Lash Lifting + Tintura',
        servicePrice: 175,
        status: 'scheduled'
      }
    ],
    expenses: [
      {
        id: 'le1',
        description: 'Fios Fadvan, Adesivos & Primer',
        category: 'supplies',
        categoryLabel: 'Insumos',
        date: '04/12',
        amount: 950
      },
      {
        id: 'le2',
        description: 'Aluguel Sala Comercial',
        category: 'fixed',
        categoryLabel: 'Despesa Fixa',
        date: '01/12',
        amount: 1800
      },
      {
        id: 'le3',
        description: 'Adiantamento de Comissão',
        category: 'draw',
        categoryLabel: 'Vale',
        barberName: 'Amanda Vieira',
        date: '02/12',
        amount: 500
      }
    ],
    bookingServices: [
      { id: 'ls1', name: 'Volume Brasileiro (Aplicação)', durationMinutes: 120, price: 210 },
      { id: 'ls2', name: 'Manutenção Cílios (até 20 dias)', durationMinutes: 90, price: 155 },
      { id: 'ls3', name: 'Brow Lamination + Design', durationMinutes: 60, price: 160 },
      { id: 'ls4', name: 'Lash Lifting + Nutrição', durationMinutes: 60, price: 175 }
    ],
    bookingSelectedBarberIndex: 0,
    bookingSelectedServiceIndex: 0,
    bookingSlots: ['09:00', '11:00', '13:30', '15:30', '17:30', '19:00'],
    bookingSelectedSlot: '13:30',
    whatsappBookingContactName: 'Olhar Perfeito Studio',
    whatsappBookingMessages: [
      { id: 'lm1', sender: 'client', text: 'Oi! Já deu 18 dias dos meus cílios, quero marcar manutenção', time: '11:04' },
      {
        id: 'lm2',
        sender: 'bot',
        text: 'Oi, Natália! 💖 Que bom cuidar da sua manutenção no prazo!\n\n*Manutenção Volume Russo* (1h30 · R$ 155,00) com *Amanda Vieira*.\n\nHorários disponíveis no Sábado (05/12):\n• 13:30\n• 15:30\n• 17:30',
        time: '11:04'
      },
      { id: 'lm3', sender: 'client', text: 'Pode reservar às 13:30!', time: '11:05' },
      {
        id: 'lm4',
        sender: 'bot',
        text: '✅ *Manutenção Confirmada!*\n\n✨ *Serviço:* Manutenção Volume Russo\n📅 *Data:* Sábado, 05/12 às *13:30*\n💰 *Valor:* R$ 155,00\n\n_Lembrete: venha sem rímel ou maquiagem na área dos olhos._',
        time: '11:05'
      }
    ],
    whatsappOwnerMessages: [
      { id: 'lo1', sender: 'client', text: '/agenda', time: '08:15' },
      {
        id: 'lo2',
        sender: 'bot',
        text: '📅 *Agenda de Hoje — Olhar Perfeito*\n\n• *09:00* — Júlia Monteiro · Volume Brasileiro _(Amanda)_\n• *09:30* — Priscila Dias · Brow Lamination _(Sofia)_\n• *10:00* — Rafaela Tavares · Fio a Fio _(Letícia)_\n• *13:30* — Natália Rezende · Manutenção _(Amanda)_\n\nTotal previsto hoje: *R$ 1.100,00* (6 clientes)',
        time: '08:15'
      },
      { id: 'lo3', sender: 'client', text: '/resultado', time: '08:16' },
      {
        id: 'lo4',
        sender: 'bot',
        text: '📊 *Resumo Financeiro — Dezembro*\n\n💰 Faturamento bruto: *R$ 26.900,00*\n👥 Comissões: *R$ 9.415,00*\n🧾 Despesas: *R$ 3.450,00*\n✅ *Lucro líquido:* *R$ 14.035,00*',
        time: '08:16'
      }
    ]
  },

  makeup: {
    id: 'makeup',
    nicheLabel: 'Studio de Maquiagem',
    iconKey: 'gem',
    sidebarSublabel: 'Maquiagem & Noivas',
    shopName: 'Atelier Glamour Makeup',
    ownerName: 'Valentina Salles',
    slug: 'atelier-glamour-makeup',
    badge: 'Social & Noivas',
    tagline: 'Maquiagem blindada, penteados e dia da noiva',
    clientPlural: 'Clientes',
    professionalSingular: 'Maquiadora',
    professionalPlural: 'Maquiadoras',
    serviceSingular: 'Produção',
    servicePlural: 'Produções',
    recordButtonLabel: 'Ficha de Pele / Referências',
    agendaDateHeading: 'Sábado, 05 de Dezembro',
    stats: {
      totalRevenue: 34600,
      totalAppointments: 118,
      totalExpenses: 4900,
      totalCommissions: 12110,
      totalDraws: 1500,
      netProfit: 17590
    },
    barbers: [
      {
        id: 'm1',
        name: 'Valentina Salles',
        specialty: 'Noivas & Pele Blindada',
        count: 48,
        revenue: 16800,
        commissionPct: 40,
        draws: 700
      },
      {
        id: 'm2',
        name: 'Giovanna Prado',
        specialty: 'Make Social & Formandas',
        count: 42,
        revenue: 10900,
        commissionPct: 35,
        draws: 450
      },
      {
        id: 'm3',
        name: 'Clara Bastos',
        specialty: 'Penteados & Baby Liss',
        count: 28,
        revenue: 6900,
        commissionPct: 35,
        draws: 350
      }
    ],
    appointments: [
      {
        id: 'ma1',
        barberId: 'm1',
        startTime: '10:00',
        endTime: '12:00',
        clientName: 'Helena Vasconcelos',
        clientPhone: '(41) 99944-6120',
        serviceName: 'Teste de Maquiagem Noiva',
        servicePrice: 480,
        status: 'completed'
      },
      {
        id: 'ma2',
        barberId: 'm1',
        startTime: '14:00',
        endTime: '15:30',
        clientName: 'Marcela Queiroz',
        clientPhone: '(41) 99801-7315',
        serviceName: 'Make Blindada + Cílios Postiços',
        servicePrice: 290,
        status: 'scheduled',
        notes: 'Madrinha de casamento · vestido verde esmeralda'
      },
      {
        id: 'ma3',
        barberId: 'm2',
        startTime: '13:00',
        endTime: '14:15',
        clientName: 'Lívia Barros',
        clientPhone: '(41) 99512-3044',
        serviceName: 'Maquiagem Social Glow',
        servicePrice: 240,
        status: 'completed'
      },
      {
        id: 'ma4',
        barberId: 'm2',
        startTime: '15:00',
        endTime: '16:15',
        clientName: 'Daniela Azevedo',
        clientPhone: '(41) 99608-4122',
        serviceName: 'Maquiagem Formanda',
        servicePrice: 280,
        status: 'scheduled'
      },
      {
        id: 'ma5',
        barberId: 'm3',
        startTime: '13:30',
        endTime: '14:45',
        clientName: 'Marcela Queiroz',
        clientPhone: '(41) 99801-7315',
        serviceName: 'Penteado Semi-Preso Ondulado',
        servicePrice: 220,
        status: 'scheduled'
      },
      {
        id: 'ma6',
        barberId: 'm3',
        startTime: '15:30',
        endTime: '16:30',
        clientName: 'Daniela Azevedo',
        clientPhone: '(41) 99608-4122',
        serviceName: 'Coque Despojado Luxo',
        servicePrice: 230,
        status: 'scheduled'
      }
    ],
    expenses: [
      {
        id: 'me1',
        description: 'Bases Dior, MAC & Fixadores Blindados',
        category: 'supplies',
        categoryLabel: 'Insumos',
        date: '04/12',
        amount: 2100
      },
      {
        id: 'me2',
        description: 'Aluguel Atelier + Iluminação',
        category: 'fixed',
        categoryLabel: 'Despesa Fixa',
        date: '01/12',
        amount: 2100
      },
      {
        id: 'me3',
        description: 'Adiantamento de Comissão',
        category: 'draw',
        categoryLabel: 'Vale',
        barberName: 'Valentina Salles',
        date: '02/12',
        amount: 700
      }
    ],
    bookingServices: [
      { id: 'ms1', name: 'Make Blindada + Cílios Postiços', durationMinutes: 90, price: 290 },
      { id: 'ms2', name: 'Combo Make + Penteado Festa', durationMinutes: 150, price: 470 },
      { id: 'ms3', name: 'Maquiagem Social Glow', durationMinutes: 75, price: 240 },
      { id: 'ms4', name: 'Penteado Festa / Madrinha', durationMinutes: 60, price: 220 }
    ],
    bookingSelectedBarberIndex: 0,
    bookingSelectedServiceIndex: 1,
    bookingSlots: ['09:30', '11:30', '14:00', '15:30', '17:00', '18:30'],
    bookingSelectedSlot: '14:00',
    whatsappBookingContactName: 'Atelier Glamour Makeup',
    whatsappBookingMessages: [
      { id: 'mm1', sender: 'client', text: 'Oi! Tenho um casamento sábado e quero make + penteado', time: '16:02' },
      {
        id: 'mm2',
        sender: 'bot',
        text: 'Olá! ✨ Bem-vinda ao *Atelier Glamour Makeup*.\n\nNosso *Combo Make + Penteado Festa* dura 2h30 e inclui cílios postiços e pele blindada (*R$ 470,00*).\n\nHorários disponíveis no Sábado (05/12):\n• 11:30\n• 14:00\n• 15:30',
        time: '16:02'
      },
      { id: 'mm3', sender: 'client', text: 'Quero às 14:00 com a Valentina!', time: '16:03' },
      {
        id: 'mm4',
        sender: 'bot',
        text: '✅ *Produção Confirmada!*\n\n💄 *Serviço:* Combo Make + Penteado Festa\n👩🏻‍🎨 *Equipe:* Valentina Salles & Clara Bastos\n📅 *Data:* Sábado, 05/12 às *14:00*\n💰 *Valor:* R$ 470,00\n\n_Dica: venha com o cabelo limpo e seco para melhor fixação do penteado._',
        time: '16:03'
      }
    ],
    whatsappOwnerMessages: [
      { id: 'mo1', sender: 'client', text: '/agenda', time: '09:00' },
      {
        id: 'mo2',
        sender: 'bot',
        text: '📅 *Agenda de Hoje — Atelier Glamour*\n\n• *10:00* — Helena Vasconcelos · Teste Noiva _(Valentina)_\n• *13:00* — Lívia Barros · Make Glow _(Giovanna)_\n• *13:30* — Marcela Queiroz · Penteado + Make _(Clara/Valentina)_\n• *15:00* — Daniela Azevedo · Formanda _(Giovanna/Clara)_\n\nTotal previsto hoje: *R$ 1.740,00*',
        time: '09:00'
      },
      { id: 'mo3', sender: 'client', text: '/resultado', time: '09:01' },
      {
        id: 'mo4',
        sender: 'bot',
        text: '📊 *Resumo Financeiro — Dezembro*\n\n💰 Faturamento bruto: *R$ 34.600,00*\n👥 Comissões: *R$ 12.110,00*\n🧾 Despesas: *R$ 4.900,00*\n✅ *Lucro líquido:* *R$ 17.590,00*',
        time: '09:01'
      }
    ]
  }
};
