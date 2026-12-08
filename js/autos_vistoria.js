// =========================================================================
// MÓDULO 6: AUTOS DE VISTORIA, AUTOPREENCHIMENTO & GABINETE JURÍDICO (RBAC)
// - Sub-vista 1 (Lançamento): Autopreenchimento instantâneo via RPC segura
//   lookup_instalacao_auto (sem expor base de dados ao Lançador!).
// - Sub-vista 2 (Fila CF1): Autos "Por Faturar" para lançamento posteriori
//   e validação técnica de caução (kWh / ECV).
// - Sub-vista 3 (Gabinete Jurídico): Pesquisa multi-critério nos 27,4k+
//   processos, KPIs do funil MP/Tribunal e ficha de tramitação judicial
//   auditada em santiago_autos_historico.
// =========================================================================

let autos6Iniciado = false;
let autos6SubVista = "lancamento"; // 'lancamento' | 'faturacao' | 'juridico'
let autos6Pagina = 1;
const AUTOS6_PAGE_SIZE = 50;
let autos6TotalFiltrado = 0;
let autos6ListaAtual = [];
let autos6LookupTimer = null;
let autos6DadosLookupAtual = null;
let autos6SimulacaoPerfil = ""; // Exclusivo Admin para testar vistas localmente ('', 'lancador_autos', 'juridico', 'gestor')
let autos6ProcessoAberto = null;

function escAutoHtml(val) {
  if (val === null || val === undefined) return "";
  return String(val)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function fmtAutoECV(val) {
  const n = Number(val) || 0;
  const abs = Math.abs(n);
  const sig = n < 0 ? "-" : "";
  if (abs >= 1e9) return sig + (abs / 1e9).toFixed(2).replace(".", ",") + " B ECV";
  if (abs >= 1e6) return sig + (abs / 1e6).toFixed(2).replace(".", ",") + " M ECV";
  return sig + String(Math.round(abs)).replace(/\B(?=(\d{3})+(?!\d))/g, ".") + " ECV";
}

function fmtAutoInt(val) {
  const n = Math.round(Number(val) || 0);
  return String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

async function fetchAutosAuth(url, options = {}) {
  try {
    let sess = (typeof sessaoAuthAtual !== "undefined" && sessaoAuthAtual)
      ? sessaoAuthAtual
      : (typeof lerSessaoGuardada === "function" ? lerSessaoGuardada() : null);
    if (sess && typeof renovarTokenSeNecessario === "function") {
      await renovarTokenSeNecessario(sess);
    }
  } catch (_) {}

  const buildHeaders = () => ({ ...HEADERS, ...(options.headers || {}) });
  let resp = await fetch(url, { ...options, headers: buildHeaders() });

  if (resp.status === 401) {
    try {
      const sess = (typeof sessaoAuthAtual !== "undefined" && sessaoAuthAtual)
        ? sessaoAuthAtual
        : (typeof lerSessaoGuardada === "function" ? lerSessaoGuardada() : null);
      if (sess?.refresh_token && typeof renovarTokenSeNecessario === "function") {
        const novo = await renovarTokenSeNecessario({ ...sess, expires_at: 0 });
        if (novo?.access_token) {
          resp = await fetch(url, { ...options, headers: buildHeaders() });
        }
      }
    } catch (_) {}
  }
  return resp;
}

function obterPermissoesEfetivasAutos() {
  const p = perfilUtilizadorAtual || { nivel_acesso: "visualizador" };
  const ehAdminReal = p.nivel_acesso === "admin";
  const nivelEfetivo = (ehAdminReal && autos6SimulacaoPerfil) ? autos6SimulacaoPerfil : p.nivel_acesso;

  if (nivelEfetivo === "lancador_autos") {
    return {
      ehAdminReal,
      nivelEfetivo,
      podeLancar: true,
      podeConsultarBase: false,
      podeValidarCF1: false,
      podeTramitarJuridico: false,
      podeExportar: false
    };
  }
  if (nivelEfetivo === "juridico") {
    return {
      ehAdminReal,
      nivelEfetivo,
      podeLancar: !!p.pode_lancar_autos && !autos6SimulacaoPerfil,
      podeConsultarBase: true,
      podeValidarCF1: false,
      podeTramitarJuridico: true,
      podeExportar: true
    };
  }
  if (nivelEfetivo === "admin" || nivelEfetivo === "direcao") {
    return {
      ehAdminReal,
      nivelEfetivo,
      podeLancar: true,
      podeConsultarBase: true,
      podeValidarCF1: true,
      podeTramitarJuridico: true,
      podeExportar: true
    };
  }
  if (nivelEfetivo === "gestor") {
    return {
      ehAdminReal,
      nivelEfetivo,
      podeLancar: true,
      podeConsultarBase: true,
      podeValidarCF1: true,
      podeTramitarJuridico: !!p.pode_gerir_juridico,
      podeExportar: !!p.pode_exportar
    };
  }
  return {
    ehAdminReal,
    nivelEfetivo,
    podeLancar: !!p.pode_lancar_autos || nivelEfetivo === "operador",
    podeConsultarBase: !!p.pode_gerir_juridico || (nivelEfetivo === "operador" && !!p.pode_ver_cf1),
    podeValidarCF1: false,
    podeTramitarJuridico: !!p.pode_gerir_juridico,
    podeExportar: !!p.pode_exportar
  };
}

function iniciarModuloAutosVistoria() {
  const perms = obterPermissoesEfetivasAutos();

  // Mostrar simulador de perfil apenas ao Administrador real
  const simWrap = document.getElementById("a6-admin-sim-wrap");
  if (simWrap) simWrap.style.display = perms.ehAdminReal ? "inline-flex" : "none";

  // Controlar visibilidade das 3 sub-abas conforme perfil
  const btnLanc = document.getElementById("a6-subtab-lancamento");
  const btnFat = document.getElementById("a6-subtab-faturacao");
  const btnJur = document.getElementById("a6-subtab-juridico");

  if (btnLanc) btnLanc.style.display = perms.podeLancar ? "inline-flex" : "none";
  if (btnFat) btnFat.style.display = (perms.podeConsultarBase && (perms.podeValidarCF1 || perms.nivelEfetivo === "juridico")) ? "inline-flex" : "none";
  if (btnJur) btnJur.style.display = perms.podeConsultarBase ? "inline-flex" : "none";

  // Banner de isolamento de segurança
  const secBadge = document.getElementById("a6-security-mode-badge");
  if (secBadge) {
    if (!perms.podeConsultarBase) {
      secBadge.textContent = "🔒 MODO LANÇADOR • BASE DE DADOS OCULTA (RLS ATIVO)";
      secBadge.style.color = "#FBBF24";
      secBadge.style.borderColor = "rgba(251,191,36,0.45)";
      secBadge.style.background = "rgba(251,191,36,0.14)";
    } else if (perms.podeTramitarJuridico && !perms.podeLancar) {
      secBadge.textContent = "⚖️ GABINETE JURÍDICO • CONSULTA & TRAMITAÇÃO PROCESSUAL";
      secBadge.style.color = "#A78BFA";
      secBadge.style.borderColor = "rgba(167,139,250,0.45)";
      secBadge.style.background = "rgba(167,139,250,0.15)";
    } else {
      secBadge.textContent = "🛡️ GESTÃO INTEGRADA • VISTORIA ➔ CF1 ➔ JURÍDICO";
      secBadge.style.color = "#34D399";
      secBadge.style.borderColor = "rgba(52,211,153,0.45)";
      secBadge.style.background = "rgba(16,185,129,0.14)";
    }
  }

  // Mostrar/ocultar faixa dos 6 indicadores KPI (oculta para Lançador)
  const kpiStrip = document.getElementById("a6-kpi-strip");
  if (kpiStrip) {
    kpiStrip.style.display = perms.podeConsultarBase ? "grid" : "none";
    kpiStrip.classList.toggle("hidden", !perms.podeConsultarBase);
  }

  // Inicializar data de vistoria padrão para hoje
  const dtInp = document.getElementById("a6-inp-data");
  if (dtInp && !dtInp.value) {
    dtInp.value = new Date().toISOString().slice(0, 10);
  }

  // Escolher sub-aba inicial autorizada
  let alvo = autos6SubVista;
  if (!perms.podeConsultarBase) {
    alvo = "lancamento";
  } else if (!perms.podeLancar && alvo === "lancamento") {
    alvo = "juridico";
  }
  selecionarSubVistaAutos(alvo);
  if (perms.podeConsultarBase && alvo === "lancamento") {
    carregarResumoAutosVistoria();
  }
  autos6Iniciado = true;
}

function simularPerfilAutosAdmin(novoPerfil) {
  autos6SimulacaoPerfil = novoPerfil || "";
  iniciarModuloAutosVistoria();
}

function selecionarSubVistaAutos(vista, preservarFiltros = false) {
  const perms = obterPermissoesEfetivasAutos();
  if (vista !== "lancamento" && !perms.podeConsultarBase) {
    vista = "lancamento";
  }
  autos6SubVista = vista;

  ["lancamento", "faturacao", "juridico"].forEach(v => {
    const btn = document.getElementById(`a6-subtab-${v}`);
    if (btn) {
      const ativo = v === vista;
      btn.style.background = ativo ? "var(--accent-cyan)" : "var(--bg-panel-elevated)";
      btn.style.color = ativo ? "#FFFFFF" : "var(--text-primary)";
      btn.style.borderColor = ativo ? "var(--accent-cyan)" : "var(--border-dim)";
    }
  });

  const paneLanc = document.getElementById("a6-pane-lancamento");
  const paneCons = document.getElementById("a6-pane-consulta");

  if (vista === "lancamento") {
    if (paneLanc) {
      paneLanc.classList.remove("hidden");
      paneLanc.style.display = "flex";
    }
    if (paneCons) {
      paneCons.classList.add("hidden");
      paneCons.style.display = "none";
    }
    carregarMeusLancamentosRecentes();
  } else {
    if (paneLanc) {
      paneLanc.classList.add("hidden");
      paneLanc.style.display = "none";
    }
    if (paneCons) {
      paneCons.classList.remove("hidden");
      paneCons.style.display = "flex";
    }

    const selCaucao = document.getElementById("a6-f-caucao");
    const tituloLista = document.getElementById("a6-consulta-titulo");
    if (vista === "faturacao") {
      if (selCaucao && !preservarFiltros) selCaucao.value = "Por Faturar";
      if (tituloLista) tituloLista.textContent = "🧾 Fila de Autos Pendentes de Faturação CF1 (Reconciliação Posteriori)";
    } else {
      if (selCaucao && !preservarFiltros && selCaucao.value === "Por Faturar") selCaucao.value = "";
      if (tituloLista) tituloLista.textContent = "⚖️ Carteira de Processos — Consulta & Seguimento do Departamento Jurídico";
    }
    carregarResumoAutosVistoria();
    pesquisarAutosBase(1);
  }
}

function filtrarPorCardKpiAutos(tipo) {
  const perms = obterPermissoesEfetivasAutos();
  if (!perms.podeConsultarBase) return;

  ["a6-f-busca", "a6-f-caucao", "a6-f-juridico", "a6-f-entrega", "a6-f-reinc"].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = "";
  });

  const setVal = (id, v) => {
    const el = document.getElementById(id);
    if (el) el.value = v;
  };

  if (tipo === "por_faturar") {
    setVal("a6-f-caucao", "Por Faturar");
    selecionarSubVistaAutos("faturacao", true);
    return;
  }
  if (tipo === "faturados") {
    setVal("a6-f-caucao", "FATURADOS_PAGOS");
  } else if (tipo === "gj_entregue") {
    setVal("a6-f-entrega", "Entregue");
  } else if (tipo === "mp_enviado") {
    setVal("a6-f-juridico", "Enviado ao MP");
  } else if (tipo === "tribunal") {
    setVal("a6-f-juridico", "TRIBUNAL_JULGADO");
  } else if (tipo === "reincidentes") {
    setVal("a6-f-reinc", "reinc");
  }
  selecionarSubVistaAutos("juridico", true);
}

// =========================================================================
// 1. AUTOPREENCHIMENTO INSTANTÂNEO (SANTIAGO CONSOLIDADO + PRÉ-PAGO)
// =========================================================================
function aoDigitarCilOuContadorAuto(valor) {
  clearTimeout(autos6LookupTimer);
  const v = String(valor || "").trim();
  const statusEl = document.getElementById("a6-lookup-status");
  if (!v || v.length < 4) {
    if (statusEl) {
      statusEl.textContent = "Digite o CIL (5, 6 ou 8 dígitos) ou Nº do Contador para autopreencher...";
      statusEl.style.color = "var(--text-muted)";
    }
    return;
  }
  autos6LookupTimer = setTimeout(() => executarLookupInstalacaoAuto(v), 350);
}

function aoAlternarSemCilAuto(marcado) {
  const inpBusca = document.getElementById("a6-inp-busca-cil");
  const camposAuto = ["a6-inp-nome", "a6-inp-uni", "a6-inp-localidade", "a6-inp-tipo-cli"];
  if (marcado) {
    autos6DadosLookupAtual = null;
    if (inpBusca) {
      inpBusca.value = "";
      inpBusca.disabled = true;
      inpBusca.placeholder = "Modo Clandestino (S/Registo) ativo";
    }
    camposAuto.forEach(id => {
      const el = document.getElementById(id);
      if (el) el.readOnly = false;
    });
    document.getElementById("a6-inp-cil-canon").value = "S/Registo";
    document.getElementById("a6-inp-id-cli").value = "";
    document.getElementById("a6-inp-pt").value = "";
    document.getElementById("a6-inp-contador").value = "";
    document.getElementById("a6-inp-marca").value = "";
    document.getElementById("a6-inp-tipo-cont").value = "S/Registo";
    document.getElementById("a6-inp-est-ctr").value = "Sem Contrato";
    document.getElementById("a6-inp-div-tot").value = "0 ECV";
    const badgeR = document.getElementById("a6-badge-reincidencia");
    if (badgeR) {
      badgeR.textContent = "⚡ Ligação Clandestina (S/Registo)";
      badgeR.style.background = "rgba(245,158,11,0.16)";
      badgeR.style.color = "#FBBF24";
      badgeR.style.borderColor = "rgba(245,158,11,0.45)";
    }
    const st = document.getElementById("a6-lookup-status");
    if (st) {
      st.textContent = "Modo S/Registo ativo: preencha o Nome/Referência, Unidade, Localidade e Morada/GPS.";
      st.style.color = "#FBBF24";
    }
  } else {
    if (inpBusca) {
      inpBusca.disabled = false;
      inpBusca.placeholder = "Ex: 14312, 202141, 60014312 ou Contador...";
      inpBusca.focus();
    }
  }
}

async function executarLookupInstalacaoAuto(termoManual) {
  const inp = document.getElementById("a6-inp-busca-cil");
  const termo = String(termoManual !== undefined ? termoManual : (inp?.value || "")).trim();
  const statusEl = document.getElementById("a6-lookup-status");
  if (!termo || termo.length < 3) return;

  if (statusEl) {
    statusEl.textContent = "⏳ A consultar Santiago Consolidado & Parque Pré-Pago...";
    statusEl.style.color = "var(--accent-cyan)";
  }

  try {
    const resp = await fetchAutosAuth(`${SUPABASE_URL}/rest/v1/rpc/lookup_instalacao_auto`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ p_termo: termo })
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const d = await resp.json();

    if (!d || !d.encontrado) {
      autos6DadosLookupAtual = null;
      if (statusEl) {
        statusEl.textContent = "⚠️ " + (d?.mensagem || "Instalação não encontrada.");
        statusEl.style.color = "#F87171";
      }
      return;
    }

    autos6DadosLookupAtual = d;
    const setV = (id, v) => { const el = document.getElementById(id); if (el) el.value = v ?? ""; };

    setV("a6-inp-cil-canon", d.cil || "");
    setV("a6-inp-id-cli", d.id_cliente || "");
    setV("a6-inp-nome", d.nome_cliente || "");
    setV("a6-inp-uni", d.desc_uni || "Praia");
    setV("a6-inp-localidade", d.localidade || "");
    setV("a6-inp-pt", d.pt || "");
    setV("a6-inp-contador", d.num_contador || "");
    setV("a6-inp-marca", d.marca_contador || "");
    setV("a6-inp-tipo-cont", d.tipo_contador || "Pós-Pago");
    setV("a6-inp-tipo-cli", d.tipo_cliente || "Domésticos");
    setV("a6-inp-est-ctr", d.estado_contrato || "Contrato em Vigor");
    setV("a6-inp-div-tot", fmtAutoECV(d.divida_total_ecv));

    if (d.lat && d.lon && !document.getElementById("a6-inp-gps")?.value) {
      setV("a6-inp-gps", `${d.lat}, ${d.lon}`);
    }

    const reincNum = Number(d.proxima_reincidencia_num) || 1;
    const badgeR = document.getElementById("a6-badge-reincidencia");
    if (badgeR) {
      if (reincNum >= 2) {
        badgeR.textContent = `🚨 REINCIDENTE: ${d.proxima_reincidencia_label} (${d.qtd_autos_anteriores} auto(s) ant.${d.ultimo_auto_resumo ? " • Últ: " + d.ultimo_auto_resumo : ""})`;
        badgeR.style.background = "rgba(239,68,68,0.18)";
        badgeR.style.color = "#F87171";
        badgeR.style.borderColor = "rgba(239,68,68,0.5)";
      } else {
        badgeR.textContent = "🟢 1ª Vez (Sem autos anteriores registados)";
        badgeR.style.background = "rgba(16,185,129,0.14)";
        badgeR.style.color = "#34D399";
        badgeR.style.borderColor = "rgba(16,185,129,0.4)";
      }
    }

    if (statusEl) {
      const ppInfo = d.prepago_info ? ` • Pré-Pago (${d.prepago_info.dias_sem_compra || 0}d s/ compra)` : "";
      statusEl.textContent = `✔ Autopreenchido via ${d.fonte} — CIL ${d.cil || "--"} • PT: ${d.pt || "S/PT"} • Dívida Viva: ${fmtAutoECV(d.divida_total_ecv)}${ppInfo}`;
      statusEl.style.color = "#34D399";
    }
  } catch (err) {
    if (statusEl) {
      statusEl.textContent = "Erro na consulta de autopreenchimento: " + err.message;
      statusEl.style.color = "#F87171";
    }
  }
}

function recalcularCaucaoIvaAuto() {
  const valSemIva = Number(document.getElementById("a6-inp-caucao-ecv")?.value || 0);
  const iva = Math.round(valSemIva * 0.08 * 100) / 100;
  const tot = Math.round((valSemIva + iva) * 100) / 100;
  const elTot = document.getElementById("a6-inp-caucao-tot");
  if (elTot) elTot.value = tot > 0 ? fmtAutoECV(tot) : "0 ECV (A calcular p/ CF1)";
}

function capturarGPSNavegadorAuto() {
  const inp = document.getElementById("a6-inp-gps");
  if (!navigator.geolocation) {
    alert("Geolocalização não suportada neste dispositivo.");
    return;
  }
  navigator.geolocation.getCurrentPosition(
    pos => {
      if (inp) inp.value = `${pos.coords.latitude.toFixed(6)}, ${pos.coords.longitude.toFixed(6)}`;
    },
    err => alert("Não foi possível obter o GPS: " + err.message),
    { enableHighAccuracy: true, timeout: 8000 }
  );
}

function limparFormularioLancamentoAuto() {
  autos6DadosLookupAtual = null;
  const chkSem = document.getElementById("a6-chk-sem-cil");
  if (chkSem) chkSem.checked = false;
  aoAlternarSemCilAuto(false);

  [
    "a6-inp-busca-cil", "a6-inp-cil-canon", "a6-inp-id-cli", "a6-inp-nome",
    "a6-inp-localidade", "a6-inp-pt", "a6-inp-contador", "a6-inp-marca",
    "a6-inp-morada", "a6-inp-gps", "a6-inp-folha", "a6-inp-equipa",
    "a6-inp-carga", "a6-inp-caucao-kwh", "a6-inp-caucao-ecv", "a6-inp-obs"
  ].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = "";
  });
  const dtInp = document.getElementById("a6-inp-data");
  if (dtInp) dtInp.value = new Date().toISOString().slice(0, 10);
  document.getElementById("a6-inp-div-tot").value = "0 ECV";
  recalcularCaucaoIvaAuto();

  const st = document.getElementById("a6-lookup-status");
  if (st) {
    st.textContent = "Digite o CIL (5, 6 ou 8 dígitos) ou Nº do Contador para autopreencher...";
    st.style.color = "var(--text-muted)";
  }
  const badgeR = document.getElementById("a6-badge-reincidencia");
  if (badgeR) {
    badgeR.textContent = "Aguardando CIL / Contador";
    badgeR.style.background = "var(--bg-panel-elevated)";
    badgeR.style.color = "var(--text-muted)";
    badgeR.style.borderColor = "var(--border-dim)";
  }
}

async function submeterNovoAutoVistoria(ev) {
  ev.preventDefault();
  const semCil = !!document.getElementById("a6-chk-sem-cil")?.checked;
  const cilCanon = document.getElementById("a6-inp-cil-canon")?.value.trim() || "";
  const nome = document.getElementById("a6-inp-nome")?.value.trim() || "";
  const msgEl = document.getElementById("a6-msg-submit");
  const btn = document.getElementById("a6-btn-submit");

  if (!semCil && (!cilCanon || cilCanon === "S/Registo")) {
    if (msgEl) {
      msgEl.style.color = "#F87171";
      msgEl.textContent = "⚠️ Pesquise um CIL/Contador válido para autopreencher, ou marque 'Sem CIL / Clandestino (S/Registo)'.";
    }
    return;
  }
  if (!nome) {
    if (msgEl) {
      msgEl.style.color = "#F87171";
      msgEl.textContent = "⚠️ Indique o Nome do Cliente ou Referência do Local.";
    }
    return;
  }

  const gpsRaw = document.getElementById("a6-inp-gps")?.value.trim() || "";
  let lat = autos6DadosLookupAtual?.lat || null;
  let lon = autos6DadosLookupAtual?.lon || null;
  if (gpsRaw) {
    const nums = gpsRaw.replace(/,/g, ".").match(/[-+]?\d+(?:\.\d+)?/g);
    if (nums && nums.length >= 2) {
      lat = nums[0];
      lon = nums[1];
    }
  }

  const dL = autos6DadosLookupAtual || {};
  const payload = {
    is_clandestino_sem_cil: semCil,
    cil: semCil ? "" : cilCanon,
    id_cliente: document.getElementById("a6-inp-id-cli")?.value || "",
    nome_cliente: nome,
    ilha: dL.ilha || "Santiago",
    desc_uni: document.getElementById("a6-inp-uni")?.value || "Praia",
    localidade: document.getElementById("a6-inp-localidade")?.value || "",
    morada: document.getElementById("a6-inp-morada")?.value || "",
    pt: document.getElementById("a6-inp-pt")?.value || "",
    coordenadas_gps: gpsRaw,
    lat: lat || "",
    lon: lon || "",
    num_contador: document.getElementById("a6-inp-contador")?.value || "",
    marca_contador: document.getElementById("a6-inp-marca")?.value || "",
    tipo_contador: document.getElementById("a6-inp-tipo-cont")?.value || "Pós-Pago",
    tipo_cliente: document.getElementById("a6-inp-tipo-cli")?.value || "Domésticos",
    estado_contrato: document.getElementById("a6-inp-est-ctr")?.value || "",
    dt_vistoria: document.getElementById("a6-inp-data")?.value || "",
    num_folha_auto: document.getElementById("a6-inp-folha")?.value || "",
    servico_origem: document.getElementById("a6-inp-servico")?.value || "DTCP",
    equipa_inspetora: document.getElementById("a6-inp-equipa")?.value || "",
    tipologia_fraude: document.getElementById("a6-inp-tipologia")?.value || "Bypass",
    origem_roubo: document.getElementById("a6-inp-origem")?.value || "",
    carga_amperes: document.getElementById("a6-inp-carga")?.value || "",
    estado_fornecimento: document.getElementById("a6-inp-fornecimento")?.value || "Cortado",
    meios_prova: document.getElementById("a6-inp-provas")?.value || "Com Fotos",
    divida_edec_ecv: dL.divida_edec_ecv || 0,
    divida_sul_ecv: dL.divida_sul_ecv || 0,
    divida_sa_ecv: dL.divida_sa_ecv || 0,
    divida_total_ecv: dL.divida_total_ecv || 0,
    caucao_kwh: document.getElementById("a6-inp-caucao-kwh")?.value || "0",
    caucao_ecv: document.getElementById("a6-inp-caucao-ecv")?.value || "0",
    observacoes_vistoria: document.getElementById("a6-inp-obs")?.value || ""
  };

  if (btn) {
    btn.disabled = true;
    btn.textContent = "A gravar auto com segurança...";
  }

  try {
    const resp = await fetchAutosAuth(`${SUPABASE_URL}/rest/v1/rpc/registar_novo_auto_vistoria`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ p_dados: payload })
    });
    if (!resp.ok) {
      const errTxt = await resp.text();
      throw new Error(errTxt || `HTTP ${resp.status}`);
    }
    const res = await resp.json();
    if (msgEl) {
      msgEl.style.color = "#34D399";
      msgEl.textContent = `✔ Auto #${res.id} registado com sucesso (${res.reincidencia_label} • Encaminhado p/ Fila CF1 e Gabinete Jurídico)!`;
    }
    limparFormularioLancamentoAuto();
    carregarMeusLancamentosRecentes();
    if (obterPermissoesEfetivasAutos().podeConsultarBase) {
      carregarResumoAutosVistoria();
    }
  } catch (err) {
    if (msgEl) {
      msgEl.style.color = "#F87171";
      msgEl.textContent = "Erro ao gravar auto: " + err.message;
    }
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = "💾 Registar Auto de Vistoria";
    }
  }
}

async function carregarMeusLancamentosRecentes() {
  const tbody = document.getElementById("a6-tbody-meus-recentes");
  if (!tbody) return;
  const emailAtual = (perfilUtilizadorAtual?.email || "").toLowerCase();
  if (!emailAtual) return;

  try {
    const url = `${SUPABASE_URL}/rest/v1/santiago_autos_vistoria?origem_registo=eq.WEB&criado_por_email=eq.${encodeURIComponent(emailAtual)}&select=id,dt_vistoria,num_folha_auto,cil,cil_original,nome_cliente,desc_uni,pt,tipologia_fraude,reincidencia_label,caucao_total_iva_ecv,estado_caucao,criado_em&order=criado_em.desc&limit=15`;
    const r = await fetchAutosAuth(url);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const rows = await r.json();
    if (!rows.length) {
      tbody.innerHTML = `<tr><td colspan="8" style="text-align:center; padding:16px; color:var(--text-muted);">Nenhum auto lançado por si nas últimas 72 horas.</td></tr>`;
      return;
    }
    tbody.innerHTML = rows.map(a => `
      <tr>
        <td class="mono">#${a.id}</td>
        <td class="mono">${escAutoHtml(a.dt_vistoria || "--")}</td>
        <td class="mono">${escAutoHtml(a.num_folha_auto || "--")}</td>
        <td class="mono" style="font-weight:700; color:var(--accent-cyan);">${escAutoHtml(a.cil || a.cil_original || "S/Registo")}</td>
        <td>${escAutoHtml(a.nome_cliente || "--")}</td>
        <td>${escAutoHtml(a.desc_uni || "")}${a.pt ? ` • <span class="mono">${escAutoHtml(a.pt)}</span>` : ""}</td>
        <td><span class="badge badge-warn">${escAutoHtml(a.tipologia_fraude)}</span> <span class="mono" style="font-size:10.5px;">(${escAutoHtml(a.reincidencia_label)})</span></td>
        <td class="mono" style="text-align:right;">${Number(a.caucao_total_iva_ecv) > 0 ? fmtAutoECV(a.caucao_total_iva_ecv) : '<span style="color:var(--text-muted);">Por calcular</span>'}</td>
      </tr>
    `).join("");
  } catch (e) {
    tbody.innerHTML = `<tr><td colspan="8" style="text-align:center; padding:14px; color:var(--text-muted);">Registos recentes indisponíveis.</td></tr>`;
  }
}

// =========================================================================
// 2. CONSULTA & SEGUIMENTO DO DEPARTAMENTO JURÍDICO + FILA CF1
// =========================================================================
async function carregarResumoAutosVistoria() {
  const perms = obterPermissoesEfetivasAutos();
  if (!perms.podeConsultarBase) return;

  const fUni = document.getElementById("a6-f-uni")?.value || null;
  const fAno = document.getElementById("a6-f-ano")?.value ? Number(document.getElementById("a6-f-ano").value) : null;

  try {
    const resp = await fetchAutosAuth(`${SUPABASE_URL}/rest/v1/rpc/get_resumo_autos_vistoria`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ p_ilha: null, p_uni: fUni, p_ano: fAno })
    });
    if (!resp.ok) {
      const errTxt = await resp.text();
      throw new Error(errTxt || `HTTP ${resp.status}`);
    }
    const d = await resp.json();
    const k = d.kpis || {};
    const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };

    set("a6-k-total", fmtAutoInt(k.total_autos));
    set("a6-k-total-sub", `${fmtAutoInt(k.com_cil)} c/ CIL (${fmtAutoInt(k.cils_unicos)} únicos) • ${fmtAutoInt(k.clandestinos_sem_cil)} S/Registo`);
    set("a6-k-porfat", fmtAutoInt(k.qtd_por_faturar));
    set("a6-k-porfat-sub", `Valorizado p/ faturar: ${fmtAutoECV(k.ecv_por_faturar)}`);
    set("a6-k-fatpago", fmtAutoInt(k.qtd_faturados_ou_pagos));
    set("a6-k-fatpago-sub", `${fmtAutoInt(k.qtd_pagos)} pagos • Caução tot.: ${fmtAutoECV(k.total_caucao_ecv)}`);
    set("a6-k-gj", fmtAutoInt(k.gj_entregues));
    set("a6-k-gj-sub", `Por entregar ao GJ: ${fmtAutoInt(k.gj_por_entregar)}`);
    set("a6-k-mp", fmtAutoInt(k.mp_enviados));
    set("a6-k-mp-sub", `A enviar ao MP: ${fmtAutoInt(k.mp_a_enviar)}`);
    set("a6-k-trib", fmtAutoInt(k.em_tribunal_ou_julgados));
    set("a6-k-trib-sub", `${fmtAutoInt(k.com_sentenca)} c/ sentença • ${fmtAutoInt(k.reincidentes)} reincidentes`);

    // Popular seletor de Unidades se ainda só tiver 1 opção
    const selUni = document.getElementById("a6-f-uni");
    if (selUni && selUni.options.length <= 1 && Array.isArray(d.unidades_disponiveis)) {
      const valAt = selUni.value;
      selUni.innerHTML = `<option value="">Todas as Unidades</option>` +
        d.unidades_disponiveis.map(u => `<option value="${escAutoHtml(u)}">${escAutoHtml(u)}</option>`).join("");
      selUni.value = valAt;
    }
  } catch (err) {
    console.warn("Aviso resumo autos:", err);
    const subEl = document.getElementById("a6-k-total-sub");
    if (subEl) subEl.textContent = "⚠️ Falha ao carregar resumo: " + (err?.message || "verifique sessão");
  }
}

async function pesquisarAutosBase(pagina = 1) {
  const perms = obterPermissoesEfetivasAutos();
  if (!perms.podeConsultarBase) return;

  autos6Pagina = Math.max(1, pagina);
  const tbody = document.getElementById("a6-tbody-processos");
  if (tbody) {
    tbody.innerHTML = `<tr><td colspan="11" style="text-align:center; padding:22px; color:var(--text-muted);">A carregar processos de autos...</td></tr>`;
  }

  const busca = (document.getElementById("a6-f-busca")?.value || "").trim();
  const fUni = document.getElementById("a6-f-uni")?.value || "";
  const fAno = document.getElementById("a6-f-ano")?.value || "";
  const fCaucao = document.getElementById("a6-f-caucao")?.value || "";
  const fJuridico = document.getElementById("a6-f-juridico")?.value || "";
  const fEntrega = document.getElementById("a6-f-entrega")?.value || "";
  const fReinc = document.getElementById("a6-f-reinc")?.value || "";

  const params = new URLSearchParams();
  params.set("select", "id,chave_origem,origem_registo,num_folha_auto,dt_vistoria,ano_vistoria,is_clandestino_sem_cil,cil,cil_original,nome_cliente,desc_uni,localidade,pt,num_contador,tipo_contador,tipologia_fraude,carga_amperes,reincidencia_num,reincidencia_label,divida_total_ecv,caucao_kwh,caucao_ecv,caucao_total_iva_ecv,estado_caucao,num_fatura_cf1,situacao_entrega_gj,dt_entrega_gj,estado_juridico,jurista_responsavel,dt_participacao_criminal,dt_entrada_tribunal,dt_julgamento,sentenca,pena_aplicada,equipa_inspetora,meios_prova,observacoes_vistoria,observacoes_juridico");
  params.set("order", "ano_vistoria.desc.nullslast,dt_vistoria.desc.nullslast,id.desc");

  if (fUni) params.set("desc_uni", `eq.${fUni}`);
  if (fAno) params.set("ano_vistoria", `eq.${fAno}`);
  if (fCaucao === "FATURADOS_PAGOS") {
    params.set("estado_caucao", "in.(Faturado,Em Acordo,Cobrado Parcialmente,Pago)");
  } else if (fCaucao) {
    params.set("estado_caucao", `eq.${fCaucao}`);
  }
  if (fJuridico === "TRIBUNAL_JULGADO") {
    params.set("estado_juridico", "in.(Em Tribunal,Julgado)");
  } else if (fJuridico) {
    params.set("estado_juridico", `eq.${fJuridico}`);
  }
  if (fEntrega) params.set("situacao_entrega_gj", `eq.${fEntrega}`);
  if (fReinc === "reinc") params.set("reincidencia_num", "gte.2");
  if (fReinc === "cland") params.set("is_clandestino_sem_cil", "eq.true");
  if (fReinc === "com_cil") params.set("is_clandestino_sem_cil", "eq.false");

  if (busca) {
    const digits = busca.replace(/[^0-9]/g, "");
    let cilCand = null;
    if (digits.length === 5) cilCand = "600" + digits;
    else if (digits.length === 6) cilCand = "60" + digits;
    else if (digits.length === 8) cilCand = digits;

    const cleanTxt = busca.replace(/[,()*]/g, " ").trim();
    const orParts = [
      `nome_cliente.ilike.*${cleanTxt}*`,
      `num_folha_auto.ilike.*${cleanTxt}*`,
      `jurista_responsavel.ilike.*${cleanTxt}*`,
      `localidade.ilike.*${cleanTxt}*`,
      `num_contador.ilike.*${cleanTxt}*`
    ];
    if (cilCand) orParts.unshift(`cil.eq.${cilCand}`);
    params.set("or", `(${orParts.join(",")})`);
  }

  const from = (autos6Pagina - 1) * AUTOS6_PAGE_SIZE;
  const to = from + AUTOS6_PAGE_SIZE - 1;

  try {
    const resp = await fetchAutosAuth(`${SUPABASE_URL}/rest/v1/santiago_autos_vistoria?${params.toString()}`, {
      headers: { "Prefer": "count=exact", "Range": `${from}-${to}` }
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const cr = resp.headers.get("content-range") || "";
    const totalMatch = cr.match(/\/(\d+)/);
    autos6TotalFiltrado = totalMatch ? Number(totalMatch[1]) : 0;
    autos6ListaAtual = await resp.json();

    renderizarTabelaProcessosAutos(autos6ListaAtual, perms);
  } catch (err) {
    if (tbody) {
      tbody.innerHTML = `<tr><td colspan="11" style="text-align:center; padding:22px; color:#F87171;">Erro na pesquisa: ${escAutoHtml(err.message)}</td></tr>`;
    }
  }
}

function renderizarTabelaProcessosAutos(rows, perms) {
  const tbody = document.getElementById("a6-tbody-processos");
  const pagEl = document.getElementById("a6-paginacao-info");
  const badgeCount = document.getElementById("a6-count-badge");

  if (badgeCount) badgeCount.textContent = `${fmtAutoInt(autos6TotalFiltrado)} processos`;

  if (!tbody) return;
  if (!rows.length) {
    tbody.innerHTML = `<tr><td colspan="11" style="text-align:center; padding:24px; color:var(--text-muted);">Nenhum processo encontrado para os filtros selecionados.</td></tr>`;
    if (pagEl) pagEl.textContent = "0 processos";
    return;
  }

  const corCaucao = (est) => {
    if (est === "Pago") return "color:#34D399; border-color:rgba(52,211,153,0.4); background:rgba(16,185,129,0.14);";
    if (est === "Faturado" || est === "Em Acordo" || est === "Cobrado Parcialmente") return "color:#60A5FA; border-color:rgba(96,165,250,0.4); background:rgba(59,130,246,0.14);";
    return "color:#FBBF24; border-color:rgba(251,191,36,0.45); background:rgba(245,158,11,0.15);";
  };

  const corJur = (est) => {
    if (est === "Enviado ao MP" || est === "Em Tribunal" || est === "Julgado") return "color:#C084FC; border-color:rgba(192,132,252,0.45); background:rgba(168,85,247,0.16);";
    if (est === "Arquivado" || est === "Anulado") return "color:var(--text-muted); border-color:var(--border-dim); background:var(--bg-panel-elevated);";
    return "color:#F87171; border-color:rgba(248,113,113,0.45); background:rgba(239,68,68,0.14);";
  };

  tbody.innerHTML = rows.map(r => {
    const cilTxt = r.cil ? String(r.cil) : (r.cil_original || "S/Registo");
    const reincHot = Number(r.reincidencia_num) >= 2;
    return `
      <tr style="cursor:pointer;" onclick="abrirModalProcessoAuto(${r.id})">
        <td class="mono" style="white-space:nowrap;">${escAutoHtml(r.dt_vistoria || r.ano_vistoria || "--")}${r.num_folha_auto ? `<div style="font-size:10px; color:var(--text-muted);">Folha ${escAutoHtml(r.num_folha_auto)}</div>` : ""}</td>
        <td class="mono" style="font-weight:700; color:${r.cil ? 'var(--accent-cyan)' : '#FBBF24'};">${escAutoHtml(cilTxt)}</td>
        <td>
          <div style="font-weight:700;">${escAutoHtml(r.nome_cliente || "Sem Nome")}</div>
          <div style="font-size:10.5px; color:var(--text-muted);">${escAutoHtml(r.desc_uni || "")}${r.localidade ? " • " + escAutoHtml(r.localidade) : ""}${r.pt ? ` • PT ${escAutoHtml(r.pt)}` : ""}</div>
        </td>
        <td>
          <div>${escAutoHtml(r.tipologia_fraude || "--")}</div>
          <div class="mono" style="font-size:10px; color:${reincHot ? '#F87171' : 'var(--text-muted)'}; font-weight:${reincHot ? '800' : '500'};">
            ${reincHot ? "🚨 " : ""}${escAutoHtml(r.reincidencia_label)}${r.carga_amperes ? ` • ${r.carga_amperes}A` : ""}
          </div>
        </td>
        <td class="mono" style="text-align:right;">${Number(r.caucao_total_iva_ecv) > 0 ? fmtAutoECV(r.caucao_total_iva_ecv) : '<span style="color:var(--text-muted);">--</span>'}</td>
        <td class="mono" style="text-align:right; color:#FBBF24;">${Number(r.divida_total_ecv) > 0 ? fmtAutoECV(r.divida_total_ecv) : "0 ECV"}</td>
        <td style="text-align:center;">
          <span class="badge" style="${corCaucao(r.estado_caucao)} font-size:10px;">${escAutoHtml(r.estado_caucao)}</span>
          ${r.num_fatura_cf1 ? `<div class="mono" style="font-size:9.5px; color:var(--text-muted); margin-top:2px;">Fat: ${escAutoHtml(r.num_fatura_cf1)}</div>` : ""}
        </td>
        <td style="text-align:center;">
          <span style="font-size:11px; font-weight:700; color:${r.situacao_entrega_gj === 'Entregue' ? '#34D399' : '#F87171'};">
            ${r.situacao_entrega_gj === "Entregue" ? "✔ Entregue" : "⏳ Por Entregar"}
          </span>
        </td>
        <td style="text-align:center;">
          <span class="badge" style="${corJur(r.estado_juridico)} font-size:10px;">${escAutoHtml(r.estado_juridico)}</span>
        </td>
        <td style="font-size:11px;">
          <div>${escAutoHtml(r.jurista_responsavel || "Não atribuído")}</div>
          ${r.sentenca ? `<div style="font-size:10px; color:#34D399; font-weight:700;">⚖️ ${escAutoHtml(r.sentenca)}</div>` : (r.dt_entrada_tribunal ? `<div class="mono" style="font-size:10px; color:#A78BFA;">Trib: ${escAutoHtml(r.dt_entrada_tribunal)}</div>` : "")}
        </td>
        <td style="text-align:right;">
          <button class="btn btn-sm" onclick="event.stopPropagation(); abrirModalProcessoAuto(${r.id})">
            ${perms.podeTramitarJuridico ? "⚖️ Tramitar" : "👁️ Abrir"}
          </button>
        </td>
      </tr>
    `;
  }).join("");

  const totPags = Math.max(1, Math.ceil(autos6TotalFiltrado / AUTOS6_PAGE_SIZE));
  if (pagEl) pagEl.textContent = `Página ${autos6Pagina} de ${fmtAutoInt(totPags)} (${fmtAutoInt(autos6TotalFiltrado)} processos)`;
  const btnPrev = document.getElementById("a6-btn-prev");
  const btnNext = document.getElementById("a6-btn-next");
  if (btnPrev) btnPrev.disabled = autos6Pagina <= 1;
  if (btnNext) btnNext.disabled = autos6Pagina >= totPags;
}

function limparFiltrosAutosBase() {
  ["a6-f-busca", "a6-f-uni", "a6-f-ano", "a6-f-caucao", "a6-f-juridico", "a6-f-entrega", "a6-f-reinc"].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = "";
  });
  carregarResumoAutosVistoria();
  pesquisarAutosBase(1);
}

// =========================================================================
// 3. MODAL DE TRAMITAÇÃO PROCESSUAL (JURÍDICO) & VALIDAÇÃO CAUÇÃO CF1
// =========================================================================
async function abrirModalProcessoAuto(autoId) {
  const proc = autos6ListaAtual.find(x => x.id === autoId);
  if (!proc) return;
  autos6ProcessoAberto = proc;
  const perms = obterPermissoesEfetivasAutos();

  const modal = document.getElementById("modal-processo-auto");
  if (!modal) return;

  document.getElementById("mpa-titulo").textContent = `Processo de Auto #${proc.id} — ${proc.cil || proc.cil_original || "S/Registo"}`;
  document.getElementById("mpa-sub").textContent = `${proc.nome_cliente || "Sem Nome"} • ${proc.desc_uni || ""} (${proc.localidade || ""})${proc.pt ? " • PT " + proc.pt : ""}`;

  // Resumo técnico somente-leitura (protegido contra edição jurídica!)
  document.getElementById("mpa-resumo-tecnico").innerHTML = `
    <div><strong>Data / Folha:</strong> <span class="mono">${escAutoHtml(proc.dt_vistoria || proc.ano_vistoria || "--")}</span> (Folha: <span class="mono">${escAutoHtml(proc.num_folha_auto || "--")}</span>)</div>
    <div><strong>Tipologia / Carga:</strong> ${escAutoHtml(proc.tipologia_fraude)} • <strong style="color:#F87171;">${escAutoHtml(proc.reincidencia_label)}</strong>${proc.carga_amperes ? ` • ${proc.carga_amperes} A` : ""}</div>
    <div><strong>Contador / Regime:</strong> <span class="mono">${escAutoHtml(proc.num_contador || "--")}</span> (${escAutoHtml(proc.tipo_contador || "--")}) • Provas: <strong>${escAutoHtml(proc.meios_prova || "--")}</strong></div>
    <div><strong>Equipa Inspetora:</strong> ${escAutoHtml(proc.equipa_inspetora || "--")}</div>
    <div><strong>Dívida Viva Consolidado:</strong> <strong class="mono" style="color:#FBBF24;">${fmtAutoECV(proc.divida_total_ecv)}</strong> • Caução Auto: <strong class="mono" style="color:#34D399;">${fmtAutoECV(proc.caucao_total_iva_ecv)}</strong> (${escAutoHtml(proc.estado_caucao)})</div>
    ${proc.observacoes_vistoria ? `<div><strong>Obs. Vistoria:</strong> ${escAutoHtml(proc.observacoes_vistoria)}</div>` : ""}
  `;

  // Preencher campos Jurídicos
  document.getElementById("mpa-entrega-gj").value = proc.situacao_entrega_gj || "Por Entregar";
  document.getElementById("mpa-dt-entrega").value = proc.dt_entrega_gj || "";
  document.getElementById("mpa-jurista").value = proc.jurista_responsavel || "";
  document.getElementById("mpa-estado-jur").value = proc.estado_juridico || "A enviar ao MP";
  document.getElementById("mpa-dt-part").value = proc.dt_participacao_criminal || "";
  document.getElementById("mpa-dt-trib").value = proc.dt_entrada_tribunal || "";
  document.getElementById("mpa-dt-julg").value = proc.dt_julgamento || "";
  document.getElementById("mpa-sentenca").value = proc.sentenca || "";
  document.getElementById("mpa-pena").value = proc.pena_aplicada || "";
  document.getElementById("mpa-obs-jur").value = proc.observacoes_juridico || "";

  // Bloquear/desbloquear edição jurídica conforme perfil
  const jurInputs = modal.querySelectorAll(".mpa-jur-ctrl");
  jurInputs.forEach(el => { el.disabled = !perms.podeTramitarJuridico; });
  const btnSaveJur = document.getElementById("mpa-btn-save-jur");
  if (btnSaveJur) btnSaveJur.style.display = perms.podeTramitarJuridico ? "inline-flex" : "none";

  // Secção validação Caução CF1 (Gestor / Direção / Admin)
  const boxCf1 = document.getElementById("mpa-box-cf1");
  if (boxCf1) {
    boxCf1.style.display = perms.podeValidarCF1 ? "block" : "none";
    document.getElementById("mpa-cf1-kwh").value = proc.caucao_kwh || 0;
    document.getElementById("mpa-cf1-ecv").value = proc.caucao_ecv || 0;
    document.getElementById("mpa-cf1-estado").value = proc.estado_caucao || "Por Faturar";
    document.getElementById("mpa-cf1-numfat").value = proc.num_fatura_cf1 || "";
  }

  document.getElementById("mpa-msg").textContent = "";
  modal.classList.remove("hidden");
  carregarHistoricoAuditoriaAuto(autoId);
}

function fecharModalProcessoAuto() {
  document.getElementById("modal-processo-auto")?.classList.add("hidden");
  autos6ProcessoAberto = null;
}

async function salvarTramitacaoJuridicaAuto(ev) {
  ev.preventDefault();
  if (!autos6ProcessoAberto) return;
  const msgEl = document.getElementById("mpa-msg");
  const btn = document.getElementById("mpa-btn-save-jur");

  const payload = {
    situacao_entrega_gj: document.getElementById("mpa-entrega-gj").value,
    dt_entrega_gj: document.getElementById("mpa-dt-entrega").value,
    jurista_responsavel: document.getElementById("mpa-jurista").value,
    estado_juridico: document.getElementById("mpa-estado-jur").value,
    dt_participacao_criminal: document.getElementById("mpa-dt-part").value,
    dt_entrada_tribunal: document.getElementById("mpa-dt-trib").value,
    dt_julgamento: document.getElementById("mpa-dt-julg").value,
    sentenca: document.getElementById("mpa-sentenca").value,
    pena_aplicada: document.getElementById("mpa-pena").value,
    observacoes_juridico: document.getElementById("mpa-obs-jur").value
  };

  if (btn) btn.disabled = true;
  try {
    const resp = await fetchAutosAuth(`${SUPABASE_URL}/rest/v1/rpc/atualizar_processo_juridico_auto`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ p_auto_id: autos6ProcessoAberto.id, p_dados: payload })
    });
    if (!resp.ok) throw new Error(await resp.text());
    if (msgEl) {
      msgEl.style.color = "#34D399";
      msgEl.textContent = "✔ Seguimento jurídico guardado e registado no histórico de auditoria!";
    }
    carregarResumoAutosVistoria();
    pesquisarAutosBase(autos6Pagina);
    carregarHistoricoAuditoriaAuto(autos6ProcessoAberto.id);
  } catch (err) {
    if (msgEl) {
      msgEl.style.color = "#F87171";
      msgEl.textContent = "Erro: " + err.message;
    }
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function salvarValidacaoCaucaoCF1Auto() {
  if (!autos6ProcessoAberto) return;
  const msgEl = document.getElementById("mpa-msg");
  const payload = {
    caucao_kwh: document.getElementById("mpa-cf1-kwh").value,
    caucao_ecv: document.getElementById("mpa-cf1-ecv").value,
    estado_caucao: document.getElementById("mpa-cf1-estado").value,
    num_fatura_cf1: document.getElementById("mpa-cf1-numfat").value
  };
  try {
    const resp = await fetchAutosAuth(`${SUPABASE_URL}/rest/v1/rpc/atualizar_caucao_auto`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ p_auto_id: autos6ProcessoAberto.id, p_dados: payload })
    });
    if (!resp.ok) throw new Error(await resp.text());
    if (msgEl) {
      msgEl.style.color = "#34D399";
      msgEl.textContent = "✔ Valores de Caução / Faturação CF1 atualizados com sucesso!";
    }
    carregarResumoAutosVistoria();
    pesquisarAutosBase(autos6Pagina);
    carregarHistoricoAuditoriaAuto(autos6ProcessoAberto.id);
  } catch (err) {
    if (msgEl) {
      msgEl.style.color = "#F87171";
      msgEl.textContent = "Erro CF1: " + err.message;
    }
  }
}

async function carregarHistoricoAuditoriaAuto(autoId) {
  const box = document.getElementById("mpa-historico-list");
  if (!box) return;
  try {
    const r = await fetchAutosAuth(`${SUPABASE_URL}/rest/v1/santiago_autos_historico?auto_id=eq.${autoId}&select=*&order=registado_em.desc&limit=10`);
    if (!r.ok) throw new Error();
    const list = await r.json();
    if (!list.length) {
      box.innerHTML = `<div style="color:var(--text-muted); font-size:11px;">Registo migrado da base histórica sem alterações manuais recentes.</div>`;
      return;
    }
    box.innerHTML = list.map(h => {
      const dt = new Date(h.registado_em).toLocaleString("pt-PT");
      return `<div style="padding:5px 8px; border-left:2px solid var(--accent-cyan); background:var(--bg-panel-elevated); font-size:11px; margin-bottom:4px;">
        <strong>${escAutoHtml(h.acao)}</strong> por <span class="mono">${escAutoHtml(h.utilizador_nome || h.utilizador_email)}</span> em <span class="mono">${escAutoHtml(dt)}</span>
      </div>`;
    }).join("");
  } catch (e) {
    box.innerHTML = "";
  }
}

async function exportarAutosFiltradosCSV() {
  const perms = obterPermissoesEfetivasAutos();
  if (!perms.podeConsultarBase || !perms.podeExportar) {
    alert("Exportação reservada ao Departamento Jurídico, Gestores Autorizados e Administração.");
    return;
  }
  if (!autos6ListaAtual.length) {
    alert("Sem processos carregados para exportar.");
    return;
  }
  const cols = [
    "id", "dt_vistoria", "ano_vistoria", "num_folha_auto", "cil", "cil_original",
    "nome_cliente", "desc_uni", "localidade", "pt", "num_contador", "tipo_contador",
    "tipologia_fraude", "reincidencia_label", "carga_amperes", "caucao_kwh",
    "caucao_total_iva_ecv", "estado_caucao", "num_fatura_cf1", "divida_total_ecv",
    "situacao_entrega_gj", "estado_juridico", "jurista_responsavel",
    "dt_participacao_criminal", "dt_entrada_tribunal", "sentenca"
  ];
  const linhas = [
    cols.join(";"),
    ...autos6ListaAtual.map(r => cols.map(c => `"${String(r[c] ?? "").replace(/"/g, '""')}"`).join(";"))
  ];
  const csv = "\uFEFF" + linhas.join("\r\n");
  if (typeof salvarOuBaixarCSV === "function") {
    salvarOuBaixarCSV(`autos_vistoria_juridico_${new Date().toISOString().slice(0, 10)}.csv`, csv);
  }
}
