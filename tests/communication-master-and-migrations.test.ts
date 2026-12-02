import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import http from 'node:http';
import { CommDomainError } from '../src/modules/communication/types.js';
import { commSqliteDevStore } from '../src/modules/communication/storage/commSqliteDevStore.js';
import { communicationService } from '../src/modules/communication/core/communicationService.js';
import { createCommunicationRouter } from '../src/modules/communication/routes.js';
import type { AuthenticatedCommActor } from '../src/modules/communication/core/permissions.js';

const masterActor: AuthenticatedCommActor = {
  userId: 'master-1',
  role: 'master',
  organizationId: 'org-master',
  email: 'master@test.local'
};

const adminActor: AuthenticatedCommActor = {
  userId: 'admin-1',
  role: 'admin',
  organizationId: 'org-shop-1',
  email: 'admin@test.local'
};

const barberActor: AuthenticatedCommActor = {
  userId: 'barber-1',
  role: 'barber',
  organizationId: 'org-shop-1',
  email: 'barber@test.local'
};

function stripSqlComments(sql: string): string {
  return sql
    .split('\n')
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n');
}

describe('Communication Hub — Master Access Controls & Additive SQL Migrations', () => {
  const prevStorageMode = process.env.COMM_STORAGE_MODE;

  before(() => {
    process.env.COMM_STORAGE_MODE = 'local_dev';
    commSqliteDevStore.resetForTests(':memory:');
  });

  after(() => {
    commSqliteDevStore.resetForTests();
    if (prevStorageMode === undefined) {
      delete process.env.COMM_STORAGE_MODE;
    } else {
      process.env.COMM_STORAGE_MODE = prevStorageMode;
    }
  });

  it('lists and toggles official module access strictly for master actors', async () => {
    // Non-master actors must be denied
    await assert.rejects(
      () => communicationService.listOfficialModuleAccess(adminActor),
      (err: unknown) => err instanceof CommDomainError && err.statusCode === 403
    );
    await assert.rejects(
      () => communicationService.listOfficialModuleAccess(barberActor),
      (err: unknown) => err instanceof CommDomainError && err.statusCode === 403
    );

    // Master enables org-shop-a and leaves org-shop-b disabled
    await communicationService.setOfficialModuleAccess(masterActor, 'org-shop-a', {
      enabled: true,
      status: 'enabled'
    });
    await communicationService.setOfficialModuleAccess(masterActor, 'org-shop-b', {
      enabled: false,
      status: 'disabled'
    });

    const overview = await communicationService.listOfficialModuleAccess(masterActor);
    const shopA = overview.organizations.find((o) => o.organization_id === 'org-shop-a');
    const shopB = overview.organizations.find((o) => o.organization_id === 'org-shop-b');

    assert.ok(shopA);
    assert.equal(shopA.official_module_enabled, true);
    assert.equal(shopA.official_module_status, 'enabled');

    assert.ok(shopB);
    assert.equal(shopB.official_module_enabled, false);
    assert.equal(shopB.official_module_status, 'disabled');
    assert.equal(overview.storage.mode, 'local_dev');
  });

  it('exposes Master HTTP routes for official access overview and additive migration SQL with strict RBAC', async () => {
    const app = express();
    app.use(express.json());

    let currentRole: 'master' | 'admin' = 'master';
    const router = createCommunicationRouter({
      authenticateToken: (req, _res, next) => {
        (req as any).user = {
          id: currentRole === 'master' ? 'master-1' : 'admin-1',
          role: currentRole,
          barbershopId: currentRole === 'master' ? 'org-master' : 'org-shop-1'
        };
        next();
      },
      requireMaster: (req, res, next) => {
        if ((req as any).user?.role !== 'master') {
          res.status(403).json({ error: 'Acesso restrito ao master.' });
          return;
        }
        next();
      }
    });
    app.use('/api', router);

    const server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });

    try {
      const addr = server.address();
      assert.ok(addr && typeof addr === 'object');
      const base = `http://127.0.0.1:${addr.port}`;

      // Master can fetch official access list
      const resList = await fetch(`${base}/api/admin/master/comm/official-access`);
      assert.equal(resList.status, 200);
      const listJson = (await resList.json()) as any;
      assert.ok(Array.isArray(listJson.organizations));
      assert.ok(listJson.organizations.some((o: any) => o.organization_id === 'org-shop-a'));

      // Master can fetch combined additive SQL migration
      const resSql = await fetch(`${base}/api/admin/master/comm/migration-sql`);
      assert.equal(resSql.status, 200);
      const sqlJson = (await resSql.json()) as any;
      assert.deepEqual(sqlJson.files, [
        'supabase_communication_migration.sql',
        'supabase_communication_stage4_meta_migration.sql'
      ]);
      assert.ok(typeof sqlJson.sql === 'string' && sqlJson.sql.includes('CREATE TABLE IF NOT EXISTS comm_settings'));
      assert.ok(sqlJson.sql.includes('uq_comm_channels_meta_phone_number_id'));
      assert.ok(sqlJson.sql.includes('uq_comm_channels_external_instance_id'));

      // Admin cannot access Master endpoints
      currentRole = 'admin';
      const deniedList = await fetch(`${base}/api/admin/master/comm/official-access`);
      assert.equal(deniedList.status, 403);
      const deniedSql = await fetch(`${base}/api/admin/master/comm/migration-sql`);
      assert.equal(deniedSql.status, 403);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('guarantees both Supabase SQL migrations are strictly additive, idempotent, RLS-protected, and preserve legacy tables', () => {
    const baseSql = fs.readFileSync(
      path.join(process.cwd(), 'supabase_communication_migration.sql'),
      'utf-8'
    );
    const stage4Sql = fs.readFileSync(
      path.join(process.cwd(), 'supabase_communication_stage4_meta_migration.sql'),
      'utf-8'
    );
    const executableSql = `${stripSqlComments(baseSql)}\n${stripSqlComments(stage4Sql)}`;

    // Zero destructive DDL/DML outside comments
    assert.equal(/\bDROP\s+TABLE\b/i.test(executableSql), false);
    assert.equal(/\bTRUNCATE\b/i.test(executableSql), false);
    assert.equal(/\bDELETE\s+FROM\b/i.test(executableSql), false);
    assert.equal(/\bALTER\s+TABLE\s+\S+\s+DROP\b/i.test(executableSql), false);

    // Must never alter legacy tables
    assert.equal(/whatsapp_integrations/i.test(executableSql), false);
    assert.equal(/whatsapp_logs/i.test(executableSql), false);

    // All 8 comm_* tables created with IF NOT EXISTS and RLS enabled
    const expectedTables = [
      'comm_settings',
      'comm_channels',
      'comm_contacts',
      'comm_suppressions',
      'comm_conversations',
      'comm_messages',
      'comm_events',
      'comm_audit_logs'
    ];
    for (const table of expectedTables) {
      assert.ok(
        new RegExp(`CREATE\\s+TABLE\\s+IF\\s+NOT\\s+EXISTS\\s+${table}\\b`, 'i').test(executableSql),
        `Missing idempotent CREATE TABLE for ${table}`
      );
      assert.ok(
        new RegExp(`ALTER\\s+TABLE\\s+${table}\\s+ENABLE\\s+ROW\\s+LEVEL\\s+SECURITY`, 'i').test(
          executableSql
        ),
        `Missing RLS enable for ${table}`
      );
    }

    // Critical unique/lookup indexes present with IF NOT EXISTS
    const expectedIndexes = [
      'uq_comm_channels_active_phone_e164',
      'uq_comm_channels_org_phone_provider',
      'uq_comm_channels_external_instance_id',
      'uq_comm_channels_meta_phone_number_id',
      'idx_comm_messages_org_external_id'
    ];
    for (const idx of expectedIndexes) {
      assert.ok(
        new RegExp(`CREATE\\s+(?:UNIQUE\\s+)?INDEX\\s+IF\\s+NOT\\s+EXISTS\\s+${idx}\\b`, 'i').test(
          executableSql
        ),
        `Missing idempotent index ${idx}`
      );
    }

    // Verify vercel.json bundles all supabase_*_migration.sql files
    const vercelConfig = JSON.parse(
      fs.readFileSync(path.join(process.cwd(), 'vercel.json'), 'utf-8')
    );
    assert.equal(vercelConfig.functions?.['api/index.ts']?.includeFiles, 'supabase_*_migration.sql');
  });
});
