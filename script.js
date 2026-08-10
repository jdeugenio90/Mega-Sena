const API_URL = 'https://api.guidi.dev.br/loteria/megasena/ultimo';
const API_BASE = 'https://api.guidi.dev.br/loteria/megasena';

const PROXIES = [
    (url) => url,
    (url) => 'https://api.allorigins.win/raw?url=' + encodeURIComponent(url),
    (url) => 'https://corsproxy.io/?url=' + encodeURIComponent(url)
];

let numerosSorteados = [];
let jogosQR = [];
let leitorQR = null;
let leitorAtivo = false;

function setStatus(msg, ok) {
    const el = document.getElementById('statusResultado');
    el.textContent = msg;
    el.classList.toggle('ok', ok === true);
    el.classList.toggle('erro', ok === false);
}

function setQRStatus(msg, ok) {
    const el = document.getElementById('statusQR');
    el.textContent = msg;
    el.classList.toggle('ok', ok === true);
    el.classList.toggle('erro', ok === false);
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
        .map((n) => `<span class="numero">${String(n).padStart(2, '0')}</span>`)
        .join('');

    document.getElementById('resultadoTitulo').textContent =
        `Resultado da Mega-Sena (Concurso ${data.numero} - ${data.dataApuracao})`;

    document.getElementById('sorteadosInput').value = numerosSorteados.join(',');

    document.querySelectorAll('.acerto').forEach((el) => el.classList.remove('acerto'));
    document.querySelectorAll('.resultado-qr').forEach((el) => (el.innerHTML = ''));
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
        setStatus(`Resultado atualizado automaticamente (Concurso ${data.numero} - ${data.dataApuracao}).`, true);
    } catch (err) {
        console.error(err);
        setStatus('Não foi possível atualizar via API. Preencha os números manualmente e clique em "Verificar Acertos".', false);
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
        isNaN(qtdJogos) || qtdJogos < 1 ||
        isNaN(dezenas) || dezenas < 6 || dezenas > 15
    ) return;

    for (let i = 1; i <= qtdJogos; i++) {
        const divJogo = document.createElement('div');
        divJogo.className = 'jogo';
        divJogo.innerHTML = `<strong>Jogo ${i}:</strong><br>`;

        for (let j = 1; j <= dezenas; j++) {
            const input = document.createElement('input');
            input.min = 1;
            input.max = 60;
            input.placeholder = '00';
            input.id = `jogo${i}_num${j}`;
            divJogo.appendChild(input);
        }

        container.appendChild(divJogo);
    }
}

function verificar() {
    const dezenas = parseInt(document.getElementById('dezenasPorJogo').value, 10);
    const inputSorteados = document.getElementById('sorteadosInput').value;

    numerosSorteados = inputSorteados
        .split(',')
        .map((n) => parseInt(n.trim(), 10))
        .filter((n) => !isNaN(n))
        .sort((a, b) => a - b);

    document.querySelectorAll('.acerto').forEach((el) => el.classList.remove('acerto'));
    document.querySelectorAll('.resultado-qr').forEach((el) => (el.innerHTML = ''));

    const verificacoes = [];
    const qtd = parseInt(document.getElementById('quantidadeJogos').value, 10);

    if (!isNaN(qtd) && qtd >= 1) {
        for (let i = 1; i <= qtd; i++) {
            const numerosJogo = [];

            for (let j = 1; j <= dezenas; j++) {
                const input = document.getElementById(`jogo${i}_num${j}`);
                const num = parseInt(input.value, 10);

                if (isNaN(num) || num < 1 || num > 60) {
                    alert(`Preencha corretamente o Jogo ${i}, número ${j}!`);
                    return;
                }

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

        let texto = `<br><strong>Acertos: ${acertos}</strong> `;
        if (acertos === 4) texto += '<strong>➜ Quadra!</strong>';
        if (acertos === 5) texto += '<strong>➜ Quina!</strong>';
        if (acertos === 6) texto += '<strong>➜ SENA!!! 🎉</strong>';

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
        const numeros = limpo
            .match(/\d{1,2}/g)
            .map((n) => parseInt(n, 10))
            .filter((n) => n >= 1 && n <= 60);

        if (numeros.length >= 6) {
            for (let i = 0; i + 6 <= numeros.length; i += 6) {
                dezenasAchadas.push(numeros.slice(i, i + 6));
            }
        }
    }

    const vistos = new Set();
    for (const grupo of dezenasAchadas) {
        const dz = [...new Set(grupo)].sort((a, b) => a - b);
        if (dz.length >= 6 && dz.length <= 20 && dz.every((n) => n >= 1 && n <= 60)) {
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

        if (soNumeros && nums.length >= 6 && nums.every((n) => n >= 1 && n <= 60)) {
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

function adicionarJogosManuais() {
    const texto = document.getElementById('jogosManuaisInput').value.trim();
    if (!texto) {
        setQRStatus('Cole ou digite os jogos no campo acima.', false);
        return;
    }

    const linhas = texto.split(/\r?\n/);
    let adicionados = 0;

    for (const linha of linhas) {
        const numeros = linha
            .split(/[\s,;]+/)
            .map((n) => parseInt(n, 10))
            .filter((n) => !isNaN(n) && n >= 1 && n <= 60);

        const dz = [...new Set(numeros)].sort((a, b) => a - b);

        if (dz.length >= 6 && dz.length <= 20) {
            jogosQR.push({ dezenas: dz, el: null });
            adicionados++;
        }
    }

    mostrarJogosQR();

    if (adicionados) {
        setQRStatus(`${adicionados} jogo(s) digitado(s) adicionado(s).`, true);
    } else {
        setQRStatus('Nenhum jogo válido encontrado (cada linha deve ter 6+ números de 1 a 60).', false);
    }

    document.getElementById('jogosManuaisInput').value = '';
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
        setQRStatus('Biblioteca de leitura ainda não carregada (é necessário internet na primeira vez).', false);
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
        setQRStatus('Erro ao abrir a câmera (verifique a permissão do navegador). ' + err, false);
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

window.addEventListener('DOMContentLoaded', () => {
    criarCampos();
    carregarUltimoResultado();
});

if ('serviceWorker' in navigator && (window.isSecureContext || ['localhost', '127.0.0.1'].includes(location.hostname))) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('sw.js').catch((err) => {
            console.warn('Falha ao registrar service worker:', err);
        });
    });
}