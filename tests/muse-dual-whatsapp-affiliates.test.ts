import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_BEAUTY_NICHE,
  MAX_SUB_AFFILIATE_COMMISSION_PERCENT,
  MIN_SUB_AFFILIATE_COMMISSION_PERCENT,
  buildAffiliateSlotInstanceName,
  buildMuseLiveReport,
  clampSubAffiliateCommission,
  generateLunaCoachingReply,
  generateLunaInfluencerTurn,
  generateSecureAffiliatePassword,
  getAffiliateEvoConfigKey,
  getAffiliateEvoLogsKey,
  normalizeAffiliateWhatsAppSlot,
  parseSlashCreateAffiliateCommand,
  slugifyAffiliateCode,
  validateSubAffiliateCommission,
  type MuseReportSnapshot
} from '../src/modules/affiliates/museAffiliateService.js';

const sampleSnapshot: MuseReportSnapshot = {
  affiliateName: 'Muse AI',
  affiliateCode: 'muse',
  prospecting: {
    whatsappConnected: true,
    connectedPhone: '5511999990001',
    totalContacts: 42,
    pendingContacts: 12,
    sentContacts: 20,
    repliedContacts: 10,
    activeConversations: 14,
    hotLeadsCount: 4,
    messagesSentRecent: 25,
    lunaEnabled: true,
    trainingRulesCount: 3
  },
  network: {
    totalSubAffiliates: 5,
    activeSubAffiliates: 4,
    createdByLunaCount: 2,
    createdByMuseCount: 2,
    createdByEvolutionCount: 1,
    totalClicks: 320,
    uniqueClicks: 245,
    totalReferrals: 18,
    trialCount: 7,
    activePaidCount: 9,
    pendingAmount: 180.5,
    availableAmount: 420.0,
    paidAmount: 950.0,
    totalEarned: 1550.5,
    totalGrossSales: 4850.0,
    topPerformers: [
      {
        name: 'Camila Lash Creator',
        code: 'camila-lash',
        commissionPercent: 35,
        clicksCount: 140,
        referralsCount: 8,
        activePaidCount: 5,
        totalEarned: 720.0
      }
    ]
  }
};

test('Dual WhatsApp slot normalization and storage key isolation preserve backward compatibility', () => {
  assert.equal(normalizeAffiliateWhatsAppSlot(undefined), 'prospecting');
  assert.equal(normalizeAffiliateWhatsAppSlot('prospecting'), 'prospecting');
  assert.equal(normalizeAffiliateWhatsAppSlot('coaching'), 'coaching');
  assert.equal(normalizeAffiliateWhatsAppSlot('relatorios'), 'coaching');
  assert.equal(normalizeAffiliateWhatsAppSlot('2'), 'coaching');

  assert.equal(getAffiliateEvoConfigKey('aff-1', 'prospecting'), 'affiliate_evo_config:aff-1');
  assert.equal(getAffiliateEvoLogsKey('aff-1', 'prospecting'), 'affiliate_evo_logs:aff-1');

  assert.equal(getAffiliateEvoConfigKey('aff-1', 'coaching'), 'affiliate_evo_config_coaching:aff-1');
  assert.equal(getAffiliateEvoLogsKey('aff-1', 'coaching'), 'affiliate_evo_logs_coaching:aff-1');

  const inst1 = buildAffiliateSlotInstanceName({ id: 'abc123456', code: 'muse' }, 'prospecting');
  const inst2 = buildAffiliateSlotInstanceName({ id: 'abc123456', code: 'muse' }, 'coaching');
  assert.notEqual(inst1, inst2);
  assert.ok(inst2.includes('_coach_'));
});

test('Sub-affiliate commission governance enforces 5% to 40% ceiling strictly', () => {
  assert.equal(MIN_SUB_AFFILIATE_COMMISSION_PERCENT, 5);
  assert.equal(MAX_SUB_AFFILIATE_COMMISSION_PERCENT, 40);

  assert.equal(validateSubAffiliateCommission(5).valid, true);
  assert.equal(validateSubAffiliateCommission(25).valid, true);
  assert.equal(validateSubAffiliateCommission(40).valid, true);

  assert.equal(validateSubAffiliateCommission(4).valid, false);
  assert.equal(validateSubAffiliateCommission(41).valid, false);
  assert.equal(validateSubAffiliateCommission(50).valid, false);
  assert.equal(validateSubAffiliateCommission('abc').valid, false);

  assert.equal(clampSubAffiliateCommission(55), 40);
  assert.equal(clampSubAffiliateCommission(2), 5);
  assert.equal(clampSubAffiliateCommission(32), 32);
});

test('Slash command /criar-afiliado parses positional and key-value formats cleanly', () => {
  const parsed1 = parseSlashCreateAffiliateCommand(
    '/criar-afiliado Juliana Nails | juliana@beleza.com | 35% | 11988887777 | ju-nails'
  );
  assert.ok(parsed1);
  assert.equal(parsed1.readyToCreate, true);
  assert.equal(parsed1.name, 'Juliana Nails');
  assert.equal(parsed1.email, 'juliana@beleza.com');
  assert.equal(parsed1.commissionPercent, 35);
  assert.equal(parsed1.phoneWhatsapp, '11988887777');
  assert.equal(parsed1.code, 'ju-nails');

  const parsed2 = parseSlashCreateAffiliateCommand(
    '/afiliado nome: Ana Cílios | email: ANA@STUDIO.COM | comissao: 40 | whatsapp: 21977776666'
  );
  assert.ok(parsed2);
  assert.equal(parsed2.name, 'Ana Cílios');
  assert.equal(parsed2.email, 'ana@studio.com');
  assert.equal(parsed2.commissionPercent, 40);
  assert.equal(parsed2.phoneWhatsapp, '21977776666');

  // Missing email should return null
  assert.equal(parseSlashCreateAffiliateCommand('/criar-afiliado Maria Sem Email | 30%'), null);
});

test('Secure affiliate password & slug generation produce valid credentials', () => {
  const pwd = generateSecureAffiliatePassword();
  assert.equal(pwd.length, 12);
  assert.match(pwd, /[A-Z]/);
  assert.match(pwd, /[a-z]/);
  assert.match(pwd, /\d/);
  assert.match(pwd, /[@#$%&*!]/);

  assert.equal(slugifyAffiliateCode('Júlia Cílios & Beleza'), 'julia-cilios-beleza');
  assert.ok(slugifyAffiliateCode('A').startsWith('parceira-'));
});

test('Live Muse report includes female beauty niche, WhatsApp 1 stats, and sub-affiliate network metrics', () => {
  const report = buildMuseLiveReport(sampleSnapshot);
  assert.ok(report.includes('Beleza Feminina'));
  assert.ok(report.includes('WhatsApp 1'));
  assert.ok(report.includes('Rede de Afiliados'));
  assert.ok(report.includes('Camila Lash Creator'));
  assert.ok(report.includes('/criar-afiliado'));
});

test('WhatsApp 2 coaching handler processes /relatorio, /treinar, and /criar-afiliado deterministically', async () => {
  const rep = await generateLunaCoachingReply({
    museMessage: '/relatorio',
    affiliateName: 'Muse AI',
    trainingNotes: [],
    reportSnapshot: sampleSnapshot,
    defaultCommissionPercent: 30,
    history: []
  });
  assert.equal(rep.intent, 'request_report');
  assert.equal(rep.shouldSendReport, true);
  assert.ok(rep.reply.includes('Camila Lash Creator'));

  const train = await generateLunaCoachingReply({
    museMessage: '/treinar Destaque sempre a comissão recorrente de até 40% para criadoras de beleza',
    affiliateName: 'Muse AI',
    trainingNotes: [],
    reportSnapshot: sampleSnapshot,
    defaultCommissionPercent: 30,
    history: []
  });
  assert.equal(train.intent, 'train_approach');
  assert.equal(
    train.newTrainingRule,
    'Destaque sempre a comissão recorrente de até 40% para criadoras de beleza'
  );

  const create = await generateLunaCoachingReply({
    museMessage: '/criar-afiliado Bianca Estética | bianca@beleza.com | 40% | 11999991111',
    affiliateName: 'Muse AI',
    trainingNotes: [],
    reportSnapshot: sampleSnapshot,
    defaultCommissionPercent: 30,
    history: []
  });
  assert.equal(create.intent, 'create_affiliate');
  assert.ok(create.affiliateToCreate);
  assert.equal(create.affiliateToCreate.email, 'bianca@beleza.com');
  assert.equal(create.affiliateToCreate.commissionPercent, 40);
});

test('WhatsApp 1 micro-influencer Luna fallback captures email for affiliate onboarding in female beauty niche', async () => {
  const prevKeys = [
    process.env.GEMINI_PROSPECTING_API_KEY,
    process.env.GEMINI_API_KEY,
    process.env.GOOGLE_GEMINI_API_KEY,
    process.env.GOOGLE_AI_API_KEY,
    process.env.GOOGLE_API_KEY,
    process.env.GEMINI_KEY
  ];
  delete process.env.GEMINI_PROSPECTING_API_KEY;
  delete process.env.GEMINI_API_KEY;
  delete process.env.GOOGLE_GEMINI_API_KEY;
  delete process.env.GOOGLE_AI_API_KEY;
  delete process.env.GOOGLE_API_KEY;
  delete process.env.GEMINI_KEY;

  try {
    const res = await generateLunaInfluencerTurn({
      contactName: 'Bruna Nails',
      contactPhone: '5511988881111',
      affiliateName: 'Muse AI',
      lashSalesUrl: 'https://doisemepro.vercel.app/lash/muse',
      generalSalesUrl: 'https://doisemepro.vercel.app/r/muse',
      maxCommissionPercent: 40,
      defaultCommissionPercent: 35,
      history: [],
      latestUserMessage: 'Amei! Pode criar meu acesso, meu email é bruna.nails@gmail.com'
    });

    assert.equal(res.stage, 'sale_accepted');
    assert.ok(res.proposedAffiliate?.readyToCreate);
    assert.equal(res.proposedAffiliate?.email, 'bruna.nails@gmail.com');
    assert.equal(res.proposedAffiliate?.commissionPercent, 35);
    assert.equal(res.proposedAffiliate?.niche, DEFAULT_BEAUTY_NICHE);
  } finally {
    if (prevKeys[0]) process.env.GEMINI_PROSPECTING_API_KEY = prevKeys[0];
    if (prevKeys[1]) process.env.GEMINI_API_KEY = prevKeys[1];
    if (prevKeys[2]) process.env.GOOGLE_GEMINI_API_KEY = prevKeys[2];
    if (prevKeys[3]) process.env.GOOGLE_AI_API_KEY = prevKeys[3];
    if (prevKeys[4]) process.env.GOOGLE_API_KEY = prevKeys[4];
    if (prevKeys[5]) process.env.GEMINI_KEY = prevKeys[5];
  }
});
