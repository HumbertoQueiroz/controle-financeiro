import { z } from 'zod';

/**
 * O fornecedor por trás da descrição que o banco manda.
 *
 * O extrato traz "PG *BAREXEMPLO 04" e a pessoa quer ler "Bar Exemplo". O apelido vale
 * retroativamente: renomear uma vez arruma todas as compras daquele lugar. A descrição
 * original continua visível em letra menor — é ela que aparece no extrato do banco, e
 * esconder deixaria a conferência impossível.
 */
export const fornecedorSchema = z.object({
  /** Descrição normalizada: é a identidade do fornecedor. */
  chave: z.string(),
  /** A descrição como veio do banco, para conferir com o extrato. */
  descricao: z.string(),
  apelido: z.string().nullable(),
  categoriaId: z.string().uuid().nullable(),
  compras: z.number().int(),
});

export const definirFornecedorSchema = z.object({
  /** A descrição original; o servidor normaliza para achar o fornecedor. */
  descricao: z.string().trim().min(1),
  /** Vazio apaga o apelido e volta a mostrar a descrição do banco. */
  apelido: z.string().trim().max(60).optional(),
  /** Categoria padrão, usada quando nenhuma compra de valor parecido diz outra coisa. */
  categoriaId: z.string().uuid().nullable().optional(),
});

export type Fornecedor = z.infer<typeof fornecedorSchema>;
export type DefinirFornecedor = z.infer<typeof definirFornecedorSchema>;
