import { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { hashPassword, passwordSchema } from '../auth/password.js';

/**
 * Първата фирма и нейният OWNER (или платформен админ) на сървъра. TOTP се настройва при първия вход.
 *   COMPANY_NAME=… OWNER_EMAIL=… OWNER_NAME=… OWNER_PASSWORD=… node dist/cli/create-owner.js
 *   PLATFORM_ADMIN=true OWNER_EMAIL=… OWNER_NAME=… OWNER_PASSWORD=… node dist/cli/create-owner.js
 */
const Env = z.object({
  OWNER_EMAIL: z.email().transform((v) => v.toLowerCase()),
  OWNER_NAME: z.string().trim().min(1),
  OWNER_PASSWORD: passwordSchema,
  COMPANY_NAME: z.string().trim().min(1).optional(),
  PLATFORM_ADMIN: z.enum(['true', 'false']).default('false'),
});

async function main(): Promise<void> {
  const env = Env.parse(process.env);
  const platformAdmin = env.PLATFORM_ADMIN === 'true';
  if (!platformAdmin && !env.COMPANY_NAME) throw new Error('липсва COMPANY_NAME');
  const db = new PrismaClient();
  try {
    await db.$transaction(async (tx) => {
      if (await tx.user.findUnique({ where: { email: env.OWNER_EMAIL } })) {
        throw new Error('потребителят вече съществува');
      }
      const user = await tx.user.create({
        data: {
          email: env.OWNER_EMAIL,
          name: env.OWNER_NAME,
          passwordHash: await hashPassword(env.OWNER_PASSWORD),
          platformAdmin,
        },
      });
      if (!platformAdmin && env.COMPANY_NAME) {
        const company = await tx.company.create({ data: { name: env.COMPANY_NAME } });
        await tx.membership.create({
          data: { userId: user.id, companyId: company.id, role: 'OWNER' },
        });
      }
    });
    process.stdout.write('Готово. TOTP се настройва при първия вход.\n');
  } finally {
    await db.$disconnect();
  }
}

main().catch((e: unknown) => {
  process.stderr.write(`Грешка: ${e instanceof Error ? e.message : String(e)}\n`);
  process.exit(1);
});
