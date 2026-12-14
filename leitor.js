/* Raio · leitura de faturas no navegador da própria pessoa.
   Nada é enviado para fora: o PDF é lido aqui mesmo com o pdf.js. */
(function (g) {
  'use strict';
  const AMT = '(\\d{1,3}(?:\\.\\d{3})*,\\d{2})';
  const num = (s) => +String(s).replace(/\./g, '').replace(',', '.');
  const r2 = (v) => Math.round(v * 100) / 100;
  const MES3 = {jan: 1, fev: 2, mar: 3, abr: 4, mai: 5, jun: 6, jul: 7, ago: 8, set: 9, out: 10, nov: 11, dez: 12};
  const MESN = {janeiro: 1, fevereiro: 2, 'março': 3, marco: 3, abril: 4, maio: 5, junho: 6, julho: 7, agosto: 8, setembro: 9, outubro: 10, novembro: 11, dezembro: 12};
  const p2 = (n) => String(n).padStart(2, '0');

  // ---------- texto com posição ----------
  const abertos = new WeakMap();
  async function abrirPdf(file) {
    if (abertos.has(file)) return abertos.get(file);
    const bytes = new Uint8Array(await file.arrayBuffer());
    let doc = null, senha;
    for (let tent = 0; tent < 4 && !doc; tent++) {
      try { doc = await g.pdfjsLib.getDocument({data: bytes.slice(), password: senha}).promise; }
      catch (e) {
        if (!e || e.name !== 'PasswordException') throw e;
        // fatura protegida (muitos bancos usam parte do CPF): a senha só abre o arquivo aqui, não é guardada
        senha = L.pedirSenha ? await L.pedirSenha(file.name, tent > 0) : null;
        if (!senha) throw {code: 'senha'};
      }
    }
    if (!doc) throw {code: 'senha'};
    abertos.set(file, doc);
    return doc;
  }
  async function lerPdf(file) {
    const doc = await abrirPdf(file);
    const pages = [];
    for (let p = 1; p <= doc.numPages; p++) {
      const pg = await doc.getPage(p), vp = pg.getViewport({scale: 1}), tc = await pg.getTextContent();
      pages.push({w: vp.width, h: vp.height, items: tc.items.filter((i) => i.str && i.str.trim()).map((i) => ({x: i.transform[4], y: i.transform[5], w: i.width, s: i.str}))});
    }
    return pages;
  }
  function linhas(items, x0 = -1e9, x1 = 1e9) {
    const m = new Map();
    for (const it of items) {
      if (it.x < x0 || it.x >= x1) continue;
      const k = Math.round(it.y / 3);
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(it);
    }
    return [...m.entries()].sort((a, b) => b[0] - a[0]).map(([k, its]) => {
      its.sort((a, b) => a.x - b.x);
      let s = '', end = null;
      for (const it of its) { if (end != null) s += it.x - end > 12 ? '   ' : (it.x - end > 1.5 ? ' ' : ''); s += it.s; end = it.x + it.w; }
      return {y: k, its, s: s.trim()};
    });
  }
 // o sinal de crédito ("-" ou "C") às vezes fica um pouco mais baixo que o valor: junta na linha do valor
  function ajustaSinais(items) {
    return items.map((it) => {
      if (!/^\s*[-C]\s*$/.test(it.s)) return it;
      const alvo = items.filter((o) => o !== it && o.x < it.x && it.x - (o.x + o.w) < 12 && Math.abs(o.y - it.y) < 4 && /\d,\d{2}$/.test(o.s)).sort((a, b) => Math.abs(a.y - it.y) - Math.abs(b.y - it.y))[0];
      return alvo ? {...it, y: alvo.y} : it;
    });
  }
  // colunas "US$"/"Cotação" ao lado da coluna "R$" (Santander, Banco do Brasil e outros): os números delas saem da linha
  function semColunasEstrangeiras(items) {
    const cab = (re) => items.filter((i) => re.test(i.s.trim()));
    const rs = cab(/^(valor\s*(em\s*)?)?(R\$|reais|BRL)(\s*\(?R\$\)?)?$|^valor\s+(em\s+)?reais$/i);
    const fora = cab(/^(valor\s*(em\s*)?)?(US\$|U\$|USD|d[óo]lar(es)?|moeda\s+(de\s+)?origem|valor\s+(na\s+)?moeda|cota[çc][ãa]o(\s+(do\s+)?d[óo]lar)?|c[âa]mbio)$/i);
    if (!rs.length || !fora.length) return items;
    const zonas = [];
    for (const f of fora) {
      const r = rs.filter((x) => Math.abs(x.y - f.y) < 6).sort((a, b) => Math.abs(a.x - f.x) - Math.abs(b.x - f.x))[0];
      if (r) zonas.push({fx: f.x + f.w / 2, rx: r.x + r.w / 2, y: f.y});
    }
    if (!zonas.length) return items;
    return items.filter((it) => {
      if (!/^[-+]?\s*(US\$|U\$|R\$)?\s*[-+]?\d{1,3}(\.\d{3})*,\d{2,6}\s*(-|[DC])?$/.test(it.s.trim())) return true;
      const cx = it.x + it.w / 2;
      return !zonas.some((z) => it.y < z.y && Math.abs(cx - z.fx) < Math.abs(cx - z.rx));
    });
  }
  // procura uma faixa vertical vazia no meio da página (fatura em duas colunas)
  function divisaoColunas(p) {
    // só olha as linhas que parecem lançamento (têm data e valor); cabeçalhos largos não contam
    const lin = linhas(p.items).filter((l) => datasNaLinha(l.s).length && valoresNoTrecho(l.s).length);
    const its = lin.flatMap((l) => l.its).filter((i) => i.w > 0);
    if (lin.length < 4) return null;
    let melhor = null;
    for (let x = Math.round(p.w * 0.3); x <= Math.round(p.w * 0.72); x += 2) {
      const cruza = its.filter((i) => i.x - 6 < x && i.x + i.w + 6 > x).length;
      const esq = its.filter((i) => i.x + i.w <= x).length, dir = its.filter((i) => i.x >= x).length;
      if (esq < 6 || dir < 6) continue;
      if (!melhor || cruza < melhor.cruza || (cruza === melhor.cruza && Math.abs(x - p.w / 2) < Math.abs(melhor.x - p.w / 2))) melhor = {x, cruza};
    }
    return melhor && melhor.cruza <= Math.max(1, its.length * 0.02) ? melhor.x : null;
  }
  const textoPaginas = (pages) => pages.map((p) => linhas(p.items).map((l) => l.s).join('\n'));
  const pega = (re, t) => { const m = t.match(re); return m ? m[1] : null; };
  const pegaNum = (re, t) => { const v = pega(re, t); return v == null ? null : num(v); };
  // valor na mesma altura, à direita de um rótulo (o PDF separa rótulo e número)
  function aoLado(pages, rotulo, valor) {
    const vre = new RegExp(valor);
    for (const p of pages) for (const it of p.items) {
      if (!rotulo.test(it.s)) continue;
      const viz = p.items.filter((o) => o !== it && Math.abs(o.y - it.y) < 3 && o.x > it.x).sort((a, b) => a.x - b.x);
      for (const o of viz) { const m = o.s.match(vre); if (m) return num(m[1]); }
    }
    return null;
  }

  // ---------- categorias (regras gerais, sem nomes de ninguém) ----------
  const REGRAS = [
    ['Tarifas e IOF', /\bIOF\b|CUSTO TRANS|ANUIDADE|TARIFA|MENSALIDADE DO CART|SEGURO FATURA|JUROS|MULTA|ENCARGOS/],
    ['Assinaturas e serviços digitais', /NETFLIX|SPOTIFY|DEEZER|GLOBOPLAY|PRODUTOS GLOBO|AMAZON PRIME|PRIME VIDEO|AMAZONPRIME|KINDLE|APPLE\.?COM|APPLECOMBILL|ICLOUD|GOOGLE ONE|GOOGLE STORAGE|YOUTUBE|YOUTUB|OPENAI|CHATGPT|CLAUDE|ANTHROPIC|HBO ?MAX|MAX\.COM|DISNEY|PARAMOUNT|STAR\+|CRUNCHYROLL|DAZN|MELIMAIS|MICROSOFT|XBOX|PLAYSTATION|STEAM|NINTENDO|ADOBE|CANVA|DROPBOX|NOTION|DUOLINGO|TINDER|LINKEDIN|UMBRELLA|DL\*GOOGLE|GOOGLE \*/],
    ['Investimentos e cripto', /BINANCE|MERCADO BITCOIN|MOONPAY|COINBASE|CRIPTO|CRYPTO|FOXBIT|NOVADAX/],
    ['Educação e cursos', /HOTMART|EDUZZ|KIWIFY|UDEMY|COURSERA|ALURA|ESCOLA|COLEGIO|FACULDADE|UNIVERSIDADE|CURSO|LIVRARIA|SARAIVA|AMAZON KINDLE/],
    ['Viagens', /LATAM|GOL LINHAS|GOLLINHAS|AZUL LINHAS|VOEAZUL|TAP AIR|AMERICAN AIR|UNITED AIR|DELTA AIR|AIR FRANCE|KLM|IBERIA|TURKISH|EMIRATES|COPA AIR|AVIANCA|HOTEIS|HOTEL|HOTELS|BOOKING|AIRBNB|DECOLAR|123MILHAS|MAXMILHAS|CVC|EXPEDIA|TRIVAGO|LOCALIZA|MOVIDA|UNIDAS|RENT ?A ?CAR|HERTZ|AVIS|ASSIST CARD|SEGURO VIAGEM|AEROPORTO|AIRPORT|DUTY ?FREE|DUFRY/],
    ['Clubes de milhas', /SMILES|LIVELO|LATAM PASS|ESFERA|TUDOAZUL/],
    ['Pets', /\bPET|PETZ|COBASI|PETLOVE|VETERIN|AGROPECUARIA|DOG|CAT\b/],
    ['Academia e esportes', /SMART ?FIT|BLUEFIT|BODYTECH|BIO RITMO|BIORITMO|SELFIT|SELF ?FIT|ACADEMIA|GYMPASS|WELLHUB|TOTALPASS|PILATES|CROSSFIT|\bGYM\b|FITNESS|TREINO|PERSONAL TRAINER|YOGA|NATACAO|BEACH ?TENNIS|PADEL|ESPORTE CLUBE|SPORT CLUB|JUDO|LUTA|JIU|MUAY|FUTEBOL|STRAVA/],
    ['Médicos e exames', /CLINIC|HOSPITAL|LABORAT|\bLAB\b|ODONTO|DENTAL|DENTIST|MEDIC|EXAME|IMAGEM|DIAGNOST|UNIMED|HAPVIDA|AMIL|BRADESCO SAUDE|SULAMERICA SAUDE|CONSULTORIO|\bDRA?\b\.?|FISIOTER|PSICOL|PSIQUIAT|NUTRI(CIONISTA)?\b|DERMATO|OFTALMO|PEDIAT|ORTOPED|CARDIO|GINECO|FLEURY|DASA|SABIN|HERMES PARDINI|DELBONI|LAVOISIER|EINSTEIN|SIRIO|VACINA/],
    ['Saúde e farmácia', /DROGA|FARMA|RAIA|PACHECO|PAGUE MENOS|PANVEL|NISSEI|SAO JOAO|VENANCIO|ARAUJO|OTICA|MANIPULA|HOMEOPAT|SUPLEMENT|GROWTH|MAX TITANIUM/],
    ['Beleza e bem-estar', /\bSPA\b|BEAUTY|CABELEIREIR|HAIR|NAIL|UNHA|SOBRANCELHA|CILIOS|MAQUIAG|PERFUM|O BOTICARIO|EUDORA|QUEM DISSE|BELEZA NA WEB|DEPIL|LASER|BELEZA|COSMET|SALAO|BARBEARIA|ESTETICA|BOTICARIO|NATURA|SEPHORA|LOCCITANE|DEPIL|MANICURE/],
    ['Seguros', /SEGURO|SEGUROS|PORTO SEGURO|ALLIANZ|MAPFRE|TOKIO MARINE|SULAMERICA/],
    ['Delivery', /^IFD\*|IFOOD|RAPPI|99FOOD|ZE DELIVERY|AIQFOME|JAMES DELIVERY/],
    ['Doces, cafés e sorvetes', /CHOCOLA|BOMBON|DOCES?\b|BOLO|PATISSERIE|CONFEITARIA|GELAT|SORVET|COOKIE|KOPENHAGEN|LINDT|CACAU SHOW|DONUT|MILKSHAKE|ACAI|FROZEN|NESPRESSO|STARBUCKS|CAFE|CAFETERIA|PADARIA|PANIFICADORA|\bPAES\b|BRIGADEIRO/],
    ['Mercado', /SUPERMERC|SUPERMARKET|MERCADO(?! ?LIVRE| ?PAGO| ?BITCOIN)|ATACAD|ASSAI|CARREFOUR|EXTRA |PAO DE ACUCAR|HORTIFRUTI|SACOLAO|EMPORIO|ACOUGUE|CASA DE CARNE|DIA BRASIL|OXXO|MINUTO PA/],
    ['Combustível e carro', /POSTO|COMBUST|SHELL|IPIRANGA|PETROBRAS|\bBR MANIA|AUTO ?POSTO|ESTACION|ESTAPAR|PARKING|SEM PARAR|CONECTCAR|VELOE|PEDAGIO|PNEU|AUTO PECAS|OFICINA|LAVA ?JATO|DETRAN|IPVA/],
    ['Transporte', /UBER|99 ?APP|99 ?TAXI|99POP|\bTAXI|CABIFY|INDRIVE|METRO|BILHETE UNICO|ONIBUS|BLABLACAR/],
    ['Lazer e eventos', /INGRESSO|TICKET|SYMPLA|EVENTIM|CINEMA|CINEMARK|KINOPLEX|CINEPOLIS|TEATRO|SHOW|PARQUE|MUSEU|BOLICHE|KART|BALADA|CLUBE/],
    ['Restaurantes e bares', /RESTAUR|\bBAR\b|BARES|PIZZ|BURGER|HAMBURG|LANCH|CHURRASC|SUSHI|TEMAKI|JAPONES|TRATTORIA|CANTINA|BISTRO|GASTRONOM|STEAK|OUTBACK|MADERO|COCO BAMBU|SPOLETO|SUBWAY|MC ?DONALDS|MCDONALD|BURGER KING|BK |KFC|HABIB|GIRAFFAS|CERVEJARIA|BOTEC|PUB\b|COZINHA|COMIDA|SABOR/],
    ['Moda e acessórios', /ROUPA|VESTUARIO|CONFEC|RENNER|RIACHUELO|\bC&A|CEA |ZARA|HERING|SHEIN|NETSHOES|CENTAURO|DECATHLON|NIKE|ADIDAS|PUMA|CROCS|AREZZO|SCHUTZ|LEVI|CALCAD|SAPAT|MODA|BOUTIQUE|RELOJ|RELOG|JOALH|OTICA|PANDORA|VIVARA|LINGERIE|JEANS|OUTLET/],
    ['Compras online', /AMAZON|MERCADO ?LIVRE|MERCADOLIVRE|MERCADO ?PAGO|ALI ?EXPRESS|SHOPEE|TEMU|MAGALU|MAGAZINE LUIZA|AMERICANAS|CASAS BAHIA|PONTO ?FRIO|KABUM|SUBMARINO|SHOPTIME|MP\*|PG \*|PAYPAL/],
    ['Casa e utilidades', /LEROY|TELHA ?NORTE|C&C|TOK ?STOK|ETNA|CAMICADO|MOBLY|MADEIRA|FERRAGEM|FERRAGISTA|MATERIAIS|CONSTRU|ELETRO|LAVANDERIA|PAPELARIA|FLORICULTURA|PRESENTES|UTILIDADES|DECOR|MOVEIS|COLCHAO|VIVO|CLARO|\bTIM\b|NET SERV|ENERGIA|SANEAMENTO|CONDOMINIO/],
  ];
  const ASSIN = [
    ['Netflix', /NETFLIX/], ['Spotify', /SPOTIFY/], ['Deezer', /DEEZER/], ['Globoplay', /GLOBOPLAY|PRODUTOS GLOBO/],
    ['Amazon Prime', /AMAZON PRIME|AMAZONPRIME|PRIME VIDEO/], ['Kindle Unlimited', /KINDLE UNL/], ['Apple', /APPLE\.?COM|APPLECOMBILL|ICLOUD/],
    ['Google One', /GOOGLE ONE|GOOGLE STORAGE/], ['YouTube Premium', /YOUTUB/], ['ChatGPT', /OPENAI|CHATGPT/], ['Claude', /CLAUDE|ANTHROPIC/],
    ['Max', /HBO ?MAX|MAX\.COM/], ['Disney+', /DISNEY/], ['Paramount+', /PARAMOUNT/], ['Crunchyroll', /CRUNCHYROLL/], ['DAZN', /DAZN/],
    ['Meli+', /MELIMAIS/], ['Microsoft 365', /MICROSOFT|MSFT/], ['Xbox Game Pass', /XBOX/], ['PlayStation Plus', /PLAYSTATION|SONY INTERACTIVE/],
    ['Adobe', /ADOBE/], ['Canva', /CANVA/], ['Dropbox', /DROPBOX/], ['Notion', /NOTION/], ['Duolingo', /DUOLINGO/], ['Tinder', /TINDER/],
    ['Clube Smiles', /SMILES CLUBE|CLUBE SMILES/], ['Clube Livelo', /CLUBE LIVELO/], ['Clube Latam Pass', /CLUBE LATAM/],
    ['Academia', /SMART ?FIT|BLUEFIT|BODYTECH|SELFIT|GYMPASS|WELLHUB|TOTALPASS/],
  ];
  // 2ª passada: palavras do ramo de comércio que aparecem no nome das lojas (vale para qualquer cidade)
  const RAMOS = [
    ['Combustível e carro', /PARK EXPRESS|EXPRESS PARK|ESTAPAR|ESTACIONAMENTO|\bPARKING\b/],
    ['Seguros', /\bAUTO RE\b|SEGURADORA|PREVIDENCIA|CAPITALIZACAO/],
    ['Viagens', /GET ?YOUR ?GUIDE|HOLAFLY|AIRALO|YESIM|RENT ?CARS?|RENTCAR|LOCADORA|LOCACAO DE VEIC|ENTERPRISE RENT|\bSIXT\b|AEROVOO|VIAGE[MN]S?|TURISMO|\bTOURS?\b|EXCURS|PASSAGE[MN]S?|RODOVIARIA|BUSER|CLICKBUS|POUSADA|RESORT|HOSTEL|\bINN\b|\bETA\b|UKVI|\bESTA\b|VISTO|CONSULADO|DUTY ?PAID|CAMBIO|SEGURO VIAG|WINDYCAR|MILHAS/],
    ['Investimentos e cripto', /RESEARCH|EMPIRICUS|SUNO|INVESTIDOR|INVESTIMENTO|\bAUVP\b|TRADER|TRADING|CORRETORA|TESOURO/],
    ['Educação e cursos', /EDITORA|JORNAL|REVISTA|\bO GLOBO\b|FOLHA DE S|ESTADAO|VALOR ECONOMICO|LIVRO|LIVROS|IDIOMAS|INGLES|ENGLISH|WIZARD|FISK|CCAA|KUMON|APOSTILA|EDUCACAO|ENSINO|INSTITUTO/],
    ['Tecnologia e eletrônicos', /MACPAW|PADDLE|SOFTWARE|APP STORE|\bAI STUDIO|INFORMATICA|ELETRONIC|CELULAR|IPHONE|SAMSUNG|XIAOMI|MOTOROLA|\bDELL\b|LENOVO|LOGITECH|FAST ?SHOP|\bHIFI\b|AUDIO|GAMER|\bGAMES?\b|CAPINHA|GOCASE|\bCASES?\b|WAPSTORE|\bTECH\b|TECNOLOG|HOSTING|HOSTINGER|GODADDY|REGISTRO\.BR|DOMINIO/],
    ['Saúde e farmácia', /\bRD SAUDE|PHARMA|DROGA|FARMAC|SAUDE ONLINE|OTICAS?\b|LENTES|ORTOPEDIC|PRODUTOS NATURAIS/],
    ['Médicos e exames', /CLINIQUE|CLINICAS?|CENTRO MEDICO|CENTRO DE ESPECI|ESPECIALIDADES|MEDICOS|CONSULTA|TERAPI|FONOAUD|PSICO|ODONTO|SORRISO|IMPLANTE|\bSAUDE\b/],
    ['Beleza e bem-estar', /PERFUM|AROMAS?\b|OLFAT|COSMETIC|ESMALTERIA|BEAUTY|BELEZA|SALAO|\bSPA\b|MASSAG|ESTETIC|DEPILA|BARBEARIA|BARBER/],
    ['Academia e esportes', /ACADEMIA|ESPORTE|\bSPORTS?\b|FUTEBOL|TENIS CLUBE|PILATES|FUNCIONAL|\bBIKE\b|CICLISMO|CORRIDA|MARATONA/],
    ['Lazer e eventos', /\bPARK\b|PARQUE|INFLAVE|BRINQUED|DIVERS|\bKIDS\b|\bZIG\b|ZIGPAY|EVENTO|FESTA|FESTIVAL|INGRESS|BILHETERIA|\bCINE\b|TEATRO|\bSHOW\b|MUSEU|ZOOLOGICO|AQUARIO|BOLICHE|KARAOKE|\bCLUBE\b|GLOW/],
    ['Delivery', /DELIVERY|\bENTREGAS?\b/],
    ['Doces, cafés e sorvetes', /\bCONES?\b|BISCOIT|FARINE|SWEET|ATELIE|DOCERIA|DOCES|\bBOLOS?\b|CONFEIT|CHOCOLAT|BRIGADEIR|SORVET|GELAT|\bACAI|PADARIA|PANIFIC|\bPAES\b|\bPAO\b|\bCAFE|COFFEE|TORREFA|PATISS|CREPE|WAFFLE|CHURROS|DONUT/],
    ['Restaurantes e bares', /KITCHEN|COZINHA|NAPOLI|GOURMET|BUFFET|BOTEQUIM|BOTECO|COCKTA|COQUETEL|\bDELI\b|SANDUICH|\bREST\b|RESTAURANTE|GASTRONO|KANPAI|PANELA|FUJIOKA|CANTINA|TRATTORIA|OSTERIA|PIZZ|BURGER|BURGUER|HAMBURG|LANCHON|LANCHE|GRILL|CHURRASC|ESPETO|PETISC|BISTRO|\bBAR\b|\bBEER|CERVEJ|CHOPP|ADEGA|VINHO|\bWINE|SUSHI|JAPONES|TEMAKI|\bPOKE\b|PASTEL|TAPIOCA|TACOS|MEXICAN|ARABE|ESFIHA|\bFOOD/],
    ['Mercado', /\bFRIG|ACOUGUE|CARNES|HORTI|FRUTAS|VERDURAS|SACOLAO|QUITANDA|MERCEARIA|MERCADINHO|MINI ?MERCADO|\bSUPER\b|SUPERMERC|ATACAD|DISTRIBUI|ALIMENTOS|\bEMPOR|PEIXARIA|LATICINIO|\bFEIRA\b|CONVENIENCIA/],
    ['Combustível e carro', /\bMOTOS?\b|\bAUTO\b|JAPAUTO|AUTOMOT|AUTOPECA|AUTO PECA|\bPECAS\b|RODAS|\bPNEUS?\b|OFICINA|MECANICA|FUNILARIA|ESTACIONAMENTO|PARKING|VALET|ZONA AZUL|PEDAGIO|COMBUST|GASOLINA|ETANOL|DIESEL/],
    ['Pets', /\bPETS?\b|VETERIN|RACAO|AQUARISMO/],
    ['Moda e acessórios', /SHOES|\bSHOE\b|CALCAD|SAPAT|SANDALIA|\bTENIS\b|\bBOLSAS?\b|MEIAS|LINGERIE|\bMODA\b|BOUTIQUE|GRIFE|VESTUARIO|\bROUPAS?\b|CONFEC|ACESSORIOS|BIJU|\bJOIAS?\b|JOALH|RELOG|OCULOS|BROOKSFIELD|SHOULDER|MORENA ROSA|LUIZA BARCELOS|LARROUDE|ANIMALE|\bFARM\b|\bDIMY\b|AREZZO|SCHUTZ|ANACAPRI|CAROL BASSI|\bLE LIS\b|MARIA FILO|\bRESERVA\b|\bAMARO\b|OSKLEN|COLCCI|\bLUPO\b|CECONI|SANTA LOLLA|VIZZANO|MOLECA|PICCADILLY|USAFLEX|CORELLO|JORGE BISCHOFF|CAPODARTE|DUMOND|MIZUNO|OLYMPIKUS|PEZINHO|\bSTYLE\b|FASHION/],
    ['Casa e utilidades', /CADEIRA|MOVEIS|MOVELARIA|DECOR|UTILIDADES|MULTICOISAS|\bFLORA|GARDEN|FLORES|FLORICULT|\bHOME\b|HOOMY|\bCASA\b|COLCHA|ENXOVAL|CAMA MESA|ILUMINA|ELETRIC|MATERIAIS|TINTAS|VIDRAC|SERRALH|MARCENAR|LIMPEZA|LAVANDERIA|CHAVEIRO|PAPELARIA|PRESENTE|ARMARINHO|BAZAR|MAGAZINE/],
  ];
  function categoria(nome) {
    const u = nome.toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    for (const [c, re] of REGRAS) if (re.test(u)) return c === 'Clubes de milhas' ? 'Assinaturas e serviços digitais' : c;
    // tira o prefixo da maquininha (EC*, MP *, APP *, PAG*, ...) e a parcela/cidade do fim antes da 2ª passada
    const v = u.replace(/^[A-Z]{1,8}\s?\*\s?/, '').replace(/\s\d{2}\/\d{2}(\s.*)?$/, '');
    for (const [c, re] of RAMOS) if (re.test(v)) return c;
    return 'Outros';
  }

  function assinatura(nome) {
    const u = nome.toUpperCase();
    for (const [n, re] of ASSIN) if (re.test(u)) return n;
    return '';
  }
  const lanc = (dia, nome, valor, parcela, tipo) => [dia, nome.slice(0, 60), r2(valor), parcela || '', tipo,
    tipo === 'c' ? categoria(nome) : 'Outros', tipo === 'c' ? assinatura(nome) : ''];

  // ---------- Bradesco ----------
  function bradesco(pages, txt) {
    const total = pegaNum(new RegExp('Total da fatura em real\\s+' + AMT), txt);
    const v = txt.match(new RegExp('R\\$ ' + AMT + '\\s+(\\d{2})/(\\d{2})/(20\\d{2})'));
    const venc = v ? `${v[4]}-${v[3]}-${v[2]}` : null;
    const final = pega(/\d{4} XXXX XXXX (\d{4})/, txt);
    const l = [];
    for (const p of pages.slice(1)) {
      for (const ln of linhas(ajustaSinais(p.items), 30, 352)) {
        const left = ln.its.filter((i) => i.x < 203).map((i) => i.s).join(' ').replace(/\s+/g, ' ').trim();
        const right = ln.its.filter((i) => i.x >= 203).map((i) => i.s).join(' ').replace(/\s+/g, ' ').trim();
        const m = (left + ' ' + right).trim().match(new RegExp('^(\\d{2})/(\\d{2})\\s+(.*?)\\s+' + AMT + '(\\s*-)?\\s*$'));
        if (!m || +m[2] > 12 || +m[1] > 31) continue;
        let desc = left.replace(/^\d{2}\/\d{2}\s+/, '');
        if (/^Total/i.test(desc)) continue;
        let parc = '';
        const ip = desc.match(/\s(\d{2})\/(\d{2})\s*$/);
        if (ip) { parc = `${+ip[1]}/${+ip[2]}`; desc = desc.slice(0, ip.index); }
        desc = desc.replace(/\s+(USD|EUR|GBP|CAD)\s.*$/, '').trim();
        const val = num(m[4]), neg = !!m[5], up = desc.toUpperCase();
        const tipo = /PAGTO|PAGAMENTO/.test(up) ? 'p' : neg ? 'e' : 'c';
        l.push(lanc(`${m[1]}/${m[2]}`, desc, val, parc, tipo));
      }
    }
    const rot = aoLado(pages, /^Juros m.ximo/, '([\\d,]+) ?% a\\.m');
    const resumo = {
      total_fatura: total, minimo: pegaNum(new RegExp('Pagamento m.nimo[^\\n]*\\n[^\\n]*R\\$ ' + AMT + '\\s*$', 'm'), txt),
      saldo_anterior: pegaNum(new RegExp('Saldo anterior\\.+\\s*R\\$\\s*' + AMT), txt),
      pagamentos: pegaNum(new RegExp('Cr.ditos/Pagamentos\\.+\\s*R\\$\\s*' + AMT), txt),
      juros_rotativo_am: rot, juros_parcelamento_am: aoLado(pages, /^Juros de parcelamento/, '([\\d,]+) ?% a\\.m'),
      encargos_minimo: aoLado(pages, /^Encargos pag\. m.nimo/, 'R\\$ ' + AMT),
      limite_total: pegaNum(new RegExp('(?:^|\\s)Compras\\s+R\\$ ' + AMT + '\\s+R\\$ [\\d.]+,\\d\\d'), txt),
      limite_usado: pegaNum(new RegExp('(?:^|\\s)Compras\\s+R\\$ [\\d.]+,\\d\\d\\s+R\\$ ' + AMT), txt),
      parcelas_futuras: pegaNum(new RegExp('Total para as pr.ximas faturas\\s+R\\$ ' + AMT), txt),
    };
    return {banco: 'Bradesco', final, vencimento: venc, total_compras: pegaNum(new RegExp('Compras/D.bitos\\.+\\s*R\\$\\s*' + AMT), txt), resumo, lancamentos: l};
  }

  // ---------- BTG Pactual ----------
  function btg(pages, txt) {
    const fm = txt.match(/fatura de (\S+) de (\d{4})/i);
    const vm = fm ? MESN[fm[1].toLowerCase()] : null, vy = fm ? +fm[2] : null;
    const vd = pega(/Vencimento: (\d{2})\/\d{2}/, txt);
    const venc = vm && vy && vd ? `${vy}-${p2(vm)}-${vd}` : null;
    const final = pega(/cart.o final (\d{4})/i, txt);
    const l = [];
    const re = new RegExp('^(\\d{2}) (Jan|Fev|Mar|Abr|Mai|Jun|Jul|Ago|Set|Out|Nov|Dez)\\s+(.*?)\\s+(-\\s*)?(R\\$|US\\$|[A-Z]{3})\\s*(-\\s*)?' + AMT + '$');
    for (const p of pages) {
      const half = p.w / 2;
      for (const [x0, x1] of [[0, half], [half, p.w]]) {
        let ultimo = null;
        for (const ln of linhas(p.items, x0, x1)) {
          const s = ln.s.replace(/\s+/g, ' ');
          const cv = s.match(new RegExp('Convers.o para Real\\s*-\\s*R\\$\\s*' + AMT));
          if (cv && ultimo) { ultimo[2] = num(cv[1]); l.push(ultimo); ultimo = null; continue; }
          const m = s.match(re);
          if (!m) continue;
          let desc = m[3].replace(/[\s-]+$/, ''), parc = '';
          const ip = desc.match(/\((\d+)\/(\d+)\)\s*$/);
          if (ip) { parc = `${+ip[1]}/${+ip[2]}`; desc = desc.slice(0, ip.index).trim(); }
          const neg = !!(m[4] || m[6]);
          const tipo = /Pagamento de fatura/i.test(desc) ? 'p' : neg ? 'e' : 'c';
          const r = lanc(`${m[1]}/${p2(MES3[m[2].toLowerCase()])}`, desc, num(m[7]), parc, tipo);
          if (m[5] !== 'R$') ultimo = r; else l.push(r);
        }
      }
    }
    const resumo = {
      total_fatura: pegaNum(new RegExp('Total a pagar\\s+R\\$ ' + AMT), txt), minimo: pegaNum(new RegExp('Pagamento m.nimo: R\\$ ' + AMT), txt),
      saldo_anterior: pegaNum(new RegExp('Total da fatura anterior\\s+R\\$ ' + AMT), txt),
      pagamentos: pegaNum(new RegExp('Total de pagamentos feitos pelo cliente\\s+-\\s?R\\$ ' + AMT), txt) ?? pegaNum(new RegExp('Pagamentos feitos pelo cliente\\s+-\\s?R\\$ ' + AMT), txt),
      juros_rotativo_am: pegaNum(/Cr.dito Rotativo: ([\d,]+)% a\.m/, txt), juros_parcelamento_am: pegaNum(/Parcelamento: ([\d,]+)% a\.m/, txt),
      encargos_minimo: null, limite_total: null, limite_usado: null,
      parcelas_futuras: pegaNum(new RegExp('Total de obriga..es futuras: R\\$ ' + AMT), txt),
    };
    return {banco: 'BTG Pactual', final, vencimento: venc, total_compras: pegaNum(new RegExp('Total de compras e despesas dessa fatura\\s+R\\$ ' + AMT), txt), resumo, lancamentos: l};
  }

  // ---------- CSV e OFX (qualquer banco) ----------
  function dataBR(s) {
    let m = String(s).match(/(\d{4})-(\d{2})-(\d{2})/); if (m) return {d: m[3], m: m[2], y: m[1]};
    m = String(s).match(/(\d{2})\/(\d{2})\/(\d{2,4})/); if (m) return {d: m[1], m: m[2], y: m[3].length === 2 ? '20' + m[3] : m[3]};
    m = String(s).match(/^(\d{4})(\d{2})(\d{2})/); if (m) return {d: m[3], m: m[2], y: m[1]};
    return null;
  }
  const valorTxt = (s) => { s = String(s).replace(/R\$|\s/g, ''); if (/,\d{1,2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.'); else s = s.replace(/,/g, ''); return +s; };
  function montar(rows, banco) {
    // decide o sinal da compra: na maioria dos extratos de cartão, as compras são o sinal mais comum
    const pos = rows.filter((r) => r.v > 0).length, neg = rows.filter((r) => r.v < 0).length;
    const compraPositiva = pos >= neg;
    const l = [];
    let ult = null;
    for (const r of rows) {
      if (!r.v || !r.dt) continue;
      const compra = compraPositiva ? r.v > 0 : r.v < 0;
      const tipo = /PAGAMENTO|PAGTO|PAYMENT/i.test(r.nome) && !compra ? 'p' : compra ? 'c' : 'e';
      const ip = r.nome.match(/(?:\(|\s|-\s?)(\d{1,2})\s?(?:\/|de)\s?(\d{1,2})\)?\s*$/);
      const nome = (ip ? r.nome.slice(0, ip.index) : r.nome).replace(/[\s-]*(parcela|parc\.?)\s*$/i, '').trim();
      l.push(lanc(`${r.dt.d}/${r.dt.m}`, nome || 'Lançamento', Math.abs(r.v), ip ? `${+ip[1]}/${+ip[2]}` : '', tipo));
      if (!ult || `${r.dt.y}-${r.dt.m}-${r.dt.d}` > ult) ult = `${r.dt.y}-${r.dt.m}-${r.dt.d}`;
    }
    return {banco, final: null, vencimento: ult, total_compras: null, resumo: {}, lancamentos: l, sem_vencimento: true};
  }
  function csv(texto, nomeArq) {
    const ls = texto.replace(/^﻿/, '').split(/\r?\n/).filter((x) => x.trim());
    if (ls.length < 2) return null;
    const sep = (ls[0].match(/;/g) || []).length > (ls[0].match(/,/g) || []).length ? ';' : ls[0].includes('\t') ? '\t' : ',';
    const split = (line) => { const out = []; let cur = '', q = false; for (const ch of line) { if (ch === '"') q = !q; else if (ch === sep && !q) { out.push(cur); cur = ''; } else cur += ch; } out.push(cur); return out.map((x) => x.trim()); };
    const head = split(ls[0]).map((h) => h.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''));
    const iD = head.findIndex((h) => /^data|date/.test(h)), iN = head.findIndex((h) => /descri|estabelec|lancamento|historico|title|titulo|nome|memo/.test(h)),
      iV = head.findIndex((h) => /valor|amount|quantia|montante/.test(h) && !/dolar|usd|us\$/.test(h));
    if (iD < 0 || iN < 0 || iV < 0) return null;
    const rows = ls.slice(1).map(split).map((c) => ({dt: dataBR(c[iD]), nome: c[iN] || '', v: valorTxt(c[iV])}));
    return montar(rows, ((nomeArq || '').replace(/\.[^.]+$/, '').replace(/[_\-\d.]+/g, ' ').trim().split(/\s+/)[0] || 'Cartão').slice(0, 30));
  }
  function ofx(texto) {
    const tag = (b, t) => { const m = b.match(new RegExp('<' + t + '>([^<\\r\\n]*)', 'i')); return m ? m[1].trim() : ''; };
    const blocos = texto.split(/<STMTTRN>/i).slice(1);
    if (!blocos.length) return null;
    const rows = blocos.map((b) => ({dt: dataBR(tag(b, 'DTPOSTED')), nome: tag(b, 'MEMO') || tag(b, 'NAME'), v: valorTxt(tag(b, 'TRNAMT').replace('.', ','))}));
    // em OFX de cartão, compra costuma vir negativa
    const r = montar(rows.map((x) => ({...x})), tag(texto, 'ORG') || 'Cartão');
    const fin = tag(texto, 'ACCTID').replace(/\D/g, '').slice(-4); if (fin) r.final = fin;
    return r;
  }


  // ---------- qualquer banco: leitor genérico ----------
  const MESES3 = 'jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez';
  const DATA_RE = new RegExp('(?:^|[^\\d/])((\\d{1,2})\\s?/\\s?(\\d{1,2})(?:\\s?/\\s?(\\d{2,4}))?|(\\d{1,2})(?:\\s+de)?\\s+(' + MESES3 + ')[a-zç]*\\.?(?:\\s+(?:de\\s+)?(\\d{4}))?)(?=\\s|$)', 'gi');
  const MOEDAS = 'US\\$|USD|EUR|€|GBP|£|TRY|CNY|JPY|CAD|AUD|CHF|ARS|CLP|MXN|COP|UYU|PEN';
  const VAL_RE = new RegExp('([-+]\\s*)?(R\\$|BRL|' + MOEDAS + ')?\\s*([-+]\\s*)?(\\d{1,3}(?:\\.\\d{3})*,\\d{2}|\\d+,\\d{2})(?![\\d%]|\\s?%)(\\s*-(?!\\d)|\\s*[CD](?![a-zA-Z]))?', 'g');
  const ESTRANG = new RegExp('^(' + MOEDAS + ')$');
  const NAO_E = /^(total|subtotal|saldo|limite|vencimento|venc\.|pagamento m[ií]nimo|valor (total|m[ií]nimo|da fatura|a pagar)|fechamento|melhor dia|per[ií]odo|data|cet|iof (total|financiado)|juros (do|de) (rotativo|parcelamento)|encargos (m[aá]ximos|financeiros previstos)|taxa|cota[cç][aã]o|convers[aã]o|lan[cç]amentos|resumo|anterior|pr[oó]xim)/i;
  const ruido = (d) => !d || d.length < 2 || NAO_E.test(d) || /% ?a\.?[ma]\.?/i.test(d) || /^\W+$/.test(d);

  function datasNaLinha(s) {
    const out = []; let m; DATA_RE.lastIndex = 0;
    while ((m = DATA_RE.exec(s))) {
      const ini = m.index + m[0].indexOf(m[1]);
      let d, mo;
      if (m[2]) { d = +m[2]; mo = +m[3]; } else { d = +m[5]; mo = MES3[m[6].toLowerCase().slice(0, 3)]; }
      if (d >= 1 && d <= 31 && mo >= 1 && mo <= 12) out.push({ini, fim: ini + m[1].length, d, mo, ano: m[4] || m[7] || null});
    }
    return out;
  }
  function valoresNoTrecho(t) {
    const out = []; let m; VAL_RE.lastIndex = 0;
    while ((m = VAL_RE.exec(t))) out.push({ini: m.index, fim: m.index + m[0].length, txt: m[0], moeda: m[2] || '', v: num(m[4]), neg: !!(m[1] || m[3] || (m[5] && /-|C/.test(m[5])))});
    return out;
  }
  function lancGenerico(seg) {
    const vals = valoresNoTrecho(seg.resto);
    if (!vals.length) return null;
    let desc = seg.resto.slice(0, vals[0].ini).replace(/\s+/g, ' ').trim();
    // os valores do lançamento vêm juntos; texto com letras depois deles já é outra coluna da página
    const run = [vals[0]];
    for (let i = 1; i < vals.length; i++) {
      const entre = seg.resto.slice(vals[i - 1].fim, vals[i].ini).replace(new RegExp(MOEDAS + '|R\\$|BRL', 'g'), '');
      if (/[A-Za-zÀ-ú]{2,}/.test(entre)) break;
      run.push(vals[i]);
    }
    let reais = run.filter((v) => !ESTRANG.test(v.moeda));
    // compra no exterior com o valor em reais mais à frente na mesma linha (cidade/site no meio)
    if (!reais.length) reais = vals.slice(run.length).filter((v) => !ESTRANG.test(v.moeda)).slice(-1);
    const val = reais.length ? reais[reais.length - 1] : run[run.length - 1];
    const estrangeiro = !reais.length;
    desc = desc.replace(/(\s*(R\$|US\$|USD|EUR|BRL|[-+]))+\s*$/i, '')
      .replace(/(?:[•*xX·.]{2,}\s?){1,4}\d{4}\b/g, ' ').replace(/\bfinal\s*\d{4}\b/i, ' ').replace(/\s+/g, ' ')
      .replace(/^[-–•*\s]+/, '').replace(/\s(BR|BRA|US|USA|GB|FR|ES|PT|IT|DE|NL|CN|JP|AR|CL|UY|PY|MX|CA|IE)$/, '').trim();
    let parc = '';
    const ip = desc.match(/(?:\(|\s|-\s*|parc(?:ela)?\.?\s*)(\d{1,2})\s*(?:\/|de)\s*(\d{1,2})\)?\s*$/i);
    if (ip && +ip[1] >= 1 && +ip[2] >= +ip[1] && +ip[2] <= 48) { parc = `${+ip[1]}/${+ip[2]}`; desc = desc.slice(0, ip.index).replace(/[\s-]*(parcela|parc\.?)\s*$/i, '').replace(/[\s-]+$/, '').trim(); }
    if (ruido(desc) || !val.v) return null;
    const u = desc.toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    let tipo = val.neg ? 'e' : 'c';
    if (/PAGAMENTO|PAGTO|PGTO/.test(u) && (val.neg || /FATURA|RECEBIDO|EFETUADO|DEBITO AUT|PIX|BOLETO/.test(u))) tipo = 'p';
    else if (/ESTORNO|CREDITO DE|CR[EÉ]DITO EM|REEMBOLSO|CASHBACK|DEVOLU|CANCELAMENTO|AJUSTE A CREDITO/.test(u)) tipo = 'e';
    const r = lanc(`${p2(seg.d)}/${p2(seg.mo)}`, desc, val.v, parc, tipo);
    if (estrangeiro) r.estrangeiro = true;
    return r;
  }
  function linhaParaLanc(s) {
    s = s.replace(/[\u2212\u2013\u2014]/g, '-');
    const ds = datasNaLinha(s);
    if (!ds.length) return [];
    const out = [];
    let cur = null;
    for (const dt of ds) {
      if (!cur) { if (s.slice(0, dt.ini).replace(/[^\w]/g, '').length <= 3) cur = dt; continue; }
      // uma nova data só abre outro lançamento se o anterior já tem valor (senão é parcela "02/10" na descrição)
      const entre = s.slice(cur.fim, dt.ini);
      if (valoresNoTrecho(entre).length) { out.push({...cur, resto: entre}); cur = dt; }
    }
    if (cur) out.push({...cur, resto: s.slice(cur.fim)});
    return out.map(lancGenerico).filter(Boolean);
  }
  // número perto de um rótulo: na mesma linha à direita ou logo abaixo
  function perto(pages, rotulos, valRe, maxDy = 30, todos = null) {
    for (const rotulo of [].concat(rotulos)) for (const p of pages) for (const it of p.items) {
      if (!rotulo.test(it.s)) continue;
      if (todos) { const r = perto([{items: p.items.filter((o) => o === it || o.y <= it.y + 4)}], [rotulo], valRe, maxDy); if (r) todos.push(r); }
      const depois = it.s.slice(it.s.search(rotulo)).match(valRe); if (depois) { if (todos) continue; return depois; }
      const mesma = p.items.filter((o) => o !== it && Math.abs(o.y - it.y) < 4 && o.x > it.x).sort((a, b) => a.x - b.x);
      const abaixo = p.items.filter((o) => o !== it && it.y - o.y >= 4 && it.y - o.y < maxDy && o.x > it.x - 60 && o.x < it.x + 260)
        .sort((a, b) => (Math.round((it.y - a.y) / 4) - Math.round((it.y - b.y) / 4)) || (Math.abs(a.x - it.x) - Math.abs(b.x - it.x)));
      if (todos) continue;
      for (const o of mesma.concat(abaixo)) { const m = o.s.match(valRe); if (m) return m; }
    }
    return todos && todos.length ? todos[0] : null;
  }
  const BANCOS = [['Nubank', /nubank|nu pagamentos/i], ['Itaú', /ita[uú] ?unibanco|\bita[uú]\b|ita[uú]card/i], ['Santander', /santander/i], ['Banco do Brasil', /banco do brasil|ourocard/i],
    ['Caixa', /caixa econ[oô]mica|\bcaixa\b/i], ['Inter', /banco inter\b|\binter&co|bancointer/i], ['C6 Bank', /\bc6\b|c6 bank/i], ['XP', /\bxp (investimentos|visa|cart)/i], ['BTG Pactual', /btg/i],
    ['Bradesco', /bradesco/i], ['Next', /\bnext\b/i], ['PicPay', /picpay/i], ['Mercado Pago', /mercado pago/i], ['Neon', /\bneon\b/i], ['Porto Bank', /porto (seguro|bank)/i],
    ['Sicredi', /sicredi/i], ['Sicoob', /sicoob/i], ['Banco Pan', /banco pan\b/i], ['BV', /banco bv|\bbv\b/i], ['Will Bank', /will ?bank/i], ['Credicard', /credicard/i],
    ['Renner', /cart[aã]o\s+renner|realize cr[eé]dito/i], ['Riachuelo', /cart[aã]o\s+riachuelo|midway/i], ['Banrisul', /banrisul/i], ['Original', /banco original/i], ['Safra', /safra/i], ['Daycoval', /daycoval/i], ['Mercantil', /mercantil/i],
    ['BRB', /\bbrb\b|banco de bras[ií]lia/i], ['Banestes', /banestes/i], ['Banpará', /banpar[aá]/i], ['Banco do Nordeste', /banco do nordeste|\bbnb\b/i], ['Banese', /banese/i],
    ['Agibank', /agibank/i], ['Digio', /\bdigio\b/i], ['Ame', /\bame digital\b/i], ['Carrefour', /banco carrefour|cart[aã]o\s+(carrefour|atacad[aã]o)/i], ['Magalu', /luizacred|cart[aã]o\s+(magalu|magazine luiza)/i],
    ['Americanas', /cart[aã]o\s+americanas/i], ['Pernambucanas', /cart[aã]o\s+pernambucanas/i], ['Havan', /cart[aã]o\s+havan/i], ['Tribanco', /tribanco/i], ['Unicred', /unicred/i], ['Cresol', /cresol/i],
    ['Ailos', /ailos|viacredi/i], ['Banco Pine', /banco pine/i], ['Modal', /modal(mais)?/i], ['Genial', /genial/i], ['Ourinvest', /ourinvest/i], ['Bmg', /\bbmg\b/i],
    ['Sofisa', /sofisa/i], ['Stone', /banco stone|stone pagamentos/i], ['InfinitePay', /infinitepay|cloudwalk/i], ['Méliuz', /m[eé]liuz/i], ['Cora', /\bcora\b/i], ['Superdigital', /superdigital/i],
    ['Nomad', /cart[aã]o\s+nomad|nomad fintech/i], ['Wise', /wise payments|cart[aã]o\s+wise/i], ['Avenue', /cart[aã]o\s+avenue|avenue securities/i], ['Iti', /cart[aã]o\s+iti\b/i], ['Pão de Açúcar', /cart[aã]o\s+p[aã]o de a[çc][uú]car/i], ['Azul Itaú', /azul itaucard/i],
    ['Latam Itaú', /latam pass itaucard/i], ['Smiles', /cart[aã]o\s+smiles/i], ['Porto Bank', /portoseguro|porto bank/i]];
  const BANDEIRAS = [['Visa', /\bvisa\b/i], ['Mastercard', /master ?card/i], ['Elo', /\belo\b/i], ['American Express', /american express|\bamex\b/i],
    ['Hipercard', /hipercard/i], ['Diners Club', /diners club/i], ['Cabal', /\bcabal\b/i], ['JCB', /\bjcb\b/i], ['Sorocred', /sorocred/i], ['Credsystem', /credsystem/i]];
  const topo = (txt) => txt.slice(0, 1800);
  const bandeira = (txt) => (BANDEIRAS.find(([, re]) => re.test(topo(txt))) || BANDEIRAS.find(([, re]) => re.test(txt)) || [null])[0];
  const qualBanco = (txt) => (BANCOS.find(([, re]) => re.test(topo(txt))) || BANCOS.find(([, re]) => re.test(txt)) || ['Cartão'])[0];
  function generico(pages, txt) {
    const CONV = /convers|em reais|valor em r\$|valor r\$|total em r\$/i;
    const FUT = /^(compras parceladas|lan[cç]amentos|parcelas|parcelamentos)?\s*[-–:]?\s*(para as |nas )?pr[oó]ximas faturas|^parcelas futuras|^lan[cç]amentos futuros|^compras parceladas a vencer/i;
    const lerColuna = (items) => {
      const out = []; let pend = [];
      for (const ln of linhas(items)) {
        // a partir de "próximas faturas" a coluna mostra parcelas que ainda não foram cobradas
        if (FUT.test(ln.s.trim()) && !valoresNoTrecho(ln.s).length) break;
        // compra em moeda estrangeira: o valor em reais vem numa linha logo abaixo ("Conversão para Real", "Valor em R$")
        if (pend.length && CONV.test(ln.s)) {
          for (const pt of ln.s.split(/(?=convers|em reais|valor em r\$|valor r\$|total em r\$)/i).filter((x) => CONV.test(x))) {
            const v = valoresNoTrecho(pt).filter((x) => !ESTRANG.test(x.moeda)); if (v.length && pend.length) pend.shift()[2] = r2(v[0].v);
          }
          continue;
        }
        const novos = linhaParaLanc(ln.s);
        if (novos.length) { pend = novos.filter((x) => x.estrangeiro); out.push(...novos); }
      }
      return out;
    };
    const l = [];
    for (const p of pages) {
      const its = semColunasEstrangeiras(ajustaSinais(p.items));
      const inteira = lerColuna(its);
      const x = divisaoColunas({...p, items: its});
      const dividida = x ? lerColuna(its.filter((i) => i.x < x)).concat(lerColuna(its.filter((i) => i.x >= x))) : null;
      // com duas colunas, ler cada uma separada evita misturar valores e seções ("próximas faturas") de uma na outra
      l.push(...(dividida && dividida.length >= inteira.length * 0.8 ? dividida : inteira));
    }
    for (const x of l) delete x.estrangeiro;
    const banco = qualBanco(txt);
    const final = pega(/final\s*:?\s*(\d{4})\b/i, txt) || pega(/(?:\*{2,}|x{4}|•{2,}|\.{4})\s?(\d{4})\b/i, txt) || pega(/\b\d{4}[\s.]?[x*•]{4}[\s.]?[x*•]{4}[\s.]?(\d{4})\b/i, txt) || pega(/cart[aã]o[^\n\d]{0,30}(\d{4})\b/i, txt);
    // vencimento
    let venc = null;
    const vm = perto(pages, /venc/i, /(\d{2})\/(\d{2})\/(\d{2,4})/) || txt.match(/venc[a-z.]*[^\d\n]{0,30}(\d{2})\/(\d{2})\/(\d{2,4})/i);
    if (vm) venc = `${vm[3].length === 2 ? '20' + vm[3] : vm[3]}-${vm[2]}-${vm[1]}`;
    if (!venc) {
      const ve = perto(pages, /venc/i, new RegExp('(\\d{1,2})\\s+(?:de\\s+)?(' + MESES3 + ')[a-zç]*\\.?\\s+(?:de\\s+)?(\\d{4})', 'i'));
      if (ve) venc = `${ve[3]}-${p2(MES3[ve[2].toLowerCase().slice(0, 3)])}-${p2(+ve[1])}`;
    }
    if (!venc) {
      const vd = perto(pages, /venc/i, /(\d{2})\/(\d{2})(?!\/)/);
      const ano = pega(/\b(20\d{2})\b/, txt);
      if (vd && ano) venc = `${ano}-${vd[2]}-${vd[1]}`;
    }
    if (!venc) {
      const fm = txt.match(/fatura (?:de|do m[eê]s de)\s+([a-zç]+)\s*(?:de\s*)?\/?\s*(\d{4})/i);
      const mo = fm && (MESN[fm[1].toLowerCase()] || MES3[fm[1].toLowerCase().slice(0, 3)]);
      if (mo) venc = `${fm[2]}-${p2(mo)}-10`;
    }
    if (venc && !/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(venc)) venc = null;
    const V = '(?:R\\$\\s*)?(\\d{1,3}(?:\\.\\d{3})*,\\d{2})';
    const pn = (lab, re = new RegExp(V)) => { const m = perto(pages, lab, re); return m ? num(m[1]) : null; };
    const pct = (lab) => { const m = perto(pages, lab, /(\d{1,2},\d{1,2})\s?%/); return m ? num(m[1]) : null; };
    const resumo = {
      total_fatura: pn([/total (desta|da|de sua|da sua) fatura(?! anterior)/i, /(?<!valor )total a pagar/i, /valor (total )?da fatura(?! anterior)/i, /valor total(?! (financiado|a pagar:?\s*$))/i, /^total:?$/i]),
      minimo: pn([/(pagamento|valor) m[ií]nimo/i]), saldo_anterior: pn([/total da fatura anterior/i, /saldo anterior|fatura anterior/i]),
      pagamentos: pn(/pagamentos? (efetuados?|recebidos?|realizados?)|cr[eé]ditos\/pagamentos/i),
      juros_rotativo_am: pct(/rotativo/i), juros_parcelamento_am: pct(/parcelamento( de fatura)?/i), encargos_minimo: null,
      limite_total: pn(/limite (total|de cr[eé]dito|do cart[aã]o)/i), limite_usado: pn([/limite (utilizado|usado)/i, /^utilizado\b/i]), parcelas_futuras: pn([/total (de )?compras parceladas|parceladas a vencer/i, /pr[oó]ximas faturas|parcelas futuras|compromet/i]),
    };
    // juros desta fatura escritos por extenso (ex.: Safra "Juros 10,90% a.m." no aviso do mínimo; "Juros do Parcelamento 5,95% a.m");
    // o teto "Encargos máx. do próximo período" não é a taxa desta fatura
    {
      const rot = txt.match(/pagamento m[ií]nimo[^%]{0,500}?juros\s*(?:de\s*)?(\d{1,2},\d{1,2})\s?%\s*a\.?\s?m/i) || txt.match(/encargos \(?deste per[ií]odo\)?[\s\S]{0,200}?juros ao m[eê]s\s*(\d{1,2},\d{1,2})\s?%/i);
      const par = txt.match(/juros do parcelamento\s*(\d{1,2},\d{1,2})\s?%/i);
      const pf = txt.match(/total (?:de )?compras parceladas(?: a vencer)?[^\d\n]{0,20}(\d{1,3}(?:\.\d{3})*,\d{2})/i);
      if (pf) resumo.parcelas_futuras = num(pf[1]);
      if (rot) resumo.juros_rotativo_am = num(rot[1]);
      if (par) resumo.juros_parcelamento_am = num(par[1]);
      else if (rot && /pr[oó]ximo per[ií]odo/i.test(txt) && resumo.juros_parcelamento_am === resumo.juros_rotativo_am) resumo.juros_parcelamento_am = null;
    }
    // vários números podem estar perto de "total": fica o que fecha com os lançamentos (e nunca menor que o mínimo)
    {
      const c = l.filter((x) => x[4] === 'c').reduce((a, x) => a + x[2], 0), e = l.filter((x) => x[4] === 'e').reduce((a, x) => a + x[2], 0);
      const pg = resumo.pagamentos != null ? resumo.pagamentos : l.filter((x) => x[4] === 'p').reduce((a, x) => a + x[2], 0);
      const cand = []; perto(pages, [/total (desta|da|de sua|da sua) fatura(?! anterior)/i, /(?<!valor )total a pagar/i, /valor (total )?da fatura(?! anterior)/i, /valor total(?! (financiado|a pagar:?\s*$))/i, /^total:?$/i], new RegExp(V), 30, cand);
      const vals = [...new Set(cand.map((m) => num(m[1])))];
      const fecha = (v) => Math.abs(v - (c - e)) < 1 || Math.abs(v - c) < 1 || (resumo.saldo_anterior != null && Math.abs(v - (resumo.saldo_anterior - pg + c - e)) < 1);
      const bom = vals.find(fecha);
      if (bom != null) resumo.total_fatura = bom;
      if (resumo.total_fatura != null && resumo.minimo != null && resumo.total_fatura < resumo.minimo) resumo.total_fatura = vals.find((v) => v >= resumo.minimo) ?? null;
    }
    let tc = null;
    {
      // "Total Compras Parceladas" (a vencer), "fatura anterior" e "próximas faturas" não são o total desta fatura
      const c = l.filter((x) => x[4] === 'c').reduce((a, x) => a + x[2], 0), e = l.filter((x) => x[4] === 'e').reduce((a, x) => a + x[2], 0);
      const cand = []; perto(pages, [/lan[cç]amentos atuais/i, /total (de |das )?(compras|despesas|lan[cç]amentos)|compras\/d[eé]bitos/i], new RegExp(V), 30, cand);
      const rotOk = (m) => !/parcelad|a vencer|futur|pr[oó]xim|anterior/i.test(m.input || '');
      const vals = [...new Set(cand.filter(rotOk).map((m) => num(m[1])))];
      tc = vals.find((v) => Math.abs(v - c) < 1 || Math.abs(v - (c - e)) < 1) ?? null;
    }
    if (tc == null && resumo.total_fatura != null) {
      // sem "total de compras" impresso: usa o total da fatura só se a conta fechar com ele
      const c = l.filter((x) => x[4] === 'c').reduce((a, x) => a + x[2], 0), e = l.filter((x) => x[4] === 'e').reduce((a, x) => a + x[2], 0);
      if (Math.abs(c - resumo.total_fatura) < 1 || Math.abs(c - e - resumo.total_fatura) < 1) tc = resumo.total_fatura;
      // total = saldo anterior − pagamentos + compras − créditos
      else if (resumo.saldo_anterior != null) {
        const pg = resumo.pagamentos != null ? resumo.pagamentos : l.filter((x) => x[4] === 'p').reduce((a, x) => a + x[2], 0);
        const liq = resumo.total_fatura - resumo.saldo_anterior + pg;
        if (Math.abs(c - e - liq) < 1) tc = r2(liq + e);
      }
    }
    if (tc == null) {
      // subtotais por cartão ("Total do cartão titular", "Total cartão adicional"): se somarem as compras, servem de conferência
      const subt = [];
      for (const p of pages) for (const ln of linhas(p.items)) {
        const m = ln.s.match(/total (do |de )?(cart[aã]o|lan[cç]amentos|compras)[^\d]*?(\d{1,3}(?:\.\d{3})*,\d{2})\s*$/i);
        if (m && !/pr[oó]xim|futur|anterior/i.test(ln.s)) subt.push(num(m[3]));
      }
      const c = l.filter((x) => x[4] === 'c').reduce((a, x) => a + x[2], 0), e = l.filter((x) => x[4] === 'e').reduce((a, x) => a + x[2], 0);
      const st = subt.reduce((a, x) => a + x, 0);
      if (subt.length && (Math.abs(st - c) < 1 || Math.abs(st - (c - e)) < 1)) tc = r2(st);
    }
    return {banco, bandeira: bandeira(txt), final, vencimento: venc, total_compras: tc, resumo, lancamentos: l, generico: true};
  }

  // ---------- foto ou PDF escaneado: OCR no próprio navegador ----------
  const TESS = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
  let tessW = null;
  async function ocrWorker() {
    if (tessW) return tessW;
    if (!g.Tesseract) await new Promise((ok, falha) => { const sc = document.createElement('script'); sc.src = TESS; sc.onload = ok; sc.onerror = () => falha({code: 'ocr_rede'}); document.head.append(sc); });
    tessW = await g.Tesseract.createWorker('por');
    return tessW;
  }
  // palavras do OCR viram os mesmos "itens com posição" que o PDF tem (altura de página normalizada para ~800)
  async function ocrItens(canvas) {
    const w = await ocrWorker();
    const {data} = await w.recognize(canvas);
    const k = 800 / canvas.height, H = canvas.height;
    return {w: canvas.width * k, h: 800, items: ocrParaItens(data, H, k)};
  }
  // usa as linhas que o próprio OCR montou: foto um pouco torta continua com cada lançamento numa linha só
  function ocrParaItens(data, H, k) {
    const its = [];
    const lines = data.lines && data.lines.length ? data.lines : [{words: data.words || []}];
    for (const ln of lines) {
      const ws = (ln.words || []).filter((w) => (w.text || '').trim() && w.confidence >= 25);
      if (!ws.length) continue;
      const ys = ws.map((w) => H - w.bbox.y1).sort((a, b) => a - b), yL = ys[Math.floor(ys.length / 2)] * k;
      for (const w of ws) its.push({x: w.bbox.x0 * k, y: yL, w: (w.bbox.x1 - w.bbox.x0) * k, s: w.text.trim()});
    }
    return its;
  }
  async function imagemCanvas(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((ok, falha) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => falha({code: 'imagem'}); i.src = url; });
      const esc = Math.min(1, 2600 / Math.max(img.width, img.height)), c = document.createElement('canvas');
      c.width = Math.round(img.width * esc); c.height = Math.round(img.height * esc);
      const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(img, 0, 0, c.width, c.height);
      return c;
    } finally { URL.revokeObjectURL(url); }
  }
  async function pdfCanvases(file) {
    const doc = await abrirPdf(file), out = [];
    for (let p = 1; p <= Math.min(doc.numPages, 12); p++) {
      const pg = await doc.getPage(p), vp = pg.getViewport({scale: 2.5}), c = document.createElement('canvas');
      c.width = vp.width; c.height = vp.height; const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      await pg.render({canvasContext: ctx, viewport: vp}).promise; out.push(c);
    }
    return out;
  }
  async function lerPorOcr(canvases) {
    const pages = [];
    for (let i = 0; i < canvases.length; i++) { if (L.aoProgresso) L.aoProgresso(`lendo a imagem (${i + 1}/${canvases.length})`); pages.push(await ocrItens(canvases[i])); }
    const paginas = textoPaginas(pages), txt = paginas.join('\n');
    if (txt.replace(/\s/g, '').length < 80) return {erro: 'vazio'};
    const r = generico(pages, txt);
    r.paginas = paginas; r.ocr = true; if (!r.bandeira) r.bandeira = bandeira(txt);
    return r.lancamentos.length ? r : {erro: 'banco', paginas};
  }

  // ---------- entrada ----------
  async function ler(file) {
    const nome = file.name || '';
    if (/\.ofx$|\.qfx$/i.test(nome)) return ofx(await file.text());
    if (/^image\//.test(file.type || '') || /\.(jpe?g|png|webp|heic|bmp|gif)$/i.test(nome)) return lerPorOcr([await imagemCanvas(file)]);
    if (/\.csv$|\.txt$/i.test(nome)) { const t = await file.text(); return /<STMTTRN>/i.test(t) ? ofx(t) : csv(t, nome); }
    const pages = await lerPdf(file);
    const paginas = textoPaginas(pages), txt = paginas.join('\n');
    // PDF sem texto (escaneado ou foto): lê a imagem das páginas
    if (txt.replace(/\s/g, '').length < 200) return lerPorOcr(await pdfCanvases(file));
    let r = null;
    if (/BTG Pactual/i.test(txt) && /fatura de \S+ de \d{4}/i.test(txt)) r = btg(pages, txt);
    else if (/Bradesco/i.test(txt) && /XXXX XXXX \d{4}/.test(txt)) r = bradesco(pages, txt);
    if (!r || !r.lancamentos.length) { const gr = generico(pages, txt); if (gr.lancamentos.length) r = gr; }
    if (r) { r.paginas = paginas; if (!r.bandeira) r.bandeira = bandeira(txt); }
    return r ? r : {erro: 'banco', paginas};
  }

  const L = {ler, lerPdf, linhas, textoPaginas, bradesco, btg, generico, csv, ofx, categoria, assinatura, num, bandeira, ocrItens, ocrParaItens, pedirSenha: null, aoProgresso: null};
  g.Leitor = L;
  if (typeof module !== 'undefined') module.exports = L;
})(typeof window !== 'undefined' ? window : globalThis);
