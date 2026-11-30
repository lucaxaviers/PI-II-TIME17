/**
 * Autor: Enrico Locateli Costa | 26003119
 */

(function () {
    "use strict";

    var statusPossiveis = {
        "Aberta": ["Em andamento"],
        "Em andamento": ["Em revisão"],
        "Em revisão": ["Em andamento", "Concluída"],
        "Concluída": [],
        "Cancelada": []
    };

    var idDemanda = new URLSearchParams(window.location.search).get("id");
    var formComentario = document.getElementById("form-comentario");
    var formAtualizacao = document.getElementById("form-atualizacao");
    var alertaCarregamento = document.getElementById("erro-carregamento");
    var areaComentarios = document.getElementById("lista-comentarios");
    var listaHistorico = document.getElementById("lista-historico");
    var demandaAtual;
    var permissoesAtuais;

    /** Localiza a área de validação de um campo do formulário. */
    function obterCampo(formulario, nome) {
        return formulario.querySelector('[data-campo="' + nome + '"]');
    }

    /** Exibe a mensagem de validação e destaca o campo inválido. */
    function mostrarErro(campo, mensagem) {
        campo.classList.add("invalido");
        var erro = campo.querySelector(".mensagem-erro");
        if (erro) erro.textContent = mensagem;
    }

    /** Limpa a mensagem e o destaque de validação do campo. */
    function limparErro(campo) {
        campo.classList.remove("invalido");
        var erro = campo.querySelector(".mensagem-erro");
        if (erro) erro.textContent = "";
    }

    /** Mostra uma mensagem de sucesso ou erro na página. */
    function mostrarAlerta(elemento, mensagem, erro) {
        elemento.textContent = mensagem;
        elemento.classList.toggle("alerta-erro", Boolean(erro));
        elemento.classList.toggle("alerta-sucesso", !erro);
        elemento.hidden = false;
    }

    /** Limpa e oculta uma mensagem da página. */
    function ocultarAlerta(elemento) {
        elemento.textContent = "";
        elemento.hidden = true;
    }

    /** Envia uma requisição à API e transforma respostas HTTP de erro em exceções. */
    async function requisicao(url, opcoes) {
        var resposta = await fetch(url, opcoes);
        var dados = null;
        try {
            dados = await resposta.json();
        } catch (_erro) {
            // Se o corpo não for JSON, o status HTTP ainda identifica a falha abaixo.
        }

        if (!resposta.ok) {
            var erro = new Error(
                (dados && dados.erro) || ("Falha na requisição (" + resposta.status + ").")
            );
            erro.status = resposta.status;
            throw erro;
        }
        return dados;
    }

    /** Exibe erros da API e encaminha sessões expiradas à tela de login. */
    function tratarErroApi(erro, alerta, mensagemPadrao) {
        if (erro.status === 401) {
            window.location.href = "login.html";
            return;
        }
        mostrarAlerta(alerta, erro.message || mensagemPadrao, true);
    }

    /** Formata datas retornadas pelo Oracle ou exibe um traço se forem inválidas. */
    function formatarData(valor, incluirHora) {
        if (!valor || typeof valor !== "string") return "—";

        var partes = valor.split(" ");
        var data = partes[0].split("-").map(Number);
        var hora = partes[1] ? partes[1].split(":").map(Number) : [0, 0, 0];

        if (
            data.length !== 3 ||
            data.some(function (parte) { return !Number.isInteger(parte); }) ||
            hora.some(function (parte) { return !Number.isInteger(parte); })
        ) return "—";

        var convertida = new Date(data[0], data[1] - 1, data[2], hora[0], hora[1], hora[2] || 0);
        if (
            convertida.getFullYear() !== data[0] ||
            convertida.getMonth() !== data[1] - 1 ||
            convertida.getDate() !== data[2]
        ) return "—";

        return incluirHora
            ? convertida.toLocaleString("pt-BR")
            : convertida.toLocaleDateString("pt-BR");
    }

    /** Converte um status conhecido em sua classe CSS correspondente. */
    function classeStatus(status) {
        var classes = {
            "Aberta": "aberta",
            "Em andamento": "andamento",
            "Em revisão": "revisao",
            "Concluída": "concluida",
            "Cancelada": "cancelada"
        };
        return classes[status] || "";
    }

    /** Atualiza o texto e a cor visual de um indicador de status. */
    function atualizarStatusVisual(elemento, status) {
        elemento.textContent = status || "—";
        elemento.className = "status " + classeStatus(status);
    }

    /** Preenche os dados da demanda e prepara as ações permitidas ao usuário. */
    function renderizarDemanda() {
        var demanda = demandaAtual;
        document.getElementById("codigo-demanda").textContent =
            "DEM-" + String(demanda.id).padStart(3, "0");
        document.getElementById("titulo-demanda").textContent = demanda.titulo;
        document.getElementById("subtitulo-demanda").textContent = "Projeto " + demanda.projeto;
        document.getElementById("descricao-demanda").textContent = demanda.descricao;
        document.getElementById("prioridade-demanda").textContent = "● " + demanda.prioridade;
        document.getElementById("tipo-demanda").textContent = demanda.tipo;
        document.getElementById("projeto-demanda").textContent = demanda.projeto;
        document.getElementById("responsavel-demanda").textContent =
            demanda.responsavel || "Não atribuído";
        document.getElementById("data-criacao").textContent =
            formatarData(demanda.dataCriacao, true);
        document.getElementById("data-atualizacao").textContent =
            formatarData(demanda.dataAtualizacao, true);
        document.getElementById("prazo-finalizacao").textContent =
            formatarData(demanda.prazoFinalizacao, false);

        atualizarStatusVisual(document.getElementById("status-principal"), demanda.status);
        atualizarStatusVisual(document.getElementById("status-detalhe"), demanda.status);
        renderizarOpcoesStatus(demanda);
    }

    /** Exibe somente transições de status que a API autorizou para o perfil atual. */
    function renderizarOpcoesStatus(demanda) {
        var cartao = document.getElementById("cartao-atualizacao");
        var select = document.getElementById("novoStatus");
        var ajuda = document.getElementById("ajuda-status");
        var botao = document.getElementById("botao-atualizar");
        var opcoes = (statusPossiveis[demanda.status] || []).slice();
        var ehGestor = permissoesAtuais.perfil === "Administrador" ||
            permissoesAtuais.perfil === "Líder de Projeto";

        if (permissoesAtuais.perfil === "Membro da Equipe") {
            opcoes = demanda.status === "Aberta"
                ? ["Em andamento"]
                : demanda.status === "Em andamento"
                    ? ["Em revisão"]
                    : [];
        }
        if (ehGestor && demanda.status !== "Concluída" && demanda.status !== "Cancelada") {
            opcoes.push("Cancelada");
        }
        select.replaceChildren(new Option("Selecione um status", ""));
        opcoes.forEach(function (status) {
            select.appendChild(new Option(status, status));
        });

        if (!permissoesAtuais.podeAtualizarStatus || opcoes.length === 0) {
            cartao.hidden = true;
            return;
        }

        cartao.hidden = false;
        ajuda.textContent = ehGestor
            ? "Avance, retorne da revisão para desenvolvimento ou cancele uma demanda não concluída."
            : "Você pode avançar a demanda de Aberta para Em andamento e de Em andamento para Em revisão.";
        botao.disabled = false;
    }

    /** Cria um avatar textual para o autor de um comentário. */
    function criarAvatar(nome) {
        var avatar = document.createElement("div");
        avatar.className = "avatar";
        avatar.setAttribute("aria-hidden", "true");
        avatar.textContent = String(nome || "?")
            .split(/\s+/)
            .filter(Boolean)
            .slice(0, 2)
            .map(function (parte) { return parte.charAt(0).toUpperCase(); })
            .join("");
        return avatar;
    }

    /** Renderiza comentários usando nós de texto para manter o conteúdo seguro. */
    function renderizarComentarios(comentarios) {
        areaComentarios.replaceChildren();
        document.getElementById("contador-comentarios").textContent = String(comentarios.length);

        if (comentarios.length === 0) {
            var vazio = document.createElement("p");
            vazio.className = "estado-vazio";
            vazio.textContent = "Ainda não há comentários nesta demanda.";
            areaComentarios.appendChild(vazio);
            return;
        }

        comentarios.forEach(function (comentario) {
            var artigo = document.createElement("article");
            artigo.className = "comentario";
            artigo.appendChild(criarAvatar(comentario.usuario));

            var texto = document.createElement("div");
            texto.className = "texto-comentario";
            var cabecalho = document.createElement("p");
            cabecalho.className = "comentario-cabecalho";
            var autor = document.createElement("strong");
            autor.textContent = comentario.usuario;
            var data = document.createElement("span");
            data.textContent = formatarData(comentario.dataHora, true);
            cabecalho.append(autor, data);

            var corpo = document.createElement("p");
            corpo.textContent = comentario.texto;
            texto.append(cabecalho, corpo);
            artigo.appendChild(texto);
            areaComentarios.appendChild(artigo);
        });
    }

    /** Mostra a criação da demanda e as alterações retornadas pela API. */
    function renderizarHistorico(historico) {
        listaHistorico.replaceChildren();

        var criacao = document.createElement("li");
        var descricaoCriacao = document.createElement("p");
        descricaoCriacao.textContent = "Demanda criada.";
        var dataCriacao = document.createElement("span");
        dataCriacao.textContent = formatarData(demandaAtual.dataCriacao, true);
        criacao.append(descricaoCriacao, dataCriacao);
        listaHistorico.appendChild(criacao);

        historico.forEach(function (item) {
            var linha = document.createElement("li");
            var descricao = document.createElement("p");
            var tipo = String(item.tipoAlteracao || "Informação").toLowerCase();
            var ator = item.usuario ? item.usuario + " " : "";
            descricao.textContent = ator + "alterou " + tipo + " de " +
                (item.valorAnterior || "—") + " para " + item.valorNovo + ".";

            var data = document.createElement("span");
            data.textContent = formatarData(item.dataAlteracao, true);
            linha.append(descricao, data);
            listaHistorico.appendChild(linha);
        });
    }

    /** Valida o conteúdo do comentário antes de enviá-lo à API. */
    function validarComentario() {
        var campo = obterCampo(formComentario, "comentario");
        var texto = document.getElementById("novoComentario").value.trim();
        var mensagem = "";
        if (!texto) mensagem = "O comentário não pode ficar vazio.";
        else if (texto.length > 500) mensagem = "Use no máximo 500 caracteres.";

        if (mensagem) {
            mostrarErro(campo, mensagem);
            return false;
        }
        limparErro(campo);
        return true;
    }

    /** Exige uma opção de status antes do envio do formulário. */
    function validarStatus() {
        var campo = obterCampo(formAtualizacao, "status");
        if (!document.getElementById("novoStatus").value) {
            mostrarErro(campo, "Selecione um status para continuar.");
            return false;
        }
        limparErro(campo);
        return true;
    }

    /** Carrega os detalhes, comentários e histórico da demanda selecionada. */
    async function carregarPagina() {
        try {
            var dados = await requisicao("/demandas/" + encodeURIComponent(idDemanda));
            demandaAtual = dados.demanda;
            permissoesAtuais = dados.permissoes;

            var resultados = await Promise.all([
                requisicao("/demandas/" + encodeURIComponent(idDemanda) + "/comentarios"),
                requisicao("/demandas/" + encodeURIComponent(idDemanda) + "/historico")
            ]);

            renderizarDemanda();
            renderizarComentarios(resultados[0]);
            renderizarHistorico(resultados[1]);
            document.getElementById("form-comentario").hidden = !permissoesAtuais.podeComentar;
            ocultarAlerta(alertaCarregamento);
            return true;
        } catch (erro) {
            console.error("Erro ao carregar detalhes da demanda:", erro);
            tratarErroApi(erro, alertaCarregamento, "Não foi possível carregar a demanda.");
            return false;
        }
    }

    if (!idDemanda || !/^\d+$/.test(idDemanda) || !Number.isSafeInteger(Number(idDemanda))) {
        mostrarAlerta(alertaCarregamento, "Identificador de demanda inválido ou ausente.", true);
        return;
    }

    // Envia um comentário e atualiza a lista sem perder o resultado do envio.
    formComentario.addEventListener("submit", async function (evento) {
        evento.preventDefault();
        ocultarAlerta(document.getElementById("alerta-comentario"));
        if (!validarComentario()) {
            document.getElementById("novoComentario").focus();
            return;
        }

        var botao = formComentario.querySelector('button[type="submit"]');
        botao.disabled = true;
        try {
            await requisicao("/demandas/" + encodeURIComponent(idDemanda) + "/comentarios", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ texto: document.getElementById("novoComentario").value.trim() })
            });
            formComentario.reset();
            limparErro(obterCampo(formComentario, "comentario"));

            try {
                var comentarios = await requisicao(
                    "/demandas/" + encodeURIComponent(idDemanda) + "/comentarios"
                );
                renderizarComentarios(comentarios);
                mostrarAlerta(
                    document.getElementById("alerta-comentario"),
                    "Comentário registrado."
                );
            } catch (erroAtualizacao) {
                tratarErroApi(
                    erroAtualizacao,
                    document.getElementById("alerta-comentario"),
                    "Comentário registrado, mas não foi possível atualizar a lista."
                );
            }
        } catch (erro) {
            tratarErroApi(
                erro,
                document.getElementById("alerta-comentario"),
                "Não foi possível registrar o comentário."
            );
        } finally {
            botao.disabled = false;
        }
    });

    // Solicita a transição permitida e recarrega os dados persistidos pela API.
    formAtualizacao.addEventListener("submit", async function (evento) {
        evento.preventDefault();
        ocultarAlerta(document.getElementById("alerta-atualizacao"));
        if (!validarStatus()) {
            document.getElementById("novoStatus").focus();
            return;
        }

        var botao = document.getElementById("botao-atualizar");
        botao.disabled = true;
        try {
            await requisicao("/demandas/" + encodeURIComponent(idDemanda) + "/status", {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ status: document.getElementById("novoStatus").value })
            });
            if (await carregarPagina()) {
                mostrarAlerta(
                    document.getElementById("alerta-atualizacao"),
                    "Status atualizado e registrado no histórico."
                );
            }
        } catch (erro) {
            tratarErroApi(
                erro,
                document.getElementById("alerta-atualizacao"),
                "Não foi possível atualizar o status."
            );
        } finally {
            botao.disabled = false;
        }
    });

    document.getElementById("novoComentario").addEventListener("input", function () {
        ocultarAlerta(document.getElementById("alerta-comentario"));
        validarComentario();
    });
    document.getElementById("novoStatus").addEventListener("change", validarStatus);

    carregarPagina();
}());
