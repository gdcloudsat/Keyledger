import type { Request, Response, NextFunction } from 'express';
import { count, eq } from 'drizzle-orm';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import { users } from '../db/schema.ts';

export interface AdminUserRecord {
  id: number;
  uid: string;
  email: string;
  name: string;
  role: string;
  active: boolean;
}

export interface AuthRequest extends Request {
  firebaseUser?: DecodedIdToken;
  adminUser?: AdminUserRecord;
}

async function syncAdminUser(decoded: DecodedIdToken): Promise<AdminUserRecord> {
  const email = (decoded.email || '').toLowerCase();
  const displayName = decoded.name || (email ? email.split('@')[0] : 'Administrator');

  try {
    const existingByUid = await db.select().from(users).where(eq(users.uid, decoded.uid)).limit(1);
    if (existingByUid.length > 0) {
      const updated = await db
        .update(users)
        .set({
          email,
          name: existingByUid[0].name || displayName,
          lastLoginAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(users.id, existingByUid[0].id))
        .returning();
      return updated[0];
    }

    // Check if invited by email (pre-created admin record with pending uid)
    if (email) {
      const existingByEmail = await db.select().from(users).where(eq(users.email, email)).limit(1);
      if (existingByEmail.length > 0) {
        const updated = await db
          .update(users)
          .set({
            uid: decoded.uid,
            name: existingByEmail[0].name || displayName,
            lastLoginAt: new Date(),
            updatedAt: new Date(),
          })
          .where(eq(users.id, existingByEmail[0].id))
          .returning();
        return updated[0];
      }
    }

    // First user automatically receives super_admin role
    const totalRes = await db.select({ total: count() }).from(users);
    const totalUsers = Number(totalRes[0]?.total ?? 0);
    const role = totalUsers === 0 ? 'super_admin' : 'admin';

    const inserted = await db
      .insert(users)
      .values({
        uid: decoded.uid,
        email: email || `${decoded.uid}@users.local`,
        name: displayName,
        role,
        active: true,
        lastLoginAt: new Date(),
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: { lastLoginAt: new Date(), updatedAt: new Date() },
      })
      .returning();

    return inserted[0];
  } catch (error) {
    console.error('Failed to sync administrator account:', error);
    throw new Error('Authentication service unavailable.', { cause: error });
  }
}

export const requireAdminAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({
      success: false,
      status: 'unauthorized',
      message: 'Authentication required. Provide a valid Bearer token.',
      data: null,
    });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({
      success: false,
      status: 'unauthorized',
      message: 'Empty authentication token.',
      data: null,
    });
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    const adminUser = await syncAdminUser(decoded);

    if (!adminUser.active) {
      res.status(403).json({
        success: false,
        status: 'forbidden',
        message: 'This administrator account has been deactivated.',
        data: null,
      });
      return;
    }

    req.firebaseUser = decoded;
    req.adminUser = adminUser;
    next();
  } catch (error) {
    console.error('Admin token verification failed:', error);
    res.status(401).json({
      success: false,
      status: 'unauthorized',
      message: 'Invalid or expired authentication token.',
      data: null,
    });
  }
};

export const requireRole = (allowedRoles: string[]) => {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.adminUser) {
      res.status(401).json({
        success: false,
        status: 'unauthorized',
        message: 'Authentication required.',
        data: null,
      });
      return;
    }
    if (!allowedRoles.includes(req.adminUser.role)) {
      res.status(403).json({
        success: false,
        status: 'forbidden',
        message: 'You do not have permission to perform this action.',
        data: null,
      });
      return;
    }
    next();
  };
};
