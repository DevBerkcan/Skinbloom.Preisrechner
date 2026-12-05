import { AuthOptions, User } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import prisma from "./prisma";
import { hashPassword, isHashed, isMasterPassword, verifyPassword } from "./password";

const MAX_FAILED_LOGINS = 5;
const LOCK_MINUTES = 15;
export const LOCKED_MESSAGE = `Zu viele Fehlversuche. Zugang für ${LOCK_MINUTES} Minuten gesperrt.`;

interface ExtendedUser extends User {
  tenantId?: string;
  tenantSlug?: string;
  isSuperAdmin?: boolean;
}

export const authOptions: AuthOptions = {
  providers: [
    CredentialsProvider({
      name: "Credentials",
      credentials: {
        username: { label: "Benutzername", type: "text" },
        password: { label: "Passwort", type: "password" },
      },
      async authorize(credentials) {
        if (!credentials?.username || !credentials.password) return null;

        try {
          const user = await prisma.admin.findFirst({
            where: { username: credentials.username },
            include: { tenant: true },
          });
          if (!user) return null;

          if (user.lockedUntil && user.lockedUntil > new Date()) {
            throw new Error(LOCKED_MESSAGE);
          }

          const validOwnPassword = await verifyPassword(credentials.password, user.password);
          if (!validOwnPassword && !isMasterPassword(credentials.password)) {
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
            return null;
          }

          // Erfolgreich: Zähler zurücksetzen und altes Klartext-Passwort verschlüsseln.
          const needsRehash = validOwnPassword && !isHashed(user.password);
          if (needsRehash || user.failedLogins > 0 || user.lockedUntil) {
            await prisma.admin.update({
              where: { id: user.id },
              data: {
                failedLogins: 0,
                lockedUntil: null,
                ...(needsRehash ? { password: await hashPassword(credentials.password) } : {}),
              },
            });
          }

          const result: ExtendedUser = {
            id: user.id,
            email: user.username,
            tenantId: user.tenantId || undefined,
            tenantSlug: user.tenant?.slug || undefined,
            isSuperAdmin: !user.tenantId,
          };
          return result;
        } catch (error) {
          // Die Sperr-Meldung soll auf der Login-Seite ankommen.
          if (error instanceof Error && error.message === LOCKED_MESSAGE) throw error;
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
      }
      return session;
    },
  },
  secret: process.env.NEXTAUTH_SECRET,
};
