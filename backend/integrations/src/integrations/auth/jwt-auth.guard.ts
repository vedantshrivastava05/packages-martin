import {
  CanActivate,
  ExecutionContext,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { createRemoteJWKSet, jwtVerify, JWTPayload } from 'jose';

export type Role =
  | 'AP_Clerk'
  | 'Plant_Manager'
  | 'Finance_Director'
  | 'VP_Finance'
  | 'Admin';

export interface AuthUser {
  id: string;
  email: string;
  role: Role;
}

type AuthMode = 'off' | 'jwt' | 'keycloak';

const KNOWN_ROLES: readonly Role[] = [
  'AP_Clerk',
  'Plant_Manager',
  'Finance_Director',
  'VP_Finance',
  'Admin',
];

/**
 * Unified auth guard for the integrations service. Mirrors the scheme used by
 * workflow-service + ingestion so the SAME frontend token is accepted here.
 *
 *   INTEGRATIONS_AUTH_MODE = off | jwt | keycloak
 *     off      -> open (dev only); no token required.
 *     jwt      -> verify HS256 token with the shared JWT_SECRET (the token
 *                 issued by workflow-service /api/auth/login).
 *     keycloak -> verify RS256 token against the Keycloak JWKS.
 *
 * Fails CLOSED in jwt/keycloak modes — a missing/invalid token returns 401.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  private readonly logger = new Logger(JwtAuthGuard.name);
  private readonly mode: AuthMode;
  private jwks?: ReturnType<typeof createRemoteJWKSet>;

  constructor(private readonly config: ConfigService) {
    const explicit = (this.config.get<string>('INTEGRATIONS_AUTH_MODE') ?? 'off')
      .toLowerCase()
      .trim();
    this.mode =
      explicit === 'jwt' || explicit === 'keycloak' ? explicit : 'off';
    if (this.mode === 'off') {
      this.logger.warn(
        'INTEGRATIONS_AUTH_MODE=off — endpoints are unauthenticated (dev only).',
      );
    }
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (this.mode === 'off') return true;

    const req = context.switchToHttp().getRequest<Request>();
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.toLowerCase().startsWith('bearer ')) {
      throw new UnauthorizedException('Missing bearer token');
    }
    const token = authHeader.slice(authHeader.indexOf(' ') + 1).trim();

    const user =
      this.mode === 'jwt'
        ? await this.verifySharedJwt(token)
        : await this.verifyKeycloak(token);

    (req as Request & { user?: AuthUser }).user = user;
    return true;
  }

  private async verifySharedJwt(token: string): Promise<AuthUser> {
    const secretValue = this.config.get<string>('JWT_SECRET');
    if (!secretValue) {
      throw new UnauthorizedException(
        'INTEGRATIONS_AUTH_MODE=jwt requires JWT_SECRET (shared with workflow-service).',
      );
    }
    let payload: JWTPayload;
    try {
      ({ payload } = await jwtVerify(
        token,
        new TextEncoder().encode(secretValue),
        { algorithms: ['HS256'] },
      ));
    } catch (err) {
      throw new UnauthorizedException(`Invalid token: ${(err as Error).message}`);
    }
    return this.toUser(payload, [String(payload['role'] ?? '')]);
  }

  private async verifyKeycloak(token: string): Promise<AuthUser> {
    const issuer = this.config.get<string>('KEYCLOAK_ISSUER');
    const jwksUri = this.config.get<string>('KEYCLOAK_JWKS_URI');
    if (!issuer || !jwksUri) {
      throw new UnauthorizedException(
        'INTEGRATIONS_AUTH_MODE=keycloak requires KEYCLOAK_ISSUER and KEYCLOAK_JWKS_URI.',
      );
    }
    if (!this.jwks) this.jwks = createRemoteJWKSet(new URL(jwksUri));

    let payload: JWTPayload;
    try {
      ({ payload } = await jwtVerify(token, this.jwks, { issuer }));
    } catch (err) {
      throw new UnauthorizedException(`Invalid token: ${(err as Error).message}`);
    }

    const realmRoles =
      (payload['realm_access'] as { roles?: string[] } | undefined)?.roles ?? [];
    return this.toUser(payload, realmRoles);
  }

  private toUser(payload: JWTPayload, candidateRoles: string[]): AuthUser {
    const role = KNOWN_ROLES.find((r) => candidateRoles.includes(r)) ?? 'AP_Clerk';
    return {
      id: String(payload.sub ?? payload['oid'] ?? 'unknown'),
      email: String(payload['email'] ?? payload['preferred_username'] ?? 'unknown'),
      role,
    };
  }
}
