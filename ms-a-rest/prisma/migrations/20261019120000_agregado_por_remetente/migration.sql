-- O agregado passa a ter o recorte por remetente (RFP 8.5). Os agregados
-- existentes são descartados: a consolidação é idempotente e os recalcula a
-- partir dos eventos na próxima execução.
DELETE FROM "agregado_trecho";

-- DropIndex
DROP INDEX "agregado_trecho_trechoId_periodo_key";

-- AlterTable
ALTER TABLE "agregado_trecho" ADD COLUMN     "remetenteId" UUID NOT NULL;

-- CreateIndex
CREATE INDEX "agregado_trecho_remetenteId_periodo_idx" ON "agregado_trecho"("remetenteId", "periodo");

-- CreateIndex
CREATE UNIQUE INDEX "agregado_trecho_trechoId_periodo_remetenteId_key" ON "agregado_trecho"("trechoId", "periodo", "remetenteId");

-- AddForeignKey
ALTER TABLE "agregado_trecho" ADD CONSTRAINT "agregado_trecho_remetenteId_fkey" FOREIGN KEY ("remetenteId") REFERENCES "remetente"("id") ON DELETE CASCADE ON UPDATE CASCADE;
