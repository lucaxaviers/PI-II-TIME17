/*
  Autor: Gabriel Santucci de Novaes | 26002102
  Descricao: Cadastro e edicao de demandas no Oracle.
*/

import { Router, Request, Response } from "express";
import oracle from "oracledb";
import { comConexao } from "../database";
import { usuarioDaSessao } from "./usuarios";
class ErroDemanda extends Error {
  constructor(public status: number, mensagem: string) {
    super(mensagem);
  }
}

// Confere a data e consulta os feriados nacionais.
async function validarPrazo(prazo: string) {
  const data = new Date(prazo);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(prazo) || !Number.isFinite(data.getTime()) ||
      data.toISOString().slice(0, 10) !== prazo) {
    throw new ErroDemanda(400, "Informe uma data válida no formato AAAA-MM-DD.");
  }
  const hoje = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());
  if (prazo < hoje) {
    throw new ErroDemanda(400, "O prazo não pode estar no passado.");
  }
  let feriados;
  try {
    const resposta = await fetch("https://brasilapi.com.br/api/feriados/v1/" + prazo.slice(0, 4),
      { signal: AbortSignal.timeout(5000) });
    if (!resposta.ok) {
      throw new Error("Falha na consulta de feriados.");
    }
    feriados = await resposta.json();
    if (!Array.isArray(feriados) || !feriados.every(feriado => typeof feriado?.date === "string")) {
      throw new Error("Resposta de feriados invalida.");
    }
  } catch {
    throw new ErroDemanda(503, "Não foi possível verificar os feriados. Tente novamente.");
  }
  if (feriados.some(feriado => feriado.date === prazo)) {
    throw new ErroDemanda(400, "O prazo coincide com um feriado nacional.");
  }
}


const router = Router();
const colunas = `id_demanda "id", titulo "titulo", descricao "descricao", tipo "tipo",
  prioridade "prioridade", status "status", id_projeto "idProjetoAssociado",
  id_responsavel "idUsuario", data_criacao "dataCriacao", data_atualizacao "dataAtualizacao",
  TO_CHAR(prazo_finalizacao,'YYYY-MM-DD') "dataFinalizacao"`;

// Busca os projetos que o usuario pode editar.
const projetosPermitidos = `SELECT p.id_projeto "id", p.nome "nome" FROM projetos p
  JOIN usuarios u ON u.id_usuario=:ator WHERE u.perfil='Administrador' OR
  (u.perfil='Líder de Projeto' AND EXISTS (SELECT 1 FROM usuarios_projetos v
   WHERE v.id_usuario=u.id_usuario AND v.id_projeto=p.id_projeto))`;

type Registro = {
  id: number;
  idProjetoAssociado: number;
  idUsuario: number | null;
  prioridade: string;
  dataFinalizacao: string | null;
};

function idValido(valor: unknown) {
  return Number.isSafeInteger(valor) && Number(valor) > 0;
}

// Valida os dados recebidos antes de gravar.
function dadosFormulario(body: Request["body"]) {
  const {
    titulo, descricao, tipo, prioridade,
    idProjetoAssociado, idUsuario, dataFinalizacao
  } = body ?? {};

  if (typeof titulo !== "string" || titulo.trim().length < 5 || titulo.trim().length > 100) {
    throw new ErroDemanda(400, "O título deve ter entre 5 e 100 caracteres.");
  }
  if (typeof descricao !== "string" || descricao.trim().length < 10 || descricao.trim().length > 500) {
    throw new ErroDemanda(400, "A descrição deve ter entre 10 e 500 caracteres.");
  }
  if (!["Tarefa", "Defeito", "Melhoria", "Documentação"].includes(tipo) ||
      !["Crítica", "Alta", "Média", "Baixa"].includes(prioridade)) {
    throw new ErroDemanda(400, "Tipo ou prioridade inválidos.");
  }
  if (!idValido(idProjetoAssociado)) {
    throw new ErroDemanda(400, "Informe um projeto válido.");
  }
  if (idUsuario != null && idUsuario !== "" && !idValido(idUsuario)) {
    throw new ErroDemanda(400, "Informe um responsável válido.");
  }
  if (dataFinalizacao != null && typeof dataFinalizacao !== "string") {
    throw new ErroDemanda(400, "Informe um prazo válido.");
  }

  return {
    titulo: titulo.trim(),
    descricao: descricao.trim(),
    tipo,
    prioridade,
    projeto: idProjetoAssociado,
    responsavel: idUsuario || null,
    prazo: dataFinalizacao || null
  };
}

// Verifica a sessao e trata os erros das rotas.
async function atender(
  req: Request,
  res: Response,
  status: number,
  operacao: (conexao: oracle.Connection, ator: number) => Promise<unknown>
) {
  const ator = usuarioDaSessao(req);
  if (!ator) {
    return res.status(401).json({ erro: "Entre novamente com o Oracle disponível." });
  }

  try {
    const resultado = await comConexao(conexao => operacao(conexao, ator));
    return res.status(status).json(resultado);
  } catch (erro) {
    if (erro instanceof ErroDemanda) {
      return res.status(erro.status).json({ erro: erro.message });
    }
    console.error("Falha na operação de demanda:", erro);
    return res.status(503).json({ erro: "Não foi possível concluir a operação no Oracle." });
  }
}

router.get("/demandas/editaveis", (req, res) => atender(req, res, 200, async (conexao, ator) => {
  const resultado = await conexao.execute(`
    SELECT id_demanda "id", titulo "titulo" FROM demandas
    WHERE id_projeto IN (SELECT "id" FROM (${projetosPermitidos}))
    ORDER BY id_demanda DESC
  `, { ator });
  return resultado.rows;
}));

// Na edicao, bloqueia o registro ate concluir a gravacao e o historico.
async function ler(conexao: oracle.Connection, id: number, bloquear = false) {
  const resultado = await conexao.execute<Registro>(
    `SELECT ${colunas} FROM demandas WHERE id_demanda=:id` +
      (bloquear ? " FOR UPDATE" : ""),
    { id },
    { autoCommit: false }
  );
  if (!resultado.rows?.length) {
    throw new ErroDemanda(404, "Demanda não encontrada.");
  }
  return resultado.rows[0];
}

function conferirProjeto(projetos: { id: number }[], id: number) {
  if (!projetos.some(projeto => projeto.id === id)) {
    throw new ErroDemanda(403, "Sem permissão para editar neste projeto.");
  }
}

router.get("/demandas/:id/edicao", (req, res) => atender(req, res, 200, async (conexao, ator) => {
  const id = Number(req.params.id);
  if (!idValido(id)) {
    throw new ErroDemanda(400, "Identificador inválido.");
  }
  const demanda = await ler(conexao, id);
  const resultado = await conexao.execute<{ id: number }>(projetosPermitidos, { ator });
  conferirProjeto(resultado.rows ?? [], demanda.idProjetoAssociado);
  return demanda;
}));

// Cadastra ou atualiza a demanda na mesma transacao do historico.
async function salvar(req: Request, res: Response) {
  const editar = req.method === "PUT";
  return atender(req, res, editar ? 200 : 201, async (conexao, ator) => {
    const dados = dadosFormulario(req.body);
    const resultadoProjetos = await conexao.execute<{ id: number }>(projetosPermitidos, { ator });
    const projetos = resultadoProjetos.rows ?? [];
    const projeto = await conexao.execute(
      "SELECT 1 FROM projetos WHERE id_projeto=:id",
      { id: dados.projeto }
    );
    if (!projeto.rows?.length) {
      throw new ErroDemanda(400, "Projeto inexistente.");
    }
    conferirProjeto(projetos, dados.projeto);

    if (dados.responsavel) {
      const usuario = await conexao.execute(
        "SELECT 1 FROM usuarios WHERE id_usuario=:id",
        { id: dados.responsavel }
      );
      if (!usuario.rows?.length) {
        throw new ErroDemanda(400, "Responsável inexistente.");
      }
    }

    const opcoes = { autoCommit: false };
    let id = Number(req.params.id);
    if (editar && !idValido(id)) {
      throw new ErroDemanda(400, "Identificador inválido.");
    }

    const anterior = editar ? await ler(conexao, id, true) : null;
    if (anterior) {
      conferirProjeto(projetos, anterior.idProjetoAssociado);
    }
    if (dados.prazo && dados.prazo !== anterior?.dataFinalizacao) {
      await validarPrazo(dados.prazo);
    }

    if (anterior) {
      await conexao.execute(`
        UPDATE demandas SET titulo=:titulo, descricao=:descricao, tipo=:tipo,
          prioridade=:prioridade, id_projeto=:projeto, id_responsavel=:responsavel,
          prazo_finalizacao=TO_DATE(:prazo,'YYYY-MM-DD'), data_atualizacao=SYSDATE
        WHERE id_demanda=:id
      `, { ...dados, id }, opcoes);

      // Registra os campos alterados, inclusive quando um valor e removido.
      const alteracoes = [
        ["Responsável", anterior.idUsuario, dados.responsavel],
        ["Prioridade", anterior.prioridade, dados.prioridade],
        ["Prazo", anterior.dataFinalizacao, dados.prazo]
      ];
      for (const [campo, antes, depois] of alteracoes) {
        if (antes !== depois) {
          let valorAnterior = String(antes ?? "Sem valor");
          let valorNovo = String(depois ?? "Sem valor");
          if (campo === "Responsável") {
            const usuarios = await conexao.execute<{ id: number; nome: string }>(`
              SELECT id_usuario "id", nome "nome" FROM usuarios
              WHERE id_usuario IN (:anterior, :novo)
            `, { anterior: anterior.idUsuario, novo: dados.responsavel }, opcoes);
            valorAnterior = usuarios.rows?.find(usuario => usuario.id === anterior.idUsuario)?.nome
              ?? "Sem responsável";
            valorNovo = usuarios.rows?.find(usuario => usuario.id === dados.responsavel)?.nome
              ?? "Sem responsável";
          }
          await conexao.execute(`
            INSERT INTO historico_demandas
              (id_demanda,id_usuario,tipo_alteracao,valor_anterior,valor_novo)
            VALUES (:id,:ator,:campo,:antes,:depois)
          `, {
            id,
            ator,
            campo,
            antes: valorAnterior,
            depois: valorNovo
          }, opcoes);
        }
      }
    } else {
      const resultado = await conexao.execute<{ novoId: number[] }>(`
        INSERT INTO demandas
          (titulo,descricao,tipo,prioridade,id_projeto,id_responsavel,prazo_finalizacao)
        VALUES (:titulo,:descricao,:tipo,:prioridade,:projeto,:responsavel,TO_DATE(:prazo,'YYYY-MM-DD'))
        RETURNING id_demanda INTO :novoId
      `, {
        ...dados,
        novoId: { dir: oracle.BIND_OUT, type: oracle.NUMBER }
      }, opcoes);
      id = resultado.outBinds!.novoId[0];
    }
    return ler(conexao, id);
  });
}

router.post("/demandas", salvar);
router.put("/demandas/:id", salvar);

export default router;
