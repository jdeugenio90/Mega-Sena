const API_URL = 'https://api.guidi.dev.br/loteria/megasena/ultimo';
const API_BASE = 'https://api.guidi.dev.br/loteria/megasena';

const PROXIES = [
    (url) => url,
    (url) => 'https://api.allorigins.win/raw?url=' + encodeURIComponent(url),
    (url) => 'https://corsproxy.io/?url=' + encodeURIComponent(url)
];

const MIN_DEZENA = 1;
const MAX_DEZENA = 60;
const MIN_DEZENAS_JOGO = 6;
const MAX_DEZENAS_JOGO = 20;
const MINICARDS_INICIAIS = 6;

let numerosSorteados = [];
let jogosQR = [];
let leitorQR = null;
let leitorAtivo = false;
let contadorMinicards = 0;

function parseNumeros(texto) {
    if (typeof texto !== 'string') texto = String(texto || '');
    const vistos = new Set();
    const nums = [];

    const matches = texto.match(/\d+/g) || [];
    for (const m of matches) {
        const n = parseInt(m, 10);
        if (n >= MIN_DEZENA && n <= MAX_DEZENA && !vistos.has(n)) {
            vistos.add(n);
            nums.push(n);
        }
    }

    return nums.sort((a, b) => a - b);
}

function setStatus(msg, ok) {
    const el = document.getElementById('statusResultado');
    if (!el) return;
    el.textContent = msg;
    el.classList.toggle('ok', ok === true);
    el.classList.toggle('erro', ok === false);
}

function setQRStatus(msg, ok) {
    const el = document.getElementById('statusQR');
    if (!el) return;
    el.textContent = msg;
    el.classList.toggle('ok', ok === true);
    el.classList.toggle('erro', ok === false);
}

function setManualStatus(msg, ok) {
    const el = document.getElementById('statusManual');
    if (!el) return;
    el.textContent = msg;
    el.classList.toggle('ok', ok === true);
    el.classList.toggle('erro', ok === false);
}

function bolaHTML(num, destaque) {
    const classes = destaque ? 'bola destaque' : 'bola';
    return `<span class="${classes}">${String(num).padStart(2, '0')}</span>`;
}

async function fetchComRetry(url) {
    let ultimoErro = null;
    for (const proxy of PROXIES) {
        try {
            const res = await fetch(proxy(url));
            if (!res.ok) throw new Error('HTTP ' + res.status);
            return await res.json();
        } catch (err) {
            ultimoErro = err;
            console.warn('Falha ao buscar via proxy atual:', err);
        }
    }
    throw ultimoErro || new Error('Falha na API.');
}

function aplicarResultado(data) {
    const dezenas = (Array.isArray(data.listaDezenas) && data.listaDezenas.length)
        ? data.listaDezenas
        : (Array.isArray(data.dezenasSorteadasOrdemSorteio) ? data.dezenasSorteadasOrdemSorteio : []);

    numerosSorteados = dezenas
        .map((d) => parseInt(d, 10))
        .filter((n) => !isNaN(n))
        .sort((a, b) => a - b);

    document.getElementById('resultadoBox').innerHTML = numerosSorteados
        .map((n) => bolaHTML(n, false))
        .join('');

    document.getElementById('resultadoTitulo').textContent =
        `Resultado (Concurso ${data.numero} · ${data.dataApuracao})`;

    document.getElementById('sorteadosInput').value = numerosSorteados.join(' ');
    atualizarPreviewSorteados();

    document.querySelectorAll('.acerto').forEach((el) => el.classList.remove('acerto'));
    document.querySelectorAll('.resultado-qr').forEach((el) => (el.innerHTML = ''));
}

function atualizarPreviewSorteados() {
    const box = document.getElementById('sorteadosPreview');
    if (!box) return;

    const nums = parseNumeros(document.getElementById('sorteadosInput').value);
    box.innerHTML = nums.map((n) => bolaHTML(n, false)).join('');
}

async function carregarUltimoResultado() {
    if (!document.getElementById('autoAtualizar').checked) {
        setStatus('Atualização automática desativada.', false);
        return;
    }

    setStatus('Buscando resultado mais recente via API...');

    try {
        const data = await fetchComRetry(API_URL);
        if (!data || !Array.isArray(data.listaDezenas)) {
            throw new Error('Resposta inválida da API');
        }
        aplicarResultado(data);
        setStatus(`Atualizado automaticamente (Concurso ${data.numero} · ${data.dataApuracao}).`, true);
    } catch (err) {
        console.error(err);
        setStatus('Não foi possível atualizar via API. Preencha os números manualmente.', false);
    }
}

async function buscarConcurso(numero) {
    setStatus(`Buscando resultado do concurso ${numero} via API...`);
    try {
        const data = await fetchComRetry(`${API_BASE}/${numero}`);
        if (!data || !Array.isArray(data.listaDezenas)) {
            throw new Error('Resposta inválida da API');
        }
        aplicarResultado(data);
        setStatus(`Concurso ${data.numero} (${data.dataApuracao}) carregado via API.`, true);
    } catch (err) {
        console.error(err);
        setStatus('Não foi possível buscar o resultado deste concurso via API.', false);
    }
}

function criarCampos() {
    const qtdJogos = parseInt(document.getElementById('quantidadeJogos').value, 10);
    const dezenas = parseInt(document.getElementById('dezenasPorJogo').value, 10);
    const container = document.getElementById('jogosContainer');
    container.innerHTML = '';

    if (
        isNaN(qtdJogos) || qtdJogos < 1 || qtdJogos > 100 ||
        isNaN(dezenas) || dezenas < 6 || dezenas > 15
    ) return;

    for (let i = 1; i <= qtdJogos; i++) {
        const divJogo = document.createElement('div');
        divJogo.className = 'jogo';
        divJogo.innerHTML = `<strong>Jogo ${i}</strong>`;

        for (let j = 1; j <= dezenas; j++) {
            const input = document.createElement('input');
            input.type = 'number';
            input.min = MIN_DEZENA;
            input.max = MAX_DEZENA;
            input.placeholder = '00';
            input.inputMode = 'numeric';
            input.id = `jogo${i}_num${j}`;
            divJogo.appendChild(input);
        }

        container.appendChild(divJogo);
    }
}

function verificar() {
    const inputSorteados = document.getElementById('sorteadosInput').value;

    numerosSorteados = parseNumeros(inputSorteados);

    if (numerosSorteados.length < 6) {
        alert('Informe pelo menos 6 números sorteados (de 1 a 60).');
        return;
    }

    document.querySelectorAll('.acerto').forEach((el) => el.classList.remove('acerto'));
    document.querySelectorAll('.resultado-qr').forEach((el) => (el.innerHTML = ''));

    document.getElementById('resultadoBox').innerHTML = numerosSorteados
        .map((n) => bolaHTML(n, false))
        .join('');

    const verificacoes = [];
    const qtd = parseInt(document.getElementById('quantidadeJogos').value, 10);
    const dezenas = parseInt(document.getElementById('dezenasPorJogo').value, 10);

    if (!isNaN(qtd) && qtd >= 1) {
        for (let i = 1; i <= qtd; i++) {
            const numerosJogo = [];

            for (let j = 1; j <= dezenas; j++) {
                const input = document.getElementById(`jogo${i}_num${j}`);
                const valores = parseNumeros(input.value);

                if (valores.length !== 1) {
                    alert(`Preencha o Jogo ${i}, campo ${j}, com um número de ${MIN_DEZENA} a ${MAX_DEZENA}.`);
                    return;
                }

                const num = valores[0];
                numerosJogo.push(num);

                if (numerosSorteados.includes(num)) {
                    input.classList.add('acerto');
                }
            }

            verificacoes.push({
                el: document.querySelectorAll('.jogo')[i - 1],
                selResultado: '.resultado',
                numeros: numerosJogo
            });
        }
    }

    jogosQR.forEach((jogo) => {
        jogo.el.querySelectorAll('.dezenas-qr').forEach((span) => {
            const num = parseInt(span.dataset.num, 10);
            if (numerosSorteados.includes(num)) {
                span.classList.add('acerto');
            } else {
                span.classList.remove('acerto');
            }
        });

        verificacoes.push({
            el: jogo.el,
            selResultado: '.resultado-qr',
            numeros: jogo.dezenas
        });
    });

    for (const item of verificacoes) {
        const acertos = numerosSorteados.filter((n) => item.numeros.includes(n)).length;

        let texto = `<strong>Acertos: ${acertos} / ${item.numeros.length}</strong>`;
        if (acertos === 4) texto += ' <strong class="premio">→ Quadra!</strong>';
        if (acertos === 5) texto += ' <strong class="premio">→ Quina!</strong>';
        if (acertos === 6) texto += ' <strong class="premio">→ SENA!</strong>';

        const span = item.el.querySelector(item.selResultado);
        if (span) {
            span.innerHTML = texto;
        } else {
            const novo = document.createElement('span');
            novo.className = item.selResultado.replace('.', '');
            novo.innerHTML = texto;
            item.el.appendChild(novo);
        }
    }
}

function extrairJogosDoQR(texto) {
    const resultado = { jogos: [], concurso: null };
    const limpo = (texto || '').trim();
    if (!limpo) return resultado;

    let obj = null;

    try {
        obj = JSON.parse(limpo);
    } catch (e) {
        try {
            obj = JSON.parse(limpo.replace(/\\"/g, '"').replace(/\\\\/g, '\\'));
        } catch (e2) {
            const bloco = limpo.match(/\{[\s\S]*\}/);
            if (bloco) {
                try {
                    obj = JSON.parse(bloco[0]);
                } catch (e3) {
                    obj = null;
                }
            }
        }
    }

    let dezenasAchadas = [];

    if (obj) {
        dezenasAchadas = coletarDezenas(obj);

        if (dezenasAchadas.length === 1 && dezenasAchadas[0].length > 20) {
            const plano = dezenasAchadas[0];
            const grupos = [];
            for (let i = 0; i + 6 <= plano.length; i += 6) {
                grupos.push(plano.slice(i, i + 6));
            }
            if (grupos.length > 1) dezenasAchadas = grupos;
        }

        resultado.concurso = coletarConcurso(obj);
    }

    if (!dezenasAchadas.length) {
        const numeros = parseNumeros(limpo);

        if (numeros.length >= 6) {
            for (let i = 0; i + 6 <= numeros.length; i += 6) {
                dezenasAchadas.push(numeros.slice(i, i + 6));
            }
        }
    }

    const vistos = new Set();
    for (const grupo of dezenasAchadas) {
        const dz = [...new Set(grupo)].sort((a, b) => a - b);
        if (dz.length >= 6 && dz.length <= 20 && dz.every((n) => n >= MIN_DEZENA && n <= MAX_DEZENA)) {
            const chave = dz.join(',');
            if (!vistos.has(chave)) {
                vistos.add(chave);
                resultado.jogos.push(dz);
            }
        }
    }

    return resultado;
}

function coletarDezenas(val) {
    const achados = [];

    if (Array.isArray(val)) {
        const nums = val.map((v) => parseInt(v, 10));
        const soNumeros = nums.every((n) => !isNaN(n));

        if (soNumeros && nums.length >= 6 && nums.every((n) => n >= MIN_DEZENA && n <= MAX_DEZENA)) {
            achados.push(nums);
        } else {
            for (const item of val) {
                achados.push(...coletarDezenas(item));
            }
        }
    } else if (val && typeof val === 'object') {
        for (const chave of Object.keys(val)) {
            achados.push(...coletarDezenas(val[chave]));
        }
    }

    return achados;
}

function coletarConcurso(val) {
    if (Array.isArray(val)) {
        for (const item of val) {
            const r = coletarConcurso(item);
            if (r) return r;
        }
        return null;
    }

    if (val && typeof val === 'object') {
        for (const chave of Object.keys(val)) {
            if (/concurso/i.test(chave) && !/proximo|anterior/i.test(chave)) {
                const n = parseInt(val[chave], 10);
                if (!isNaN(n) && n > 0) return n;
            }
            const r = coletarConcurso(val[chave]);
            if (r) return r;
        }
        return null;
    }

    return null;
}

function processarConteudoQR(texto) {
    const res = extrairJogosDoQR(texto);

    if (!res.jogos.length) {
        setQRStatus('Não foi possível identificar jogos no conteúdo informado.', false);
        return;
    }

    for (const dz of res.jogos) {
        jogosQR.push({ dezenas: dz, el: null });
    }

    mostrarJogosQR();
    setQRStatus(`Foram lidos ${res.jogos.length} jogo(s) do recibo.`, true);

    if (res.concurso) {
        buscarConcurso(res.concurso);
    }
}

function mostrarJogosQR() {
    const container = document.getElementById('jogosQRContainer');
    container.innerHTML = '';

    if (!jogosQR.length) {
        container.innerHTML = '<p class="hint">Nenhum jogo lido do QR Code ainda.</p>';
        return;
    }

    jogosQR.forEach((jogo, idx) => {
        const card = document.createElement('div');
        card.className = 'jogo-qr';
        card.id = `jogoQR${idx}`;

        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'remover-jogo';
        button.textContent = 'Remover';
        button.onclick = () => removerJogoQR(idx);
        card.appendChild(button);

        card.appendChild(document.createElement('div'));

        for (const num of jogo.dezenas) {
            const span = document.createElement('span');
            span.className = 'dezenas-qr';
            span.dataset.num = num;
            span.textContent = String(num).padStart(2, '0');
            card.appendChild(span);
        }

        card.appendChild(document.createElement('br'));
        const res = document.createElement('span');
        res.className = 'resultado-qr';
        card.appendChild(res);

        container.appendChild(card);
        jogo.el = card;
    });
}

function removerJogoQR(idx) {
    jogosQR.splice(idx, 1);
    mostrarJogosQR();
}

function limparJogosQR() {
    jogosQR = [];
    mostrarJogosQR();
    setQRStatus('Jogos removidos.', false);
}

function criarInputBola() {
    const input = document.createElement('input');
    input.type = 'number';
    input.min = MIN_DEZENA;
    input.max = MAX_DEZENA;
    input.maxLength = 2;
    input.placeholder = '00';
    input.inputMode = 'numeric';
    input.autocomplete = 'off';
    return input;
}

function criarMinicard() {
    contadorMinicards++;

    const card = document.createElement('div');
    card.className = 'minicard';
    card.id = `minicard${contadorMinicards}`;

    const head = document.createElement('div');
    head.className = 'minicard-head';

    const titulo = document.createElement('strong');
    titulo.textContent = `Jogo ${contadorMinicards}`;

    const controles = document.createElement('div');
    controles.className = 'minicard-controles';

    const btnBola = document.createElement('button');
    btnBola.type = 'button';
    btnBola.className = 'btn-bola-add';
    btnBola.textContent = '+ número';
    btnBola.onclick = () => adicionarBolaMinicard(card.id);

    const btnRemover = document.createElement('button');
    btnRemover.type = 'button';
    btnRemover.className = 'btn-remover-minicard';
    btnRemover.textContent = 'Remover';
    btnRemover.onclick = () => removerMinicard(card.id);

    controles.appendChild(btnBola);
    controles.appendChild(btnRemover);

    head.appendChild(titulo);
    head.appendChild(controles);

    const bolas = document.createElement('div');
    bolas.className = 'minicard-bolas';

    for (let i = 0; i < MIN_DEZENAS_JOGO; i++) {
        bolas.appendChild(criarInputBola());
    }

    card.appendChild(head);
    card.appendChild(bolas);

    document.getElementById('manuaisContainer').appendChild(card);
    return card;
}

function adicionarMinicard() {
    criarMinicard();
}

function removerMinicard(id) {
    const card = document.getElementById(id);
    if (!card) return;
    card.remove();
}

function obterInputsDoMinicard(id) {
    const card = document.getElementById(id);
    if (!card) return [];
    return Array.from(card.querySelectorAll('.minicard-bolas input[type="number"]'));
}

function adicionarBolaMinicard(id) {
    const inputs = obterInputsDoMinicard(id);
    if (inputs.length >= MAX_DEZENAS_JOGO) {
        setManualStatus(`Cada jogo aceita no máximo ${MAX_DEZENAS_JOGO} números (regra da Mega-Sena).`, false);
        return;
    }

    const card = document.getElementById(id);
    const bolas = card.querySelector('.minicard-bolas');
    bolas.appendChild(criarInputBola());
    setManualStatus('');
}

function adicionarJogosManuais() {
    const cards = Array.from(document.querySelectorAll('#manuaisContainer .minicard'));
    if (!cards.length) {
        setManualStatus('Adicione pelo menos um jogo (botão "Adicionar jogo").', false);
        return;
    }

    let adicionados = 0;

    for (const card of cards) {
        const inputs = Array.from(card.querySelectorAll('.minicard-bolas input[type="number"]'));
        const numeros = [];

        for (const input of inputs) {
            const val = parseInt(input.value, 10);
            if (isNaN(val) || val < MIN_DEZENA || val > MAX_DEZENA) {
                setManualStatus(
                    `Jogo ${card.id.replace('minicard', '')}: preencha todas as bolas com números de ${MIN_DEZENA} a ${MAX_DEZENA}.`,
                    false
                );
                return;
            }
            numeros.push(val);
        }

        const dz = [...new Set(numeros)].sort((a, b) => a - b);

        if (dz.length < MIN_DEZENAS_JOGO || dz.length > MAX_DEZENAS_JOGO) {
            setManualStatus(
                `Jogo ${card.id.replace('minicard', '')}: use de ${MIN_DEZENAS_JOGO} a ${MAX_DEZENAS_JOGO} números diferentes.`,
                false
            );
            return;
        }

        jogosQR.push({ dezenas: dz, el: null });
        adicionados++;
    }

    mostrarJogosQR();
    setManualStatus(`${adicionados} jogo(s) adicionado(s) para verificação.`, true);

    document.getElementById('manuaisContainer').innerHTML = '';
    contadorMinicards = 0;
    for (let i = 0; i < MINICARDS_INICIAIS; i++) {
        criarMinicard();
    }
}

function enviarConteudoQR() {
    const texto = document.getElementById('qrInput').value.trim();
    if (!texto) {
        setQRStatus('Cole o conteúdo do QR Code no campo acima.', false);
        return;
    }
    processarConteudoQR(texto);
    document.getElementById('qrInput').value = '';
}

function iniciarLeitorQR() {
    if (typeof Html5Qrcode === 'undefined') {
        setQRStatus('Biblioteca de leitura ainda não disponível (é necessário internet na primeira vez).', false);
        return;
    }

    if (leitorAtivo) return;

    const el = document.getElementById('qrReader');
    el.innerHTML = '';
    leitorQR = new Html5Qrcode('qrReader');

    leitorQR.start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 250, height: 250 } },
        (texto) => {
            pararLeitorQR();
            processarConteudoQR(texto);
        },
        () => {}
    ).then(() => {
        leitorAtivo = true;
        setQRStatus('Câmera ativa. Aponte para o QR Code do recibo.', true);
    }).catch((err) => {
        console.error(err);
        setQRStatus('Erro ao abrir a câmera (verifique a permissão do navegador).', false);
    });
}

function pararLeitorQR() {
    if (leitorAtivo && leitorQR) {
        leitorQR.stop()
            .then(() => { leitorAtivo = false; })
            .catch(() => { leitorAtivo = false; })
            .then(() => {
                document.getElementById('qrReader').innerHTML = '';
                leitorQR = null;
            });
    } else {
        document.getElementById('qrReader').innerHTML = '';
        leitorQR = null;
    }
}

function configurarInstalacao() {
    const btn = document.getElementById('btnInstalar');
    if (!btn) return;

    let promptInstalacao = null;

    window.addEventListener('beforeinstallprompt', (e) => {
        e.preventDefault();
        promptInstalacao = e;
        btn.hidden = false;

        btn.addEventListener('click', async () => {
            if (!promptInstalacao) return;
            promptInstalacao.prompt();
            const { outcome } = await promptInstalacao.userChoice;
            if (outcome === 'accepted') btn.hidden = true;
            promptInstalacao = null;
        });
    });

    window.addEventListener('appinstalled', () => {
        btn.hidden = true;
    });
}

window.addEventListener('DOMContentLoaded', () => {
    criarCampos();
    carregarUltimoResultado();

    for (let i = 0; i < MINICARDS_INICIAIS; i++) {
        criarMinicard();
    }

    const sorteadosInput = document.getElementById('sorteadosInput');
    if (sorteadosInput) {
        sorteadosInput.addEventListener('input', atualizarPreviewSorteados);
    }

    configurarInstalacao();
});

if ('serviceWorker' in navigator && (window.isSecureContext || ['localhost', '127.0.0.1'].includes(location.hostname))) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('sw.js').catch((err) => {
            console.warn('Falha ao registrar service worker:', err);
        });
    });
}