const API_RESULTADO_MEGA = 'https://resultadomega.com.br/api';
const API_LOTERIAS_CAIXA = 'https://loteriascaixa-api.herokuapp.com/api/megasena';
const API_CAIXA_OFICIAL = 'https://servicebus2.caixa.gov.br/portaldeloterias/api/megasena';
const API_GUIDI = 'https://api.guidi.dev.br/loteria/megasena';
const API_TIMEOUT_MS = 9000;
const API_TIMEOUT_CONCURSOS_MS = 15000;

const PROXIES = [
    (url) => 'https://api.allorigins.win/raw?url=' + encodeURIComponent(url),
    (url) => 'https://corsproxy.io/?url=' + encodeURIComponent(url),
    (url) => url
];

let cacheConcursosResultadoMega = null;

const MIN_DEZENA = 1;
const MAX_DEZENA = 60;
const MIN_DEZENAS_JOGO = 6;
const MAX_DEZENAS_JOGO = 20;
const MINICARDS_INICIAIS = 6;

let numerosSorteados = [];
let jogosQR = [];
let leitorQR = null;
let leitorAtivo = false;
let leitorIniciando = false;
let leitorProcessando = false;
let sessaoLeitor = 0;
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

async function fetchJSON(url, timeoutMs = API_TIMEOUT_MS) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const res = await fetch(url, {
            signal: controller.signal,
            headers: { Accept: 'application/json' }
        });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return await res.json();
    } finally {
        clearTimeout(timer);
    }
}

function formatarDataResultado(valor) {
    if (!valor) return '';
    const texto = String(valor).trim();
    const iso = texto.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (iso) return `${iso[3]}/${iso[2]}/${iso[1]}`;
    return texto;
}

function normalizarResultado(data, numeroPedido) {
    if (!data || typeof data !== 'object') {
        throw new Error('Resposta inválida da API');
    }

    const dezenasRaw = Array.isArray(data.listaDezenas) ? data.listaDezenas
        : Array.isArray(data.dezenas) ? data.dezenas
        : Array.isArray(data.dezenasSorteadasOrdemSorteio) ? data.dezenasSorteadasOrdemSorteio
        : Array.isArray(data.dezenasOrdemSorteio) ? data.dezenasOrdemSorteio
        : [];

    const dezenas = [...new Set(
        dezenasRaw
            .map((d) => parseInt(d, 10))
            .filter((n) => Number.isInteger(n) && n >= MIN_DEZENA && n <= MAX_DEZENA)
    )].sort((a, b) => a - b);

    if (dezenas.length < 6) {
        throw new Error('Resposta da API sem dezenas válidas');
    }

    const numero = parseInt(data.numero ?? data.concurso, 10);
    const dataApuracao = data.dataApuracao || data.data || data.dataSorteio || '';

    return {
        numero: Number.isFinite(numero) ? numero : (numeroPedido || null),
        dataApuracao: formatarDataResultado(dataApuracao),
        listaDezenas: dezenas
    };
}

async function buscarConcursoResultadoMega(numero) {
    if (!cacheConcursosResultadoMega) {
        cacheConcursosResultadoMega = fetchJSON(`${API_RESULTADO_MEGA}/concursos.json`, API_TIMEOUT_CONCURSOS_MS)
            .catch((err) => {
                cacheConcursosResultadoMega = null;
                throw err;
            });
    }

    const lista = await cacheConcursosResultadoMega;
    if (!Array.isArray(lista)) throw new Error('Lista de concursos inválida');

    const item = lista.find((registro) => Array.isArray(registro) && parseInt(registro[0], 10) === numero);
    if (!item) {
        const ultimo = await fetchJSON(`${API_RESULTADO_MEGA}/ultimo.json`);
        if (parseInt(ultimo && ultimo.concurso, 10) === numero) {
            return normalizarResultado(ultimo, numero);
        }
        throw new Error('Concurso não encontrado');
    }

    return normalizarResultado({ concurso: item[0], data: item[1], dezenas: item[2] }, numero);
}

async function buscarUltimoResultado() {
    const fontesDiretas = [
        fetchJSON(`${API_RESULTADO_MEGA}/ultimo.json`).then((d) => normalizarResultado(d)),
        fetchJSON(`${API_LOTERIAS_CAIXA}/latest`).then((d) => normalizarResultado(d))
    ];

    try {
        return await Promise.any(fontesDiretas);
    } catch (err) {
        console.warn('APIs diretas falharam, tentando via proxy:', err);
    }

    const urlsFallback = [
        ...PROXIES.map((proxy) => proxy(API_CAIXA_OFICIAL)),
        ...PROXIES.map((proxy) => proxy(`${API_GUIDI}/ultimo`))
    ];

    let ultimoErro = null;
    for (const url of urlsFallback) {
        try {
            return normalizarResultado(await fetchJSON(url));
        } catch (err) {
            ultimoErro = err;
            console.warn('Falha ao buscar resultado via fallback:', err);
        }
    }

    throw ultimoErro || new Error('Falha na API.');
}

async function buscarResultadoConcurso(numero) {
    const n = parseInt(numero, 10);
    if (!Number.isInteger(n) || n < 1) {
        throw new Error('Número de concurso inválido');
    }

    const fontesDiretas = [
        fetchJSON(`${API_LOTERIAS_CAIXA}/${n}`).then((d) => normalizarResultado(d, n)),
        buscarConcursoResultadoMega(n)
    ];

    try {
        return await Promise.any(fontesDiretas);
    } catch (err) {
        console.warn('APIs diretas falharam para o concurso, tentando via proxy:', err);
    }

    const urlsFallback = [
        ...PROXIES.map((proxy) => proxy(`${API_CAIXA_OFICIAL}/${n}`)),
        ...PROXIES.map((proxy) => proxy(`${API_GUIDI}/${n}`))
    ];

    let ultimoErro = null;
    for (const url of urlsFallback) {
        try {
            return normalizarResultado(await fetchJSON(url), n);
        } catch (err) {
            ultimoErro = err;
            console.warn('Falha ao buscar concurso via fallback:', err);
        }
    }

    throw ultimoErro || new Error('Concurso não encontrado.');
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
        const data = await buscarUltimoResultado();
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
        const data = await buscarResultadoConcurso(numero);
        aplicarResultado(data);
        setStatus(`Concurso ${data.numero} (${data.dataApuracao}) carregado via API.`, true);
    } catch (err) {
        console.error(err);
        setStatus(`Não foi possível buscar o resultado do concurso ${numero} via API.`, false);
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

function tentarParseJSON(texto) {
    try {
        return JSON.parse(texto);
    } catch (e) {
        try {
            return JSON.parse(texto.replace(/\\"/g, '"').replace(/\\\\/g, '\\'));
        } catch (e2) {
            const bloco = texto.match(/\{[\s\S]*\}/);
            if (bloco) {
                try {
                    return JSON.parse(bloco[0]);
                } catch (e3) {
                    return null;
                }
            }
            return null;
        }
    }
}

function prepararCandidatosQR(limpo) {
    const candidatos = [];
    const adicionar = (valor) => {
        if (typeof valor === 'string' && valor.trim() && !candidatos.includes(valor.trim())) {
            candidatos.push(valor.trim());
        }
    };

    adicionar(limpo);

    try {
        adicionar(decodeURIComponent(limpo));
    } catch (e) {}

    try {
        const url = new URL(limpo);
        url.searchParams.forEach((valor) => {
            adicionar(valor);
            try {
                adicionar(decodeURIComponent(valor));
            } catch (e) {}
        });
        if (url.hash) {
            const hash = url.hash.slice(1);
            adicionar(hash);
            try {
                adicionar(decodeURIComponent(hash));
            } catch (e) {}
        }
    } catch (e) {}

    return candidatos;
}

function extrairJogosDoQR(texto) {
    const resultado = { jogos: [], concurso: null };
    const limpo = (texto || '').trim();
    if (!limpo) return resultado;

    const candidatos = prepararCandidatosQR(limpo);
    let obj = null;

    for (const candidato of candidatos) {
        obj = tentarParseJSON(candidato);
        if (obj) break;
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
        let numeros = [];
        for (const candidato of candidatos) {
            const achados = parseNumeros(candidato);
            if (achados.length >= 6) {
                numeros = achados;
                break;
            }
        }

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
    } else if (typeof val === 'string') {
        const nums = parseNumeros(val);
        if (nums.length >= 6) achados.push(nums);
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

function calcularQrBox(viewfinderWidth, viewfinderHeight) {
    const lado = Math.floor(Math.min(viewfinderWidth, viewfinderHeight) * 0.72);
    const tamanho = Math.max(140, Math.min(280, lado));
    return { width: tamanho, height: tamanho };
}

function criarInstanciaLeitorQR() {
    const config = { verbose: false };
    if (typeof Html5QrcodeSupportedFormats !== 'undefined') {
        config.formatsToSupport = [Html5QrcodeSupportedFormats.QR_CODE];
    }
    if ('BarcodeDetector' in window) {
        config.experimentalFeatures = { useBarCodeDetectorIfSupported: true };
    }
    return new Html5Qrcode('qrReader', config);
}

async function encerrarLeitor(leitor) {
    if (!leitor) return;
    try {
        await leitor.stop();
    } catch (err) {}
    try {
        leitor.clear();
    } catch (err) {}
}

async function iniciarComCamera(cameraConfig) {
    const el = document.getElementById('qrReader');
    if (!el) throw new Error('Área do leitor QR não encontrada');

    await encerrarLeitor(leitorQR);
    leitorQR = null;
    el.innerHTML = '';

    const leitor = criarInstanciaLeitorQR();
    leitorQR = leitor;

    try {
        await leitor.start(
            cameraConfig,
            {
                fps: 10,
                qrbox: calcularQrBox,
                aspectRatio: 1.0,
                disableFlip: false
            },
            (texto) => { aoLerQR(texto); },
            () => {}
        );
    } catch (err) {
        if (leitorQR === leitor) leitorQR = null;
        await encerrarLeitor(leitor);
        throw err;
    }

    return leitor;
}

async function aoLerQR(texto) {
    if (!leitorAtivo || leitorProcessando) return;
    leitorProcessando = true;
    try {
        await pararLeitorQR(false);
        processarConteudoQR(texto);
    } finally {
        leitorProcessando = false;
    }
}

async function iniciarLeitorQR() {
    if (typeof Html5Qrcode === 'undefined') {
        setQRStatus('Biblioteca de leitura não carregou. Recarregue a página e tente novamente.', false);
        return;
    }

    if (leitorAtivo || leitorIniciando) return;

    const sessao = ++sessaoLeitor;
    leitorIniciando = true;
    setQRStatus('Solicitando acesso à câmera...');

    let leitor = null;

    try {
        try {
            leitor = await iniciarComCamera({ facingMode: 'environment' });
        } catch (errTraseira) {
            if (sessao !== sessaoLeitor) return;
            console.warn('Câmera traseira indisponível, tentando outra câmera:', errTraseira);

            let cameras = [];
            try {
                cameras = await Html5Qrcode.getCameras();
            } catch (errCameras) {
                cameras = [];
            }

            const traseira = cameras.find((c) => /back|rear|traseira|trás|environment/i.test(c.label || ''));
            const escolhida = traseira || cameras[cameras.length - 1];
            if (!escolhida) throw errTraseira;

            leitor = await iniciarComCamera({ deviceId: { exact: escolhida.id } });
        }

        if (sessao !== sessaoLeitor) {
            await encerrarLeitor(leitor);
            if (leitorQR === leitor) leitorQR = null;
            return;
        }

        leitorAtivo = true;
        leitorIniciando = false;
        setQRStatus('Câmera ativa. Aponte para o QR Code do recibo.', true);
    } catch (err) {
        if (sessao !== sessaoLeitor) return;
        console.error(err);
        leitorAtivo = false;
        leitorIniciando = false;
        await pararLeitorQR(false);

        const mensagem = String(err && err.message ? err.message : err);
        const negada = (err && err.name === 'NotAllowedError') || /permission|notallowed|denied/i.test(mensagem);
        setQRStatus(
            negada
                ? 'Permissão de câmera negada. Autorize o acesso nas configurações do navegador e tente novamente.'
                : 'Não foi possível abrir a câmera. Verifique se ela não está em uso por outro app e se o site está em HTTPS.',
            false
        );
    }
}

async function pararLeitorQR(mostrarStatus = true) {
    const estavaAtivo = leitorAtivo || leitorIniciando;
    sessaoLeitor++;
    leitorIniciando = false;
    leitorAtivo = false;

    const leitor = leitorQR;
    leitorQR = null;

    await encerrarLeitor(leitor);

    const el = document.getElementById('qrReader');
    if (el) el.innerHTML = '';

    if (mostrarStatus && estavaAtivo) {
        setQRStatus('Câmera desativada.');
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

window.addEventListener('pagehide', () => {
    if (leitorQR) pararLeitorQR(false);
});