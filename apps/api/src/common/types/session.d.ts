import "express-session";

export type SessionRole = "admin" | "user";

export interface SessionUser {
  id: string;
  tenantId: string;
  tenantSlug: string;
  username: string;
  role: SessionRole;
  authVersion: number;
}

declare module "express-session" {
  interface SessionData {
    user?: SessionUser;
  }
}
