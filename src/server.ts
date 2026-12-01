
import express, { Request, Response } from "express";
import path from "path";
import usuariosRoutes from "./routes/usuarios";
import cadastroDemandas from "./routes/cadastroDemandas";
import cors from "cors";
import { usuarioDaSessao } from "./sessao";
import { executarConsulta } from "./database";

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());

app.use("/app", express.static(path.join(__dirname, "../frontend")));

// Rotas de login e usuários
app.use(usuariosRoutes);

// Tipos de dados das demandas
type tipoDemanda =
  | "Tarefa"
  | "Defeito"
  | "Melhoria"
  | "Documentação";

type statusDemanda =
  | "Aberta"
  | "Em andamento"
  | "Em revisão"
  | "Concluída"
  | "Cancelada";

type prioridadeDemanda =
  | "Crítica"
  | "Alta"
  | "Média"
  | "Baixa";

// Interface da demanda
interface Demanda {
  id: number;
  titulo: string;
  descricao: string;
  idProjetoAssociado: number;
  idUsuario: number | null;
  nomeProjeto: string;
  tipo: tipoDemanda;
  prioridade: prioridadeDemanda;
  status: statusDemanda;
  responsavel: string | null;
  dataCriacao: Date;
  dataFinalizacao: Date | null;
  dataAtualizacao: Date;
}

// Rotas de cadastro de demandas
app.use(cadastroDemandas);



// Rota inicial
app.get("/", (_req: Request, res: Response) => {
  res.status(200).json({
    status: "ok",
    message: "funcionando",
  });
});

// Redirecionamentos
app.get("/login", (_req: Request, res: Response) => {
  res.redirect("/app/pages/login.html");
});

app.get("/cadastro", (_req: Request, res: Response) => {
  res.redirect("/app/pages/cadastro_usuario.html");
});

app.get("/dashboard", (_req: Request, res: Response) => {
  res.redirect("/app/pages/dashboard.html");
});

app.get("/usuarios/projeto", async (req: Request, res: Response) => {

  try {
    const usuarios = await executarConsulta<{
      id: number;
      nome: string;
    }>(`
            SELECT DISTINCT
                u.id_usuario AS "id",
                u.nome AS "nome"
            FROM usuarios u
            INNER JOIN usuarios_projetos up
                ON u.id_usuario = up.id_usuario
            ORDER BY u.nome
        `);

    return res.status(200).json(usuarios);

  } catch (erro) {
    console.error("Erro ao consultar usuários:", erro);

    return res.status(500).json({
      erro: "Não foi possível consultar os usuários."
    });
  }
});


app.get("/projetos", async (req: Request, res: Response) => {
  try {
    const ator = usuarioDaSessao(req);

    if (!ator) {
      return res.status(401).json({
        erro: "Usuário não autenticado."
      });
    }

    const projetos = await executarConsulta<{
      id: number;
      nome: string;
    }>(`
            SELECT
                p.id_projeto AS "id",
                p.nome AS "nome"
            FROM projetos p

            WHERE EXISTS (
                SELECT 1
                FROM usuarios sessao
                WHERE sessao.id_usuario = :ator

                AND (
                    sessao.perfil = 'Administrador'

                    OR EXISTS (
                        SELECT 1
                        FROM usuarios_projetos vinculo
                        WHERE vinculo.id_usuario = sessao.id_usuario
                        AND vinculo.id_projeto = p.id_projeto
                    )
                )
            )

            ORDER BY p.nome
        `, { ator });

    return res.status(200).json(projetos);

  } catch (erro) {
    console.error("Erro ao consultar projetos:", erro);

    return res.status(500).json({
      erro: "Não foi possível consultar os projetos."
    });
  }
});




// Campos permitidos para ordenação conforme o escopo
type campoOrdenacao =
  | "prioridade"
  | "dataCriacao"
  | "dataFinalizacao"
  | "status";

type direcaoOrdenacao = "asc" | "desc";

const camposPermitidos: campoOrdenacao[] = [
  "prioridade",
  "dataCriacao",
  "dataFinalizacao",
  "status",
];


const pesoPrioridade: Record<prioridadeDemanda, number> = {
  "Crítica": 1,
  "Alta": 2,
  "Média": 3,
  "Baixa": 4,
};

const pesoStatus: Record<statusDemanda, number> = {
  "Aberta": 1,
  "Em andamento": 2,
  "Em revisão": 3,
  "Concluída": 4,
  "Cancelada": 5,
};

// Converte datas para timestamp
function converterData(data: Date | string | null): number | null {
  if (data === null) return null;

  const timestamp = data instanceof Date
    ? data.getTime()
    : new Date(data).getTime();

  return Number.isNaN(timestamp) ? null : timestamp;
}

// Função responsável pela ordenação
function ordenarDemandas(
  lista: Demanda[],
  campo: campoOrdenacao,
  direcao: direcaoOrdenacao
): Demanda[] {
  const fator = direcao === "desc" ? -1 : 1;

  return [...lista].sort((a, b) => {

    switch (campo) {
      case "prioridade":
        return (
          pesoPrioridade[a.prioridade] -
          pesoPrioridade[b.prioridade]
        ) * fator;

      case "status":
        return (
          pesoStatus[a.status] -
          pesoStatus[b.status]
        ) * fator;

      case "dataCriacao":
        return (
          (converterData(a.dataCriacao) ?? 0) -
          (converterData(b.dataCriacao) ?? 0)
        ) * fator;

      case "dataFinalizacao": {
        const dataA = converterData(a.dataFinalizacao);
        const dataB = converterData(b.dataFinalizacao);

        // Prazos não definidos permanecem no final
        if (dataA === null && dataB === null) return 0;
        if (dataA === null) return 1;
        if (dataB === null) return -1;

        return (dataA - dataB) * fator;
      }
    }
  });
}


// GET - Listagem, filtros e ordenação das demandas
app.get("/demandas", async (req: Request, res: Response) => {

  const {
    titulo,
    descricao,
    prioridade,
    tipo,
    responsavel,
    idProjetoAssociado,
    ordenarPor,
    direcao
  } = req.query;

  // Verifica o usuário autenticado
  const ator = usuarioDaSessao(req);

  if (!ator) {
    return res.status(401).json({
<<<<<<< felipe
      erro: "Entre novamente com o Oracle disponível."
=======
      erro: "Faça login novamente."
>>>>>>> local
    });
  }

  let resultado: Demanda[];

  try {

    resultado = await executarConsulta<Demanda>(`
      SELECT
          d.id_demanda AS "id",
          d.titulo AS "titulo",
          d.descricao AS "descricao",
          d.id_projeto AS "idProjetoAssociado",
          d.id_responsavel AS "idUsuario",
          d.tipo AS "tipo",
          d.prioridade AS "prioridade",
          d.status AS "status",
          usuario.nome AS "responsavel",
          p.nome AS "nomeProjeto",
          d.data_criacao AS "dataCriacao",
          d.prazo_finalizacao AS "dataFinalizacao",
          d.data_atualizacao AS "dataAtualizacao"

      FROM demandas d

      LEFT JOIN usuarios usuario
          ON d.id_responsavel = usuario.id_usuario

      INNER JOIN projetos p
          ON d.id_projeto = p.id_projeto

     
WHERE EXISTS (
    SELECT 1
    FROM usuarios sessao
    WHERE sessao.id_usuario = :ator

    AND (
        -- Administrador visualiza todas as demandas
        sessao.perfil = 'Administrador'

        OR (
            -- Líder visualiza todas as demandas dos projetos associados
            sessao.perfil = 'Líder de Projeto'

            AND EXISTS (
                SELECT 1
                FROM usuarios_projetos vinculo
                WHERE vinculo.id_usuario = sessao.id_usuario
                AND vinculo.id_projeto = d.id_projeto
            )
        )

        OR (
            -- Membro visualiza apenas suas próprias demandas
            -- nos projetos aos quais está associado
            sessao.perfil = 'Membro da Equipe'

            AND d.id_responsavel = sessao.id_usuario

            AND EXISTS (
                SELECT 1
                FROM usuarios_projetos vinculo
                WHERE vinculo.id_usuario = sessao.id_usuario
                AND vinculo.id_projeto = d.id_projeto
            )
        )
    )
)

    `, { ator });

  } catch (erro) {
    console.error("Erro ao consultar demandas:", erro);

    return res.status(503).json({
      erro: "Não foi possível consultar as demandas no Oracle."
    });
  }

  // Filtro por título
  // Filtro por título
  if (titulo) {
    resultado = resultado.filter((item) =>
      item.titulo.toLowerCase().includes(
        String(titulo).toLowerCase()
      )
    );
  }

  // Filtro por descrição
  if (descricao) {
    resultado = resultado.filter((item) =>
      item.descricao.toLowerCase().includes(
        String(descricao).toLowerCase()
      )
    );
  }

  // Filtro por prioridade
  if (prioridade) {
    resultado = resultado.filter(
      (item) =>
        item.prioridade.toLowerCase() ===
        String(prioridade).toLowerCase()
    );
  }

  // Filtro por tipo
  if (tipo) {
    resultado = resultado.filter(
      (item) =>
        item.tipo.toLowerCase() ===
        String(tipo).toLowerCase()
    );
  }


  // Filtro por responsável
  if (responsavel) {
    resultado = resultado.filter(
      (item) =>
        item.responsavel?.toLowerCase() ===
        String(responsavel).toLowerCase()
    );
  }

  // Filtro por projeto associado
  if (idProjetoAssociado !== undefined && idProjetoAssociado !== "") {
    resultado = resultado.filter(
      (item) =>
        item.idProjetoAssociado === Number(idProjetoAssociado)
    );
  }

<<<<<<< felipe
  // Ordenação
  if (ordenarPor) {
    const campo = String(ordenarPor) as campoOrdenacao;

    if (!camposPermitidos.includes(campo)) {
      return res.status(400).json({
        erro: `Campo de ordenação inválido. Use: ${camposPermitidos.join(", ")}`
      });
    }

    const dir: direcaoOrdenacao =
      String(direcao).toLowerCase() === "desc"
        ? "desc"
        : "asc";

    resultado = ordenarDemandas(resultado, campo, dir);
  }
=======


  // Ordenação das demandas
  const campo = (
    ordenarPor ? String(ordenarPor) : "prioridade"
  ) as campoOrdenacao;

  if (!camposPermitidos.includes(campo)) {
    return res.status(400).json({
      erro: `Campo de ordenação inválido. Use: ${camposPermitidos.join(", ")}`
    });
  }

  const dir: direcaoOrdenacao =
    String(direcao).toLowerCase() === "desc"
      ? "desc"
      : "asc";

  resultado = ordenarDemandas(resultado, campo, dir);
>>>>>>> local

  return res.status(200).json(resultado);
});


// Inicialização do servidor
app.listen(PORT, () => {
  console.log(`Servidor executando em http://localhost:${PORT}`);
});
