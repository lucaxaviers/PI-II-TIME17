
// Desenvolvedora: Gabriela Amanda Pereira 26005884
// Descrição: Integração dos dados da API com a Dashboard

const totalDemandas = document.getElementById("totalDemandas");
const totalCriticas = document.getElementById("totalCriticas");
const totalProximas = document.getElementById("totalProximas");

const listaStatus = document.getElementById("listaStatus");
const listaPrioridade = document.getElementById("listaPrioridade");
const listaTipo = document.getElementById("listaTipo");

const listaCriticas = document.getElementById("listaCriticas");
const listaPrazos = document.getElementById("listaPrazos");

// Formata a data para o padrão brasileiro
function formatarData(data) {
    if (!data) {
        return "Não informado";
    }

    const partes = data.split("-");
    return `${partes[2]}/${partes[1]}/${partes[0]}`;
}

// Exibe as quantidades dos indicadores
function mostrarContagem(elemento, dados) {
    elemento.innerHTML = "";

    for (const [nome, quantidade] of Object.entries(dados)) {
        const item = document.createElement("div");
        item.className = "item-contagem";

        const texto = document.createElement("span");
        texto.textContent = nome;

        const numero = document.createElement("strong");
        numero.textContent = quantidade;

        item.appendChild(texto);
        item.appendChild(numero);

        elemento.appendChild(item);
    }
}

// Exibe as listas de demandas
function mostrarDemandas(elemento, demandas) {
    elemento.innerHTML = "";

    if (demandas.length === 0) {
        elemento.textContent = "Nenhuma demanda encontrada.";
        return;
    }

    demandas.forEach(demanda => {
        const item = document.createElement("div");
        item.className = "demanda-dashboard";

        const titulo = document.createElement("strong");
        titulo.textContent = demanda.titulo;

        const id = document.createElement("span");
        id.textContent = `ID: ${demanda.id}`;

        const status = document.createElement("span");
        status.textContent = `Status: ${demanda.status}`;

        const prioridade = document.createElement("span");
        prioridade.textContent = `Prioridade: ${demanda.prioridade}`;

        const prazo = document.createElement("span");
        prazo.textContent = `Prazo: ${formatarData(demanda.prazoFinalizacao)}`;

        item.appendChild(titulo);
        item.appendChild(id);
        item.appendChild(status);
        item.appendChild(prioridade);
        item.appendChild(prazo);

        elemento.appendChild(item);
    });
}

// Busca os dados do servidor e atualiza a Dashboard
async function carregarDashboard() {
    try {
        const resposta = await fetch("/dashboard");

        if (!resposta.ok) {
            throw new Error("Erro ao carregar os dados.");
        }

        const dados = await resposta.json();

        totalDemandas.textContent = dados.total;
        totalCriticas.textContent = dados.demandasCriticasEmAberto.length;
        totalProximas.textContent = dados.demandasProximasDoPrazo.length;

        mostrarContagem(listaStatus, dados.porStatus);
        mostrarContagem(listaPrioridade, dados.porPrioridade);
        mostrarContagem(listaTipo, dados.porTipo);

        mostrarDemandas(listaCriticas, dados.demandasCriticasEmAberto);
        mostrarDemandas(listaPrazos, dados.demandasProximasDoPrazo);

    } catch (erro) {
        console.error("Erro na Dashboard:", erro);

        let mensagem = document.querySelector(".erro-dashboard");

        if (!mensagem) {
            mensagem = document.createElement("p");
            mensagem.className = "erro-dashboard";
            mensagem.textContent =
                "Não foi possível carregar os dados da Dashboard.";

            document.querySelector(".conteudo").appendChild(mensagem);
        }
    }
}

carregarDashboard();
