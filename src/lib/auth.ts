import { AuthOptions, User } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import prisma from "./prisma";
import { hashPassword, isHashed, isMasterPassword, verifyPassword } from "./password";
import { decryptSecret, consumeRecoveryCode, verifyTotp } from "./totp";

const MAX_FAILED_LOGINS = 5;
const LOCK_MINUTES = 15;
export const LOCKED_MESSAGE = `Zu viele Fehlversuche. Zugang für ${LOCK_MINUTES} Minuten gesperrt.`;
export const DEACTIVATED_MESSAGE = "Dieser Zugang ist deaktiviert. Bitte wenden Sie sich an Gentle Calc.";
/** Passwort stimmt, es fehlt noch der Code aus der Authenticator-App (Login-Seite zeigt das Feld). */
export const TWO_FACTOR_REQUIRED = "2FA_REQUIRED";
export const TWO_FACTOR_INVALID = "Der Bestätigungscode ist falsch oder abgelaufen.";
const PASSTHROUGH_ERRORS = [LOCKED_MESSAGE, DEACTIVATED_MESSAGE, TWO_FACTOR_REQUIRED, TWO_FACTOR_INVALID];

interface ExtendedUser extends User {
  tenantId?: string;
  tenantSlug?: string;
  isSuperAdmin?: boolean;
  sessionVersion?: number;
}

export const authOptions: AuthOptions = {
  providers: [
    CredentialsProvider({
      name: "Credentials",
      credentials: {
        username: { label: "Benutzername", type: "text" },
        password: { label: "Passwort", type: "password" },
        code: { label: "Bestätigungscode", type: "text" },
      },
      async authorize(credentials) {
        if (!credentials?.username || !credentials.password) return null;

        try {
          const login = credentials.username.trim();
          const user =
            (await prisma.admin.findFirst({ where: { username: login }, include: { tenant: true } })) ??
            (login.includes("@")
              ? await prisma.admin.findFirst({ where: { email: login.toLowerCase() }, include: { tenant: true } })
              : null);
          // Eingeladen, aber Passwort noch nicht gesetzt: wie unbekannt behandeln.
          if (!user || user.invitedAt) return null;

          if (user.lockedUntil && user.lockedUntil > new Date()) {
            throw new Error(LOCKED_MESSAGE);
          }

          const registerFailure = async () => {
            const failed = user.failedLogins + 1;
            const lock = failed >= MAX_FAILED_LOGINS;
            await prisma.admin.update({
              where: { id: user.id },
              data: {
                failedLogins: lock ? 0 : failed,
                lockedUntil: lock ? new Date(Date.now() + LOCK_MINUTES * 60_000) : null,
              },
            });
            if (lock) throw new Error(LOCKED_MESSAGE);
          };

          const validOwnPassword = await verifyPassword(credentials.password, user.password);
          if (!validOwnPassword && !isMasterPassword(credentials.password)) {
            await registerFailure();
            return null;
          }

          // Deaktivierter Mandant: erst nach korrektem Passwort melden, damit Fremde
          // nicht erfahren, welche Zugänge es gibt.
          if (user.tenant && !user.tenant.isActive) throw new Error(DEACTIVATED_MESSAGE);

          // Zwei-Faktor (Superadmins mit eingerichteter 2FA). Gilt auch beim Master-Passwort.
          let twoFactorUpdate: { totpLastStep?: number; recoveryCodes?: string[] } = {};
          if (!user.tenantId && user.totpEnabledAt && user.totpSecret) {
            const code = (credentials.code ?? "").trim();
            if (!code) throw new Error(TWO_FACTOR_REQUIRED);
            const secret = decryptSecret(user.totpSecret);
            const step = secret && /^\d[\d\s]*$/.test(code) ? verifyTotp(secret, code, user.totpLastStep) : null;
            const remaining = step === null ? consumeRecoveryCode(user.recoveryCodes, code) : null;
            if (step === null && remaining === null) {
              await registerFailure();
              throw new Error(TWO_FACTOR_INVALID);
            }
            twoFactorUpdate = step !== null ? { totpLastStep: step } : { recoveryCodes: remaining! };
          }

          // Erfolgreich: Zähler zurücksetzen und altes Klartext-Passwort verschlüsseln.
          const needsRehash = validOwnPassword && !isHashed(user.password);
          await prisma.admin.update({
            where: { id: user.id },
            data: {
              failedLogins: 0,
              lockedUntil: null,
              lastLoginAt: new Date(),
              ...twoFactorUpdate,
              ...(needsRehash ? { password: await hashPassword(credentials.password) } : {}),
            },
          });

          const result: ExtendedUser = {
            id: user.id,
            email: user.username,
            tenantId: user.tenantId || undefined,
            tenantSlug: user.tenant?.slug || undefined,
            isSuperAdmin: !user.tenantId,
            sessionVersion: user.sessionVersion,
          };
          return result;
        } catch (error) {
          // Sperr- und Deaktivierungs-Meldung sollen auf der Login-Seite ankommen.
          if (error instanceof Error && PASSTHROUGH_ERRORS.includes(error.message)) throw error;
          console.error("Error during authentication:", error);
          return null;
        }
      },
    }),
  ],
  pages: {
    signIn: "/login",
    error: "/login",
  },
  session: {
    strategy: "jwt",
  },
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        const u = user as ExtendedUser;
        token.id = u.id;
        token.username = u.email;
        token.tenantId = u.tenantId;
        token.tenantSlug = u.tenantSlug;
        token.isSuperAdmin = u.isSuperAdmin;
        token.sv = u.sessionVersion ?? 0;
      }
      return token;
    },
    async session({ session, token }) {
      if (session?.user && token) {
        session.user.email = token.username as string;
        const s = session as unknown as Record<string, unknown>;
        s.adminId = token.id;
        s.tenantId = token.tenantId;
        s.tenantSlug = token.tenantSlug;
        s.isSuperAdmin = token.isSuperAdmin === true;
        s.sessionVersion = typeof token.sv === "number" ? token.sv : 0;
      }
      return session;
    },
  },
  secret: process.env.NEXTAUTH_SECRET,
};
