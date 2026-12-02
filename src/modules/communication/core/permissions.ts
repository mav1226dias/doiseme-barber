import { CommDomainError, type CommSettings } from '../types.js';

export type ExistingAppRole = 'master' | 'admin' | 'barber';

export interface AuthenticatedCommActor {
  userId: string;
  organizationId: string;
  role: ExistingAppRole;
  email: string;
  isImpersonating?: boolean;
}

export interface CommPermissions {
  role: ExistingAppRole;
  canViewOverview: boolean;
  canManageSettings: boolean;
  canManageChannels: boolean;
  canAcceptRiskNotice: boolean;
  canManageContacts: boolean;
  canManageConsentAndOptOut: boolean;
  canViewConversations: boolean;
  canHandleHumanTakeover: boolean;
  canViewEvents: boolean;
  canViewAuditLogs: boolean;
  canManageOfficialModuleAccess: boolean;
}

/**
 * Reuses the existing users/barbershops RBAC model (master | admin | barber)
 * without duplicating roles or creating a redundant comm_org_members table.
 */
export function resolveCommPermissions(
  role: string | undefined | null,
  settings?: Pick<CommSettings, 'allow_staff_takeover'> | null
): CommPermissions {
  const normalizedRole: ExistingAppRole =
    role === 'master' ? 'master' : role === 'barber' ? 'barber' : 'admin';

  if (normalizedRole === 'master') {
    return {
      role: 'master',
      canViewOverview: true,
      canManageSettings: true,
      canManageChannels: true,
      canAcceptRiskNotice: true,
      canManageContacts: true,
      canManageConsentAndOptOut: true,
      canViewConversations: true,
      canHandleHumanTakeover: true,
      canViewEvents: true,
      canViewAuditLogs: true,
      canManageOfficialModuleAccess: true
    };
  }

  if (normalizedRole === 'admin') {
    return {
      role: 'admin',
      canViewOverview: true,
      canManageSettings: true,
      canManageChannels: true,
      canAcceptRiskNotice: true,
      canManageContacts: true,
      canManageConsentAndOptOut: true,
      canViewConversations: true,
      canHandleHumanTakeover: true,
      canViewEvents: true,
      canViewAuditLogs: true,
      canManageOfficialModuleAccess: false
    };
  }

  // 'barber' = colaborador/atendente da empresa existente
  const staffTakeoverAllowed = settings ? Boolean(settings.allow_staff_takeover) : true;
  return {
    role: 'barber',
    canViewOverview: true,
    canManageSettings: false,
    canManageChannels: false,
    canAcceptRiskNotice: false,
    canManageContacts: false,
    canManageConsentAndOptOut: true,
    canViewConversations: true,
    canHandleHumanTakeover: staffTakeoverAllowed,
    canViewEvents: false,
    canViewAuditLogs: false,
    canManageOfficialModuleAccess: false
  };
}

/**
 * Always derives organization_id exclusively from the server-verified JWT/DB session
 * (req.user.barbershopId). Rejects any cross-tenant organization_id supplied by client input.
 */
export function resolveVerifiedActor(
  reqUser: any,
  clientSuppliedOrgId?: unknown
): AuthenticatedCommActor {
  const userId = String(reqUser?.id || '').trim();
  const organizationId = String(reqUser?.barbershopId || '').trim();
  const rawRole = String(reqUser?.role || '').trim();
  const email = String(reqUser?.email || '').trim().toLowerCase();

  if (!userId || !organizationId) {
    throw new CommDomainError(
      401,
      'COMM_AUTH_REQUIRED',
      'Sessão inválida ou organização não identificada.'
    );
  }

  if (rawRole !== 'master' && rawRole !== 'admin' && rawRole !== 'barber') {
    throw new CommDomainError(
      403,
      'COMM_ROLE_NOT_ALLOWED',
      'Seu perfil de usuário não possui acesso à Central de Comunicação.'
    );
  }

  const supplied =
    typeof clientSuppliedOrgId === 'string' ? clientSuppliedOrgId.trim() : '';
  if (supplied && supplied !== organizationId) {
    throw new CommDomainError(
      403,
      'COMM_CROSS_TENANT_DENIED',
      'Acesso negado: não é permitido operar em dados de outra organização.'
    );
  }

  return {
    userId,
    organizationId,
    role: rawRole,
    email,
    isImpersonating: Boolean(reqUser?.isImpersonating)
  };
}

export function assertPermission(
  permissions: CommPermissions,
  key: keyof Omit<CommPermissions, 'role'>,
  errorMessage = 'Você não possui permissão para executar esta ação na Central de Comunicação.'
): void {
  if (!permissions[key]) {
    throw new CommDomainError(403, 'COMM_PERMISSION_DENIED', errorMessage);
  }
}
