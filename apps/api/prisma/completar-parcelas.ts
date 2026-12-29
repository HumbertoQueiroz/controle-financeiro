import { PrismaClient } from '@prisma/client';
import '../src/env.js';
import { completarParcelasFuturas } from '../src/modules/cards/parcelas-futuras.js';

/**
 * Preenche a divisão das parcelas futuras das compras parceladas que foram divididas só numa
 * parcela. Roda na publicação (`db:release`) e é idempotente: na segunda vez não acha nada.
 */
const prisma = new PrismaClient();

try {
  const alteradas = await completarParcelasFuturas(prisma);
  console.warn(`Parcelas futuras completadas com a divisão: ${alteradas}`);
} finally {
  await prisma.$disconnect();
}
