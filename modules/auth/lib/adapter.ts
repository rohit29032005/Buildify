import "server-only";
import { PrismaAdapter } from "@auth/prisma-adapter";
import type { Adapter, AdapterUser } from "next-auth/adapters";
import { db } from "@/lib/db";
import { adapterAccount, linkAccountToUser } from "./account-policy";

function adapterUser(user: { id: string; email: string; name: string | null; image: string | null }): AdapterUser {
  return { id: user.id, email: user.email, name: user.name, image: user.image, emailVerified: null };
}

// Retain the existing MongoDB field names instead of rewriting stored accounts.
export const authAdapter: Adapter = {
  ...PrismaAdapter(db),
  async createUser({ email, name, image }) {
    return adapterUser(await db.user.create({ data: { email, name, image } }));
  },
  async getUser(id) {
    const user = await db.user.findUnique({ where: { id } });
    return user ? adapterUser(user) : null;
  },
  async getUserByEmail(email) {
    const user = await db.user.findUnique({ where: { email } });
    return user ? adapterUser(user) : null;
  },
  async getUserByAccount(identity) {
    const account = await db.account.findUnique({ where: { provider_providerAccountId: identity }, include: { user: true } });
    return account ? adapterUser(account.user) : null;
  },
  async updateUser({ id, email, name, image }) {
    return adapterUser(await db.user.update({ where: { id }, data: { email, name, image } }));
  },
  async linkAccount(account) {
    return adapterAccount(await linkAccountToUser(account, account.userId));
  },
  async getAccount(providerAccountId, provider) {
    const account = await db.account.findUnique({ where: { provider_providerAccountId: { provider, providerAccountId } } });
    return account ? adapterAccount(account) : null;
  },
};
