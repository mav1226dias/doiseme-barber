import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

process.env.COMM_STORAGE_MODE = 'local_dev';
process.env.NODE_ENV = 'test';
process.env.COMM_ENCRYPTION_KEY =
  '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

import {
  communicationService,
  EVOLUTION_TERMS_VERSION
} from '../src/modules/communication/core/communicationService.js';
import { commSqliteDevStore } from '../src/modules/communication/storage/commSqliteDevStore.js';
import { CommDomainError } from '../src/modules/communication/types.js';
import type { AuthenticatedCommActor } from '../src/modules/communication/core/permissions.js';

const orgAdmin: AuthenticatedCommActor = {
  userId: 'user-terms-admin',
  organizationId: 'org-terms-test',
  role: 'admin',
  email: 'dona@studio.com'
};

const orgBarber: AuthenticatedCommActor = {
  userId: 'user-terms-barber',
  organizationId: 'org-terms-barber-org',
  role: 'barber',
  email: 'profissional@studio.com'
};

describe('Communication Hub — Evolution API Terms of Use Acceptance & Multi-Profile Access', () => {
  beforeEach(() => {
    commSqliteDevStore.resetForTests();
  });

  it('persists acceptance and exact timestamp in DB, records audit log, and auto-inherits on new Evolution channels', async () => {
    const initial = await communicationService.getEvolutionTermsAcceptance(orgAdmin);
    assert.equal(initial.accepted, false);
    assert.equal(initial.acceptedAt, null);

    await assert.rejects(
      () => communicationService.acceptEvolutionTerms(orgAdmin, false, '127.0.0.1'),
      (err: unknown) =>
        err instanceof CommDomainError &&
        err.statusCode === 400 &&
        err.code === 'EVOLUTION_TERMS_REQUIRED'
    );

    const beforeMs = Date.now();
    const accepted = await communicationService.acceptEvolutionTerms(orgAdmin, true, '127.0.0.1');
    const afterMs = Date.now();

    assert.equal(accepted.accepted, true);
    assert.equal(accepted.acceptedByUserId, orgAdmin.userId);
    assert.equal(accepted.acceptedByEmail, orgAdmin.email);
    assert.equal(accepted.acceptedByRole, 'admin');
    assert.equal(accepted.version, EVOLUTION_TERMS_VERSION);
    assert.ok(accepted.acceptedAt);

    const parsedMs = new Date(accepted.acceptedAt).getTime();
    assert.ok(parsedMs >= beforeMs - 1000 && parsedMs <= afterMs + 1000);

    // Reload from overview to verify DB persistence
    const overview = await communicationService.getOverview(orgAdmin);
    assert.equal(overview.evolutionTermsAcceptance.accepted, true);
    assert.equal(overview.evolutionTermsAcceptance.acceptedAt, accepted.acceptedAt);

    // Audit log must record acceptance + date/time
    const logs = await communicationService.listAuditLogs(orgAdmin, 20);
    const termsLog = logs.find((l) => l.action === 'comm.evolution_terms.accepted');
    assert.ok(termsLog);
    assert.equal(termsLog.details_json.accepted, true);
    assert.equal(termsLog.details_json.acceptedAt, accepted.acceptedAt);

    // Creating a new Evolution channel after accepting terms must auto-inherit risk_ack_accepted_at
    const channel = await communicationService.createChannel(orgAdmin, {
      provider: 'evolution',
      display_name: 'WhatsApp Studio'
    });
    assert.equal(channel.risk_ack_accepted_at, accepted.acceptedAt);
  });

  it('allows barber/professional profiles to view overview and accept Evolution terms of use', async () => {
    const initial = await communicationService.getEvolutionTermsAcceptance(orgBarber);
    assert.equal(initial.accepted, false);

    const accepted = await communicationService.acceptEvolutionTerms(orgBarber, true, '127.0.0.1');
    assert.equal(accepted.accepted, true);
    assert.equal(accepted.acceptedByRole, 'barber');
    assert.ok(accepted.acceptedAt);

    const overview = await communicationService.getOverview(orgBarber);
    assert.equal(overview.evolutionTermsAcceptance.accepted, true);
    assert.equal(overview.evolutionTermsAcceptance.acceptedAt, accepted.acceptedAt);
  });
});
