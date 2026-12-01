// Enrico Locateli Costa | 26003119 Detalhes, comentários, histórico e status das demandas.
import { Router, Request, Response } from "express";
import oracle from "oracledb";
import { comConexao } from "../database";
import { usuarioDaSessao } from "./usuarios";

class ErroDemanda extends Error {
  constructor(public status: number, mensagem: string) {
    super(mensagem);
  }
}

const router = Router();

type StatusDemanda =
  | "Aberta"
  | "Em andamento"
  | "Em revisão"
  | "Concluída"
  | "Cancelada";

type Demanda = {
  id: number;
  titulo: string;
  descricao: string;
  tipo: string;
  prioridade: string;
  status: StatusDemanda;
  idProjeto: number;
  projeto: string;
  idResponsavel: number | null;
  responsavel: string | null;
  dataCriacao: string;
  dataAtualizacao: string;
  prazoFinalizacao: string | null;
};

type ContextoDemanda = {
  perfil: string;
  idResponsavel: number | null;
  status: StatusDemanda;
};

const transicoes: Record<StatusDemanda, StatusDemanda[]> = {
  Aberta: ["Em andamento"],
  "Em andamento": ["Em revisão"],
  "Em revisão": ["Em andamento", "Concluída"],
  Concluída: [],
  Cancelada: [],
};

const statusPermitidos: StatusDemanda[] = [
  "Aberta",
  "Em andamento",
  "Em revisão",
  "Concluída",
  "Cancelada",
];

/** Confere se o identificador recebido pode representar uma demanda existente. */
function idValido(id: number) {
  return Number.isSafeInteger(id) && id > 0;
}

/** Valida o status enviado antes de usá-lo em uma transição. */
function ehStatus(valor: unknown): valor is StatusDemanda {
  return typeof valor === "string" && statusPermitidos.some(status => status === valor);
}

/** Busca os dados exibidos na tela e retorna 404 quando a demanda não existe. */
async function obterDemanda(c: oracle.Connection, id: number) {
  const resultado = await c.execute<Demanda>(`
    SELECT
      d.id_demanda AS "id",
      d.titulo AS "titulo",
      d.descricao AS "descricao",
      d.tipo AS "tipo",
      d.prioridade AS "prioridade",
      d.status AS "status",
      d.id_projeto AS "idProjeto",
      p.nome AS "projeto",
      d.id_responsavel AS "idResponsavel",
      responsavel.nome AS "responsavel",
      TO_CHAR(d.data_criacao, 'YYYY-MM-DD HH24:MI:SS') AS "dataCriacao",
      TO_CHAR(d.data_atualizacao, 'YYYY-MM-DD HH24:MI:SS') AS "dataAtualizacao",
      TO_CHAR(d.prazo_finalizacao, 'YYYY-MM-DD') AS "prazoFinalizacao"
    FROM demandas d
    INNER JOIN projetos p ON p.id_projeto = d.id_projeto
    LEFT JOIN usuarios responsavel ON responsavel.id_usuario = d.id_responsavel
    WHERE d.id_demanda = :id
  `, { id });

  const demanda = resultado.rows?.[0];
  if (!demanda) throw new ErroDemanda(404, "Demanda não encontrada.");
  return demanda;
}

/** Bloqueia a linha da demanda durante uma atualização concorrente de status. */
async function obterDemandaBloqueada(c: oracle.Connection, id: number) {
  const resultado = await c.execute(
    "SELECT id_demanda FROM demandas WHERE id_demanda = :id FOR UPDATE",
    { id }
  );
  if (!resultado.rows?.length) throw new ErroDemanda(404, "Demanda não encontrada.");
}

/** Aplica as permissões do escopo para administrador, líder e membro da equipe. */
async function autorizarAcesso(
  c: oracle.Connection,
  demanda: Demanda,
  ator: number
): Promise<ContextoDemanda> {
  const resultado = await c.execute<ContextoDemanda>(`
    SELECT
      u.perfil AS "perfil",
      d.id_responsavel AS "idResponsavel",
      d.status AS "status"
    FROM demandas d
    INNER JOIN usuarios u ON u.id_usuario = :ator
    WHERE d.id_demanda = :id
  `, { ator, id: demanda.id });

  const contexto = resultado.rows?.[0];
  if (!contexto) throw new ErroDemanda(404, "Demanda não encontrada.");
  if (contexto.perfil === "Administrador") return contexto;

  const vinculo = await c.execute(`
    SELECT 1 FROM usuarios_projetos
    WHERE id_usuario = :ator AND id_projeto = :projeto
  `, { ator, projeto: demanda.idProjeto });
  const participaDoProjeto = Boolean(vinculo.rows?.length);

  if (contexto.perfil === "Líder de Projeto" && participaDoProjeto) {
    return contexto;
  }
  if (
    contexto.perfil === "Membro da Equipe" &&
    (participaDoProjeto || contexto.idResponsavel === ator)
  ) {
    return contexto;
  }

  throw new ErroDemanda(403, "Você não tem acesso a esta demanda.");
}

/**
 * Valida sessão e ID, executa a operação Oracle e converte erros esperados em JSON.
 */
async function atender(
  req: Request,
  res: Response,
  status: number,
  operacao: (c: oracle.Connection, ator: number, id: number) => Promise<unknown>
) {
  const ator = usuarioDaSessao(req);
  if (!ator) return res.status(401).json({ erro: "Faça login novamente." });

  const id = Number(req.params.id);
  if (!idValido(id)) return res.status(400).json({ erro: "Identificador inválido." });

  try {
    const resultado = await comConexao(c => operacao(c, ator, id));
    return res.status(status).json(resultado);
  } catch (erro) {
    if (erro instanceof ErroDemanda) {
      return res.status(erro.status).json({ erro: erro.message });
    }
    console.error("Falha na operação de detalhes da demanda:", erro);
    return res.status(503).json({ erro: "Não foi possível concluir a operação no Oracle." });
  }
}

/** GET /demandas/:id — detalhes da demanda e permissões do usuário atual. */
router.get("/demandas/:id", (req, res) =>
  atender(req, res, 200, async (c, ator, id) => {
    const demanda = await obterDemanda(c, id);
    const contexto = await autorizarAcesso(c, demanda, ator);
    const ehGestor =
      contexto.perfil === "Administrador" || contexto.perfil === "Líder de Projeto";
    const podeAtualizarStatus =
      contexto.status !== "Concluída" &&
      contexto.status !== "Cancelada" &&
      (
        ehGestor ||
        (
          contexto.perfil === "Membro da Equipe" &&
          contexto.idResponsavel === ator &&
          (contexto.status === "Aberta" || contexto.status === "Em andamento")
        )
      );

    return {
      demanda,
      permissoes: {
        perfil: contexto.perfil,
        podeComentar: true,
        podeAtualizarStatus,
      },
    };
  })
);

/** GET /demandas/:id/comentarios — lista comentários com autor e data. */
router.get("/demandas/:id/comentarios", (req, res) =>
  atender(req, res, 200, async (c, ator, id) => {
    const demanda = await obterDemanda(c, id);
    await autorizarAcesso(c, demanda, ator);
    const resultado = await c.execute(`
      SELECT
        comentario.id_comentario AS "id",
        comentario.texto AS "texto",
        TO_CHAR(comentario.data_hora, 'YYYY-MM-DD HH24:MI:SS') AS "dataHora",
        usuario.nome AS "usuario"
      FROM comentarios comentario
      INNER JOIN usuarios usuario ON usuario.id_usuario = comentario.id_usuario
      WHERE comentario.id_demanda = :id
      ORDER BY comentario.data_hora, comentario.id_comentario
    `, { id });
    return resultado.rows ?? [];
  })
);

/** POST /demandas/:id/comentarios — registra comentário associado à sessão atual. */
router.post("/demandas/:id/comentarios", (req, res) =>
  atender(req, res, 201, async (c, ator, id) => {
    const demanda = await obterDemanda(c, id);
    await autorizarAcesso(c, demanda, ator);

    const texto = req.body?.texto;
    if (typeof texto !== "string" || texto.trim().length === 0 || texto.trim().length > 500) {
      throw new ErroDemanda(400, "O comentário deve ter entre 1 e 500 caracteres.");
    }

    await c.execute(`
      INSERT INTO comentarios (texto, id_demanda, id_usuario)
      VALUES (:texto, :id, :ator)
    `, { texto: texto.trim(), id, ator }, { autoCommit: false });
    return { mensagem: "Comentário registrado." };
  })
);

/** GET /demandas/:id/historico — lista as alterações registradas na demanda. */
router.get("/demandas/:id/historico", (req, res) =>
  atender(req, res, 200, async (c, ator, id) => {
    const demanda = await obterDemanda(c, id);
    await autorizarAcesso(c, demanda, ator);
    const resultado = await c.execute(`
      SELECT
        historico.id_historico AS "id",
        historico.tipo_alteracao AS "tipoAlteracao",
        historico.valor_anterior AS "valorAnterior",
        historico.valor_novo AS "valorNovo",
        TO_CHAR(historico.data_alteracao, 'YYYY-MM-DD HH24:MI:SS') AS "dataAlteracao",
        usuario.nome AS "usuario"
      FROM historico_demandas historico
      INNER JOIN usuarios usuario ON usuario.id_usuario = historico.id_usuario
      WHERE historico.id_demanda = :id
      ORDER BY historico.data_alteracao, historico.id_historico
    `, { id });
    return resultado.rows ?? [];
  })
);

/** PATCH /demandas/:id/status — valida transição, atualiza e grava o histórico. */
router.patch("/demandas/:id/status", (req, res) =>
  atender(req, res, 200, async (c, ator, id) => {
    await obterDemandaBloqueada(c, id);
    const demanda = await obterDemanda(c, id);
    const contexto = await autorizarAcesso(c, demanda, ator);
    const novoStatus = req.body?.status;
    const ehGestor =
      contexto.perfil === "Administrador" || contexto.perfil === "Líder de Projeto";
    const membroResponsavel =
      contexto.perfil === "Membro da Equipe" && contexto.idResponsavel === ator;

    if (!ehGestor && !membroResponsavel) {
      throw new ErroDemanda(403, "Você só pode atualizar o status de demandas atribuídas a você.");
    }

    if (!ehStatus(novoStatus)) {
      throw new ErroDemanda(400, "Selecione um status válido.");
    }
    if (novoStatus === contexto.status) {
      throw new ErroDemanda(400, "A demanda já está neste status.");
    }
    if (contexto.status === "Concluída" || contexto.status === "Cancelada") {
      throw new ErroDemanda(400, "Não é possível alterar o status de uma demanda encerrada.");
    }

    if (novoStatus === "Cancelada") {
      if (!ehGestor) {
        throw new ErroDemanda(403, "Somente administradores e líderes podem cancelar demandas.");
      }
    } else {
      if (!transicoes[contexto.status].includes(novoStatus)) {
        throw new ErroDemanda(400, "Essa transição de status não é permitida.");
      }
      if (
        !ehGestor &&
        (
          !(
            (contexto.status === "Aberta" && novoStatus === "Em andamento") ||
            (contexto.status === "Em andamento" && novoStatus === "Em revisão")
          )
        )
      ) {
        throw new ErroDemanda(403, "Seu perfil não pode realizar essa transição de status.");
      }
    }

    await c.execute(`
      UPDATE demandas
      SET status = :novoStatus, data_atualizacao = SYSDATE
      WHERE id_demanda = :id
    `, { novoStatus, id }, { autoCommit: false });
    await c.execute(`
      INSERT INTO historico_demandas
        (id_demanda, id_usuario, tipo_alteracao, valor_anterior, valor_novo)
      VALUES (:id, :ator, 'Status', :anterior, :novoStatus)
    `, { id, ator, anterior: contexto.status, novoStatus }, { autoCommit: false });

    return obterDemanda(c, id);
  })
);

export default router;
