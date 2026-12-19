import { PrismaClient } from "@prisma/client"
 
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient }
 
export const db = globalForPrisma.prisma ?? new PrismaClient()
 
// Share a connection pool across server entry bundles in the same process.
// This stores the connector, never user data or authorization results.
globalForPrisma.prisma = db
