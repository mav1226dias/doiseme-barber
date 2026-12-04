import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import express from 'express';
import {
  generateOpaqueId,
  generateOpaqueToken,
  maskEmailForLog
} from '../src/lib/opaqueIds.js';
import {
  createDigitalMenuOrder,
  getPublicDigitalMenuPayload,
  getPublicTrackedOrderPayload,
  updateDigitalMenuLayout,
  upsertMenuCategory,
  upsertMenuItem
} from '../src/lib/digitalMenu.js';
import {
  getPublicStorefrontPayload,
  updateVirtualStoreLayout,
  upsertStoreCategory,
  upsertStoreProduct
} from '../src/lib/virtualStore.js';
import {
  CreatePublicSlugAppointmentSchema,
  PackageSearchSchema
} from '../src/lib/validation.js';
import { createCommunicationRouter } from '../src/modules/communication/routes.js';
import { commSqliteDevStore } from '../src/modules/communication/storage/commSqliteDevStore.js';

function startTestServer(app: express.Express): Promise<{ baseUrl: string; close: () => Promise<void> }> {
  return new Promise((resolve, reject) => {
    const server = http.createServer(app);
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') {
        reject(new Error('Failed to bind ephemeral port'));
        return;
      }
      resolve({
        baseUrl: `http://127.0.0.1:${addr.port}`,
        close: () =>
          new Promise<void>((resClose, rejClose) =>
            server.close((err) => (err ? rejClose(err) : resClose()))
          )
      });
    });
  });
}

describe('Auditoria e Hardening de Slugs Sensíveis e Caminhos de API', () => {
  beforeEach(() => {
    process.env.NODE_ENV = 'development';
    process.env.COMM_STORAGE_MODE = 'local_dev';
    process.env.COMM_ENCRYPTION_KEY = 'c'.repeat(64);
    commSqliteDevStore.resetForTests(':memory:');
  });

  it('1. gera identificadores e tokens opacos via CSPRNG com alta entropia, sem colisões e sem PII', () => {
    const sampleCount = 2000;
    const idSet = new Set<string>();
    const tokenSet = new Set<string>();

    for (let i = 0; i < sampleCount; i += 1) {
      const id = generateOpaqueId('mord', 16);
      assert.match(id, /^mord_[A-Za-z0-9_-]{20,}$/);
      assert.equal(idSet.has(id), false, `Colisão detectada em ID opaco: ${id}`);
      idSet.add(id);

      const token = generateOpaqueToken(16);
      assert.match(token, /^[0-9a-f]{32}$/);
      assert.equal(tokenSet.has(token), false, `Colisão detectada em token opaco: ${token}`);
      tokenSet.add(token);
    }

    assert.equal(idSet.size, sampleCount);
    assert.equal(tokenSet.size, sampleCount);

    // Masking nunca expõe parte local completa
    assert.equal(maskEmailForLog('joaosilva@exemplo.com.br'), 'jo***@exemplo.com.br');
    assert.equal(maskEmailForLog('ab@x.co'), 'a*@x.co');
    assert.equal(maskEmailForLog('invalid'), '***');
  });

  it('2. payloads públicos de Loja Virtual, Cardápio Digital e Acompanhamento omitem IDs internos do banco e PII', () => {
    const internalShop = {
      id: 'internal-uuid-999-secret',
      name: 'Bistrô Paulista',
      slug: 'bistro-paulista',
      whatsapp: '11999990000'
    };

    // Cardápio Digital: IDs opacos sem Math.random() e sem shop.id no retorno público
    let menuCfg = updateDigitalMenuLayout({}, { enabled: true, isOpen: true }, internalShop);
    const catMenu = upsertMenuCategory(menuCfg, { name: 'Lanches' }, null, internalShop);
    menuCfg = catMenu.nextConfig;
    const itemMenu = upsertMenuItem(
      menuCfg,
      { name: 'Burger Artesanal', price: 36, categoryId: catMenu.category.id },
      null,
      internalShop
    );
    menuCfg = itemMenu.nextConfig;

    assert.match(catMenu.category.id, /^mcat_[A-Za-z0-9_-]{16,}$/);
    assert.match(itemMenu.item.id, /^mitem_[A-Za-z0-9_-]{16,}$/);

    const publicMenu = getPublicDigitalMenuPayload(menuCfg, internalShop);
    assert.equal((publicMenu.shop as any).id, undefined);
    assert.equal(publicMenu.shop.slug, 'bistro-paulista');
    assert.equal(publicMenu.shop.name, 'Bistrô Paulista');

    const createdMenuOrder = createDigitalMenuOrder(
      menuCfg,
      {
        customerName: 'Ana Paula Ferreira',
        customerPhone: '11988887777',
        fulfillmentType: 'pickup',
        paymentMethod: 'pix',
        items: [{ itemId: itemMenu.item.id, quantity: 1 }]
      },
      internalShop
    );
    assert.match(createdMenuOrder.order.id, /^mord_[A-Za-z0-9_-]{16,}$/);
    assert.match(createdMenuOrder.order.trackingToken, /^[0-9a-f]{32}$/);

    const tracked = getPublicTrackedOrderPayload(createdMenuOrder.order);
    assert.equal((tracked as any).customerPhone, undefined);
    assert.equal((tracked as any).trackingToken, undefined);
    assert.equal(tracked.customerFirstName, 'Ana');

    // Loja Virtual: IDs opacos e omissão de shop.id no payload público
    let storeCfg = updateVirtualStoreLayout({}, { enabled: true }, internalShop);
    const catStore = upsertStoreCategory(storeCfg, { name: 'Cosméticos' }, null, internalShop);
    storeCfg = catStore.nextConfig;
    const prodStore = upsertStoreProduct(
      storeCfg,
      { name: 'Pomada Efeito Seco', price: 49, stock: 8, categoryId: catStore.category.id },
      null,
      internalShop
    );
    storeCfg = prodStore.nextConfig;

    assert.match(catStore.category.id, /^cat_[A-Za-z0-9_-]{16,}$/);
    assert.match(prodStore.product.id, /^prod_[A-Za-z0-9_-]{16,}$/);

    const publicStore = getPublicStorefrontPayload(storeCfg, internalShop);
    assert.equal((publicStore.shop as any).id, undefined);
    assert.equal(publicStore.shop.slug, 'bistro-paulista');
  });

  it('3. rotas da Central de Comunicação bloqueiam acesso sem autenticação e tentativas cross-tenant, e removem supressão sem telefone na URL', async () => {
    const app = express();
    app.use(express.json());

    app.use(
      '/api',
      createCommunicationRouter({
        authenticateToken: (req: any, res, next) => {
          const auth = String(req.headers['authorization'] || '');
          if (auth === 'Bearer tenant-alpha') {
            req.user = { id: 'usr-a', barbershopId: 'org-alpha', role: 'admin', email: 'a@alpha.local' };
            next();
            return;
          }
          if (auth === 'Bearer tenant-beta') {
            req.user = { id: 'usr-b', barbershopId: 'org-beta', role: 'admin', email: 'b@beta.local' };
            next();
            return;
          }
          res.status(401).json({ error: 'Não autenticado' });
        },
        requireMaster: (_req, res) => {
          res.status(403).json({ error: 'Somente Master' });
        }
      })
    );

    const srv = await startTestServer(app);
    try {
      // 3a. Rejeita chamada sem sessão
      const unauthRes = await fetch(`${srv.baseUrl}/api/comm/suppressions/remove`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: '11999998888' })
      });
      assert.equal(unauthRes.status, 401);

      // 3b. Alpha adiciona e remove supressão via body JSON (sem PII na URL)
      const addAlpha = await fetch(`${srv.baseUrl}/api/comm/suppressions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer tenant-alpha'
        },
        body: JSON.stringify({ phone: '11977776666', reason: 'opt_out_manual' })
      });
      assert.equal(addAlpha.status, 201);

      // 3c. Beta NÃO pode remover supressão de Alpha nem forjando organization_id
      const crossTenantTamper = await fetch(`${srv.baseUrl}/api/comm/suppressions/remove`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer tenant-beta'
        },
        body: JSON.stringify({
          organization_id: 'org-alpha',
          phone: '11977776666'
        })
      });
      assert.equal(crossTenantTamper.status, 403);
      const crossBody = (await crossTenantTamper.json()) as any;
      assert.equal(crossBody.code, 'COMM_CROSS_TENANT_DENIED');

      // 3d. Beta tentando remover sem organization_id só opera no escopo de Beta (não remove de Alpha)
      const betaOwnScope = await fetch(`${srv.baseUrl}/api/comm/suppressions/remove`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer tenant-beta'
        },
        body: JSON.stringify({ phone: '11977776666' })
      });
      assert.equal(betaOwnScope.status, 200);
      assert.equal(((await betaOwnScope.json()) as any).removed, false);

      // 3e. Alpha remove a própria supressão com sucesso
      const removeAlpha = await fetch(`${srv.baseUrl}/api/comm/suppressions/remove`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer tenant-alpha'
        },
        body: JSON.stringify({ phone: '11977776666' })
      });
      assert.equal(removeAlpha.status, 200);
      assert.equal(((await removeAlpha.json()) as any).removed, true);
    } finally {
      await srv.close();
    }
  });

  it('4. schemas BFF validam agendamento público por slug sem barbershopId e busca de pacotes via POST', () => {
    const validBooking = CreatePublicSlugAppointmentSchema.safeParse({
      barberId: 'barber-1',
      serviceId: 'svc-1',
      clientName: 'Marcos Oliveira',
      clientPhone: '11988887777',
      date: '2026-12-20',
      startTime: '14:30',
      durationMinutes: 45
    });
    assert.equal(validBooking.success, true);

    const invalidDate = CreatePublicSlugAppointmentSchema.safeParse({
      barberId: 'barber-1',
      serviceId: 'svc-1',
      clientName: 'Marcos',
      clientPhone: '11988887777',
      date: '20/12/2026',
      startTime: '14:30'
    });
    assert.equal(invalidDate.success, false);

    assert.equal(PackageSearchSchema.safeParse({ whatsapp: '11999998888' }).success, true);
    assert.equal(PackageSearchSchema.safeParse({ whatsapp: '12' }).success, false);
  });

  it('5. frontend não envia shop.id/barbershopId no fluxo público de agendamento, não vaza segredos e não gera source maps', () => {
    const repoRoot = path.resolve(process.cwd());

    const bookingSrc = fs.readFileSync(path.join(repoRoot, 'src/pages/public/Booking.tsx'), 'utf8');
    assert.equal(bookingSrc.includes('/api/barbershops/'), false);
    assert.equal(bookingSrc.includes('barbershopId: shop.id'), false);
    assert.ok(bookingSrc.includes('/booking-data'));
    assert.ok(bookingSrc.includes('/availability?'));
    assert.ok(bookingSrc.includes('/appointments'));

    const packagesSrc = fs.readFileSync(path.join(repoRoot, 'src/pages/admin/Packages.tsx'), 'utf8');
    assert.equal(packagesSrc.includes('packages/search?whatsapp='), false);
    assert.ok(packagesSrc.includes("method: 'POST'"));

    const commHubSrc = fs.readFileSync(path.join(repoRoot, 'src/lib/communicationHub.ts'), 'utf8');
    assert.equal(commHubSrc.includes('/comm/suppressions/${encodeURIComponent'), false);
    assert.ok(commHubSrc.includes('/comm/suppressions/remove'));

    const profileSrc = fs.readFileSync(path.join(repoRoot, 'src/pages/admin/Profile.tsx'), 'utf8');
    assert.equal(profileSrc.includes('[DEBUG] Saving Payload'), false);
    assert.equal(profileSrc.includes('`${shop.id}/${fileName}`'), false);

    const resetPwdSrc = fs.readFileSync(path.join(repoRoot, 'src/pages/admin/ResetPassword.tsx'), 'utf8');
    assert.ok(resetPwdSrc.includes('window.history.replaceState'));

    const viteCfg = fs.readFileSync(path.join(repoRoot, 'vite.config.ts'), 'utf8');
    assert.equal(/sourcemap\s*:\s*true/.test(viteCfg), false);

    // Garantir ausência de segredos em variáveis VITE_* no frontend (exceto src/config/envConfig.ts que apenas os rejeita/valida)
    const srcFilesToCheck = [
      'src/pages/public/Booking.tsx',
      'src/pages/public/DigitalMenu.tsx',
      'src/pages/public/Storefront.tsx',
      'src/lib/api.ts',
      'src/db/supabase.ts'
    ];
    for (const relPath of srcFilesToCheck) {
      const content = fs.readFileSync(path.join(repoRoot, relPath), 'utf8');
      for (const forbidden of [
        'SUPABASE_SERVICE_ROLE_KEY',
        'JWT_SECRET',
        'COMM_ENCRYPTION_KEY',
        'META_APP_SECRET',
        'MP_ACCESS_TOKEN',
        'CRON_SECRET'
      ]) {
        assert.equal(content.includes(forbidden), false, `Identificador sensível ${forbidden} encontrado em ${relPath}`);
      }
    }
  });
});
