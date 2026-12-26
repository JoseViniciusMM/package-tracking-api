-- CreateEnum
CREATE TYPE "Papel" AS ENUM ('remetente', 'operador');

-- CreateEnum
CREATE TYPE "EstadoPacote" AS ENUM ('criado', 'coletado', 'em_transito', 'em_unidade', 'saiu_para_entrega', 'entregue', 'tentativa_frustrada', 'devolvido', 'extraviado', 'cancelado');

-- CreateEnum
CREATE TYPE "TipoEvento" AS ENUM ('coletado', 'saiu_da_unidade', 'chegou_em_unidade', 'saiu_para_entrega', 'entregue', 'tentativa_frustrada', 'devolvido_ao_remetente', 'extraviado');

-- CreateEnum
CREATE TYPE "TipoUnidade" AS ENUM ('coleta', 'triagem', 'distribuicao');

-- CreateEnum
CREATE TYPE "Servico" AS ENUM ('padrao', 'expresso');

-- CreateEnum
CREATE TYPE "MotivoRecalculo" AS ENUM ('despacho', 'novo_evento', 'atraso_trecho', 'tentativa_frustrada', 'redirecionamento', 'ocorrencia_aberta');

-- CreateEnum
CREATE TYPE "TipoOcorrencia" AS ENUM ('parado', 'atraso_relevante', 'extravio_suspeito', 'rota_divergente', 'evento_inconsistente');

-- CreateEnum
CREATE TYPE "MotivoTentativa" AS ENUM ('destinatario_ausente', 'endereco_nao_localizado', 'recusado', 'area_de_risco', 'outro');

-- CreateEnum
CREATE TYPE "EscopoChave" AS ENUM ('leitura', 'leitura_escrita');

-- CreateTable
CREATE TABLE "user" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "emailVerified" BOOLEAN NOT NULL DEFAULT false,
    "image" TEXT,
    "role" "Papel" NOT NULL DEFAULT 'remetente',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "user_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "session" (
    "id" UUID NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "token" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "userId" UUID NOT NULL,

    CONSTRAINT "session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "account" (
    "id" UUID NOT NULL,
    "issuer" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "providerId" TEXT NOT NULL,
    "userId" UUID NOT NULL,
    "accessToken" TEXT,
    "refreshToken" TEXT,
    "idToken" TEXT,
    "accessTokenExpiresAt" TIMESTAMPTZ(3),
    "refreshTokenExpiresAt" TIMESTAMPTZ(3),
    "scope" TEXT,
    "password" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "account_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "verification" (
    "id" UUID NOT NULL,
    "identifier" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "verification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "remetente" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "razaoSocial" TEXT NOT NULL,
    "documento" TEXT NOT NULL,
    "limiarNotificacaoHoras" DOUBLE PRECISION NOT NULL DEFAULT 6,
    "prazosPorServico" JSONB NOT NULL,
    "criadoEm" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "remetente_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "unidade" (
    "id" UUID NOT NULL,
    "codigo" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "tipo" "TipoUnidade" NOT NULL,
    "municipio" TEXT NOT NULL,
    "uf" CHAR(2) NOT NULL,
    "latitude" DOUBLE PRECISION NOT NULL,
    "longitude" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "unidade_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rota" (
    "id" UUID NOT NULL,
    "codigo" TEXT NOT NULL,
    "unidadeOrigemId" UUID NOT NULL,
    "unidadeDestinoId" UUID NOT NULL,

    CONSTRAINT "rota_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "trecho" (
    "id" UUID NOT NULL,
    "rotaId" UUID NOT NULL,
    "ordem" INTEGER NOT NULL,
    "unidadeOrigemId" UUID NOT NULL,
    "unidadeDestinoId" UUID NOT NULL,
    "tempoMedioHoras" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "trecho_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pacote" (
    "id" UUID NOT NULL,
    "codigoRastreio" TEXT NOT NULL,
    "remetenteId" UUID NOT NULL,
    "destinatarioNome" TEXT NOT NULL,
    "destinatarioDocumento" TEXT,
    "logradouro" TEXT NOT NULL,
    "numero" TEXT NOT NULL,
    "complemento" TEXT,
    "bairro" TEXT NOT NULL,
    "municipio" TEXT NOT NULL,
    "uf" CHAR(2) NOT NULL,
    "cep" CHAR(8) NOT NULL,
    "pesoGramas" INTEGER NOT NULL,
    "alturaCm" DOUBLE PRECISION NOT NULL,
    "larguraCm" DOUBLE PRECISION NOT NULL,
    "comprimentoCm" DOUBLE PRECISION NOT NULL,
    "valorDeclarado" DECIMAL(12,2),
    "servico" "Servico" NOT NULL,
    "estado" "EstadoPacote" NOT NULL DEFAULT 'criado',
    "unidadeOrigemId" UUID NOT NULL,
    "unidadeDestinoId" UUID,
    "unidadeAtualId" UUID,
    "rotaId" UUID,
    "despachadoEm" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "prazoEntregaEm" TIMESTAMPTZ(3) NOT NULL,
    "entregueEm" TIMESTAMPTZ(3),
    "ultimoEventoEm" TIMESTAMPTZ(3),
    "canceladoEm" TIMESTAMPTZ(3),
    "redirecionadoEm" TIMESTAMPTZ(3),
    "atualizadoEm" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "pacote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "evento" (
    "id" UUID NOT NULL,
    "pacoteId" UUID NOT NULL,
    "idOrigem" TEXT,
    "tipo" "TipoEvento" NOT NULL,
    "unidadeId" UUID NOT NULL,
    "latitude" DOUBLE PRECISION,
    "longitude" DOUBLE PRECISION,
    "ocorridoEm" TIMESTAMPTZ(3) NOT NULL,
    "recebidoEm" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "foraDeOrdem" BOOLEAN NOT NULL DEFAULT false,
    "suspeito" BOOLEAN NOT NULL DEFAULT false,
    "aplicado" BOOLEAN NOT NULL DEFAULT true,
    "origem" TEXT NOT NULL,
    "recebedor" TEXT,
    "duplicatasRecebidas" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "evento_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "previsao" (
    "id" UUID NOT NULL,
    "pacoteId" UUID NOT NULL,
    "entregaPrevista" TIMESTAMPTZ(3) NOT NULL,
    "calculadaEm" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "motivo" "MotivoRecalculo" NOT NULL,
    "entregaPrevistaAnterior" TIMESTAMPTZ(3),
    "diferencaHorasVersaoAnterior" DOUBLE PRECISION,
    "acimaDoLimiar" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "previsao_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tentativa" (
    "id" UUID NOT NULL,
    "pacoteId" UUID NOT NULL,
    "sequencial" INTEGER NOT NULL,
    "motivo" "MotivoTentativa" NOT NULL,
    "observacao" TEXT,
    "tentadaEm" TIMESTAMPTZ(3) NOT NULL,
    "reagendadaPara" TIMESTAMPTZ(3),
    "eventoId" UUID,

    CONSTRAINT "tentativa_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ocorrencia" (
    "id" UUID NOT NULL,
    "pacoteId" UUID NOT NULL,
    "tipo" "TipoOcorrencia" NOT NULL,
    "descricao" TEXT NOT NULL,
    "chaveAberta" TEXT,
    "estadoPacote" "EstadoPacote" NOT NULL,
    "abertaEm" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "promovidaEm" TIMESTAMPTZ(3),
    "encerradaEm" TIMESTAMPTZ(3),
    "horasSemSinal" DOUBLE PRECISION,
    "justificativaEncerramento" TEXT,
    "eventoId" UUID,

    CONSTRAINT "ocorrencia_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "janela_sinal" (
    "id" UUID NOT NULL,
    "servico" "Servico" NOT NULL,
    "estado" "EstadoPacote" NOT NULL,
    "horasParado" DOUBLE PRECISION NOT NULL,
    "horasExtravio" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "janela_sinal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agregado_trecho" (
    "id" UUID NOT NULL,
    "rotaId" UUID NOT NULL,
    "trechoId" UUID NOT NULL,
    "periodo" DATE NOT NULL,
    "pacotesAnalisados" INTEGER NOT NULL,
    "tempoMedioHoras" DOUBLE PRECISION NOT NULL,
    "desvioPadraoHoras" DOUBLE PRECISION NOT NULL,
    "percentualNoPrazo" DOUBLE PRECISION NOT NULL,
    "fechado" BOOLEAN NOT NULL DEFAULT false,
    "atualizadoEm" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "agregado_trecho_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "chave_api" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "nome" TEXT NOT NULL,
    "hash" TEXT NOT NULL,
    "prefixo" TEXT NOT NULL,
    "escopo" "EscopoChave" NOT NULL,
    "ativa" BOOLEAN NOT NULL DEFAULT true,
    "ultimoUsoEm" TIMESTAMPTZ(3),
    "criadaEm" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revogadaEm" TIMESTAMPTZ(3),
    "revogadaPorId" UUID,

    CONSTRAINT "chave_api_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "webhook" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "url" TEXT NOT NULL,
    "eventos" TEXT[],
    "segredo" TEXT NOT NULL,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "criadoEm" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "webhook_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "entrega_webhook" (
    "id" UUID NOT NULL,
    "webhookId" UUID NOT NULL,
    "evento" TEXT NOT NULL,
    "eventoId" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "tentativa" INTEGER NOT NULL,
    "codigoResposta" INTEGER,
    "corpoResposta" TEXT,
    "duracaoMs" INTEGER,
    "sucesso" BOOLEAN NOT NULL DEFAULT false,
    "entregueEm" TIMESTAMPTZ(3),
    "criadaEm" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "entrega_webhook_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "user_email_key" ON "user"("email");

-- CreateIndex
CREATE UNIQUE INDEX "session_token_key" ON "session"("token");

-- CreateIndex
CREATE INDEX "session_userId_idx" ON "session"("userId");

-- CreateIndex
CREATE INDEX "account_userId_idx" ON "account"("userId");

-- CreateIndex
CREATE INDEX "verification_identifier_idx" ON "verification"("identifier");

-- CreateIndex
CREATE UNIQUE INDEX "remetente_userId_key" ON "remetente"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "remetente_documento_key" ON "remetente"("documento");

-- CreateIndex
CREATE UNIQUE INDEX "unidade_codigo_key" ON "unidade"("codigo");

-- CreateIndex
CREATE INDEX "unidade_uf_municipio_idx" ON "unidade"("uf", "municipio");

-- CreateIndex
CREATE UNIQUE INDEX "rota_codigo_key" ON "rota"("codigo");

-- CreateIndex
CREATE UNIQUE INDEX "rota_unidadeOrigemId_unidadeDestinoId_key" ON "rota"("unidadeOrigemId", "unidadeDestinoId");

-- CreateIndex
CREATE UNIQUE INDEX "trecho_rotaId_ordem_key" ON "trecho"("rotaId", "ordem");

-- CreateIndex
CREATE UNIQUE INDEX "pacote_codigoRastreio_key" ON "pacote"("codigoRastreio");

-- CreateIndex
CREATE INDEX "pacote_remetenteId_despachadoEm_id_idx" ON "pacote"("remetenteId", "despachadoEm" DESC, "id");

-- CreateIndex
CREATE INDEX "pacote_estado_servico_ultimoEventoEm_idx" ON "pacote"("estado", "servico", "ultimoEventoEm");

-- CreateIndex
CREATE UNIQUE INDEX "evento_idOrigem_key" ON "evento"("idOrigem");

-- CreateIndex
CREATE INDEX "evento_pacoteId_ocorridoEm_recebidoEm_id_idx" ON "evento"("pacoteId", "ocorridoEm", "recebidoEm", "id");

-- CreateIndex
CREATE UNIQUE INDEX "evento_pacoteId_tipo_unidadeId_ocorridoEm_key" ON "evento"("pacoteId", "tipo", "unidadeId", "ocorridoEm");

-- CreateIndex
CREATE INDEX "previsao_pacoteId_calculadaEm_idx" ON "previsao"("pacoteId", "calculadaEm");

-- CreateIndex
CREATE UNIQUE INDEX "tentativa_eventoId_key" ON "tentativa"("eventoId");

-- CreateIndex
CREATE UNIQUE INDEX "tentativa_pacoteId_sequencial_key" ON "tentativa"("pacoteId", "sequencial");

-- CreateIndex
CREATE UNIQUE INDEX "ocorrencia_chaveAberta_key" ON "ocorrencia"("chaveAberta");

-- CreateIndex
CREATE INDEX "ocorrencia_pacoteId_abertaEm_idx" ON "ocorrencia"("pacoteId", "abertaEm");

-- CreateIndex
CREATE INDEX "ocorrencia_tipo_encerradaEm_idx" ON "ocorrencia"("tipo", "encerradaEm");

-- CreateIndex
CREATE UNIQUE INDEX "janela_sinal_servico_estado_key" ON "janela_sinal"("servico", "estado");

-- CreateIndex
CREATE UNIQUE INDEX "agregado_trecho_trechoId_periodo_key" ON "agregado_trecho"("trechoId", "periodo");

-- CreateIndex
CREATE UNIQUE INDEX "chave_api_hash_key" ON "chave_api"("hash");

-- CreateIndex
CREATE UNIQUE INDEX "chave_api_prefixo_key" ON "chave_api"("prefixo");

-- CreateIndex
CREATE INDEX "chave_api_userId_criadaEm_idx" ON "chave_api"("userId", "criadaEm");

-- CreateIndex
CREATE INDEX "webhook_userId_idx" ON "webhook"("userId");

-- CreateIndex
CREATE INDEX "entrega_webhook_webhookId_criadaEm_idx" ON "entrega_webhook"("webhookId", "criadaEm");

-- AddForeignKey
ALTER TABLE "session" ADD CONSTRAINT "session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "account" ADD CONSTRAINT "account_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "remetente" ADD CONSTRAINT "remetente_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rota" ADD CONSTRAINT "rota_unidadeOrigemId_fkey" FOREIGN KEY ("unidadeOrigemId") REFERENCES "unidade"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rota" ADD CONSTRAINT "rota_unidadeDestinoId_fkey" FOREIGN KEY ("unidadeDestinoId") REFERENCES "unidade"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trecho" ADD CONSTRAINT "trecho_rotaId_fkey" FOREIGN KEY ("rotaId") REFERENCES "rota"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trecho" ADD CONSTRAINT "trecho_unidadeOrigemId_fkey" FOREIGN KEY ("unidadeOrigemId") REFERENCES "unidade"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trecho" ADD CONSTRAINT "trecho_unidadeDestinoId_fkey" FOREIGN KEY ("unidadeDestinoId") REFERENCES "unidade"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pacote" ADD CONSTRAINT "pacote_remetenteId_fkey" FOREIGN KEY ("remetenteId") REFERENCES "remetente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pacote" ADD CONSTRAINT "pacote_unidadeOrigemId_fkey" FOREIGN KEY ("unidadeOrigemId") REFERENCES "unidade"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pacote" ADD CONSTRAINT "pacote_unidadeDestinoId_fkey" FOREIGN KEY ("unidadeDestinoId") REFERENCES "unidade"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pacote" ADD CONSTRAINT "pacote_unidadeAtualId_fkey" FOREIGN KEY ("unidadeAtualId") REFERENCES "unidade"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pacote" ADD CONSTRAINT "pacote_rotaId_fkey" FOREIGN KEY ("rotaId") REFERENCES "rota"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evento" ADD CONSTRAINT "evento_pacoteId_fkey" FOREIGN KEY ("pacoteId") REFERENCES "pacote"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evento" ADD CONSTRAINT "evento_unidadeId_fkey" FOREIGN KEY ("unidadeId") REFERENCES "unidade"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "previsao" ADD CONSTRAINT "previsao_pacoteId_fkey" FOREIGN KEY ("pacoteId") REFERENCES "pacote"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tentativa" ADD CONSTRAINT "tentativa_pacoteId_fkey" FOREIGN KEY ("pacoteId") REFERENCES "pacote"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tentativa" ADD CONSTRAINT "tentativa_eventoId_fkey" FOREIGN KEY ("eventoId") REFERENCES "evento"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ocorrencia" ADD CONSTRAINT "ocorrencia_pacoteId_fkey" FOREIGN KEY ("pacoteId") REFERENCES "pacote"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ocorrencia" ADD CONSTRAINT "ocorrencia_eventoId_fkey" FOREIGN KEY ("eventoId") REFERENCES "evento"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agregado_trecho" ADD CONSTRAINT "agregado_trecho_rotaId_fkey" FOREIGN KEY ("rotaId") REFERENCES "rota"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agregado_trecho" ADD CONSTRAINT "agregado_trecho_trechoId_fkey" FOREIGN KEY ("trechoId") REFERENCES "trecho"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chave_api" ADD CONSTRAINT "chave_api_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chave_api" ADD CONSTRAINT "chave_api_revogadaPorId_fkey" FOREIGN KEY ("revogadaPorId") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "webhook" ADD CONSTRAINT "webhook_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "entrega_webhook" ADD CONSTRAINT "entrega_webhook_webhookId_fkey" FOREIGN KEY ("webhookId") REFERENCES "webhook"("id") ON DELETE CASCADE ON UPDATE CASCADE;
