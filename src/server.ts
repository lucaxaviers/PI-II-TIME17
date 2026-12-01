/* ==========================================
   Descricao: Servidor Express do DevTrack (arquivo compartilhado, autoria por parte)
   Autor (servidor basico, rota inicial e inicializacao): Enrico Locateli Costa | 26003119
   Autor (rotas de login/cadastro, redirecionamentos e verificacao de sessao): Lucas Rodrigues Xavier | 25000508
   Autor (desenvolvimento das rotas e integração da Dashboard com o banco de dados): Gabriela Amanda Pereira | 26005884
   Autor (integracao das rotas de cadastro e edicao de demandas): Gabriel Santucci de Novaes | 26002102
   Autor (listagem, filtros e ordenacao de demandas, projetos e usuarios por projeto, CORS e frontend estatico): Felipe D. dos Passos | 26002875
   Autor (detalhes, comentarios, historico e status de demandas): Enrico Locateli Costa | 26003119
   ========================================== */

import express, { Request, Response } from "express";
import path from "path";
import usuariosRoutes from "./routes/usuarios";
import cadastroDemandas from "./routes/cadastroDemandas";
import detalhesDemandas from "./routes/detalhesDemandas";
import cors from "cors";
import { usuarioDaSessao } from "./routes/usuarios";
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
app.use(detalhesDemandas);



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

app.get("/dashboard", async (req: Request, res: Response) => {
  try {
    const ator = usuarioDaSessao(req);

    if (!ator) {
      return res.status(401).json({
        erro: "Usuário não autenticado."
      });
    }

    // Busca as demandas que o usuário tem permissão para visualizar
    const demandas = await executarConsulta<{
      id: number;
      titulo: string;
      tipo: tipoDemanda;
      prioridade: prioridadeDemanda;
      status: statusDemanda;
      prazoFinalizacao: string | null;
    }>(`
      SELECT
        d.id_demanda AS "id",
        d.titulo AS "titulo",
        d.tipo AS "tipo",
        d.prioridade AS "prioridade",
        d.status AS "status",
        TO_CHAR(d.prazo_finalizacao, 'YYYY-MM-DD') AS "prazoFinalizacao"

      FROM demandas d

      WHERE EXISTS (
        SELECT 1
        FROM usuarios sessao
        WHERE sessao.id_usuario = :ator

        AND (
          sessao.perfil = 'Administrador'

          OR (
            sessao.perfil = 'Líder de Projeto'
            AND EXISTS (
              SELECT 1
              FROM usuarios_projetos vinculo
              WHERE vinculo.id_usuario = sessao.id_usuario
              AND vinculo.id_projeto = d.id_projeto
            )
          )

          OR (
            sessao.perfil = 'Membro da Equipe'
            AND (
              d.id_responsavel = sessao.id_usuario
              OR EXISTS (
                SELECT 1
                FROM usuarios_projetos vinculo
                WHERE vinculo.id_usuario = sessao.id_usuario
                AND vinculo.id_projeto = d.id_projeto
              )
            )
          )
        )
      )
    `, { ator });

    // Categorias dos indicadores
    const status = [
      "Aberta",
      "Em andamento",
      "Em revisão",
      "Concluída",
      "Cancelada"
    ];

    const prioridades = [
      "Crítica",
      "Alta",
      "Média",
      "Baixa"
    ];

    const tipos = [
      "Tarefa",
      "Defeito",
      "Melhoria",
      "Documentação"
    ];

    // Inicializa os contadores
    const porStatus: Record<string, number> = {};
    const porPrioridade: Record<string, number> = {};
    const porTipo: Record<string, number> = {};

    status.forEach((item) => {
      porStatus[item] = demandas.filter(
        (d) => d.status === item
      ).length;
    });

    prioridades.forEach((item) => {
      porPrioridade[item] = demandas.filter(
        (d) => d.prioridade === item
      ).length;
    });

    tipos.forEach((item) => {
      porTipo[item] = demandas.filter(
        (d) => d.tipo === item
      ).length;
    });

    // Considera como abertas estas três situações
    const statusEmAberto = [
      "Aberta",
      "Em andamento",
      "Em revisão"
    ];

    const demandasCriticasEmAberto = demandas.filter(
      (d) =>
        d.prioridade === "Crítica" &&
        statusEmAberto.includes(d.status)
    );

    // Calcula o período de hoje até os próximos 3 dias
    const formatarData = (data: Date) => {
      const ano = data.getFullYear();
      const mes = String(data.getMonth() + 1).padStart(2, "0");
      const dia = String(data.getDate()).padStart(2, "0");

      return `${ano}-${mes}-${dia}`;
    };

    const hoje = new Date();
    hoje.setHours(0, 0, 0, 0);

    const limite = new Date(hoje);
    limite.setDate(limite.getDate() + 3);

    const dataHoje = formatarData(hoje);
    const dataLimite = formatarData(limite);

    const demandasProximasDoPrazo = demandas.filter(
      (d) =>
        statusEmAberto.includes(d.status) &&
        d.prazoFinalizacao !== null &&
        d.prazoFinalizacao >= dataHoje &&
        d.prazoFinalizacao <= dataLimite
    );

    // Retorna os indicadores em JSON
    return res.status(200).json({
      total: demandas.length,
      porStatus,
      porPrioridade,
      porTipo,
      demandasCriticasEmAberto,
      demandasProximasDoPrazo,

      criterios: {
        emAberto: "Aberta, Em andamento e Em revisão",
        proximasDoPrazo:
          "Demandas em aberto com prazo entre hoje e os próximos 3 dias"
      }
    });

  } catch (erro) {
    console.error("Erro ao carregar dashboard:", erro);

    return res.status(500).json({
      erro: "Não foi possível carregar os indicadores do dashboard."
    });
  }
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



// Campos permitidos para ordenação
type campoOrdenacao =
  | "id"
  | "titulo"
  | "tipo"
  | "prioridade"
  | "idUsuario"
  | "idProjetoAssociado"
  | "status"
  | "dataCriacao"
  | "dataFinalizacao";

type direcaoOrdenacao = "asc" | "desc";

const camposPermitidos: campoOrdenacao[] = [
  "id",
  "titulo",
  "tipo",
  "prioridade",
  "idUsuario",
  "idProjetoAssociado",
  "status",
  "dataCriacao",
  "dataFinalizacao",
];

// Pesos para ordenação de prioridade
const pesoPrioridade: Record<prioridadeDemanda, number> = {
  "Crítica": 1,
  "Alta": 2,
  "Média": 3,
  "Baixa": 4,
};

// Pesos para ordenação de status
const pesoStatus: Record<statusDemanda, number> = {
  "Aberta": 1,
  "Em andamento": 2,
  "Em revisão": 3,
  "Concluída": 4,
  "Cancelada": 5,
};

// Função responsável pela ordenação
function ordenarDemandas(
  lista: Demanda[],
  campo: campoOrdenacao,
  direcao: direcaoOrdenacao
): Demanda[] {
  const fator = direcao === "desc" ? -1 : 1;

  return [...lista].sort((a, b) => {

    // Campos que aceitam valores nulos
    if (campo === "dataFinalizacao" || campo === "idUsuario") {
      const valA = a[campo];
      const valB = b[campo];

      // Valores nulos permanecem no final
      if (valA === null && valB === null) return 0;
      if (valA === null) return 1;
      if (valB === null) return -1;

      const numA =
        valA instanceof Date ? valA.getTime() : valA;

      const numB =
        valB instanceof Date ? valB.getTime() : valB;

      return (numA - numB) * fator;
    }

    switch (campo) {
      case "id":
      case "idProjetoAssociado":
        return (a[campo] - b[campo]) * fator;

      case "titulo":
      case "tipo":
        return a[campo].localeCompare(
          b[campo],
          "pt-BR",
          { sensitivity: "base" }
        ) * fator;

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
          a.dataCriacao.getTime() -
          b.dataCriacao.getTime()
        ) * fator;

      default:
        return 0;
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
    return res.status(400).json({
      erro: "Faça login novamente."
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
            -- Membro visualiza demandas dos projetos associados
            -- e também demandas atribuídas a ele.
            sessao.perfil = 'Membro da Equipe'
            AND (
                d.id_responsavel = sessao.id_usuario
                OR EXISTS (
                    SELECT 1
                    FROM usuarios_projetos vinculo
                    WHERE vinculo.id_usuario = sessao.id_usuario
                    AND vinculo.id_projeto = d.id_projeto
                )
            )
        )
    )
)

    `, { ator });

  } catch (erro) {
    console.error("Erro ao consultar demandas:", erro);

    return res.status(500).json({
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

  // Ordenação

// Ordenação
// Ordenação
const campo = (ordenarPor
  ? String(ordenarPor)
  : "prioridade") as campoOrdenacao;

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


  return res.status(200).json(resultado);
});

// Inicialização do servidor
app.listen(PORT, () => {
  console.log(`Servidor executando em http://localhost:${PORT}`);
});
