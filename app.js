{
// ---------- helpers ----------
const $ = (id) => document.getElementById(id);
const h = (tag, attrs, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v; else if (k === 'style') e.style.cssText = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) e.append(k instanceof Node ? k : String(k));
  return e;
};
const brl = (v, d = 0) => (v == null || isNaN(v)) ? '—' : v.toLocaleString('pt-BR', {style: 'currency', currency: 'BRL', minimumFractionDigits: d, maximumFractionDigits: d});
const brlk = (v) => Math.abs(v) >= 1e4 ? 'R$ ' + (v / 1e3).toLocaleString('pt-BR', {maximumFractionDigits: 1}) + ' mil' : brl(v);
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const mlabel = (m) => /^\d{4}-\d{2}$/.test(m) ? `${MESES[+m.slice(5) - 1]}/${m.slice(2, 4)}` : 'sem data';
const slug = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'x';
const median = (a) => { const s = [...a].sort((x, y) => x - y); if (!s.length) return 0; const i = (s.length - 1) / 2; return (s[Math.floor(i)] + s[Math.ceil(i)]) / 2; };
const q25 = (a) => { const s = [...a].sort((x, y) => x - y); if (!s.length) return 0; const p = (s.length - 1) * 0.25, lo = Math.floor(p); return s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (p - lo); };
const sum = (a, f = (x) => x) => a.reduce((t, x) => t + (+f(x) || 0), 0);

const CATS = ['Mercado', 'Restaurantes e bares', 'Delivery', 'Doces, cafés e sorvetes', 'Compras online', 'Moda e acessórios',
  'Viagens', 'Transporte', 'Combustível e carro', 'Saúde e farmácia', 'Médicos e exames', 'Academia e esportes', 'Beleza e bem-estar', 'Pets', 'Casa e utilidades', 'Tecnologia e eletrônicos',
  'Lazer e eventos', 'Assinaturas e serviços digitais', 'Educação e cursos', 'Seguros', 'Investimentos e cripto', 'Tarifas e IOF', 'Outros'];
const ESCOLHA = new Set(['Restaurantes e bares', 'Delivery', 'Doces, cafés e sorvetes', 'Compras online', 'Moda e acessórios', 'Lazer e eventos', 'Beleza e bem-estar', 'Casa e utilidades']);
const GRANDE = 3000;
const CAT_IC = {'Mercado': '🛒', 'Restaurantes e bares': '🍽️', 'Delivery': '🛵', 'Doces, cafés e sorvetes': '☕', 'Compras online': '📦', 'Moda e acessórios': '👗',
  'Viagens': '✈️', 'Transporte': '🚕', 'Combustível e carro': '⛽', 'Saúde e farmácia': '💊', 'Médicos e exames': '🩺', 'Academia e esportes': '🏋️', 'Beleza e bem-estar': '💅',
  'Pets': '🐾', 'Casa e utilidades': '🏠', 'Lazer e eventos': '🎟️', 'Assinaturas e serviços digitais': '📺', 'Educação e cursos': '🎓', 'Seguros': '🛡️',
  'Investimentos e cripto': '📈', 'Tarifas e IOF': '🏦', 'Tecnologia e eletrônicos': '💻', 'Outros': '❔'};
const CORES = ['#2f62d6', '#ff2fc8', '#18c25a', '#f2b632', '#7a4cf0', '#ff7a2f', '#14b8c4', '#e5484d', '#0b0b0f', '#9aa7bd'];

// ---------- state ----------
const S = {db: null, uid: null, sample: null, faturas: [], cfg: {metas: {}, rev: {}, cat: {}, catLoja: {}, susp: {}, alertas: {}, oport: {}, perfil: {}}, busy: false, filtro: {q: '', cat: '', mes: ''}};

const fala = (t) => { $('raio-fala').textContent = t; };
const erro = (t) => { const e = $('erro'); e.hidden = !t; e.textContent = t || ''; };

// ---------- storage ----------
// Saved in the viewer's private area of the app (data/users/<id>); if this visitor may not write there,
// it falls back to this browser only.
const LKEY = 'raio-x:v1';
const local = {
  // Sem histórico: faturas nunca ficam guardadas no navegador; só os ajustes (categorias, metas, renda).
  read() { try { const d = JSON.parse(localStorage.getItem(LKEY)) || {}; return {faturas: {}, cfg: d.cfg || null}; } catch (e) { return {faturas: {}, cfg: null}; } },
  write(d) { try { localStorage.setItem(LKEY, JSON.stringify({faturas: {}, cfg: d.cfg || null})); return true; } catch (e) { return false; } },
  zerarFaturas() { try { const d = JSON.parse(localStorage.getItem(LKEY)); if (d && d.faturas && Object.keys(d.faturas).length) local.write(d); } catch (e) { try { localStorage.removeItem(LKEY); } catch (e2) { /* nada */ } } }
};
const store = {
  mode: 'db',
  col() { return S.db.collection(`data/users/${S.uid}/raio/faturas`); },
  cfgRef() { return S.db.doc(`data/users/${S.uid}/raio/cfg/main`); },
  async list() {
    if (this.mode === 'local') { const d = local.read(); return {faturas: Object.entries(d.faturas).map(([id, f]) => ({id, ...f})), cfg: d.cfg}; }
    const [snap, cfg] = await Promise.all([this.col().get(), this.cfgRef().get()]);
    return {faturas: snap.docs.map((d) => ({id: d.id, ...d.data()})), cfg: cfg.exists ? cfg.data() : null};
  },
  async put(id, f) {
    if (this.mode === 'db') {
      try { await this.col().doc(id).set(f); return; }
      catch (e) { if (!e || e.code !== 'invalid_argument') throw e; this.toLocal(); }
    }
    /* modo navegador: a fatura fica só na memória desta página (sem histórico) */
  },
  async del(id) { if (this.mode === 'db') await this.col().doc(id).delete(); },
  async setCfg(c) {
    if (this.mode === 'db') { try { await this.cfgRef().set(c); return; } catch (e) { if (!e || e.code !== 'invalid_argument') throw e; this.toLocal(); } }
    const d = local.read(); d.cfg = c; local.write(d);
  },
  async delCfg() { if (this.mode === 'db') await this.cfgRef().delete(); else { const d = local.read(); d.cfg = null; local.write(d); } },
  toLocal() {
    if (this.mode === 'local') return;
    this.mode = 'local';
    const d = local.read(); d.cfg = S.cfg; local.write(d);
    $('modo').hidden = false;
  }
};
let cfgWrite = Promise.resolve();
const saveCfg = () => { if (S.demo) return Promise.resolve(); cfgWrite = cfgWrite.then(() => store.setCfg(S.cfg)).catch(() => erro('Não consegui salvar sua última alteração. Tente de novo.')); return cfgWrite; };

async function load() {
  let db = null, user = null;
  if (typeof claude !== 'undefined') {
    [db, user, S.sample] = await Promise.all([claude.use('db'), claude.use('user'), claude.use('sample')]);
    S.uid = user ? await user.id() : null; S.db = db;
  }
  let podeSalvar = !!(db && S.uid);
  if (podeSalvar && user && typeof user.can === 'function') { try { if (await user.can('data.write') === false) podeSalvar = false; } catch (e) { /* unknown: try the store */ } }
  if (!podeSalvar) { store.mode = 'local'; $('modo').hidden = false; }
  const timer = setTimeout(() => fala('Estou demorando para achar seus dados salvos… se nada aparecer, recarregue a página.'), 10000);
  try {
    // Sem histórico: ao abrir a página, apaga as faturas de visitas anteriores e começa do zero.
    local.zerarFaturas();
    const r = await store.list();
    for (const f of r.faturas) { try { await store.del(f.id); } catch (e) { /* segue */ } }
    S.faturas = []; if (r.cfg) S.cfg = {metas: {}, rev: {}, cat: {}, catLoja: {}, susp: {}, alertas: {}, oport: {}, perfil: {}, ...r.cfg};
  } catch (e) {
    erro('Não consegui abrir seus dados salvos agora. Tente recarregar a página em instantes.');
  } finally { clearTimeout(timer); }
  render();
}

// ---------- PDF -> text ----------
pdfjsLib.GlobalWorkerOptions.workerSrc = 'pdf.worker.min.js';
async function pdfPages(file) {
  const doc = await pdfjsLib.getDocument({data: new Uint8Array(await file.arrayBuffer())}).promise;
  const pages = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const tc = await (await doc.getPage(p)).getTextContent();
    const lines = new Map();
    for (const it of tc.items) {
      if (!it.str || !it.str.trim()) continue;
      const y = Math.round(it.transform[5] / 3);
      if (!lines.has(y)) lines.set(y, []);
      lines.get(y).push({x: it.transform[4], w: it.width, s: it.str});
    }
    const out = [...lines.entries()].sort((a, b) => b[0] - a[0]).map(([, its]) => {
      its.sort((a, b) => a.x - b.x);
      let s = '', end = null;
      for (const it of its) { if (end != null) s += it.x - end > 12 ? '   ' : (it.x - end > 1.5 ? ' ' : ''); s += it.s; end = it.x + it.w; }
      return s.trim();
    });
    pages.push(out.join('\n'));
  }
  return pages;
}
const chunks = (pages, max = 14000) => {
  const out = []; let cur = '', from = 1;
  pages.forEach((t, i) => {
    if (cur && cur.length + t.length > max) { out.push({text: cur, from, to: i}); cur = ''; from = i + 1; }
    cur += `\n--- página ${i + 1} ---\n` + t;
  });
  if (cur) out.push({text: cur, from, to: pages.length});
  return out;
};

const prompt = (c, total) => `Você extrai lançamentos de uma fatura de cartão de crédito brasileira. Abaixo está o texto das páginas ${c.from} a ${c.to} (de ${total}) de um PDF; colunas diferentes podem aparecer misturadas na mesma linha.

Responda só com JSON neste formato:
{"banco": "nome do banco ou null", "final": "4 últimos dígitos do cartão titular ou null", "vencimento": "AAAA-MM-DD ou null", "total_compras": número ou null, "resumo": {"total_fatura": número ou null, "minimo": número ou null, "saldo_anterior": número ou null, "pagamentos": número ou null, "juros_rotativo_am": número ou null, "juros_parcelamento_am": número ou null, "encargos_minimo": número ou null, "limite_total": número ou null, "limite_usado": número ou null, "parcelas_futuras": número ou null}, "lancamentos": [["DD/MM", "estabelecimento", valor, "n/N", "tipo", "categoria", "assinatura"]]}

Regras:
- Inclua cada lançamento desta fatura: compras, parcelas, tarifas, IOF, anuidade, estornos, créditos e pagamentos. Ignore resumos, totais, limites, juros futuros, simulações de parcelamento, parcelas de faturas futuras e propaganda.
- valor: número positivo em reais (para compra em moeda estrangeira, use o valor convertido em R$).
- "n/N": a parcela, como "3/10"; use "" se for à vista.
- tipo: "c" para compra, parcela, tarifa ou IOF; "e" para estorno, crédito ou cashback; "p" para pagamento de fatura.
- estabelecimento: o nome como aparece, sem a cidade.
- categoria: exatamente uma destas: ${CATS.join('; ')}.
- assinatura: nome curto do serviço quando for cobrança recorrente de assinatura (streaming, apps, nuvem, IA, clubes de pontos, academia, jornais); senão "".
- total_compras: o total de compras e débitos desta fatura impresso no resumo (sem saldo anterior e sem pagamentos), só se aparecer neste trecho.
- resumo: números do quadro de resumo da fatura, só se aparecerem neste trecho. total_fatura = total a pagar; minimo = pagamento mínimo; saldo_anterior = total da fatura anterior; pagamentos = pagamentos feitos da fatura anterior; juros_rotativo_am e juros_parcelamento_am = taxas mensais em % (ex.: 14.99); encargos_minimo = encargos impressos se pagar só o mínimo; limite_total e limite_usado = limite de compras; parcelas_futuras = total já comprometido para as próximas faturas.
- O texto pode ser um extrato em CSV ou OFX em vez de PDF: leia cada transação como um lançamento da mesma forma.
- Não invente: se um campo não aparece no trecho, use null.

Texto:
${c.text}`;

// ---------- upload flow ----------
async function processFiles(files) {
  const pdfs = [...files].filter((f) => /pdf$|^image\//i.test(f.type) || /\.(pdf|csv|ofx|qfx|txt|jpe?g|png|webp)$/i.test(f.name));
  if (!pdfs.length) { erro('Escolha faturas em PDF, foto (JPG ou PNG), CSV ou OFX.'); return; }
  if (S.busy) return;
  if (S.demo) sairDemo(false);
  S.busy = true; erro(''); $('btn-enviar').disabled = true;
  const jobs = $('jobs'); jobs.replaceChildren(); $('drop').classList.add('busy');
  const head = h('div', {class: 'jobs-h'}, h('div', {class: 'tx'}, h('span', null, ''), h('span', {class: 'mut'}, '')), h('div', {class: 'bar'}, h('i')));
  const progresso = (feitas, txt) => { head.querySelector('.tx span').textContent = txt; head.querySelector('.tx .mut').textContent = `${feitas} de ${pdfs.length}`; head.querySelector('.bar i').style.width = (100 * feitas / pdfs.length) + '%'; };
  jobs.append(head); progresso(0, pdfs.length > 1 ? `Lendo ${pdfs.length} faturas` : 'Lendo a fatura');
  const rows = pdfs.map((f) => { const r = h('div', {class: 'job'}, h('span', {class: 'ic', 'aria-hidden': 'true'}, /\.(jpe?g|png|webp)$/i.test(f.name) || /^image\//.test(f.type) ? 'FOTO' : (f.name.split('.').pop() || 'PDF').toUpperCase().slice(0, 4)),
    h('div', {class: 'nm-w'}, h('span', {class: 'nm', title: f.name}, f.name), h('span', {class: 'est'}, 'esperando a vez')), h('span', {class: 'badge'})); jobs.append(r); return r; });
  let ok = 0, parou = false, limpou = false;
  for (let i = 0; i < pdfs.length && !parou; i++) {
    const row = rows[i], st = row.querySelector('.est'); row.className = 'job run';
    fala(`Lendo fatura ${i + 1} de ${pdfs.length}…`);
    try {
      st.textContent = 'lendo a fatura';
      const res = {banco: null, bandeira: null, final: null, vencimento: null, total_compras: null, r: {}, l: []};
      Leitor.aoProgresso = (m) => { st.textContent = m; };
      const loc = await Leitor.ler(pdfs[i]);
      if (loc && loc.ocr) fala('Li a imagem da fatura. Confira os valores, porque foto pode trazer erro de leitura.');
      if (loc && loc.erro === 'vazio') throw {code: 'vazio'};
      let fonte = 'local';
      const usar = [];
      if (loc && !loc.erro) usar.push(loc);
      else {
        const pages = loc && loc.paginas ? loc.paginas : [(await pdfs[i].text()).slice(0, 60000)];
        if (sum(pages, (p) => p.length) < 200) throw {code: 'vazio'};
        if (!S.sample) throw {code: 'banco'};
        fonte = 'ia';
        const parts = chunks(pages);
        for (let k = 0; k < parts.length; k++) {
          st.textContent = parts.length > 1 ? `o Raio está analisando (${k + 1}/${parts.length})` : 'o Raio está analisando';
          usar.push(await S.sample.json(prompt(parts[k], pages.length), {modelTier: 'default'}));
        }
      }
      for (const j of usar) {
        for (const key of ['banco', 'bandeira', 'final', 'vencimento', 'total_compras']) if (res[key] == null && j && j[key] != null) res[key] = j[key];
        if (j && j.resumo && typeof j.resumo === 'object') for (const [k, v] of Object.entries(j.resumo)) if (res.r[k] == null && v != null && !isNaN(+v)) res.r[k] = Math.round(+v * 100) / 100;
        for (const r of (j && Array.isArray(j.lancamentos) ? j.lancamentos : [])) {
          if (!Array.isArray(r) || r.length < 5) continue;
          const v = Math.abs(+r[2]); if (!v) continue;
          res.l.push([String(r[0] || '').slice(0, 5), String(r[1] || '').slice(0, 60), Math.round(v * 100) / 100, String(r[3] || '').slice(0, 7),
            ['c', 'e', 'p'].includes(r[4]) ? r[4] : 'c', CATS.includes(r[5]) ? r[5] : 'Outros', String(r[6] || '').slice(0, 40)]);
        }
      }
      if (!res.l.length) throw {code: fonte === 'local' ? 'sem_lanc' : 'vazio'};
      const venc = /^\d{4}-\d{2}-\d{2}$/.test(res.vencimento || '') ? res.vencimento : null;
      const fat = {banco: String(res.banco || 'Cartão').slice(0, 40), bandeira: res.bandeira ? String(res.bandeira).slice(0, 30) : '', ocr: !!(loc && loc.ocr), final: String(res.final || '').replace(/\D/g, '').slice(-4),
        venc, mes: venc ? venc.slice(0, 7) : 'sem-data', total: res.total_compras != null && !isNaN(+res.total_compras) ? Math.round(+res.total_compras * 100) / 100 : null,
        arquivo: pdfs[i].name.slice(0, 80), r: res.r, l: res.l, em: new Date().toISOString().slice(0, 10)};
      const id = venc ? `${slug(fat.banco)}-${fat.final || 'x'}-${venc}` : `${slug(fat.banco)}-${slug(pdfs[i].name)}`;
      // Só as faturas de agora: na primeira fatura lida deste envio, as faturas de envios anteriores são apagadas (sem histórico).
      if (!limpou) {
        limpou = true;
        const velhas = S.faturas; S.faturas = []; S.filtro.mes = ''; S.ondeMes = '';
        for (const f of velhas) { try { await store.del(f.id); } catch (e) { /* segue: a lista na tela já mostra só as novas */ } }
      }
      await store.put(id, fat);
      S.faturas = S.faturas.filter((f) => f.id !== id).concat([{id, ...fat}]);
      const c = conferencia(fat);
      row.className = 'job done'; st.textContent = `${fat.l.length} lançamentos · ${c.ok ? 'confere com o total' : c.txt}`;
      ok++; render(); progresso(i + 1, ok === pdfs.length ? 'Tudo lido' : 'Lendo as faturas');
    } catch (e) {
      row.className = 'job err';
      const code = e && e.code;
      if (code === 'not_granted' || code === 'sampling_disabled') { st.textContent = 'sem permissão'; erro('O Raio precisa da sua permissão para usar o Claude. Recarregue a página e clique em Permitir quando ele pedir.'); parou = true; }
      else if (code === 'rate_limited') { st.textContent = 'pausado'; erro('Chegou ao limite de leituras por agora. Espere um pouco e envie as faturas que faltaram.'); parou = true; }
      else if (code === 'vazio') st.textContent = 'não achei lançamentos nesta fatura';
      else if (code === 'sem_lanc') st.textContent = 'não achei lançamentos neste arquivo';
      else if (code === 'senha') st.textContent = 'PDF com senha: não abri sem a senha';
      else if (code === 'ocr_rede') st.textContent = 'não consegui baixar o leitor de imagens (sem internet?)';
      else if (code === 'imagem') st.textContent = 'não consegui abrir esta imagem (use JPG ou PNG)';
      else if (code === 'banco') { st.textContent = 'não reconheci os lançamentos'; erro('O Raio não conseguiu achar os lançamentos deste PDF. Tente baixar a fatura em CSV ou OFX no app do banco, ou veja a ajuda "Não conseguiu ler sua fatura?" no fim da página.'); }
      else if (code === 'invalid_json') st.textContent = 'a leitura falhou, tente enviar de novo';
      else if (code === 'quota_exceeded') { st.textContent = 'espaço cheio'; erro('Seu espaço de dados neste app está cheio. Apague faturas antigas para enviar novas.'); parou = true; }
      else st.textContent = 'não consegui ler, tente de novo';
      progresso(i + 1, 'Lendo as faturas');
    }
  }
  S.busy = false; $('btn-enviar').disabled = false; $('drop').classList.remove('busy');
  progresso(pdfs.length, ok === pdfs.length ? 'Tudo lido' : ok ? `${ok} lida${ok > 1 ? 's' : ''}, ${pdfs.length - ok} com problema` : 'Nenhuma fatura lida');
  fala(ok ? `Pronto! Li ${ok} fatura${ok > 1 ? 's' : ''}. Role a página para ver o seu raio-x.` : 'Não consegui ler essas faturas. Veja o motivo ao lado de cada arquivo.');
}

const conferencia = (f) => {
  // mesma regra dos cartões "Quanto saiu em cada fatura": vale o total impresso que fecha com os lançamentos
  const val = (t) => f.l.filter((x) => x[4] === t).reduce((a, x) => a + x[2], 0);
  const c = val('c'), e = val('e'), p = val('p'), gasto = c - e, r = f.r || {};
  const saldo = r.saldo_anterior != null ? +r.saldo_anterior : null, pag = r.pagamentos != null ? +r.pagamentos : p;
  const esperado = saldo != null ? saldo - pag + gasto : gasto;
  const cands = [r.total_fatura, f.total].filter((v) => v != null && !isNaN(+v)).map(Number);
  if (!cands.length) return {ok: false, soma: gasto, total: null, txt: 'banco não informa o total'};
  for (const t of cands) for (const sm of [gasto, c, esperado]) if (Math.abs(t - sm) < 1) return {ok: true, soma: sm, total: t, txt: 'confere'};
  return {ok: false, soma: gasto, total: cands[0], txt: `diferença de ${brl(Math.abs(cands[0] - gasto), 2)}`};
};

// ---------- analysis ----------
// regras de categoria melhoram com o tempo: o que ficou em "Outros" (ou numa categoria antiga) é reclassificado na hora
function catAtual(r) {
  if (r[4] !== 'c') return r[5];
  if ((r[5] === 'Outros' || !CATS.includes(r[5]) || r[5] === 'Beleza e bem-estar' || r[5] === 'Saúde e farmácia') && typeof Leitor !== 'undefined') {
    const n = Leitor.categoria(r[1]);
    if (n !== 'Outros' && (r[5] === 'Outros' || !CATS.includes(r[5]) || n === 'Academia e esportes' || n === 'Médicos e exames')) return n;
  }
  return CATS.includes(r[5]) ? r[5] : 'Outros';
}
function analisar() {
  const tx = [];
  for (const f of S.faturas) f.l.forEach((r, i) => {
    if (r[4] === 'p') return;
    const id = `${f.id}~${i}`;
    tx.push({id, fid: f.id, mes: f.mes, dia: r[0], nome: r[1], valor: r[4] === 'e' ? -r[2] : r[2], parcela: r[3], tipo: r[4],
      cat: S.cfg.cat[id] || (r[4] === 'c' && lojaRegra(r)) || catAtual(r), catOrig: catAtual(r), assin: r[6], cartao: `${f.banco}${f.final ? ' ' + f.final : ''}`});
  });
  const compras = tx.filter((t) => t.tipo === 'c');
  const meses = [...new Set(S.faturas.map((f) => f.mes).filter((m) => m !== 'sem-data'))].sort();
  const completos = meses.length >= 4 ? meses.slice(1, -1) : meses;
  // impulse signals
  const freq = new Map(); compras.forEach((t) => freq.set(t.nome, (freq.get(t.nome) || 0) + 1));
  const medCat = new Map(); for (const c of new Set(compras.map((t) => t.cat))) medCat.set(c, median(compras.filter((t) => t.cat === c).map((t) => t.valor)));
  for (const t of tx) {
    t.sinais = []; t.grande = t.tipo === 'c' && t.valor >= GRANDE;
    if (t.tipo === 'c' && ESCOLHA.has(t.cat) && !t.assin && !t.grande) {
      if (t.valor < 150 && freq.get(t.nome) >= 4) t.sinais.push('Pequena e repetida');
      if (t.cat === 'Delivery' || t.cat === 'Doces, cafés e sorvetes') t.sinais.push('Doce/delivery');
      if (t.valor >= 300 && t.valor >= 3 * medCat.get(t.cat)) t.sinais.push('Bem acima do seu padrão');
      if (t.parcela && (t.cat === 'Moda e acessórios' || t.cat === 'Compras online')) t.sinais.push('Parcelado');
    }
    t.rev = S.cfg.rev[t.id] || '';
    t.impulso = t.tipo === 'c' && (t.rev === 'sim' || (t.sinais.length > 0 && t.rev !== 'nao'));
  }
  const gasto = sum(tx, (t) => t.valor);
  const porMes = meses.map((m) => ({mes: m, total: sum(tx.filter((t) => t.mes === m), (t) => t.valor),
    grandes: sum(tx.filter((t) => t.mes === m && t.grande), (t) => t.valor), completo: completos.includes(m)}));
  const baseMes = (m, f = () => true) => sum(compras.filter((t) => t.mes === m && !t.grande && f(t)), (t) => t.valor);
  const tipico = median(completos.map((m) => baseMes(m)));
  // categories
  const cats = [...new Set(compras.map((t) => t.cat))].map((c) => ({cat: c, total: sum(compras.filter((t) => t.cat === c), (t) => t.valor)})).sort((a, b) => b.total - a.total);
  // goals
  const ultimo = completos[completos.length - 1];
  // metas: todas as categorias usadas, com o gasto médio por mês; a meta começa vazia e a pessoa escolhe o máximo
  const nMeses = Math.max(meses.length, 1);
  const metas = cats.map(({cat, total}) => {
    const gasto = Math.round(total / nMeses);
    const propria = S.cfg.metas[slug(cat)] != null && S.cfg.metas[slug(cat)] !== '', meta = propria ? +S.cfg.metas[slug(cat)] : null;
    return {cat, gasto, meta, propria, eco: meta != null ? Math.max(0, gasto - meta) : 0,
      st: meta == null ? '' : gasto <= meta ? 'Dentro' : gasto <= meta * 1.2 ? 'Perto' : 'Acima'};
  }).sort((a, b) => b.gasto - a.gasto);
  // subscriptions
  const lastMeses = meses.slice(-3);
  const subs = [...new Set(compras.filter((t) => t.assin).map((t) => t.assin.trim().toLowerCase()))].map((key) => {
    const ts = compras.filter((t) => t.assin && t.assin.trim().toLowerCase() === key);
    const nome = ts[ts.length - 1].assin; const mesesCob = [...new Set(ts.map((t) => t.mes))];
    const ativa = lastMeses.some((m) => mesesCob.includes(m));
    const regular = lastMeses.length >= 3 && lastMeses.every((m) => mesesCob.includes(m));
    const total = sum(ts, (t) => t.valor);
    const mensal = !ativa ? 0 : regular ? sum(ts.filter((t) => lastMeses.includes(t.mes)), (t) => t.valor) / 3 : total / Math.max(meses.length, 1);
    return {nome, ativa, mensal, total, meses: mesesCob.length};
  }).sort((a, b) => b.ativa - a.ativa || b.mensal - a.mensal);
  const imp = tx.filter((t) => t.impulso);
  return {tx, compras, meses, completos, ultimo, gasto, porMes, tipico, cats, metas, subs, imp,
    grandes: compras.filter((t) => t.grande), eco: sum(metas, (m) => m.eco)};
}

// ---------- render ----------
let A = null;
function render() {
  const tem = S.faturas.length > 0;
  $('painel').hidden = !tem; $('como').hidden = tem;
  $('hero-title').textContent = tem ? 'Quer analisar outras faturas? Envie de novo.' : 'Mande suas faturas. O Raio mostra para onde vai o seu dinheiro.';
  $('demo-aviso').hidden = !S.demo; $('btn-planilha').hidden = $('btn-pdf').hidden = $('btn-apagar').hidden = !!S.demo;
  const ag = $('agora');
  if (ag) { ag.hidden = !tem; ag.textContent = tem && S.demo ? 'Exemplo com dados inventados: envie suas faturas para ver o seu raio-x.' : tem ? `Este raio-x mostra só as faturas do seu último envio: ${[...S.faturas].sort((a, b) => (a.mes > b.mes) - (a.mes < b.mes)).map((f) => `${f.banco}${f.final ? ' ' + f.final : ''} (${mlabel(f.mes)})`).join(', ')}. Ao enviar novas faturas, estas são substituídas.` : ''; }
  if (!tem) return;
  A = analisar();
  const nF = S.faturas.length, nM = A.meses.length;
  renderOnde();
  const subsAt = A.subs.filter((s) => s.ativa);
  const k = [
    ['Gasto no período', brlk(A.gasto), `${brl(A.gasto / Math.max(nM, 1))} por mês em média`],
    ['Mês típico', brl(A.tipico), 'Mediana dos meses completos, sem compras de R$ 3 mil ou mais'],
    ['Assinaturas ativas', brl(sum(subsAt, (s) => s.mensal)) + '/mês', `${subsAt.length} serviços · ${brl(sum(subsAt, (s) => s.mensal) * 12)} por ano`],
    ['Faturas lidas', String(nF), `${nM} ${nM === 1 ? 'mês' : 'meses'} · ${A.compras.length} compras`]];
  $('kpis').replaceChildren(...k.map(([l, v, s]) => h('div', {class: 'kpi'}, h('div', {class: 'l'}, l), h('div', {class: 'v'}, v), h('div', {class: 'l'}, s))));
  $('mes-sub').textContent = A.meses.length >= 4 ? 'O primeiro e o último mês aparecem mais claros: podem ter só parte dos cartões. Em dourado, as compras de R$ 3 mil ou mais.' : 'Em dourado, as compras de R$ 3 mil ou mais.';
  drawMes(); renderCadaFatura(); renderEstranhas();
  // subscriptions
  $('subs-sub').textContent = subsAt.length ? `${subsAt.length} ativas, somando ${brl(sum(subsAt, (s) => s.mensal))} por mês. Ativa é a que apareceu nas 3 últimas faturas.` : 'Nenhuma assinatura encontrada ainda.';
  $('subs').replaceChildren(...A.subs.map((s) => h('div', {class: 'sub', style: s.ativa ? '' : 'opacity:.55'},
    h('span', {class: 'av'}, s.nome.split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase()), h('span', {class: 'n', title: s.nome}, s.nome),
    h('span', {class: 'p'}, s.ativa ? brl(s.mensal, 2) : 'encerrada', h('small', null, s.ativa ? ` /mês · ${brl(s.mensal * 12)}/ano` : ` · ${brl(s.total)} no período`)))));
  renderMetas(); renderTx(); renderFaturas(); renderF1();
}

// ---------- para onde vai o seu dinheiro ----------
const ondeAberto = new Set();
// trocar a categoria de uma compra ensina o Raio: vale para todas as compras da mesma loja, agora e nas próximas faturas
function mudaCategoria(t, v) {
  const k = lojaKey(t.nome);
  S.cfg.catLoja = S.cfg.catLoja || {};
  if (v === t.catOrig) delete S.cfg.catLoja[k]; else S.cfg.catLoja[k] = {para: v, de: t.catOrig};
  const mesmas = A.tx.filter((x) => x.tipo === 'c' && lojaKey(x.nome) === k && (x.catOrig === t.catOrig || x.catOrig === 'Outros'));
  for (const x of mesmas) delete S.cfg.cat[x.id];
  const nomes = [...new Set(mesmas.map((x) => x.nome))];
  fala(mesmas.length > 1 ? `Aprendi! ${mesmas.length} compras de ${k.toLowerCase()} foram para ${v}` + (nomes.length > 1 ? ` (${nomes.length} jeitos de escrever o nome)` : '') + ', e as próximas também vão.'
    : `Aprendi! ${t.nome} agora é ${v}, inclusive nas próximas faturas.`);
  saveCfg(); render();
}
renderOnde.ultimaOrdem = [];
// o mesmo estabelecimento vem escrito de jeitos diferentes ("SHOULDER", "SHOULDER - GOIANIA - G", "SHOULDER S.A. SAO PAULO"):
// a chave é o nome principal, sem maquininha, parcela, cidade, números e sufixos de empresa
const LOJA_GENERICA = new Set(['LOJA', 'LOJAS', 'CASA', 'RESTAURANTE', 'REST', 'POSTO', 'AUTO', 'SUPERMERCADO', 'SUPER', 'MERCADO', 'FARMACIA', 'DROGARIA', 'PADARIA',
  'PANIFICADORA', 'BAR', 'LANCHONETE', 'PIZZARIA', 'ACOUGUE', 'COMERCIO', 'COM', 'DISTRIBUIDORA', 'CENTRO', 'CLINICA', 'LABORATORIO', 'HOTEL', 'CAFE', 'ESPACO',
  'STUDIO', 'ACADEMIA', 'SALAO', 'PET', 'SHOP', 'EMPORIO', 'DOCERIA', 'CONFEITARIA', 'ATELIE', 'THE', 'APP', 'GOOGLE', 'APPLE', 'AMAZON', 'MERCADOLIVRE', 'PAYPAL', 'IFOOD', 'UBER',
  'GRUPO', 'REDE', 'ESTACIONAMENTO', 'PARK', 'CLUBE', 'INSTITUTO', 'EDITORA', 'BANCO', 'ZIG', 'NV', 'DM', 'PAG', 'IOF', 'ANUIDADE', 'TARIFA']);
const LOJA_SOBRA = new Set(['DE', 'DA', 'DO', 'DAS', 'DOS', 'E', 'LTDA', 'LTD', 'SA', 'S', 'A', 'ME', 'EIRELI', 'EPP', 'CIA', 'INDUSTRIA', 'IND', 'COMERCIAL']);
const lojaKey = (n) => {
  const w = n.toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/^[A-Z]{1,8}\s?\*\s?/, '').replace(/\d{1,2}\/\d{1,2}.*$/, '')
    .replace(/[^A-Z ]+/g, ' ').split(/\s+/).filter((x) => x && !LOJA_SOBRA.has(x));
  if (!w.length) return n.toUpperCase().slice(0, 20);
  return (LOJA_GENERICA.has(w[0]) || w[0].length < 4) && w[1] ? `${w[0]} ${w[1]}` : w[0];
};
// a escolha da pessoa vale para a loja; se a mesma "marca" tiver compras de outro tipo (Amazon e Amazon Prime), só muda as do mesmo tipo
function lojaRegra(r) {
  const o = (S.cfg.catLoja || {})[lojaKey(r[1])];
  if (!o) return null;
  if (typeof o === 'string') return o;
  const ca = catAtual(r);
  return !o.de || ca === o.de || ca === 'Outros' ? o.para : null;
}
function renderOnde() {
  const sel = $('onde-per'), ops = ['', ...[...A.meses].reverse()];
  if ([...sel.options].map((x) => x.value).join() !== ops.join()) sel.replaceChildren(...ops.map((m) => new Option(m ? `Fatura de ${mlabel(m)}` : (A.meses.length > 1 ? `Todas as faturas (${A.meses.length} meses)` : 'Toda a fatura'), m)));
  if (!ops.includes(S.ondeMes || '')) S.ondeMes = '';
  sel.value = S.ondeMes || '';
  sel.onchange = () => { S.ondeMes = sel.value; renderOnde(); };
  const cs = A.compras.filter((t) => !S.ondeMes || t.mes === S.ondeMes);
  // estornos abatem da categoria da compra
  const est = A.tx.filter((t) => t.tipo === 'e' && (!S.ondeMes || t.mes === S.ondeMes));
  const m = new Map();
  for (const t of cs) { const c = m.get(t.cat) || {cat: t.cat, total: 0, n: 0, itens: []}; c.total += t.valor; c.n++; c.itens.push(t); m.set(t.cat, c); }
  const cats = [...m.values()].sort((a, b) => b.total - a.total);
  if (!S.ondeMes) renderOnde.ultimaOrdem = cats.map((c) => c.cat);
  const tot = sum(cats, (c) => c.total) || 1, nMes = S.ondeMes ? 1 : Math.max(A.meses.length, 1);
  cats.forEach((c, i) => { c.cor = CORES[Math.min(i, CORES.length - 1)]; c.pct = 100 * c.total / tot; });
  // título
  // "Outros" não é resposta: o destaque é a maior categoria de verdade
  const [c1, c2, c3] = cats.filter((c) => c.cat !== 'Outros'), outros = m.get('Outros');
  $('achado').textContent = c1 ? `Você mais gasta com ${c1.cat.toLowerCase()}: ${brl(c1.total)}, ${Math.round(c1.pct)}% das compras.` : cats.length ? `Suas compras somam ${brl(tot)}.` : 'Nenhuma compra encontrada.';
  $('achado-sub').textContent = [c2 && `Depois vêm ${c2.cat.toLowerCase()} (${brl(c2.total)})` + (c3 ? ` e ${c3.cat.toLowerCase()} (${brl(c3.total)}).` : '.'),
    outros && `${brl(outros.total)} ficou sem categoria: abra "Outros" e escolha a categoria de cada compra.`,
    `${cs.length} compras somando ${brl(tot)}` + (est.length ? `; estornos e créditos devolveram ${brl(-sum(est, (t) => t.valor))}.` : '.')].filter(Boolean).join(' ');
  $('onde-tot').textContent = brl(tot); $('onde-n').textContent = `${cs.length} compras`;
  // rosca
  const svg = $('onde-donut'), NS = 'http://www.w3.org/2000/svg'; svg.replaceChildren();
  const R = 90, r0 = 58, cx = 110, cy = 110; let a0 = -Math.PI / 2;
  const top = cats.slice(0, 9), resto = cats.slice(9), fatias = resto.length ? [...top, {cat: 'Demais categorias', total: sum(resto, (c) => c.total), cor: CORES[9]}] : top;
  for (const f of fatias) {
    const ang = 2 * Math.PI * f.total / tot, a1 = a0 + Math.max(ang - 0.012, 0.001), big = ang > Math.PI ? 1 : 0;
    const p = (rr, a) => `${cx + rr * Math.cos(a)} ${cy + rr * Math.sin(a)}`;
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', fatias.length === 1 ? `M ${cx} ${cy - R} A ${R} ${R} 0 1 1 ${cx - 0.01} ${cy - R} L ${cx - 0.01} ${cy - r0} A ${r0} ${r0} 0 1 0 ${cx} ${cy - r0} Z`
      : `M ${p(R, a0)} A ${R} ${R} 0 ${big} 1 ${p(R, a1)} L ${p(r0, a1)} A ${r0} ${r0} 0 ${big} 0 ${p(r0, a0)} Z`);
    path.setAttribute('fill', f.cor);
    const tt = document.createElementNS(NS, 'title'); tt.textContent = `${f.cat}: ${brl(f.total)} (${Math.round(100 * f.total / tot)}%)`; path.append(tt);
    svg.append(path); a0 += ang;
  }
  // lista
  // mostra as 6 maiores (mais "Outros" e as que a pessoa abriu); o resto fica atrás de "Ver todas"
  const VIS = 6, visivel = (c, i) => S.ondeTodas || i < VIS || c.cat === 'Outros' || ondeAberto.has(c.cat);
  const escondidas = cats.filter((c, i) => !visivel(c, i));
  $('onde-lista').replaceChildren(...cats.filter(visivel).map((c) => {
    // uma linha por loja (todas as formas de escrever o mesmo nome juntas) e um seletor só: escolheu, todas as compras dessa loja vão juntas
    const lojas = new Map();
    for (const t of c.itens) { const k = lojaKey(t.nome); const l = lojas.get(k) || {k, nome: t.nome, v: 0, n: 0, itens: [], nomes: new Set()}; l.v += t.valor; l.n++; l.itens.push(t); l.nomes.add(t.nome); lojas.set(k, l); }
    const lista = [...lojas.values()].sort((a, b) => b.v - a.v);
    const outros = c.cat === 'Outros';
    const det = h('details', {class: 'cat', open: ondeAberto.has(c.cat) ? '' : null},
      h('summary', null,
        h('span', {class: 'ic', style: `background:${c.cor}22`}, CAT_IC[c.cat] || '•'),
        h('span', {class: 'cn'}, c.cat), h('span', {class: 'cv'}, brl(c.total)),
        h('span', {class: 'cs'}, `${c.n} ${c.n === 1 ? 'compra' : 'compras'} · ${lojas.size} ${lojas.size === 1 ? 'loja' : 'lojas'}` + (nMes > 1 ? ` · ${brl(c.total / nMes)} por mês` : '')),
        h('span', {class: 'cp'}, `${c.pct < 1 ? c.pct.toFixed(1).replace('.', ',') : Math.round(c.pct)}%`),
        h('span', {class: 'bar'}, h('i', {style: `width:${Math.max(1.5, c.pct)}%;background:${c.cor}`}))),
      h('div', {class: 'det det1'},
        h('h4', null, outros ? `Escolha a categoria de cada loja: todas as compras com esse nome vão juntas (${lojas.size} lojas)` : `Lojas (${lojas.size}): trocou a categoria, todas as compras com esse nome vão juntas`),
        h('div', {class: 'cp-lista lj-lista'}, ...lista.map((l) => {
          const t = l.itens[0];
          const s = h('select', {'aria-label': 'Categoria de ' + l.nome},
            outros ? h('option', {value: 'Outros', selected: ''}, 'Escolher categoria…') : null,
            ...CATS.filter((x) => !outros || x !== 'Outros').map((x) => h('option', {value: x, selected: !outros && x === c.cat ? '' : null}, x)));
          s.addEventListener('change', () => { if (s.value === c.cat) return; ondeAberto.add(s.value); mudaCategoria(t, s.value); });
          const variacoes = l.nomes.size > 1 ? ` · ${l.nomes.size} formas do nome` : '';
          return h('div', {class: 'lj'},
            h('div', {class: 'lj-n'}, h('span', {class: 'nm', title: [...l.nomes].join('\n')}, l.nome), h('span', {class: 'sm mut'}, `${l.n} ${l.n === 1 ? 'compra' : 'compras'}${variacoes}`)),
            h('span', {class: 'lj-v'}, brl(l.v, 2)), s);
        }))));
    det.addEventListener('toggle', () => { if (det.open) ondeAberto.add(c.cat); else ondeAberto.delete(c.cat); });
    return det;
  }));
  if (escondidas.length || (S.ondeTodas && cats.length > VIS + 1)) {
    const v = sum(escondidas, (c) => c.total);
    $('onde-lista').append(h('button', {class: 'btn ghost cat-mais', type: 'button', onclick: () => { S.ondeTodas = !S.ondeTodas; renderOnde(); }},
      S.ondeTodas ? 'Mostrar só as maiores' : `Ver mais ${escondidas.length} ${escondidas.length === 1 ? 'categoria' : 'categorias'} (${brl(v)}, ${Math.round(100 * v / tot) || '<1'}%)`));
  }
}

// ---------- cobranças estranhas: pequenas, mas que valem a pergunta "você reconhece?" ----------
// serviços que costumam aparecer sem a pessoa lembrar de ter assinado (consulta de processos, de CPF, "proteção", clubes de desconto…)
const SUSP_NOMES = /JUS ?BRASIL|ESCAVADOR|DIGESTO|CONSULTA ?(CPF|SOCIO|PROCESSO|NOME|PLACA)|BUSCA ?(CPF|PESSOA)|LOCALIZA ?PESSOA|SERASA|\bSPC\b|BOA ?VISTA ?SCPC|CHECK ?OK|PROTE(CAO|GE)\b|SEGURO (CARTAO|PERDA|ROUBO|PROTEGIDO)|CARTAO PROTEGIDO|PERDA E ROUBO|CLUBE DE (DESCONTO|VANTAGENS)|DESCONTO ?CLUBE|\bSMS\b|HOROSCOPO|TAROT|LIMPA(R)? ?NOME|LIMPEZA DE NOME|MULTAS? ONLINE|CERTIDAO ONLINE|SEGUNDA VIA/;
const SUSP_TESTE = /\bTEST|VERIFIC|VERIFY|\bAUTH\b|VALIDA(CAO|TION)|\bTRIAL\b|FREE ?TRIAL/;
function cobrancasEstranhas() {
  const cs = A.compras, porLoja = new Map();
  for (const t of cs) { const k = lojaKey(t.nome); if (!porLoja.has(k)) porLoja.set(k, []); porLoja.get(k).push(t); }
  const out = new Map();
  const add = (t, motivo) => {
    const k = lojaKey(t.nome); if ((S.cfg.susp || {})[k] === 'ok') return;
    const o = out.get(k) || {k, nome: t.nome, itens: [], motivos: new Set()};
    if (!o.itens.includes(t)) o.itens.push(t); o.motivos.add(motivo); out.set(k, o);
  };
  for (const t of cs) {
    const u = t.nome.toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    if (t.cat === 'Tarifas e IOF') continue;
    if (SUSP_NOMES.test(u)) add(t, 'serviço que costuma cobrar sem a pessoa lembrar de ter assinado');
    else if (SUSP_TESTE.test(u)) add(t, 'nome de teste ou verificação de cartão');
  }
  for (const [, ts] of porLoja) {
    const vs = ts.map((t) => t.valor);
    // loja desconhecida que só fez cobranças minúsculas (às vezes usadas para testar se o cartão funciona)
    if (ts.every((t) => t.valor <= 5 && t.cat === 'Outros' && !t.assin)) ts.forEach((t) => add(t, 'cobrança muito pequena de uma loja que não aparece em outras compras; às vezes é usada para testar se o cartão funciona'));
    // 3 ou mais cobranças iguais e pequenas da mesma loja no mesmo dia
    const dias = new Map(); for (const t of ts) if (t.valor <= 10) { const d = `${t.mes}|${t.dia}|${t.valor}`; dias.set(d, (dias.get(d) || []).concat([t])); }
    for (const g of dias.values()) if (g.length >= 3) g.forEach((t) => add(t, `${g.length} cobranças iguais de ${brl(g[0].valor, 2)} no mesmo dia`));
    // o mesmo valor pequeno em 3 meses ou mais, de uma loja sem categoria e que não é assinatura conhecida
    const meses = new Set(ts.map((t) => t.dia.slice(3)));
    if (meses.size >= 3 && ts.every((t) => t.valor < 80 && !t.assin && t.cat === 'Outros') && Math.max(...vs) - Math.min(...vs) <= 0.5)
      ts.forEach((t) => add(t, `o mesmo valor (${brl(vs[0], 2)}) todo mês, como uma assinatura que você pode não lembrar de ter feito`));
  }
  return [...out.values()].sort((a, b) => sum(b.itens, (t) => t.valor) - sum(a.itens, (t) => t.valor));
}
function renderEstranhas() {
  const lista = cobrancasEstranhas(), sec = $('estranhas');
  sec.hidden = !lista.length;
  if (!lista.length) return;
  $('estr-sub').textContent = `${lista.length} ${lista.length === 1 ? 'cobrança parece estranha' : 'cobranças parecem estranhas'}. Não quer dizer que seja golpe: confira se você reconhece.`;
  $('estr-lista').replaceChildren(...lista.map((o) => {
    const total = sum(o.itens, (t) => t.valor);
    const naoRec = (S.cfg.susp || {})[o.k] === 'nao';
    const ajuda = h('div', {class: 'estr-ajuda', hidden: naoRec ? null : ''},
      h('b', null, 'Se você não reconhece:'),
      h('ol', null, h('li', null, 'Ligue para o banco (o número fica no verso do cartão) e conteste a cobrança.'),
        h('li', null, 'Se for uma assinatura, peça o cancelamento direto no site do serviço.'),
        h('li', null, 'Se houver outras cobranças que você não fez, peça um cartão novo.')));
    const marca = (v) => () => { S.cfg.susp = S.cfg.susp || {}; S.cfg.susp[o.k] = v; saveCfg(); if (v === 'ok') render(); else ajuda.hidden = false; };
    return h('div', {class: 'estr'},
      h('div', {class: 'estr-t'}, h('b', {title: o.nome}, o.nome), h('span', {class: 'estr-v'}, brl(total, 2))),
      h('div', {class: 'sm mut'}, `${o.itens.length} ${o.itens.length === 1 ? 'cobrança' : 'cobranças'} · ` + o.itens.slice(0, 4).map((t) => `${t.dia} (${brl(t.valor, 2)})`).join(', ') + (o.itens.length > 4 ? '…' : '')),
      h('div', {class: 'sm'}, 'Por que chamou atenção: ' + [...o.motivos].join('; ') + '.'),
      h('div', {class: 'estr-q'}, h('span', null, 'Você reconhece este gasto?'),
        h('button', {class: 'btn', type: 'button', onclick: marca('ok')}, 'Sim, reconheço'),
        h('button', {class: 'btn pri', type: 'button', onclick: marca('nao')}, 'Não reconheço')),
      ajuda);
  }));
}

function renderCadaFatura() {
  const fs = [...S.faturas].sort((a, b) => (b.mes > a.mes) - (b.mes < a.mes));
  const ordemCat = new Map(); renderOnde.ultimaOrdem.forEach((c, i) => ordemCat.set(c, i));
  const cor = (c) => CORES[Math.min(ordemCat.has(c) ? ordemCat.get(c) : 9, CORES.length - 1)];
  let totGeral = 0, gastoGeral = 0, compGeral = 0, credGeral = 0;
  $('fat-cards').replaceChildren(...fs.map((f) => {
    const ts = A.tx.filter((t) => t.fid === f.id), cs = ts.filter((t) => t.tipo === 'c');
    const comp = sum(cs, (t) => t.valor), cred = -sum(ts.filter((t) => t.tipo === 'e'), (t) => t.valor), pagos = sum(f.l.filter((x) => x[4] === 'p'), (x) => x[2]);
    const gasto = comp - cred;
    // total da fatura: o que o banco imprime, conferido com os lançamentos; se não fechar, mostra o calculado e avisa
    const r = f.r || {}, imp = r.total_fatura != null ? +r.total_fatura : null;
    const saldo = r.saldo_anterior != null ? +r.saldo_anterior : null, pag = r.pagamentos != null ? +r.pagamentos : pagos;
    const esperado = saldo != null ? saldo - pag + gasto : gasto;
    const fecha = imp != null && (Math.abs(imp - gasto) < 1 || Math.abs(imp - comp) < 1 || Math.abs(imp - esperado) < 1);
    const total = imp != null && (fecha || imp >= gasto * 0.5) ? imp : esperado;
    totGeral += total; gastoGeral += gasto; compGeral += comp; credGeral += cred;
    const igual = Math.abs(total - gasto) < 0.01;
    const st = imp == null ? ['mut', 'o banco não mostrou o total; calculei pelos lançamentos']
      : fecha ? ['ok', '✓ confere com os lançamentos']
      : total === imp ? ['warn', `inclui ${brl(Math.abs(imp - gasto), 2)} de saldo anterior, pagamentos ou encargos; confira`]
      : ['warn', `li ${brl(imp, 2)} como total no PDF, mas não fecha; mostrei o calculado`];
    const m = new Map(); for (const t of cs) m.set(t.cat, (m.get(t.cat) || 0) + t.valor);
    const cats = [...m.entries()].sort((a, b) => b[1] - a[1]);
    const venc = f.venc;
    const pc = (x) => (x < 1 ? x.toLocaleString('pt-BR', {maximumFractionDigits: 1}) : Math.round(x)) + '%';
    return h('div', {class: 'fat'},
      h('div', {class: 'fm'}, `Fatura de ${mlabel(f.mes)}`), h('div', {class: 'fb'}, `${f.banco}${f.bandeira ? ' · ' + f.bandeira : ''}${f.final ? ' · final ' + f.final : ''}${f.ocr ? ' · lida da imagem' : ''}`),
      h('div', {class: 'fduo'},
        h('div', null, h('div', {class: 'fl'}, 'Total da fatura'), h('div', {class: 'fv'}, brl(total, 2))),
        igual ? null : h('div', null, h('div', {class: 'fl'}, 'Gasto nesta fatura'), h('div', {class: 'fv2'}, brl(gasto, 2)))),
      h('div', {class: 'fst ' + st[0]}, st[1]),
      h('div', {class: 'stk', title: 'Compras por categoria'}, ...cats.map(([c, v]) => h('i', {style: `width:${100 * v / (comp || 1)}%;background:${cor(c)}`, title: `${c}: ${brl(v)} (${Math.round(100 * v / (comp || 1))}%)`}))),
      h('div', {class: 'tc'}, ...cats.slice(0, 4).map(([c, v]) => h('div', null, h('span', null, `${CAT_IC[c] || '•'} ${c}`), h('span', {class: 'tv'}, brl(v), h('b', {class: 'tp'}, pc(100 * v / (comp || 1))))))),
      h('div', {class: 'dt'}, `${cs.length} compras · ${brl(comp, 2)}` + (cred > 0 ? ` · estornos e créditos ${brl(cred, 2)}` : '') + (venc ? ` · vence ${String(venc).split('-').reverse().join('/')}` : '')));
  }));
  $('fat-tit').textContent = fs.length === 1 ? `Sua fatura de ${mlabel(fs[0].mes)}: ${brl(totGeral, 2)}` : `${fs.length} faturas: ${brl(totGeral, 2)} a pagar`;
  // mesmos nomes do bloco de cima: "compras" é o bruto; estornos e créditos abatem; "gasto" é o líquido
  const conta = credGeral > 0.004 ? `Compras ${brl(compGeral, 2)} − estornos e créditos ${brl(credGeral, 2)} = gasto de ${brl(gastoGeral, 2)}.` : `Compras: ${brl(compGeral, 2)}.`;
  $('mes-sub').textContent = conta + (Math.abs(totGeral - gastoGeral) < 0.01 ? ' "Total da fatura" é o valor a pagar ao banco.' : ' "Total da fatura" é o valor a pagar ao banco e pode incluir saldo anterior, pagamentos e encargos.');
  $('fig-mes-card').hidden = A.meses.length < 2;
}

function drawMes() {
  const box = $('fig-mes'), svg = box.querySelector('svg'), W = box.clientWidth || 600, H = box.clientHeight || 300;
  const data = A.porMes; svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.replaceChildren();
  box.querySelectorAll('.tip').forEach((t) => t.remove());
  if (!data.length) return;
  const NS = 'http://www.w3.org/2000/svg', el = (t, a) => { const e = document.createElementNS(NS, t); for (const k in a) e.setAttribute(k, a[k]); return e; };
  const max = Math.max(...data.map((d) => d.total), 1), step = 10 ** Math.floor(Math.log10(max)), top = Math.ceil(max / step) * step;
  const small = W < 520, ml = small ? 8 : 64, mb = 26, mt = 18, iw = W - ml - 8, ih = H - mb - mt, bw = iw / data.length;
  if (!small) for (let i = 0; i <= 4; i++) { const v = top * i / 4, y = mt + ih - ih * v / top;
    svg.append(el('line', {x1: ml, x2: W - 8, y1: y, y2: y, stroke: 'var(--line)'}));
    const t = el('text', {x: ml - 8, y: y + 4, 'text-anchor': 'end', class: 'axis'}); t.textContent = brlk(v); svg.append(t); }
  const tip = h('div', {class: 'tip', hidden: true}); box.append(tip);
  data.forEach((d, i) => {
    const x = ml + i * bw + bw * 0.15, w = bw * 0.7, hT = ih * Math.max(0, d.total) / top, hG = ih * Math.max(0, Math.min(d.grandes, d.total)) / top;
    const g = el('g', {opacity: d.completo || A.meses.length < 4 ? 1 : 0.45});
    g.append(el('rect', {x, y: mt + ih - hT, width: w, height: hT, rx: 4, fill: 'var(--blue)'}));
    if (hG > 0) g.append(el('rect', {x, y: mt + ih - hG, width: w, height: hG, fill: 'var(--gold)'}));
    svg.append(g);
    if (!small || i % 2 === 0) { const t = el('text', {x: x + w / 2, y: H - 8, 'text-anchor': 'middle', class: 'axis'}); t.textContent = small ? MESES[+d.mes.slice(5) - 1] : mlabel(d.mes); svg.append(t); }
    const hit = el('rect', {x: ml + i * bw, y: mt, width: bw, height: ih, fill: 'transparent'});
    hit.addEventListener('pointerenter', () => { tip.hidden = false; tip.replaceChildren(h('b', null, `Fatura ${mlabel(d.mes)}: ${brl(d.total)}`), h('br'), `Compras grandes: ${brl(d.grandes)}`);
      tip.style.left = Math.min(x, W - tip.offsetWidth - 4) + 'px'; tip.style.top = Math.max(0, mt + ih - hT - 46) + 'px'; });
    hit.addEventListener('pointerleave', () => { tip.hidden = true; });
    svg.append(hit);
  });
}
const ro = new ResizeObserver(() => { if (A) drawMes(); }); ro.observe($('fig-mes'));

function renderMetas() {
  const comMeta = A.metas.filter((m) => m.meta != null);
  $('eco-ano').textContent = comMeta.length ? brl(sum(comMeta, (m) => m.meta)) + ' por mês' : 'Nenhuma meta ainda';
  $('eco-mes').textContent = comMeta.length ? `${comMeta.length === 1 ? 'Nessa categoria' : `Nessas ${comMeta.length} categorias`} você gasta hoje ${brl(sum(comMeta, (m) => m.gasto))} por mês` + (A.eco > 0 ? `; dentro das metas, guardaria ${brl(A.eco)} por mês (${brl(A.eco * 12)} por ano).` : '.') : 'Digite ao lado de cada categoria o máximo que você quer gastar por mês.';
  $('metas').replaceChildren(...A.metas.map((m) => {
    const inp = h('input', {class: 'metain' + (m.propria ? ' own' : ''), type: 'number', min: '0', step: '10', inputmode: 'numeric', placeholder: 'R$ 0', value: m.meta != null ? String(m.meta) : '', 'aria-label': 'Meta mensal para ' + m.cat});
    inp.addEventListener('change', () => { const v = inp.value.trim(); if (v === '') delete S.cfg.metas[slug(m.cat)]; else S.cfg.metas[slug(m.cat)] = Math.max(0, Math.round(+v)); saveCfg(); render(); });
    const cor = m.st === 'Dentro' ? 'ok' : m.st === 'Acima' ? 'bad' : 'warn';
    return h('tr', null, h('td', null, h('b', null, `${CAT_IC[m.cat] || '•'} ${m.cat}`)),
      h('td', {class: 'r'}, brl(m.gasto)), h('td', {class: 'r'}, inp),
      h('td', null, m.st ? h('span', {class: 'st ' + cor}, m.st === 'Acima' || m.st === 'Perto' ? `${m.st} · ${brl(m.gasto - m.meta)} a mais` : 'Dentro') : h('span', {class: 'sm mut'}, '—')));
  }));
}

function renderImpulso() {
  const sinal = A.tx.filter((t) => t.sinais.length), feitas = sinal.filter((t) => t.rev).length;
  $('imp-sub').textContent = `${feitas} de ${sinal.length} compras revisadas.`;
  $('imp-prog').style.width = (100 * feitas / Math.max(1, sinal.length)) + '%';
  const pend = sinal.filter((t) => !t.rev).sort((a, b) => b.valor - a.valor).slice(0, 6);
  $('revisar').replaceChildren(...(pend.length ? pend.map((t) => {
    const marca = (v) => () => { S.cfg.rev[t.id] = v; saveCfg(); render(); };
    return h('div', {class: 'rv'}, h('div', null, h('b', null, t.nome), h('div', {class: 'sm mut'}, `${t.dia} · fatura ${mlabel(t.mes)} · ${t.cat}`), h('div', {class: 'sm mut'}, t.sinais.join(', '))),
      h('b', {class: 'num'}, brl(t.valor, 2)), h('div', {class: 'acts'}, h('button', {class: 'btn y', type: 'button', onclick: marca('sim')}, 'Foi impulso'), h('button', {class: 'btn no', type: 'button', onclick: marca('nao')}, 'Foi planejada')));
  }) : [h('p', {class: 'ok'}, 'Tudo revisado. O total de impulso agora é só o que você confirmou.')]));
  const m = new Map();
  A.imp.forEach((t) => (t.sinais.length ? t.sinais : ['Marcado por você']).forEach((s) => { const r = m.get(s) || {s, v: 0, n: 0}; r.v += t.valor; r.n++; m.set(s, r); }));
  const rows = [...m.values()].sort((a, b) => b.v - a.v), max = rows[0] ? rows[0].v : 1;
  $('sinais').replaceChildren(...(rows.length ? rows.map((r) => h('div', {class: 'row'}, h('span', {class: 'n'}, r.s), h('span', {class: 'num'}, `${brl(r.v)} · ${r.n} compras`),
    h('span', {class: 't'}, h('i', {style: `width:${100 * r.v / max}%;background:var(--bad)`})))) : [h('p', {class: 'mut'}, 'Nenhuma compra conta como impulso agora.')]));
}

function renderTx() {
  const fc = $('f-cat'), fm = $('f-mes');
  if (fc.options.length !== CATS.length + 1) fc.replaceChildren(new Option('Todas as categorias', ''), ...CATS.map((c) => new Option(c, c)));
  const meses = ['', ...A.meses]; if (fm.options.length !== meses.length) fm.replaceChildren(...meses.map((m) => new Option(m ? mlabel(m) : 'Todos os meses', m)));
  fc.value = S.filtro.cat; fm.value = S.filtro.mes;
  const q = S.filtro.q.toLowerCase();
  const rows = A.tx.filter((t) => (!S.filtro.cat || t.cat === S.filtro.cat) && (!S.filtro.mes || t.mes === S.filtro.mes) && (!q || t.nome.toLowerCase().includes(q)))
    .sort((a, b) => (b.mes > a.mes) - (b.mes < a.mes) || b.valor - a.valor);
  $('tx-count').textContent = `${rows.length} lançamentos · ${brl(sum(rows, (t) => t.valor), 2)}` + (rows.length > 200 ? ' · mostrando 200' : '');
  $('tx').replaceChildren(...rows.slice(0, 200).map((t) => {
    let cat = t.cat, impC = '';
    if (t.tipo === 'c') {
      cat = h('select', {'aria-label': 'Categoria de ' + t.nome}, CATS.map((c) => h('option', {value: c, selected: c === t.cat ? '' : null}, c)));
      cat.addEventListener('change', () => mudaCategoria(t, cat.value));
      impC = h('button', {class: 'imp' + (t.impulso ? ' on' : ''), type: 'button', title: t.sinais.length ? 'Sinais: ' + t.sinais.join(', ') : 'Marcar como impulso',
        onclick: () => { S.cfg.rev[t.id] = t.impulso ? 'nao' : 'sim'; saveCfg(); render(); }}, t.impulso ? 'Impulso' : 'Não');
    }
    return h('tr', null, h('td', null, mlabel(t.mes)), h('td', null, t.dia), h('td', null, t.nome, t.parcela ? h('span', {class: 'sm mut'}, ' ' + t.parcela) : ''),
      h('td', {class: 'r' + (t.valor < 0 ? ' ok' : '')}, brl(t.valor, 2)), h('td', null, cat));
  }));
}

function renderFaturas() {
  const fs = [...S.faturas].sort((a, b) => (b.mes > a.mes) - (b.mes < a.mes));
  $('faturas').replaceChildren(...fs.map((f) => {
    const c = conferencia(f);
    const del = h('button', {class: 'btn ghost', type: 'button', style: 'min-height:36px;padding:4px 10px', onclick: async () => {
      try { await store.del(f.id); S.faturas = S.faturas.filter((x) => x.id !== f.id); render(); } catch (e) { erro('Não consegui apagar essa fatura agora.'); } }}, 'Apagar');
    return h('tr', null, h('td', null, mlabel(f.mes)), h('td', null, `${f.banco}${f.bandeira ? ' ' + f.bandeira : ''}${f.final ? ' · final ' + f.final : ''}`), h('td', {class: 'r'}, f.l.length),
      h('td', {class: 'r'}, c.total == null ? '—' : brl(c.total, 2)), h('td', {class: 'r'}, brl(c.soma, 2)),
      h('td', null, h('span', {class: 'st ' + (c.ok ? 'ok' : 'warn')}, c.ok ? 'confere' : c.txt)), h('td', null, del));
  }));
}

// ---------- fase 1: saúde do cartão, auditoria, quanto posso gastar, posso comprar?, oportunidades ----------
const IOF_MES = 0.0038 + 0.000082 * 30;   // IOF de financiamento: 0,38% + 0,0082% ao dia, por 30 dias
const TETO = 1;                            // juros e encargos do rotativo e do parcelamento limitados a 100% da dívida (Lei 14.690/2023)
const PESOS = {pagas: 30, juros: 20, renda: 20, parcelas: 15, limite: 10, tarifas: 5};
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const escala = (v, bom, ruim, peso) => peso * clamp((ruim - v) / (ruim - bom), 0, 1);
const pct = (v) => v == null || isNaN(v) ? '—' : v.toLocaleString('pt-BR', {maximumFractionDigits: 1}) + '%';
const addMes = (m, k) => { const d = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 1 + k, 1)); return d.toISOString().slice(0, 7); };
const cartaoDe = (f) => `${f.banco}${f.final ? ' ' + f.final : ''}`;
const RE_TARIFA = /\bIOF\b|ANUIDADE|CUSTO TRANS|TARIFA|AVAL(IA[ÇC][ÃA]O)? EMERG/i;
const RE_JUROS = /JUROS|MULTA|\bMORA\b|ENCARGO|ROTATIVO/i;

function analisarF1() {
  const fs = [...S.faturas].filter((f) => f.mes !== 'sem-data').sort((a, b) => (a.mes > b.mes) - (a.mes < b.mes));
  const porCartao = new Map(); fs.forEach((f) => { const k = cartaoDe(f); if (!porCartao.has(k)) porCartao.set(k, []); porCartao.get(k).push(f); });
  const hoje = new Date().toISOString().slice(0, 10);
  // each bill: what was paid shows up in the next bill of the same card
  const faturas = [];
  for (const [cartao, lista] of porCartao) lista.forEach((f, i) => {
    const r = f.r || {}, prox = lista[i + 1], total = r.total_fatura != null ? r.total_fatura : f.total;
    let pago = null, status;
    if (prox && prox.r && prox.r.pagamentos != null) {
      pago = prox.r.pagamentos;
      status = total == null ? 'Sem dados' : pago >= total - 1 ? 'Paga inteira' : r.minimo != null && pago >= r.minimo - 1 ? 'Paga em parte' : pago > 0 ? 'Abaixo do mínimo' : 'Não paga';
    } else status = !prox ? (f.venc && f.venc >= hoje ? 'A vencer' : 'Sem confirmação') : 'Sem dados';
    const rot = r.juros_rotativo_am, aberto = total != null && r.minimo != null ? total - r.minimo : null;
    const custoMin = r.encargos_minimo != null ? r.encargos_minimo : aberto != null && rot != null ? aberto * rot / 100 + aberto * IOF_MES : null;
    faturas.push({id: f.id, cartao, mes: f.mes, venc: f.venc, total, minimo: r.minimo, pago, status, rot, parc: r.juros_parcelamento_am,
      custoMin, limite: r.limite_total, usado: r.limite_usado});
  });
  faturas.sort((a, b) => (b.mes > a.mes) - (b.mes < a.mes) || (a.cartao > b.cartao) - (a.cartao < b.cartao));
  // installments still to come, from each card's latest bill
  const futuras = new Map();
  for (const [, lista] of porCartao) {
    const ult = lista[lista.length - 1];
    ult.l.forEach((x) => {
      if (x[4] !== 'c' || !/^\d+\/\d+$/.test(x[3] || '')) return;
      const [n, N] = x[3].split('/').map(Number);
      for (let j = 1; j <= N - n; j++) { const m = addMes(ult.mes, j); futuras.set(m, (futuras.get(m) || 0) + x[2]); }
    });
  }
  const meses12 = A.meses.length ? Array.from({length: 12}, (_, k) => addMes(A.meses[A.meses.length - 1], k + 1)) : [];
  const parcelas = meses12.map((m) => ({mes: m, valor: futuras.get(m) || 0}));
  const parcProx = parcelas.length ? parcelas[0].valor : 0;
  // costs of having the cards
  const tarifas = A.compras.filter((t) => RE_TARIFA.test(t.nome)), juros = A.compras.filter((t) => RE_JUROS.test(t.nome) && !RE_TARIFA.test(t.nome));
  const totTarifas = sum(tarifas, (t) => t.valor), totJuros = sum(juros, (t) => t.valor);
  // how much can I spend
  const P = S.cfg.perfil || {}, renda = +P.renda > 0 ? +P.renda : null, comp = +P.compromissos || 0, metaG = +P.meta || 0;
  const assin = sum(A.subs.filter((s) => s.ativa), (s) => s.mensal);
  const teto = renda ? renda - comp - metaG : null, disp = renda ? teto - parcProx - assin : null;
  // health score 0-100
  const conf = faturas.filter((f) => f.pago != null).slice(0, 6);
  const inteiras = conf.filter((f) => f.status === 'Paga inteira').length;
  const ultLim = [...porCartao.keys()].map((k) => faturas.find((f) => f.cartao === k && f.limite)).filter(Boolean);
  const limTot = sum([...new Map(ultLim.map((f) => [`${f.cartao.split(' ')[0]}|${f.limite}`, f.limite])).values()]), limUso = limTot ? 100 * sum(ultLim, (f) => f.usado || 0) / limTot : null;
  const jurosPct = A.gasto > 0 ? 100 * totJuros / A.gasto : 0;
  const fatores = [
    {fator: 'Fatura paga inteira', peso: PESOS.pagas, pontos: conf.length ? PESOS.pagas * inteiras / conf.length : null, medida: conf.length ? `${inteiras} de ${conf.length} nas últimas faturas` : 'mande 2 meses seguidos do mesmo cartão'},
    {fator: 'Juros, multa e mora', peso: PESOS.juros, pontos: escala(jurosPct, 0, 5, PESOS.juros), medida: `${brl(totJuros, 2)} no período`},
    {fator: 'Fatura comparada à renda', peso: PESOS.renda, pontos: renda ? escala(100 * A.tipico / renda, 30, 60, PESOS.renda) : null, medida: renda ? `mês típico = ${pct(100 * A.tipico / renda)} da renda` : 'informe a renda'},
    {fator: 'Parcelas futuras', peso: PESOS.parcelas, pontos: renda ? escala(100 * parcProx / renda, 10, 40, PESOS.parcelas) : null, medida: renda ? `próxima fatura = ${pct(100 * parcProx / renda)} da renda` : 'informe a renda'},
    {fator: 'Uso do limite', peso: PESOS.limite, pontos: limUso == null ? null : escala(limUso, 30, 90, PESOS.limite), medida: limUso == null ? 'a fatura não informou o limite' : `${pct(limUso)} do limite`},
    {fator: 'Tarifas evitáveis', peso: PESOS.tarifas, pontos: escala(totTarifas, 100, 1000, PESOS.tarifas), medida: `${brl(totTarifas, 2)} no período`}];
  const okF = fatores.filter((f) => f.pontos != null), nota = okF.length ? Math.round(100 * sum(okF, (f) => f.pontos) / sum(okF, (f) => f.peso)) : null;
  // audit
  const alertas = [], checks = [];
  const add = (chk, a) => alertas.push({id: `${chk}-${slug(a.titulo)}`.slice(0, 80), verificacao: chk, ...a});
  const naoConf = S.faturas.filter((f) => !conferencia(f).ok);
  naoConf.forEach((f) => add('Total da fatura', {tipo: 'Alerta', titulo: `${cartaoDe(f)}, fatura ${mlabel(f.mes)}: soma diferente do total`, porque: `A soma dos lançamentos tem ${conferencia(f).txt}.`, evid: [`total impresso: ${brl(conferencia(f).total, 2)}`, `soma do Raio: ${brl(conferencia(f).soma, 2)}`], valor: 0, conf: 'Média', acao: 'Envie a fatura de novo ou confira no PDF.'}));
  const dup = new Map();
  A.compras.filter((t) => !t.parcela).forEach((t) => { const k = `${t.cartao}|${t.nome}|${t.valor}|${t.mes}`; if (!dup.has(k)) dup.set(k, []); dup.get(k).push(t); });
  for (const v of dup.values()) {
    if (v.length < 2 || v[0].assin) continue;
    const dias = v.map((t) => +t.dia.slice(0, 2));
    if (Math.max(...dias) - Math.min(...dias) > 2) continue;
    add('Cobrança duplicada', {tipo: 'Alerta', titulo: `${v[0].nome}: ${v.length} cobranças de ${brl(v[0].valor, 2)}`, porque: 'Mesmo valor e mesma loja em até 2 dias, sem ser parcela.', evid: v.map((t) => `${t.dia} ${t.nome} ${brl(t.valor, 2)}`), valor: v[0].valor * (v.length - 1), conf: v[0].valor >= 50 ? 'Média' : 'Baixa', acao: 'Confira se foram compras diferentes. Se não reconhecer, peça o estorno ao banco.', cartao: v[0].cartao, mes: v[0].mes});
  }
  const grandes = A.compras.filter((t) => (t.parcela ? /^1\//.test(t.parcela) : t.valor >= 1000)).map((t) => ({...t, cheio: t.parcela ? t.valor * +t.parcela.split('/')[1] : t.valor})).filter((t) => t.cheio >= 1000);
  grandes.forEach((a, i) => grandes.slice(i + 1).forEach((b) => {
    if (a.cartao === b.cartao || a.nome.replace(/[^A-Z]/gi, '').slice(0, 8).toUpperCase() !== b.nome.replace(/[^A-Z]/gi, '').slice(0, 8).toUpperCase()) return;
    if (Math.abs(a.cheio - b.cheio) / Math.max(a.cheio, b.cheio) > 0.01) return;
    const dm = Math.abs((+a.mes.slice(0, 4) * 12 + +a.mes.slice(5, 7)) - (+b.mes.slice(0, 4) * 12 + +b.mes.slice(5, 7)));
    if (dm > 1 || (a.assin && b.assin)) return;   // far apart in time, or a subscription billed on two cards (that is 'Serviço em dobro')
    add('Mesma compra em dois cartões', {tipo: 'Alerta', titulo: `${a.nome}: quase o mesmo valor em dois cartões`, porque: `${brl(a.cheio, 2)} no ${a.cartao} e ${brl(b.cheio, 2)} no ${b.cartao}. Podem ser duas compras diferentes ou a mesma cobrada duas vezes.`, evid: [`${a.cartao} · fatura ${mlabel(a.mes)}`, `${b.cartao} · fatura ${mlabel(b.mes)}`], valor: Math.min(a.cheio, b.cheio), conf: 'Média', acao: 'Confira os pedidos. Se for a mesma compra, peça o estorno ao banco do cartão com a cobrança a mais.', cartao: a.cartao, mes: a.mes});
  }));
  const vistos = new Set(), medC = new Map();
  for (const c of new Set(A.compras.map((t) => t.cat))) medC.set(c, median(A.compras.filter((t) => t.cat === c).map((t) => t.valor)));
  const novos = [];
  [...A.compras].sort((a, b) => (a.mes > b.mes) - (a.mes < b.mes)).forEach((t) => { if (!vistos.has(t.nome) && !t.parcela && t.valor >= 1000 && t.valor < GRANDE && t.valor >= 3 * medC.get(t.cat)) novos.push(t); vistos.add(t.nome); });
  novos.sort((a, b) => b.valor - a.valor).slice(0, 5).forEach((t) => add('Fora do seu padrão', {tipo: 'Para conferir', titulo: `${t.nome}: ${brl(t.valor, 2)} numa loja nova`, porque: `Primeira compra nessa loja e ${Math.round(t.valor / medC.get(t.cat))}× o valor típico da categoria.`, evid: [`${t.dia} · ${t.cat}`], valor: 0, conf: 'Baixa', acao: 'Só confirme que foi você.', cartao: t.cartao, mes: t.mes}));
  const ser = new Map();
  A.compras.filter((t) => /^\d+\/\d+$/.test(t.parcela || '')).forEach((t) => { const k = `${t.cartao}|${t.nome}|${t.parcela.split('/')[1]}|${Math.round(t.valor)}`; if (!ser.has(k)) ser.set(k, []); ser.get(k).push(t); });
  for (const v of ser.values()) {
    const ns = v.map((t) => +t.parcela.split('/')[0]), N = +v[0].parcela.split('/')[1];
    if (ns.some((n) => n > N) || new Set(ns).size < ns.length) add('Parcela depois do fim', {tipo: 'Alerta', titulo: `${v[0].nome}: parcela repetida ou além do total`, porque: 'O mesmo número de parcela apareceu duas vezes ou passou do total.', evid: v.map((t) => `fatura ${mlabel(t.mes)} · ${t.parcela} ${brl(t.valor, 2)}`), valor: v[0].valor, conf: 'Alta', acao: 'Peça o estorno da parcela a mais.', cartao: v[0].cartao, mes: v[0].mes});
  }
  // a refund that matches no purchase of the same store, while a bigger purchase exists, may be a partial refund
  A.tx.filter((t) => t.tipo === 'e' && -t.valor >= 100).forEach((t) => {
    const raiz = t.nome.replace(/^(CANCELAMENTO|CR[ÉE]DITO GERADO|ESTORNO)\s*-?\s*/i, '').replace(/[^A-Z]/gi, '').slice(0, 8).toUpperCase();
    const mesmas = A.compras.filter((p) => p.cartao === t.cartao && p.nome.replace(/[^A-Z]/gi, '').slice(0, 8).toUpperCase() === raiz);
    const v = -t.valor, cheio = (p) => p.valor * (/^\d+\/\d+$/.test(p.parcela || '') ? +p.parcela.split('/')[1] : 1);
    if (!mesmas.length || mesmas.some((p) => Math.abs(p.valor - v) < 0.05 || Math.abs(cheio(p) - v) < 0.05) || !mesmas.some((p) => cheio(p) > v)) return;
    const maior = mesmas.reduce((m, p) => (cheio(p) > cheio(m) ? p : m));
    add('Reembolso parcial', {tipo: 'Para conferir', titulo: `${t.nome}: estorno de ${brl(v, 2)} sem compra do mesmo valor`, porque: 'O crédito não bate com nenhuma compra dessa loja: pode ser reembolso de parte de uma compra.', evid: [`fatura ${mlabel(t.mes)} · crédito ${brl(v, 2)}`, `maior compra da loja: ${brl(cheio(maior), 2)} · fatura ${mlabel(maior.mes)}`], valor: 0, conf: 'Baixa', acao: 'Confira se o valor devolvido era o combinado.', cartao: t.cartao, mes: t.mes});
  });
  juros.forEach((t) => add('Juros, multa e mora', {tipo: 'Custo', titulo: `${t.nome}: ${brl(t.valor, 2)}`, porque: 'Encargo cobrado por atraso, rotativo ou parcelamento da fatura.', evid: [`fatura ${mlabel(t.mes)} · ${t.cartao}`], valor: t.valor, conf: 'Alta', acao: 'Use o simulador abaixo e o plano de saída para parar de pagar juros.', cartao: t.cartao, mes: t.mes}));
  const anuid = tarifas.filter((t) => /ANUIDADE|TARIFA|EMERG/i.test(t.nome));
  anuid.forEach((t) => add('Anuidade e tarifas', {tipo: 'Custo', titulo: `${t.nome}: ${brl(t.valor, 2)}`, porque: 'Tarifa cobrada pelo emissor do cartão.', evid: [`fatura ${mlabel(t.mes)} · ${t.cartao}`], valor: t.valor, conf: 'Alta', acao: 'Peça isenção da anuidade ou troque por um cartão sem anuidade.', cartao: t.cartao, mes: t.mes}));
  const iof = tarifas.filter((t) => /IOF|CUSTO TRANS/i.test(t.nome));
  if (iof.length) add('IOF e compras no exterior', {tipo: 'Custo', titulo: `${brl(sum(iof, (t) => t.valor), 2)} de IOF e custo de compras no exterior`, porque: `${iof.length} lançamentos de IOF e custo de transação.`, evid: iof.slice(-3).map((t) => `fatura ${mlabel(t.mes)} · ${t.nome} ${brl(t.valor, 2)}`), valor: sum(iof, (t) => t.valor), conf: 'Alta', acao: 'Pague compras e assinaturas em dólar num cartão sem IOF, ou troque para o plano em reais.'});
  // Apple groups several subscriptions in one line, so its price moves don't mean a price rise
  A.subs.filter((s) => s.ativa && !/apple/i.test(s.nome)).forEach((s) => {
    const ts = A.compras.filter((t) => t.assin && t.assin.trim().toLowerCase() === s.nome.trim().toLowerCase()).sort((a, b) => (a.mes > b.mes) - (a.mes < b.mes));
    if (ts.length < 3) return;
    const ant = median(ts.slice(0, -1).map((t) => t.valor)), ult = ts[ts.length - 1].valor;
    if (ult > ant * 1.05 && ult - ant >= 2) add('Assinatura com aumento', {tipo: 'Custo', titulo: `${s.nome}: de ${brl(ant, 2)} para ${brl(ult, 2)}`, porque: 'A última cobrança ficou mais cara que as anteriores: pode ser reajuste ou troca de plano.', evid: ts.slice(-3).map((t) => `fatura ${mlabel(t.mes)} · ${brl(t.valor, 2)}`), valor: (ult - ant) * 12, conf: 'Alta', acao: 'Confira se ainda usa esse plano ou se há opção anual mais barata.', cartao: ts[ts.length - 1].cartao});
    // same service, same amount, charged twice within 5 days, more than once (a late and an early charge can share a bill: that is not double)
    const dd = (t) => { const [d, m] = t.dia.split('/').map(Number); const y = +t.mes.slice(0, 4) - (m > +t.mes.slice(5, 7) ? 1 : 0); return Date.UTC(y, m - 1, d) / 864e5; };
    const ord2 = ts.filter((t) => !t.parcela && /^\d{2}\/\d{2}/.test(t.dia)).sort((a, b) => dd(a) - dd(b));
    const porMesSub = new Map();
    ord2.forEach((t, i) => { const p = ord2[i - 1]; if (p && p.valor === t.valor && dd(t) - dd(p) <= 5) { const k = `${t.mes}|${t.valor}`; porMesSub.set(k, (porMesSub.get(k) || 1) + 1); } });
    if (porMesSub.size >= 2) add('Serviço em dobro', {tipo: 'Para conferir', titulo: `${s.nome}: cobrança repetida no mesmo mês`, porque: 'O mesmo serviço, com o mesmo valor, apareceu duas vezes na mesma fatura em mais de um mês.', evid: [...porMesSub.entries()].filter(([, n]) => n > 1).slice(-3).map(([k, n]) => `fatura ${mlabel(k.split('|')[0])} · ${n} cobranças de ${brl(+k.split('|')[1], 2)}`), valor: s.mensal * 6, conf: 'Baixa', acao: 'Se são duas assinaturas, confira se usa as duas.'});
  });
  const nomes = ['Total da fatura', 'Cobrança duplicada', 'Mesma compra em dois cartões', 'Fora do seu padrão', 'Compra cancelada ainda cobrada', 'Estorno pendente', 'Reembolso parcial', 'Parcela depois do fim', 'Juros, multa e mora', 'Anuidade e tarifas', 'IOF e compras no exterior', 'Spread cambial', 'Assinatura com aumento', 'Serviço em dobro'];
  nomes.forEach((n) => {
    const qtd = alertas.filter((a) => a.verificacao === n).length;
    const sit = ['Compra cancelada ainda cobrada', 'Estorno pendente'].includes(n) ? 'Aguarda você' : n === 'Spread cambial' ? 'Não verificado' : qtd ? 'Ver alertas' : 'Tudo certo';
    checks.push({n, sit, qtd});
  });
  alertas.forEach((a) => { a.status = S.cfg.alertas[a.id] || 'Novo'; });
  const ord = {Alerta: 0, Custo: 1, 'Para conferir': 2};
  alertas.sort((a, b) => (a.status === 'Novo' ? 0 : 1) - (b.status === 'Novo' ? 0 : 1) || ord[a.tipo] - ord[b.tipo] || b.valor - a.valor);
  // opportunities
  const ops = alertas.filter((a) => a.valor > 0 && !['Está certo', 'Descartado'].includes(a.status) && a.verificacao !== 'Fora do seu padrão' && a.verificacao !== 'Total da fatura')
    .map((a) => ({id: 'al-' + a.id, titulo: a.titulo, tipo: {Alerta: 'Dinheiro que pode voltar', Custo: 'Custo que pode ser evitado', 'Para conferir': 'Assinatura para revisar'}[a.tipo], valor: a.valor,
      natureza: a.tipo === 'Alerta' ? 'uma vez' : a.verificacao === 'Juros, multa e mora' || a.verificacao === 'Anuidade e tarifas' ? 'no período' : 'por ano', acao: a.acao}));
  if (A.eco > 0) ops.push({id: 'metas', titulo: 'Ficar dentro das metas que você definiu', tipo: 'Despesa que pode ser reduzida', valor: A.eco * 12, natureza: 'por ano', acao: 'Ajuste as metas e acompanhe mês a mês.'});
  const subsAt = A.subs.filter((s) => s.ativa);
  if (subsAt.length >= 5) ops.push({id: 'assinaturas', titulo: `${subsAt.length} assinaturas ativas`, tipo: 'Assinatura para revisar', valor: sum(subsAt, (s) => s.mensal) * 12, natureza: 'por ano', acao: 'Cancele as que não usou no último mês.'});
  ops.forEach((o) => { o.status = S.cfg.oport[o.id] || 'Aberta'; });
  ops.sort((a, b) => b.valor - a.valor);
  const vivas = ops.filter((o) => ['Aberta', 'Em andamento'].includes(o.status));
  return {faturas, parcelas, parcProx, tarifas: totTarifas, juros: totJuros, renda, comp, metaG, assin, teto, disp, fatores, nota, alertas, checks, ops,
    potencial: sum(vivas.filter((o) => o.natureza === 'por ano'), (o) => o.valor), recuperar: sum(vivas.filter((o) => o.natureza === 'uma vez'), (o) => o.valor),
    realizada: sum(ops.filter((o) => o.status === 'Resolvida' && o.natureza === 'por ano'), (o) => o.valor),
    proxVenc: faturas.filter((f) => f.status === 'A vencer').sort((a, b) => (a.venc > b.venc) - (a.venc < b.venc))};
}

let B = null, sim = {id: '', pago: null, n: 12}, compra = {valor: 5000, n: 10, juros: 0, desconto: 0}, filtroAl = 'Novos';
const pill = (txt, cls) => h('span', {class: 'st ' + cls}, txt);
const linhaG = (rot, v, cls) => h('div', {class: 'g-linha ' + (cls || '')}, h('span', null, rot), h('b', {class: 'num'}, v));
const numIn = (val, aria, step, onchange) => { const i = h('input', {class: 'metain', type: 'number', min: '0', step: step || '100', inputmode: 'decimal', 'aria-label': aria}); if (val != null && val !== '') i.value = String(val); i.addEventListener('change', () => onchange(i.value.trim())); return i; };

function renderF1() {
  B = analisarF1();
  // today
  const pv = B.proxVenc, pvTot = sum(pv, (f) => f.total), pvMin = sum(pv, (f) => f.minimo);
  const cards = [
    ['Quanto posso gastar', B.disp == null ? 'Informe a renda' : brl(B.disp), B.disp == null ? 'na seção Quanto posso gastar' : `por mês · ${brl(Math.max(0, B.disp) / 30)} por dia`, B.disp == null ? 'mut' : B.disp < 0 ? 'bad' : 'ok', '#f1-gastar'],
    ['Próximo vencimento', pv.length ? brl(pvTot) : '—', pv.length ? `${pv[0].venc ? pv[0].venc.split('-').reverse().join('/') : ''} · mínimo ${brl(pvMin)}; pague o total` : 'mande a fatura mais recente', '', '#f1-saude'],
    ['Saúde do cartão', B.nota == null ? '—' : `${B.nota} de 100`, B.nota == null ? '' : B.nota >= 80 ? 'Saudável' : B.nota >= 60 ? 'Atenção' : 'Em risco', B.nota == null ? '' : B.nota >= 80 ? 'ok' : B.nota >= 60 ? 'warn' : 'bad', '#f1-saude'],
    ['Para conferir na auditoria', brl(B.recuperar), `${B.alertas.filter((a) => a.status === 'Novo').length} alertas novos`, B.recuperar > 0 ? 'bad' : '', '#f1-auditoria'],
    ['Economia potencial', brl(B.potencial), 'por ano, nas oportunidades abertas', 'ok', '#f1-oport'],
    ['Economia realizada', brl(B.realizada), 'por ano, no que você marcou como resolvido', 'ok', '#f1-oport']];
  $('f1-hoje').replaceChildren(...cards.map(([l, v, s, c, href]) => h('a', {class: 'kpi f1-kpi', href}, h('div', {class: 'l'}, l), h('div', {class: 'v ' + c}, v), h('div', {class: 'l'}, s))));
  // health
  $('f1-nota').replaceChildren(h('div', {class: 'nota-v ' + (B.nota >= 80 ? 'ok' : B.nota >= 60 ? 'warn' : 'bad')}, B.nota == null ? '—' : String(B.nota)), h('div', {class: 'sm mut'}, 'de 100'));
  $('f1-fatores').replaceChildren(...B.fatores.map((f) => {
    const r = f.pontos == null ? null : f.pontos / f.peso;
    return h('div', {class: 'fat' + (f.pontos == null ? ' off' : '')}, h('div', {class: 'fat-top'}, h('b', null, f.fator), h('span', {class: 'num'}, f.pontos == null ? `— de ${f.peso}` : `${Math.round(f.pontos)} de ${f.peso}`)),
      h('div', {class: 'fat-tr'}, h('i', {style: `width:${r == null ? 0 : 100 * r}%;background:${r == null ? 'transparent' : r >= 0.8 ? 'var(--ok)' : r >= 0.5 ? 'var(--warn)' : 'var(--bad)'}`})), h('div', {class: 'sm mut'}, f.medida));
  }));
  const stc = {'Paga inteira': 'ok', 'A vencer': 'warn', 'Paga em parte': 'warn', 'Abaixo do mínimo': 'bad', 'Não paga': 'bad'};
  $('f1-faturas').replaceChildren(...B.faturas.map((f) => h('tr', null, h('td', {'data-l': 'Fatura'}, mlabel(f.mes)), h('td', {'data-l': 'Cartão'}, f.cartao),
    h('td', {class: 'r', 'data-l': 'Total'}, brl(f.total, 2)), h('td', {class: 'r', 'data-l': 'Mínimo'}, brl(f.minimo, 2)), h('td', {class: 'r', 'data-l': 'Pago'}, f.pago == null ? '—' : brl(f.pago, 2)),
    h('td', {'data-l': 'Situação'}, pill(f.status, stc[f.status] || 'mut')), h('td', {class: 'r bad', 'data-l': 'Só o mínimo custaria'}, f.custoMin == null ? '—' : brl(f.custoMin, 2)))));
  $('f1-sem-resumo').hidden = !S.faturas.some((f) => !f.r || f.r.minimo == null);
  renderSim(); renderParcelas(); renderGastar(); renderCompra(); renderAuditoria(); renderOport();
}

function renderSim() {
  const lista = B.faturas.filter((f) => f.total != null && f.minimo != null && f.rot != null);
  const box = $('f1-sim');
  if (!lista.length) { box.replaceChildren(h('p', {class: 'sm mut'}, 'O simulador precisa do mínimo e das taxas da fatura. Envie as faturas de novo para o Raio ler o quadro de resumo.')); return; }
  const f = lista.find((x) => x.id === sim.id) || lista.find((x) => x.status === 'A vencer') || lista[0];
  const pago = sim.pago == null || sim.id !== f.id ? f.minimo : sim.pago, n = sim.n;
  const sel = h('select', {'aria-label': 'Fatura para simular'}, lista.map((x) => h('option', {value: x.id, selected: x.id === f.id ? '' : null}, `${mlabel(x.mes)} · ${x.cartao} · ${brl(x.total)}`)));
  sel.addEventListener('change', () => { sim = {...sim, id: sel.value, pago: null}; renderSim(); });
  const inp = numIn(Math.round(pago * 100) / 100, 'Quanto vai pagar agora', '50', (v) => { sim = {...sim, id: f.id, pago: +v || 0}; renderSim(); });
  const sn = h('select', {'aria-label': 'Parcelas'}, [3, 6, 10, 12, 18, 24].map((k) => h('option', {value: k, selected: k === n ? '' : null}, `${k} vezes`)));
  sn.addEventListener('change', () => { sim = {...sim, id: f.id, pago, n: +sn.value}; renderSim(); });
  const ab = Math.max(0, f.total - Math.min(f.total, pago)), cards = [h('div', {class: 'sim-card ok'}, h('div', {class: 'l'}, 'Pagar tudo'), h('div', {class: 'v'}, brl(f.total, 2)), h('div', {class: 'sm'}, 'R$ 0 de juros.'))];
  if (ab > 0.005) {
    const multa = Math.max(0, f.minimo - pago) * 0.03, j1 = ab * f.rot / 100, iof = ab * IOF_MES, i = (f.parc || f.rot) / 100;
    let parc = (ab + j1 + iof + multa) * i / (1 - Math.pow(1 + i, -n)), enc = parc * n - ab; const teto = enc > ab * TETO; if (teto) { enc = ab * TETO; parc = 2 * ab / n; }
    cards.push(h('div', {class: 'sim-card bad'}, h('div', {class: 'l'}, `Pagar ${brl(pago)} e parcelar o resto`), h('div', {class: 'v'}, '+ ' + brl(enc, 2)),
      h('div', {class: 'sm'}, `Ficam ${brl(ab, 2)} em aberto: ${brl(j1, 2)} de juros do rotativo (${pct(f.rot)} ao mês) e ${brl(iof, 2)} de IOF no 1º mês${multa ? `, mais ${brl(multa, 2)} de multa e mora` : ''}. Depois, ${n} parcelas de ${brl(parc, 2)}${f.parc ? ` a ${pct(f.parc)} ao mês` : ''}.${teto ? ' Parou no teto legal de 100%.' : ''}`)));
  }
  box.replaceChildren(h('div', {class: 'sim-ctl'}, h('label', null, h('span', {class: 'sm mut'}, 'Fatura'), sel), h('label', null, h('span', {class: 'sm mut'}, 'Quanto vai pagar agora (R$)'), inp), h('label', null, h('span', {class: 'sm mut'}, 'Parcelar o resto em'), sn),
    h('div', {class: 'quick'}, ...[['Só o mínimo', f.minimo], ['Metade', f.total / 2], ['Tudo', f.total]].map(([t, v]) => h('button', {class: 'btn' + (Math.abs(v - pago) < 0.01 ? ' sel' : ''), type: 'button', onclick: () => { sim = {...sim, id: f.id, pago: Math.round(v * 100) / 100}; renderSim(); }}, t)))),
  h('div', {class: 'sim-res'}, ...cards));
}

function barras(box, rows, extra) {
  const max = Math.max(...rows.map((r) => r.valor + (extra ? extra(r) : 0)), 1);
  box.replaceChildren(...rows.map((r) => h('div', {class: 'row'}, h('span', {class: 'n'}, mlabel(r.mes)), h('span', {class: 'num'}, brl(r.valor + (extra ? extra(r) : 0))),
    h('span', {class: 't'}, h('i', {class: 'm', style: `width:${100 * r.valor / max}%`}), extra ? h('i', {style: `width:${100 * extra(r) / max}%;background:var(--pink)`}) : ''))));
}
function renderParcelas() {
  $('f1-parc-sub').textContent = B.parcelas.length ? `A próxima fatura já começa com ${brl(B.parcProx, 2)} em parcelas.` : '';
  barras($('f1-parc'), B.parcelas.filter((r, i) => r.valor > 0 || i < 6));
}

function renderGastar() {
  const salvar = (k) => (v) => { if (v === '' || !(+v > 0)) delete S.cfg.perfil[k]; else S.cfg.perfil[k] = Math.round(+v); saveCfg(); render(); };
  $('f1-gform').replaceChildren(
    h('label', {class: 'g-campo'}, h('span', null, 'Renda líquida por mês (R$)'), numIn(B.renda, 'Renda líquida', '100', salvar('renda')), h('span', {class: 'sm mut'}, 'O que cai na conta, já sem impostos.')),
    h('label', {class: 'g-campo'}, h('span', null, 'Contas fora do cartão (R$)'), numIn(B.comp || '', 'Contas fora do cartão', '100', salvar('compromissos')), h('span', {class: 'sm mut'}, 'Aluguel, escola, boletos.')),
    h('label', {class: 'g-campo'}, h('span', null, 'Quanto quer guardar por mês (R$)'), numIn(B.metaG || '', 'Quanto quer guardar', '100', salvar('meta')), h('span', {class: 'sm mut'}, 'Sai antes de tudo, como uma conta.')));
  const c = $('f1-gconta');
  if (B.renda == null) { c.replaceChildren(h('p', {class: 'sm mut'}, 'Com a renda, o Raio mostra quanto sobra para gastar no cartão depois das parcelas e assinaturas.'), linhaG('Parcelas na próxima fatura', brl(B.parcProx, 2)), linhaG('Assinaturas por mês', brl(B.assin, 2))); return; }
  c.replaceChildren(linhaG('Renda líquida', brl(B.renda, 2)), linhaG('− contas fora do cartão', brl(B.comp, 2)), linhaG('− quanto quer guardar', brl(B.metaG, 2)), linhaG('= teto da fatura', brl(B.teto, 2), 'sub'),
    linhaG('− parcelas na próxima fatura', brl(B.parcProx, 2)), linhaG('− assinaturas por mês', brl(B.assin, 2)), linhaG('= dá para gastar no mês', brl(B.disp, 2), 'tot ' + (B.disp < 0 ? 'bad' : 'ok')),
    linhaG('por semana · por dia', `${brl(Math.max(0, B.disp) / 30 * 7)} · ${brl(Math.max(0, B.disp) / 30)}`, 'sub'),
    h('p', {class: 'sm ' + (B.teto < A.tipico ? 'bad' : 'mut')}, B.teto < A.tipico ? `Seu mês típico no cartão (${brl(A.tipico)}) passa ${brl(A.tipico - B.teto)} do teto. As metas mostram onde cortar.` : `Seu mês típico no cartão (${brl(A.tipico)}) cabe no teto, com ${brl(B.teto - A.tipico)} de folga.`));
}

function renderCompra() {
  const set = (k) => (v) => { compra = {...compra, [k]: Math.max(0, +v || 0)}; renderCompra(); };
  const n = Math.max(1, Math.round(compra.n)), i = compra.juros / 100, parc = i > 0 ? compra.valor * i / (1 - Math.pow(1 + i, -n)) : compra.valor / n;
  const total = parc * n, vista = compra.valor * (1 - compra.desconto / 100);
  let ver, cls;
  if (B.disp == null) { ver = 'Informe a renda para o Raio dizer se cabe'; cls = ''; }
  else if (B.disp <= 0) { ver = 'Não cabe: o mês já fecha no vermelho'; cls = 'bad'; }
  else { const p = parc / B.disp; ver = p <= 0.1 ? 'Cabe com folga' : p <= 0.3 ? 'Cabe, mas aperta' : 'Não cabe sem cortar outros gastos'; cls = p <= 0.1 ? 'ok' : p <= 0.3 ? 'warn' : 'bad'; }
  const rows = B.parcelas.map((r, k) => ({...r, nova: k < n ? parc : 0}));
  const box = h('div', {class: 'rows'}); barras(box, rows, (r) => r.nova);
  $('f1-compra').replaceChildren(h('div', {class: 'sim-ctl'}, h('label', null, h('span', {class: 'sm mut'}, 'Valor da compra (R$)'), numIn(compra.valor, 'Valor da compra', '100', set('valor'))),
    h('label', null, h('span', {class: 'sm mut'}, 'Parcelas'), numIn(compra.n, 'Parcelas', '1', set('n'))), h('label', null, h('span', {class: 'sm mut'}, 'Juros ao mês, se tiver (%)'), numIn(compra.juros, 'Juros ao mês', '0.1', set('juros'))),
    h('label', null, h('span', {class: 'sm mut'}, 'Desconto à vista (%)'), numIn(compra.desconto, 'Desconto à vista', '1', set('desconto')))),
  h('div', {class: 'veredito ' + cls}, h('b', null, ver), h('span', {class: 'sm'}, `${n} parcelas de ${brl(parc, 2)}` + (B.disp > 0 ? `: ${pct(Math.round(1000 * parc / B.disp) / 10)} do que sobra por mês.` : '.'))),
  h('div', {class: 'sim-res'}, h('div', {class: 'sim-card'}, h('div', {class: 'l'}, 'Parcelado'), h('div', {class: 'v'}, brl(total, 2)), h('div', {class: 'sm'}, i > 0 ? `${brl(total - compra.valor, 2)} de juros` : 'sem juros')),
    h('div', {class: 'sim-card' + (total - vista > 0.5 ? ' ok' : '')}, h('div', {class: 'l'}, 'À vista'), h('div', {class: 'v'}, brl(vista, 2)), h('div', {class: 'sm'}, compra.desconto > 0 ? `economiza ${brl(total - vista, 2)}` : 'sem desconto informado'))),
  h('p', {class: 'sm mut'}, 'Próximas faturas: em cinza, parcelas já contratadas; em rosa, a compra nova.'), box);
}

function renderAuditoria() {
  const ok = B.checks.filter((c) => c.sit === 'Tudo certo').length;
  $('f1-aud-sub').textContent = `${ok} de ${B.checks.length} verificações sem nenhum problema. Um alerta é uma suspeita para você conferir, nunca uma acusação de fraude.`;
  const cls = {'Tudo certo': 'ok', 'Ver alertas': 'warn', 'Aguarda você': 'mut', 'Não verificado': 'mut'};
  $('f1-checks').replaceChildren(...B.checks.map((c) => h('div', {class: 'chk'}, h('span', null, c.n), pill(c.qtd ? `${c.qtd} ${c.qtd > 1 ? 'achados' : 'achado'}` : c.sit, cls[c.sit]))));
  document.querySelectorAll('#f1-alfiltro button').forEach((b) => b.classList.toggle('sel', b.dataset.f === filtroAl));
  const lista = B.alertas.filter((a) => filtroAl === 'Todos' || (filtroAl === 'Novos' ? a.status === 'Novo' : a.status === 'Vou contestar'));
  const conf = {Alta: 'bad', 'Média': 'warn', Baixa: 'mut'};
  $('f1-alertas').replaceChildren(...(lista.length ? lista.map((a) => {
    const marcar = (v) => () => { if (v) S.cfg.alertas[a.id] = v; else delete S.cfg.alertas[a.id]; saveCfg(); render(); };
    const card = h('article', {class: 'al-card'}, h('div', {class: 'tags'}, pill(a.tipo, a.tipo === 'Alerta' ? 'bad' : a.tipo === 'Custo' ? 'warn' : 'mut'), pill('Confiança ' + a.conf.toLowerCase(), conf[a.conf]),
      h('span', {class: 'sm mut'}, [a.verificacao, a.cartao, a.mes && 'fatura ' + mlabel(a.mes)].filter(Boolean).join(' · '))),
    h('div', {class: 'al-head'}, h('h3', null, a.titulo), a.valor > 0 ? h('b', {class: 'num ' + (a.tipo === 'Alerta' ? 'bad' : '')}, brl(a.valor, 2)) : ''),
    h('p', {class: 'sm'}, a.porque), h('ul', {class: 'ev'}, a.evid.map((e) => h('li', null, e))), h('p', {class: 'sm'}, h('b', null, 'O que fazer: '), a.acao),
    h('div', {class: 'acts'}, h('button', {class: 'btn no' + (a.status === 'Está certo' ? ' sel' : ''), type: 'button', onclick: marcar('Está certo')}, 'Está certo'),
      h('button', {class: 'btn y' + (a.status === 'Vou contestar' ? ' sel' : ''), type: 'button', onclick: marcar('Vou contestar')}, 'Vou contestar'),
      h('button', {class: 'btn ghost', type: 'button', onclick: marcar('Descartado')}, 'Descartar'), a.status !== 'Novo' ? h('button', {class: 'btn ghost', type: 'button', onclick: marcar(null)}, 'Desfazer') : ''));
    if (a.status === 'Vou contestar') {
      const txt = `Olá. No meu cartão ${a.cartao || ''}${a.mes ? ', fatura de ' + mlabel(a.mes) : ''}, encontrei o seguinte: ${a.titulo}. Lançamentos: ${a.evid.join('; ')}. Não reconheço a cobrança a mais e peço a análise e o estorno${a.valor > 0 ? ' de ' + brl(a.valor, 2) : ''}. Agradeço o retorno.`;
      const cp = h('button', {class: 'btn', type: 'button'}, 'Copiar texto para o banco');
      cp.addEventListener('click', async () => { try { await navigator.clipboard.writeText(txt); cp.textContent = 'Copiado'; } catch (e) { cp.textContent = 'Selecione o texto e copie'; } });
      card.append(h('div', {class: 'texto'}, h('span', {class: 'sm mut'}, 'Texto pronto para o chat ou a central do banco:'), h('p', {class: 'sm'}, txt), cp));
    }
    return card;
  }) : [h('p', {class: 'ok'}, filtroAl === 'Novos' ? 'Nenhum alerta novo. Tudo revisado.' : 'Nada aqui.')]));
}

function renderOport() {
  $('f1-op-pot').textContent = brl(B.potencial) + ' por ano';
  $('f1-op-sub').textContent = `${brl(B.recuperar)} em cobranças para conferir · realizada: ${brl(B.realizada)} por ano`;
  $('f1-ops').replaceChildren(...(B.ops.length ? B.ops.map((o) => {
    const sel = h('select', {'aria-label': 'Andamento de ' + o.titulo}, ['Aberta', 'Em andamento', 'Resolvida', 'Descartada'].map((s) => h('option', {value: s, selected: s === o.status ? '' : null}, s)));
    sel.addEventListener('change', () => { if (sel.value === 'Aberta') delete S.cfg.oport[o.id]; else S.cfg.oport[o.id] = sel.value; saveCfg(); render(); });
    return h('article', {class: 'al-card' + (o.status === 'Resolvida' ? ' feita' : o.status === 'Descartada' ? ' off' : '')}, h('div', {class: 'tags'}, pill(o.tipo, 'mut')),
      h('div', {class: 'al-head'}, h('h3', null, o.titulo), h('b', {class: 'num ok'}, brl(o.valor) + (o.natureza === 'por ano' ? '/ano' : ''))),
      h('div', {class: 'op-foot'}, h('span', {class: 'sm'}, h('b', null, 'O que fazer: '), o.acao), sel));
  }) : [h('p', {class: 'mut'}, 'Nenhuma oportunidade por enquanto.')]));
}
document.querySelectorAll('#f1-alfiltro button').forEach((b) => b.addEventListener('click', () => { filtroAl = b.dataset.f; renderAuditoria(); }));

// ---------- events ----------
const pick = () => $('arquivos').click();
$('btn-enviar').addEventListener('click', () => { window.scrollTo({top: 0, behavior: 'smooth'}); pick(); });
$('btn-mais').addEventListener('click', () => { window.scrollTo({top: 0, behavior: 'smooth'}); pick(); });
$('arquivos').addEventListener('change', (e) => { const f = e.target.files; if (f && f.length) processFiles(f); e.target.value = ''; });
const drop = $('drop');
// highlight while files are dragged anywhere over the page, and take a drop anywhere (the browser would open the PDF otherwise)
let arrastando = 0;
const temArquivo = (e) => e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files');
window.addEventListener('dragenter', (e) => { if (!temArquivo(e)) return; e.preventDefault(); arrastando++; drop.classList.add('over'); });
window.addEventListener('dragover', (e) => { if (!temArquivo(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
window.addEventListener('dragleave', (e) => { if (!temArquivo(e)) return; arrastando = Math.max(0, arrastando - 1); if (!arrastando) drop.classList.remove('over'); });
window.addEventListener('drop', (e) => {
  if (!temArquivo(e)) return; e.preventDefault(); arrastando = 0; drop.classList.remove('over');
  if (e.dataTransfer.files.length) { $('hero-title').scrollIntoView({behavior: 'smooth', block: 'start'}); processFiles(e.dataTransfer.files); }
});
$('busca').addEventListener('input', (e) => { S.filtro.q = e.target.value.trim(); renderTx(); });
$('f-cat').addEventListener('change', (e) => { S.filtro.cat = e.target.value; renderTx(); });
$('f-mes').addEventListener('change', (e) => { S.filtro.mes = e.target.value; renderTx(); });
// ---------- baixar o raio-x (as faturas somem no próximo envio) ----------
function baixarPlanilha() {
  if (!S.faturas.length) return;
  const A2 = analisar(), fat = new Map(S.faturas.map((f) => [f.id, f]));
  const q = (v) => { const t = String(v ?? ''); return /[";\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
  const n = (v) => (Math.round(v * 100) / 100).toFixed(2).replace('.', ',');
  const linhas = [['Fatura', 'Cartão', 'Data', 'Estabelecimento', 'Parcela', 'Tipo', 'Categoria', 'Valor (R$)']];
  for (const t of [...A2.tx].sort((a, b) => (a.mes > b.mes) - (a.mes < b.mes))) {
    const f = fat.get(t.fid);
    linhas.push([mlabel(t.mes), `${f.banco}${f.final ? ' final ' + f.final : ''}`, t.dia, t.nome, t.parcela, t.tipo === 'e' ? 'Estorno/crédito' : 'Compra', t.cat, n(t.valor)]);
  }
  linhas.push([], ['Resumo por categoria', '', '', '', '', '', 'Categoria', 'Total (R$)']);
  const m = new Map(); for (const t of A2.tx) m.set(t.cat, (m.get(t.cat) || 0) + t.valor);
  for (const [c, v] of [...m.entries()].sort((a, b) => b[1] - a[1])) linhas.push(['', '', '', '', '', '', c, n(v)]);
  linhas.push([], ['Faturas', 'Cartão', 'Vencimento', 'Total da fatura', 'Conferência']);
  for (const f of S.faturas) { const c = conferencia(f); linhas.push([mlabel(f.mes), `${f.banco}${f.final ? ' final ' + f.final : ''}`, f.venc ? f.venc.split('-').reverse().join('/') : '', c.total == null ? '' : n(c.total), c.txt]); }
  const blob = new Blob(['﻿' + linhas.map((l) => l.map(q).join(';')).join('\r\n')], {type: 'text/csv;charset=utf-8'});
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
  a.download = `raio-x-${new Date().toISOString().slice(0, 10)}.csv`; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
$('btn-planilha').addEventListener('click', baixarPlanilha);

// ---------- modo exemplo: 3 faturas inventadas, nada é salvo ----------
function faturasExemplo() {
  const C = (d, nome, v, cat, ass = '', par = '') => [d, nome, v, par, 'c', cat, ass];
  const fixos = (m) => [C(`05/${m}`, 'NETFLIX.COM', 44.90, 'Assinaturas e serviços digitais', 'Netflix'), C(`07/${m}`, 'SPOTIFY', 21.90, 'Assinaturas e serviços digitais', 'Spotify'),
    C(`10/${m}`, 'ACADEMIA CORPO LEVE', 119.90, 'Academia e esportes', 'Academia'), C(`12/${m}`, 'CLARO MOVEL', 69.99, 'Casa e utilidades', 'Claro'),
    C(`15/${m}`, 'LOJA EXEMPLO ELETRO', 250.00, 'Tecnologia e eletrônicos', '', `${({'09': 1, '10': 2, '11': 3})[m]}/6`)];
  const mes = {
    '09': [C('02/09', 'SUPERMERCADO BOM PRECO', 612.40, 'Mercado'), C('09/09', 'PADARIA PAO QUENTE', 38.50, 'Doces, cafés e sorvetes'), C('11/09', 'IFOOD *PIZZA DA PRACA', 89.90, 'Delivery'),
      C('14/09', 'POSTO ESTRELA', 230.00, 'Combustível e carro'), C('18/09', 'RESTAURANTE SABOR DA TERRA', 156.00, 'Restaurantes e bares'), C('21/09', 'FARMACIA SAUDE MAIS', 74.35, 'Saúde e farmácia'),
      C('25/09', 'LOJA MODA VIVA', 189.90, 'Moda e acessórios'), C('27/09', 'MARKETPLACE ONLINE', 129.00, 'Compras online'), C('28/09', 'UBER *TRIP', 32.80, 'Transporte')],
    '10': [C('01/10', 'SUPERMERCADO BOM PRECO', 588.10, 'Mercado'), C('04/10', 'IFOOD *SUSHI CENTRO', 132.00, 'Delivery'), C('06/10', 'IFOOD *HAMBURGUERIA', 64.50, 'Delivery'),
      C('13/10', 'POSTO ESTRELA', 210.00, 'Combustível e carro'), C('16/10', 'CINEMA SHOPPING', 72.00, 'Lazer e eventos'), C('19/10', 'CLINICA SORRISO', 350.00, 'Médicos e exames'),
      C('22/10', 'MARKETPLACE ONLINE', 249.90, 'Compras online'), C('24/10', 'CAFETERIA GRAO', 27.00, 'Doces, cafés e sorvetes'), ['26/10', 'MARKETPLACE ONLINE ESTORNO', 49.90, '', 'e', 'Compras online', '']],
    '11': [C('03/11', 'SUPERMERCADO BOM PRECO', 640.75, 'Mercado'), C('05/11', 'IFOOD *PIZZA DA PRACA', 92.90, 'Delivery'), C('08/11', 'TESTE VERIFICACAO', 1.00, 'Outros'),
      C('12/11', 'POSTO ESTRELA', 245.00, 'Combustível e carro'), C('15/11', 'BAR DO ENCONTRO', 118.00, 'Restaurantes e bares'), C('18/11', 'SALAO BELEZA PURA', 160.00, 'Beleza e bem-estar'),
      C('20/11', 'COMPANHIA AEREA VOE', 980.00, 'Viagens'), C('23/11', 'FARMACIA SAUDE MAIS', 58.20, 'Saúde e farmácia'), C('29/11', 'UBER *TRIP', 41.60, 'Transporte')]
  };
  return Object.entries(mes).map(([m, l]) => {
    const ls = fixos(m).concat(l).map((x) => [x[0], x[1], x[2], x[3], x[4], CATS.includes(x[5]) ? x[5] : 'Outros', x[6]]);
    const c = ls.filter((x) => x[4] === 'c').reduce((a, x) => a + x[2], 0), e = ls.filter((x) => x[4] === 'e').reduce((a, x) => a + x[2], 0);
    const tot = Math.round((c - e) * 100) / 100, venc = `2026-${m}-10`;
    return {id: `exemplo-${m}`, banco: 'Banco Exemplo', bandeira: 'Visa', ocr: false, final: '0000', venc, mes: venc.slice(0, 7), total: Math.round(c * 100) / 100, arquivo: 'exemplo.pdf',
      r: {total_fatura: tot, minimo: Math.round(tot * 15) / 100, pagamentos: tot, juros_rotativo_am: 12.9, juros_parcelamento_am: 6.5, parcelas_futuras: 750}, l: ls, em: '2026-12-14'};
  });
}
function entrarDemo() {
  if (S.busy) return;
  S.demo = true; S.real = {faturas: S.faturas, cfg: S.cfg}; S.faturas = faturasExemplo();
  S.cfg = {metas: {}, rev: {}, cat: {}, catLoja: {}, susp: {}, alertas: {}, oport: {}, perfil: {}}; S.filtro.mes = ''; S.ondeMes = '';
  fala('Este é um exemplo com dados inventados. Role a página para ver como fica o raio-x.'); render();
  $('painel').scrollIntoView({behavior: 'smooth'});
}
function sairDemo(rerender = true) {
  if (!S.demo) return;
  S.demo = false; S.faturas = S.real ? S.real.faturas : []; S.cfg = S.real ? S.real.cfg : S.cfg; S.real = null; S.filtro.mes = ''; S.ondeMes = '';
  if (rerender) { render(); window.scrollTo({top: 0, behavior: 'smooth'}); }
}
$('btn-demo').addEventListener('click', entrarDemo);
$('btn-demo-sair').addEventListener('click', () => sairDemo());
$('btn-pdf').addEventListener('click', () => { document.querySelectorAll('details').forEach((d) => d.open = true); window.print(); });
$('btn-apagar').addEventListener('click', () => { $('confirma').hidden = false; });
$('btn-apagar-nao').addEventListener('click', () => { $('confirma').hidden = true; });
$('btn-apagar-sim').addEventListener('click', async () => {
  $('btn-apagar-sim').disabled = true;
  try {
    for (const f of S.faturas) await store.del(f.id);
    await store.delCfg();
    S.faturas = []; S.cfg = {metas: {}, rev: {}, cat: {}, catLoja: {}, susp: {}, alertas: {}, oport: {}, perfil: {}}; $('confirma').hidden = true; $('jobs').replaceChildren();
    fala('Pronto, apaguei tudo. Quando quiser, é só mandar novas faturas.'); render();
  } catch (e) { erro('Não consegui apagar tudo agora. Tente de novo.'); }
  $('btn-apagar-sim').disabled = false;
});

load();
}
