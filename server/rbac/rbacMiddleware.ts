import type { Request, Response, NextFunction } from 'express';

export type ServerRole = 'chw' | 'supervisor' | 'specialist' | 'program_manager';

export interface ServerUserAccount {
  uid: string;
  email: string;
  displayName: string;
  role: ServerRole;
  chwCode: string;
  supervisedChws: string[];
  active: boolean;
}

export interface RequestActor {
  uid: string;
  role: ServerRole;
  chwCode: string;
  supervisedChws: string[];
}

export interface CaseloadMapping {
  clientToChw: Map<string, string>;
  phoneToClientAndChw: Map<string, { clientCode: string; chwCode: string }>;
  defaultChwCode: string;
}

export function resolveChwForPatientMessage(
  caseload: CaseloadMapping,
  clientCode?: string,
  phoneNumber?: string
): { chwCode: string; clientCode: string } {
  const cleanClient = String(clientCode || '').trim().toUpperCase();
  const cleanPhone = String(phoneNumber || '').trim();

  if (cleanClient && caseload.clientToChw.has(cleanClient)) {
    return {
      chwCode: caseload.clientToChw.get(cleanClient)!,
      clientCode: cleanClient,
    };
  }
  if (cleanPhone && caseload.phoneToClientAndChw.has(cleanPhone)) {
    return caseload.phoneToClientAndChw.get(cleanPhone)!;
  }
  return {
    chwCode: caseload.defaultChwCode,
    clientCode: cleanClient || (cleanPhone ? `PH-${cleanPhone.slice(-4)}` : 'UNASSIGNED'),
  };
}

export function getActorFromRequest(
  req: Request,
  usersMap: Map<string, ServerUserAccount>
): RequestActor | null {
  const uid = String(req.header('x-user-uid') || '').trim();
  if (uid && usersMap.has(uid)) {
    const u = usersMap.get(uid)!;
    if (!u.active) return null;
    return {
      uid: u.uid,
      role: u.role,
      chwCode: u.chwCode,
      supervisedChws: u.supervisedChws,
    };
  }
  return null;
}

export function requireRole(
  allowedRoles: ServerRole[],
  usersMap: Map<string, ServerUserAccount>
) {
  return (req: Request, res: Response, next: NextFunction) => {
    const actor = getActorFromRequest(req, usersMap);
    if (!actor) {
      res.status(401).json({ error: 'Active staff account required' });
      return;
    }
    if (!allowedRoles.includes(actor.role)) {
      res.status(403).json({ error: `Access denied for role: ${actor.role}` });
      return;
    }
    (req as Request & { actor?: RequestActor }).actor = actor;
    next();
  };
}
