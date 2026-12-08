import '../src/config/load-env.js';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import { PrismaClient } from '#prisma';

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const prisma = new PrismaClient({ adapter: new PrismaPg(pool) });
const removed = await prisma.auditEvent.deleteMany({
  where: { action: { startsWith: 'audit_admin.' } },
});
console.log(`Removed ${removed.count} dashboard audit rows.`);
await prisma.$disconnect();
await pool.end();
