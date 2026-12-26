// Converte registros do banco nas representações da API (components/schemas do
// openapi.yaml). Concentrar aqui evita que cada rota monte o seu "Pacote".

const iso = (d) => (d ? new Date(d).toISOString() : null);

export function unidadeView(u) {
  if (!u) return null;
  return { id: u.id, codigo: u.codigo, nome: u.nome, tipo: u.tipo, municipio: u.municipio, uf: u.uf };
}

export function eventoView(e) {
  return {
    id: e.id,
    idOrigem: e.idOrigem,
    tipo: e.tipo,
    unidade: unidadeView(e.unidade),
    latitude: e.latitude,
    longitude: e.longitude,
    ocorridoEm: iso(e.ocorridoEm),
    recebidoEm: iso(e.recebidoEm),
    foraDeOrdem: e.foraDeOrdem,
    suspeito: e.suspeito,
    aplicado: e.aplicado,
    origem: e.origem,
    recebedor: e.recebedor,
    duplicatasRecebidas: e.duplicatasRecebidas,
  };
}

export function previsaoView(p) {
  if (!p) return null;
  return {
    id: p.id,
    entregaPrevista: iso(p.entregaPrevista),
    calculadaEm: iso(p.calculadaEm),
    motivo: p.motivo,
    entregaPrevistaAnterior: iso(p.entregaPrevistaAnterior),
    diferencaHorasVersaoAnterior: p.diferencaHorasVersaoAnterior,
    acimaDoLimiar: p.acimaDoLimiar,
  };
}

export function ocorrenciaView(o) {
  return {
    id: o.id,
    tipo: o.tipo,
    descricao: o.descricao,
    aberta: o.encerradaEm == null,
    estadoPacote: o.estadoPacote,
    abertaEm: iso(o.abertaEm),
    promovidaEm: iso(o.promovidaEm),
    encerradaEm: iso(o.encerradaEm),
    horasSemSinal: o.horasSemSinal,
    justificativaEncerramento: o.justificativaEncerramento,
    eventoId: o.eventoId,
  };
}

export function tentativaView(t) {
  return {
    id: t.id,
    sequencial: t.sequencial,
    motivo: t.motivo,
    observacao: t.observacao,
    tentadaEm: iso(t.tentadaEm),
    reagendadaPara: iso(t.reagendadaPara),
    eventoId: t.eventoId,
  };
}

export function pacoteResumoView(p) {
  return {
    id: p.id,
    codigoRastreio: p.codigoRastreio,
    estado: p.estado,
    servico: p.servico,
    destino: { municipio: p.municipio, uf: p.uf },
    unidadeAtual: unidadeView(p.unidadeAtual),
    despachadoEm: iso(p.despachadoEm),
    ultimoEventoEm: iso(p.ultimoEventoEm),
    entregueEm: iso(p.entregueEm),
  };
}

export function pacoteView(p, { ultimoEvento, previsaoVigente, ocorrenciasAbertas } = {}) {
  return {
    id: p.id,
    codigoRastreio: p.codigoRastreio,
    estado: p.estado,
    servico: p.servico,
    remetente: p.remetente ? { id: p.remetente.id, razaoSocial: p.remetente.razaoSocial } : undefined,
    destinatario: {
      nome: p.destinatarioNome,
      documento: p.destinatarioDocumento,
      endereco: {
        logradouro: p.logradouro,
        numero: p.numero,
        complemento: p.complemento,
        bairro: p.bairro,
        municipio: p.municipio,
        uf: p.uf,
        cep: p.cep,
      },
    },
    pesoGramas: p.pesoGramas,
    dimensoes: { alturaCm: p.alturaCm, larguraCm: p.larguraCm, comprimentoCm: p.comprimentoCm },
    valorDeclarado: p.valorDeclarado == null ? null : Number(p.valorDeclarado),
    unidadeOrigem: unidadeView(p.unidadeOrigem),
    unidadeDestino: unidadeView(p.unidadeDestino),
    unidadeAtual: unidadeView(p.unidadeAtual),
    rotaId: p.rotaId,
    despachadoEm: iso(p.despachadoEm),
    prazoEntregaEm: iso(p.prazoEntregaEm),
    entregueEm: iso(p.entregueEm),
    ultimoEventoEm: iso(p.ultimoEventoEm),
    canceladoEm: iso(p.canceladoEm),
    redirecionadoEm: iso(p.redirecionadoEm),
    ...(ultimoEvento !== undefined && { ultimoEvento: ultimoEvento ? eventoView(ultimoEvento) : null }),
    ...(previsaoVigente !== undefined && { previsaoVigente: previsaoView(previsaoVigente) }),
    ...(ocorrenciasAbertas !== undefined && { ocorrenciasAbertas: ocorrenciasAbertas.map(ocorrenciaView) }),
  };
}

// Visão pública do rastreio (RFP 5.4): sem remetente, sem endereço completo do
// destinatário, sem valor declarado e sem identificadores internos.
export function rastreioPublicoView(p, { eventos, previsaoVigente }) {
  const local = (u) => (u ? { nome: u.nome, municipio: u.municipio, uf: u.uf } : null);
  return {
    codigoRastreio: p.codigoRastreio,
    estado: p.estado,
    servico: p.servico,
    destino: { municipio: p.municipio, uf: p.uf },
    localAtual: local(p.unidadeAtual),
    despachadoEm: iso(p.despachadoEm),
    entregueEm: iso(p.entregueEm),
    entregaPrevista: iso(previsaoVigente?.entregaPrevista),
    eventos: eventos.map((e) => ({ tipo: e.tipo, local: local(e.unidade), ocorridoEm: iso(e.ocorridoEm) })),
  };
}
