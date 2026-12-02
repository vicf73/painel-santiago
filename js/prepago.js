// =========================================================================
// MÓDULO 4: PRÉ-PAGAMENTO — MEDIDORES, TRANSAÇÕES TOKEN, GIS CANVAS & BRIGADA
// =========================================================================
let PREPAGO_DADOS = null;
let PREPAGO_FILTRADOS = [];
let PREPAGO_PROG_SET = new Set();
let prepagoPaginaAtual = 1;
const PREPAGO_PAGE_SIZE = 150;

let mapMod4 = null;
let rendererPrepagoCanvas = null;
let layerPrepagoSat = null;
let layerPrepagoRuas = null;
let layerPrepagoPoligonos = null;
let layerPrepagoPontos = null;
let layerPrepagoDestaque = null;
let usandoPrepagoRuas = false;
let medidorFocoPrepago = null;

async function carregarProgPrepagoSupabase() {
  try {
    const resp = await fetch(
      `${SUPABASE_URL}/rest/v1/prepago_santiago?prog=eq.x&select=medidor`,
      { headers: HEADERS }
    );
    if (resp.ok) {
      const rows = await resp.json();
      PREPAGO_PROG_SET = new Set((rows || []).map(r => String(r.medidor || "").trim()).filter(Boolean));
    }
  } catch (err) {
    console.warn("Aviso ao carregar marcações prog Pré-Pago:", err);
  }
  atualizarBadgeProgPrepago();
}

function atualizarBadgeProgPrepago() {
  const el = document.getElementById("p4-badge-prog");
  if (!el) return;
  const qtd = PREPAGO_PROG_SET.size;
  const fRegra = document.getElementById("p4-filtro-regra")?.value || "";
  const ativo = fRegra === "prog_x";
  el.textContent = `📋 Brigada: ${qtd.toLocaleString("pt-PT")} marcado${qtd === 1 ? "" : "s"}`;
  el.style.borderColor = ativo ? "#38BDF8" : (qtd > 0 ? "rgba(52,211,153,0.55)" : "var(--border-dim)");
  el.style.background = ativo ? "rgba(56,189,248,0.2)" : (qtd > 0 ? "rgba(16,185,129,0.14)" : "var(--bg-panel-elevated)");
  el.style.color = ativo ? "#38BDF8" : (qtd > 0 ? "#34D399" : "var(--text-secondary)");
}

function filtrarBrigadaPrepagoToggle() {
  const sel = document.getElementById("p4-filtro-regra");
  if (!sel) return;
  sel.value = sel.value === "prog_x" ? "" : "prog_x";
  aplicarFiltrosPrepago();
}

async function alternarProgPrepago(medidor, ev) {
  if (ev && typeof ev.stopPropagation === "function") ev.stopPropagation();
  const med = String(medidor || "").trim();
  if (!med) return;
  const jaMarcado = PREPAGO_PROG_SET.has(med);
  const novoVal = jaMarcado ? null : "x";

  if (jaMarcado) PREPAGO_PROG_SET.delete(med);
  else PREPAGO_PROG_SET.add(med);
  atualizarBadgeProgPrepago();
  renderizarTabelaPrepago();

  try {
    const resp = await fetch(
      `${SUPABASE_URL}/rest/v1/prepago_santiago?medidor=eq.${encodeURIComponent(med)}`,
      {
        method: "PATCH",
        headers: { ...HEADERS, "Content-Type": "application/json", "Prefer": "return=minimal" },
        body: JSON.stringify({ prog: novoVal }),
      }
    );
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  } catch (err) {
    if (jaMarcado) PREPAGO_PROG_SET.add(med);
    else PREPAGO_PROG_SET.delete(med);
    atualizarBadgeProgPrepago();
    renderizarTabelaPrepago();
    console.error("Erro ao gravar prog em prepago_santiago:", err);
    alert("Não foi possível atualizar a marcação de brigada no Supabase: " + err.message);
  }
}

async function carregarDadosPrepago(forcar = false) {
  if (!PREPAGO_DADOS || forcar) {
    try {
      const [respGold] = await Promise.all([
        fetch(`${SUPABASE_URL}/rest/v1/santiago_marts_gold?chave=eq.prepago_analise&select=dados`, { headers: HEADERS }),
        carregarProgPrepagoSupabase(),
      ]);
      if (respGold.ok) {
        const rows = await respGold.json();
        if (rows.length && rows[0].dados?.resumo) {
          PREPAGO_DADOS = rows[0].dados;
        }
      }
    } catch (err) {
      console.error("Erro ao carregar Pré-Pagamento:", err);
    }
  } else {
    atualizarBadgeProgPrepago();
  }
  if (!PREPAGO_DADOS) return;

  popularFiltrosPrepago();
  iniciarMapaPrepago();
  aplicarFiltrosPrepago(true);
}

function atualizarKPIsPrepago() {
  if (!PREPAGO_DADOS) return;
  const r = PREPAGO_DADOS.resumo || {};
  const meds = PREPAGO_FILTRADOS;
  const total = meds.length;
  const comGeo = meds.filter(m => m.lat !== null && m.lon !== null).length;
  const totKwh = meds.reduce((s, m) => s + Number(m.total_kwh || 0), 0);
  const totEcv = meds.reduce((s, m) => s + Number(m.total_ecv || 0), 0);
  const sem30 = meds.filter(m => m.dias_sem_compra > 30 && !m.recem).length;
  const sem60 = meds.filter(m => m.dias_sem_compra > 60).length;
  const sem90 = meds.filter(m => m.dias_sem_compra > 90).length;
  const desvio50 = meds.filter(m => m.kwh_mes_hist >= 15 && m.desvio_pct !== null && m.desvio_pct <= -50).length;
  const valBaixo = meds.filter(m => m.qtd_compras > 0 && !m.recem && (m.kwh_mes_recente < 15 || (m.ticket_medio_ecv < 500 && m.qtd_compras >= 3))).length;
  const comCea = meds.filter(m => (m.cea_fraude || 0) > 0).length;

  const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  setTxt("p4-kpi-medidores", total.toLocaleString("pt-PT"));
  const pctGeo = total > 0 ? ((comGeo / total) * 100).toFixed(1) : "0.0";
  setTxt("p4-kpi-medidores-sub", `${comGeo.toLocaleString("pt-PT")} c/ GPS (${pctGeo}%) • até ${r.dt_max || "--"}`);

  const mwh = totKwh / 1000.0;
  const mecv = totEcv / 1e6;
  const pm = totKwh > 0 ? (totEcv / totKwh) : 0;
  setTxt("p4-kpi-vendas", `${mwh.toLocaleString("pt-PT", { maximumFractionDigits: 1 })} MWh`);
  setTxt("p4-kpi-vendas-sub", `${mecv.toLocaleString("pt-PT", { maximumFractionDigits: 1 })}M ECV • PM: ${pm.toFixed(2)} ECV/kWh`);

  setTxt("p4-kpi-semcompra", sem60.toLocaleString("pt-PT"));
  setTxt("p4-kpi-semcompra-sub", `>30d: ${sem30.toLocaleString("pt-PT")} • >90d: ${sem90.toLocaleString("pt-PT")}`);

  setTxt("p4-kpi-desvio", desvio50.toLocaleString("pt-PT"));
  setTxt("p4-kpi-desvio-sub", comCea > 0 ? `Queda ≥50% • ⚡ ${comCea.toLocaleString("pt-PT")} c/ Auto CEA` : `Queda >= 50% (últ. 60d vs hist.)`);

  setTxt("p4-kpi-valorbaixo", valBaixo.toLocaleString("pt-PT"));
  setTxt("p4-kpi-valorbaixo-sub", `< 15 kWh/mês ou ticket < 500 ECV`);
}

function popularFiltrosPrepago() {
  if (!PREPAGO_DADOS) return;
  const meds = PREPAGO_DADOS.medidores || [];
  const fUni = document.getElementById("p4-filtro-uni")?.value || "";
  const fLoc = document.getElementById("p4-filtro-localidade")?.value || "";

  const fillSel = (id, vals, placeholder) => {
    const sel = document.getElementById(id);
    if (!sel) return;
    const atual = sel.value;
    const escHtml = s => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
    sel.innerHTML = `<option value="">${placeholder}</option>` + vals.map(v => `<option value="${escHtml(v)}">${escHtml(v)}</option>`).join("");
    if (atual && vals.includes(atual)) sel.value = atual;
    else sel.value = "";
  };

  const unis = [...new Set(meds.map(m => m.desc_uni).filter(Boolean))].sort();
  fillSel("p4-filtro-uni", unis, "Todas Unidades");

  const uniAtiva = document.getElementById("p4-filtro-uni")?.value || "";
  const baseLoc = uniAtiva ? meds.filter(m => m.desc_uni === uniAtiva) : meds;
  const locs = [...new Set(baseLoc.map(m => m.localidade).filter(Boolean))].sort();
  fillSel("p4-filtro-localidade", locs, uniAtiva ? `Localidades (${uniAtiva})` : "Todas Localidades");

  const locAtiva = document.getElementById("p4-filtro-localidade")?.value || "";
  const basePT = locAtiva ? baseLoc.filter(m => m.localidade === locAtiva) : baseLoc;
  const pts = [...new Set(basePT.map(m => m.pt).filter(p => p && p !== "Sem PT"))].sort();
  fillSel("p4-filtro-pt", pts, (locAtiva || uniAtiva) ? `PTs (${pts.length})` : "Todos os PTs");
}

function aoMudarFiltroCascataPrepago(nivel) {
  popularFiltrosPrepago();
  aplicarFiltrosPrepago(true);
}

function corRiscoPrepago(risco) {
  if (risco === "critico") return "#E15759";
  if (risco === "alerta") return "#F28E2B";
  if (risco === "desvio") return "#60A5FA";
  return "#34D399";
}

function corPoligonoTaxaCritica(pctCrit) {
  if (pctCrit >= 45) return "#EF4444";
  if (pctCrit >= 30) return "#F59E0B";
  if (pctCrit >= 15) return "#38BDF8";
  return "#10B981";
}

function labelRiscoPrepago(risco, recem = false) {
  if (risco === "critico") return "CRÍTICO (BYPASS)";
  if (risco === "alerta") return "ALERTA (VALOR BAIXO)";
  if (risco === "desvio") return "DESVIO MODERADO";
  if (recem) return "RECÉM-INSTALADO";
  return "NORMAL";
}

function iniciarMapaPrepago() {
  const box = document.getElementById("map-mod4-prepago");
  if (!box || typeof L === "undefined") return;
  if (!mapMod4) {
    rendererPrepagoCanvas = L.canvas({ padding: 0.5 });
    mapMod4 = L.map("map-mod4-prepago", { zoomControl: true, preferCanvas: true }).setView([15.05, -23.60], 11);
    layerPrepagoSat = L.tileLayer("https://mt1.google.com/vt/lyrs=y&x={x}&y={y}&z={z}", { maxZoom: 20, attribution: "Google Satellite Hybrid" });
    layerPrepagoRuas = L.tileLayer("https://mt1.google.com/vt/lyrs=m&x={x}&y={y}&z={z}", { maxZoom: 20, attribution: "Google Maps" });
    layerPrepagoSat.addTo(mapMod4);
    layerPrepagoPoligonos = L.featureGroup().addTo(mapMod4);
    layerPrepagoPontos = L.featureGroup().addTo(mapMod4);
    layerPrepagoDestaque = L.featureGroup().addTo(mapMod4);
  }
  setTimeout(() => mapMod4.invalidateSize(), 80);
}

function alternarCamadaMapaPrepago() {
  if (!mapMod4) return;
  usandoPrepagoRuas = !usandoPrepagoRuas;
  if (usandoPrepagoRuas) {
    mapMod4.removeLayer(layerPrepagoSat);
    layerPrepagoRuas.addTo(mapMod4);
  } else {
    mapMod4.removeLayer(layerPrepagoRuas);
    layerPrepagoSat.addTo(mapMod4);
  }
}

function centrarMapaPrepago() {
  if (!mapMod4) return;
  const bPts = layerPrepagoPontos?.getBounds();
  if (bPts && bPts.isValid()) {
    mapMod4.fitBounds(bPts, { padding: [24, 24], maxZoom: 16 });
    return;
  }
  const bPoly = layerPrepagoPoligonos?.getBounds();
  if (bPoly && bPoly.isValid()) {
    mapMod4.fitBounds(bPoly, { padding: [24, 24], maxZoom: 16 });
  }
}

function aplicarFiltrosPrepago(autoZoom = true) {
  if (!PREPAGO_DADOS) return;
  const fRisco = document.getElementById("p4-filtro-risco")?.value || "";
  const fRegra = document.getElementById("p4-filtro-regra")?.value || "";
  const fUni = document.getElementById("p4-filtro-uni")?.value || "";
  const fLoc = document.getElementById("p4-filtro-localidade")?.value || "";
  const fPT = document.getElementById("p4-filtro-pt")?.value || "";
  const fMod = document.getElementById("p4-filtro-modelo")?.value || "";
  const fBusca = (document.getElementById("p4-filtro-busca")?.value || "").trim().toLowerCase();

  PREPAGO_FILTRADOS = (PREPAGO_DADOS.medidores || []).filter(m => {
    if (fRisco === "sem_60d" && !(m.dias_sem_compra > 60)) return false;
    else if (fRisco && fRisco !== "sem_60d" && m.risco !== fRisco) return false;

    if (fRegra === "desvio_50" && !(m.kwh_mes_hist >= 15 && m.desvio_pct !== null && m.desvio_pct <= -50)) return false;
    if (fRegra === "lt_15kwh" && !(m.qtd_compras > 0 && !m.recem && m.kwh_mes_recente < 15)) return false;
    if (fRegra === "sem_3m" && !(m.dias_sem_compra > 90)) return false;
    if (fRegra === "prog_x" && !PREPAGO_PROG_SET.has(m.medidor)) return false;
    if (fRegra === "cea_fraude" && !((m.cea_fraude || 0) > 0)) return false;
    if (fRegra === "recem" && !m.recem) return false;

    if (fUni && m.desc_uni !== fUni) return false;
    if (fLoc && m.localidade !== fLoc) return false;
    if (fPT && m.pt !== fPT) return false;
    if (fMod && !(m.modelo || "").toUpperCase().includes(fMod)) return false;
    if (fBusca) {
      const alvo = `${m.medidor} ${m.cil || ""} ${m.nome} ${m.pt} ${m.localidade} ${m.desc_uni || ""}`.toLowerCase();
      if (!alvo.includes(fBusca)) return false;
    }
    return true;
  });

  prepagoPaginaAtual = 1;
  atualizarBadgeProgPrepago();
  atualizarKPIsPrepago();
  renderizarGraficoMensalPrepago();
  renderizarDonutRiscoPrepago();
  renderizarCanaisFaixasPrepago();
  renderizarRankingPTsPrepago();
  renderizarPontosMapaPrepago(autoZoom);
  renderizarTabelaPrepago();
}

function mudarPaginaPrepago(novaPag) {
  const totalPags = Math.max(1, Math.ceil(PREPAGO_FILTRADOS.length / PREPAGO_PAGE_SIZE));
  prepagoPaginaAtual = Math.min(totalPags, Math.max(1, novaPag));
  renderizarTabelaPrepago();
}

function limparFiltrosPrepago() {
  ["p4-filtro-risco", "p4-filtro-regra", "p4-filtro-uni", "p4-filtro-localidade", "p4-filtro-pt", "p4-filtro-modelo", "p4-filtro-busca"].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = "";
  });
  medidorFocoPrepago = null;
  if (layerPrepagoDestaque) layerPrepagoDestaque.clearLayers();
  popularFiltrosPrepago();
  aplicarFiltrosPrepago(true);
}

function _popupMedidorPrepagoHTML(m) {
  const cor = corRiscoPrepago(m.risco);
  const desvioTxt = m.desvio_pct !== null ? `${m.desvio_pct > 0 ? "+" : ""}${m.desvio_pct}%` : "—";
  const marcado = PREPAGO_PROG_SET.has(m.medidor);
  const cilTxt = m.cil ? ` • CIL: <b>${m.cil}</b>` : "";
  const ceaTxt = (m.cea_fraude || 0) > 0
    ? `<div style="margin-top:4px; color:#FCA5A5; font-weight:700;">⚡ Histórico Fraude CEA: ${m.cea_fraude} auto(s) (${m.cea_insp} insp.)</div>`
    : "";
  return `
    <div style="font-family:var(--font-sans, Segoe UI, sans-serif); font-size:11.5px; line-height:1.45; min-width:235px; color:#0F172A;">
      <div style="font-weight:800; font-size:12.5px; border-bottom:1px solid #CBD5E1; padding-bottom:4px; margin-bottom:5px;">
        📟 ${m.medidor}${cilTxt}
      </div>
      <div><b>Cliente:</b> ${m.nome || "--"}</div>
      <div><b>PT:</b> ${m.pt} <span style="color:#475569;">(${m.pt_origem || "--"})</span></div>
      <div><b>Local:</b> ${m.localidade || "--"} • ${m.desc_uni || "--"}</div>
      <div><b>Estado:</b> <span style="color:${cor}; font-weight:800;">${labelRiscoPrepago(m.risco, m.recem)}</span></div>
      <div><b>Últ. Compra:</b> ${m.dt_ultima || "Sem registo"} (<b>${m.dias_sem_compra}d</b>)</div>
      <div><b>Consumo:</b> Hist. <b>${m.kwh_mes_hist.toFixed(1)}</b> → Rec. <b>${m.kwh_mes_recente.toFixed(1)} kWh/mês</b> (${desvioTxt})</div>
      ${ceaTxt}
      <div style="display:flex; gap:6px; margin-top:8px;">
        <button onclick="alternarProgPrepago('${m.medidor}', event)" style="flex:1; padding:4px 8px; border-radius:4px; border:1px solid ${marcado ? '#059669' : '#2563EB'}; background:${marcado ? '#10B981' : '#EFF6FF'}; color:${marcado ? '#FFFFFF' : '#1D4ED8'}; font-weight:700; font-size:11px; cursor:pointer;">
          ${marcado ? "✓ Na Brigada (Remover)" : "📋 Marcar p/ Brigada"}
        </button>
        <button onclick="isolarMedidorTabelaPrepago('${m.medidor}')" style="padding:4px 8px; border-radius:4px; border:1px solid #64748B; background:#F8FAFC; color:#1E293B; font-weight:600; font-size:11px; cursor:pointer;">
          🔎 Tabela
        </button>
      </div>
    </div>
  `;
}

function isolarMedidorTabelaPrepago(medidor) {
  const inp = document.getElementById("p4-filtro-busca");
  if (!inp) return;
  inp.value = inp.value === medidor ? "" : medidor;
  medidorFocoPrepago = medidor;
  aplicarFiltrosPrepago(false);
}

function voarParaMedidorPrepago(medidor) {
  if (!PREPAGO_DADOS || !mapMod4) return;
  const m = (PREPAGO_DADOS.medidores || []).find(x => x.medidor === medidor);
  if (!m) return;
  medidorFocoPrepago = medidor;
  renderizarTabelaPrepago();

  const mapBox = document.getElementById("map-mod4-prepago");
  if (mapBox) mapBox.scrollIntoView({ behavior: "smooth", block: "center" });

  if (layerPrepagoDestaque) layerPrepagoDestaque.clearLayers();

  if (m.lat !== null && m.lon !== null) {
    mapMod4.flyTo([m.lat, m.lon], 19, { duration: 0.85 });
    if (layerPrepagoDestaque) {
      const haloExt = L.circleMarker([m.lat, m.lon], {
        radius: 16,
        color: "#38BDF8",
        weight: 2.5,
        dashArray: "4 3",
        fillColor: "#38BDF8",
        fillOpacity: 0.15,
      }).addTo(layerPrepagoDestaque);
      const haloInt = L.circleMarker([m.lat, m.lon], {
        radius: 8,
        color: "#FFFFFF",
        weight: 2.5,
        fillColor: corRiscoPrepago(m.risco),
        fillOpacity: 0.95,
      }).addTo(layerPrepagoDestaque);
      haloInt.bindPopup(_popupMedidorPrepagoHTML(m)).openPopup();
    }
  } else if (m.pt && m.pt !== "Sem PT" && PREPAGO_DADOS.poligonos_pts?.[m.pt]) {
    const polyTmp = L.polygon(PREPAGO_DADOS.poligonos_pts[m.pt]);
    mapMod4.fitBounds(polyTmp.getBounds(), { padding: [30, 30], maxZoom: 17 });
    if (typeof mostrarToastExportacao === "function") {
      mostrarToastExportacao(`ℹ️ Medidor ${m.medidor} sem coordenada individual — centrado no polígono do PT ${m.pt}.`, true);
    }
  } else if (typeof mostrarToastExportacao === "function") {
    mostrarToastExportacao(`⚠️ Medidor ${m.medidor} (${m.localidade || "Sem local"}) ainda não possui coordenadas GPS registadas.`, false);
  }
}

function renderizarPontosMapaPrepago(autoZoom = true) {
  if (!mapMod4 || !layerPrepagoPontos) return;

  // Estatísticas por PT sobre o universo filtrado (ou do PT) para coloração coroplética semafórica
  const statsPT = {};
  (PREPAGO_DADOS?.medidores || []).forEach(m => {
    if (!m.pt || m.pt === "Sem PT") return;
    if (!statsPT[m.pt]) statsPT[m.pt] = { tot: 0, crit: 0 };
    statsPT[m.pt].tot += 1;
    if (m.risco === "critico") statsPT[m.pt].crit += 1;
  });

  if (layerPrepagoPoligonos) {
    layerPrepagoPoligonos.clearLayers();
    const poligs = PREPAGO_DADOS?.poligonos_pts || {};
    const pntMap = PREPAGO_DADOS?.pnt_por_pt || {};
    const fPT = document.getElementById("p4-filtro-pt")?.value || "";
    const ptsVisiveis = new Set(PREPAGO_FILTRADOS.map(m => m.pt).filter(p => p && p !== "Sem PT"));

    Object.entries(poligs).forEach(([ptNome, aneis]) => {
      if (fPT && ptNome !== fPT) return;
      if (!fPT && !ptsVisiveis.has(ptNome)) return;
      const ehSel = Boolean(fPT && ptNome === fPT);
      const st = statsPT[ptNome] || { tot: 0, crit: 0 };
      const pctCrit = st.tot > 0 ? (st.crit / st.tot) * 100 : 0;
      const corSem = corPoligonoTaxaCritica(pctCrit);
      const pntInfo = pntMap[ptNome];
      const pntHtml = pntInfo && pntInfo.taxa_pnt_pct != null
        ? `<br>Perda PNT Transformador: <b style="color:#FBBF24;">${pntInfo.taxa_pnt_pct.toFixed(1)}%</b> (${pntInfo.perda_pnt_mwh} MWh)`
        : "";

      const poly = L.polygon(aneis, {
        color: ehSel ? "#FFFFFF" : corSem,
        weight: ehSel ? 3.2 : 1.6,
        opacity: ehSel ? 0.98 : 0.78,
        fillColor: ehSel ? "#38BDF8" : corSem,
        fillOpacity: ehSel ? 0.24 : 0.11,
      });
      poly.bindTooltip(
        `<b>Polígono PT: ${ptNome}</b><br>Críticos Pré-Pago: <b>${st.crit}/${st.tot}</b> (${pctCrit.toFixed(1)}%)${pntHtml}<br><span style="font-size:10px; opacity:0.85;">Clique para ${ehSel ? "remover filtro deste PT" : "isolar este PT"}</span>`,
        { sticky: true }
      );
      poly.on("click", () => filtrarPTPrepago(ptNome));
      poly.addTo(layerPrepagoPoligonos);
    });
  }

  layerPrepagoPontos.clearLayers();
  // Renderizar TODOS os medidores georreferenciados via Canvas (ordenados normal -> desvio -> alerta -> critico para críticos ficarem no topo visual!)
  const ordemCamada = { normal: 1, desvio: 2, alerta: 3, critico: 4 };
  const comGeo = PREPAGO_FILTRADOS
    .filter(m => m.lat !== null && m.lon !== null)
    .sort((a, b) => (ordemCamada[a.risco] || 0) - (ordemCamada[b.risco] || 0));

  comGeo.forEach(m => {
    const cor = corRiscoPrepago(m.risco);
    const ehCrit = m.risco === "critico";
    const marcado = PREPAGO_PROG_SET.has(m.medidor);
    const marker = L.circleMarker([m.lat, m.lon], {
      renderer: rendererPrepagoCanvas || undefined,
      radius: marcado ? 6.5 : (ehCrit ? 5.2 : 4.0),
      color: marcado ? "#FFFFFF" : cor,
      weight: marcado ? 2.2 : 1.2,
      fillColor: cor,
      fillOpacity: ehCrit ? 0.86 : 0.72,
    });
    const desvioTxt = m.desvio_pct !== null ? `${m.desvio_pct > 0 ? "+" : ""}${m.desvio_pct}%` : "--";
    marker.bindTooltip(
      `<b>${m.medidor}</b>${m.cil ? ` (CIL ${m.cil})` : ""} • ${m.nome}<br>PT: <b>${m.pt}</b> (${m.pt_origem || "--"}) • ${m.localidade}<br>Estado: <b>${labelRiscoPrepago(m.risco, m.recem)}</b>${(m.cea_fraude || 0) > 0 ? " • ⚡ <b>Auto CEA</b>" : ""}<br>Dias s/ compra: <b>${m.dias_sem_compra}d</b> | Desvio: <b>${desvioTxt}</b>`
    );
    marker.bindPopup(() => _popupMedidorPrepagoHTML(m));
    marker.on("click", () => {
      medidorFocoPrepago = m.medidor;
      renderizarTabelaPrepago();
    });
    marker.addTo(layerPrepagoPontos);
  });

  if (autoZoom) centrarMapaPrepago();
}

function renderizarRankingPTsPrepago() {
  const box = document.getElementById("p4-ranking-pts");
  if (!box || !PREPAGO_DADOS) return;

  const fUni = document.getElementById("p4-filtro-uni")?.value || "";
  const fLoc = document.getElementById("p4-filtro-localidade")?.value || "";
  const fPT = document.getElementById("p4-filtro-pt")?.value || "";
  const pntMap = PREPAGO_DADOS.pnt_por_pt || {};

  // Agregar PTs dinamicamente respeitando Unidade / Localidade / Regra (sem esconder os outros PTs quando um PT está clicado, para permitir alternar facilmente!)
  const baseMeds = (PREPAGO_DADOS.medidores || []).filter(m => {
    if (!m.pt || m.pt === "Sem PT") return false;
    if (fUni && m.desc_uni !== fUni) return false;
    if (fLoc && m.localidade !== fLoc) return false;
    return true;
  });

  const porPT = {};
  baseMeds.forEach(m => {
    let g = porPT[m.pt];
    if (!g) {
      g = { pt: m.pt, localidade: m.localidade || "", total_med: 0, criticos: 0, alertas: 0, sem_60d: 0, m_ecv: 0 };
      porPT[m.pt] = g;
    }
    g.total_med += 1;
    if (!g.localidade && m.localidade) g.localidade = m.localidade;
    if (m.risco === "critico") g.criticos += 1;
    if (m.risco === "alerta") g.alertas += 1;
    if (m.dias_sem_compra > 60) g.sem_60d += 1;
    g.m_ecv += Number(m.total_ecv || 0) / 1e6;
  });

  const pts = Object.values(porPT)
    .sort((a, b) => (b.criticos - a.criticos) || (b.alertas - a.alertas))
    .slice(0, 12);

  if (!pts.length) {
    box.innerHTML = `<div style="padding:24px; text-align:center; color:var(--text-muted); font-size:11.5px;">Sem PTs georreferenciados neste filtro.</div>`;
    return;
  }

  box.innerHTML = pts.map((p, i) => {
    const ehSel = fPT && p.pt === fPT;
    const pctCrit = p.total_med > 0 ? ((p.criticos / p.total_med) * 100).toFixed(0) : "0";
    const corBorda = ehSel ? "#38BDF8" : corPoligonoTaxaCritica(Number(pctCrit));
    const pnt = pntMap[p.pt];
    const badgePnt = pnt && pnt.taxa_pnt_pct != null
      ? `<span style="background:rgba(251,191,36,0.15); color:#FBBF24; border:1px solid rgba(251,191,36,0.35); border-radius:3px; padding:1px 5px; font-size:9.5px; margin-left:5px;" title="Perda Não-Técnica Real no Transformador (${pnt.periodo})">PNT ${pnt.taxa_pnt_pct.toFixed(0)}%</span>`
      : "";
    const ptSafe = String(p.pt).replace(/'/g, "\\'");
    return `
      <div class="rank-item" onclick="filtrarPTPrepago('${ptSafe}')" style="border-left:3.5px solid ${corBorda}; cursor:pointer; ${ehSel ? "background:rgba(56,189,248,0.14); outline:1px solid rgba(56,189,248,0.55);" : ""}">
        <div class="rank-top">
          <span><b>#${i + 1}</b> ${p.pt}${badgePnt}</span>
          <span style="color:${ehSel ? "#38BDF8" : "#F87171"}; font-weight:700;">${p.criticos} crít. (${pctCrit}%) / ${p.total_med}</span>
        </div>
        <div class="rank-metrics">
          <span>${p.localidade || "--"}</span>
          <span style="font-family:var(--font-mono);">&gt;60d: ${p.sem_60d} | ${p.m_ecv.toFixed(1)}M ECV</span>
        </div>
      </div>
    `;
  }).join("");
}

function filtrarPTPrepago(pt) {
  const sel = document.getElementById("p4-filtro-pt");
  if (!sel) return;
  if (sel.value === pt) {
    sel.value = "";
  } else {
    // Garantir que a opção existe no select mesmo antes de selecionar
    const existe = Array.from(sel.options).some(o => o.value === pt);
    if (!existe) {
      const opt = document.createElement("option");
      opt.value = pt;
      opt.textContent = pt;
      sel.appendChild(opt);
    }
    sel.value = pt;
  }
  aplicarFiltrosPrepago(true);
}

function alternarFiltroRiscoDonutPrepago(chaveRisco) {
  const sel = document.getElementById("p4-filtro-risco");
  if (!sel) return;
  sel.value = sel.value === chaveRisco ? "" : chaveRisco;
  aplicarFiltrosPrepago(false);
}

function renderizarGraficoMensalPrepago() {
  const box = document.getElementById("p4-chart-mensal");
  const ctxEl = document.getElementById("p4-chart-mensal-ctx");
  if (!box || !PREPAGO_DADOS) return;

  const fPT = document.getElementById("p4-filtro-pt")?.value || "";
  const fUni = document.getElementById("p4-filtro-uni")?.value || "";

  let serie = PREPAGO_DADOS.serie_mensal || [];
  let rotuloCtx = "Global";
  if (fPT && PREPAGO_DADOS.serie_mensal_por_pt?.[fPT]) {
    serie = PREPAGO_DADOS.serie_mensal_por_pt[fPT];
    rotuloCtx = `PT: ${fPT}`;
  } else if (fUni && PREPAGO_DADOS.serie_mensal_por_uni?.[fUni]) {
    serie = PREPAGO_DADOS.serie_mensal_por_uni[fUni];
    rotuloCtx = fUni;
  }
  if (ctxEl) ctxEl.textContent = rotuloCtx;

  if (!serie.length) {
    box.innerHTML = `<div style="padding:36px; text-align:center; color:var(--text-muted); font-size:11.5px;">Sem série mensal para ${rotuloCtx}.</div>`;
    return;
  }
  const mesesPt = { "01":"Jan","02":"Fev","03":"Mar","04":"Abr","05":"Mai","06":"Jun","07":"Jul","08":"Ago","09":"Set","10":"Out","11":"Nov","12":"Dez" };
  const w = 520, h = 225, padL = 44, padR = 44, padT = 20, padB = 28;
  const maxEcv = Math.max(0.05, ...serie.map(s => s.m_ecv)) * 1.18;
  const maxMwh = Math.max(0.5, ...serie.map(s => s.mwh)) * 1.18;
  const bw = (w - padL - padR) / serie.length;
  const syE = v => h - padB - (v / maxEcv) * (h - padT - padB);
  const syM = v => h - padB - (v / maxMwh) * (h - padT - padB);

  const decAxis = maxEcv < 2 ? 2 : (maxEcv < 10 ? 1 : 0);
  const decBar = maxEcv < 2 ? 2 : 1;
  const grid = [0.25, 0.5, 0.75, 1.0].map(f => {
    const y = syE(maxEcv * f).toFixed(1);
    return `<line x1="${padL}" y1="${y}" x2="${w - padR}" y2="${y}" stroke="var(--border-dim)" stroke-dasharray="3 3" stroke-opacity="0.65" />
            <text x="${padL - 5}" y="${Number(y) + 3}" text-anchor="end" fill="var(--text-muted)" font-size="8">${(maxEcv * f).toFixed(decAxis)}M</text>`;
  }).join("");

  const bars = serie.map((s, idx) => {
    const x = padL + idx * bw + bw * 0.2;
    const y = syE(s.m_ecv);
    const bh = (h - padB) - y;
    const lbl = mesesPt[s.ano_mes.slice(5)] || s.ano_mes.slice(5);
    return `
      <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${(bw * 0.6).toFixed(1)}" height="${bh.toFixed(1)}" rx="3" fill="url(#p4BarGrad)">
        <title>${rotuloCtx} • ${s.ano_mes}: ${s.m_ecv.toFixed(2)}M ECV | ${s.mwh.toFixed(1)} MWh | ${s.compras.toLocaleString("pt-PT")} compras | ${s.medidores_ativos.toLocaleString("pt-PT")} medidores</title>
      </rect>
      <text x="${(x + bw * 0.3).toFixed(1)}" y="${(y - 4).toFixed(1)}" text-anchor="middle" fill="#60A5FA" font-size="7.6" font-weight="700">${s.m_ecv.toFixed(decBar)}</text>
      <text x="${(x + bw * 0.3).toFixed(1)}" y="${h - 10}" text-anchor="middle" fill="var(--text-muted)" font-size="8.5">${lbl}</text>
    `;
  }).join("");

  const ptsLinha = serie.map((s, idx) => {
    const cx = (padL + idx * bw + bw * 0.5).toFixed(1);
    const cy = syM(s.mwh).toFixed(1);
    return `${cx},${cy}`;
  }).join(" ");

  const dots = serie.map((s, idx) => {
    const cx = (padL + idx * bw + bw * 0.5).toFixed(1);
    const cy = syM(s.mwh).toFixed(1);
    return `<circle cx="${cx}" cy="${cy}" r="3.2" fill="#FBBF24" stroke="#0F172A" stroke-width="1"><title>${s.ano_mes}: ${s.mwh.toFixed(1)} MWh</title></circle>`;
  }).join("");

  const decMwh = maxMwh < 10 ? 1 : 0;
  box.innerHTML = `
    <svg viewBox="0 0 ${w} ${h}" style="width:100%; height:100%; display:block; font-family:var(--font-mono);">
      <defs>
        <linearGradient id="p4BarGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#60A5FA" stop-opacity="0.95"/>
          <stop offset="100%" stop-color="#2563EB" stop-opacity="0.55"/>
        </linearGradient>
      </defs>
      ${grid}
      <line x1="${padL}" y1="${h - padB}" x2="${w - padR}" y2="${h - padB}" stroke="var(--border-dim)" />
      ${bars}
      <polyline fill="none" stroke="#FBBF24" stroke-width="2" points="${ptsLinha}" />
      ${dots}
      <text x="${w - padR + 5}" y="${syM(maxMwh * 0.9) + 3}" fill="#FBBF24" font-size="8">${(maxMwh * 0.9).toFixed(decMwh)}</text>
      <text x="${w - padR + 5}" y="${syM(maxMwh * 0.45) + 3}" fill="#FBBF24" font-size="8">${(maxMwh * 0.45).toFixed(decMwh)}</text>
    </svg>
  `;
}

function renderizarDonutRiscoPrepago() {
  const box = document.getElementById("p4-chart-donut-risco");
  if (!box) return;
  const fRiscoAtual = document.getElementById("p4-filtro-risco")?.value || "";
  const meds = PREPAGO_FILTRADOS;
  const total = meds.length || 1;
  const grupos = [
    { key: "critico", label: "Crítico (Bypass)", cor: "#E15759", qtd: meds.filter(m => m.risco === "critico").length },
    { key: "alerta", label: "Alerta (V. Baixo)", cor: "#F28E2B", qtd: meds.filter(m => m.risco === "alerta").length },
    { key: "desvio", label: "Desvio (-30..-59%)", cor: "#60A5FA", qtd: meds.filter(m => m.risco === "desvio").length },
    { key: "normal", label: "Normal / Recém", cor: "#34D399", qtd: meds.filter(m => m.risco === "normal").length },
  ];

  const r = 52, cx = 74, cy = 105, circ = 2 * Math.PI * r;
  let offset = 0;
  const arcs = grupos.map(g => {
    const frac = g.qtd / total;
    const len = frac * circ;
    const dash = `${len.toFixed(2)} ${(circ - len).toFixed(2)}`;
    const ehAtivo = fRiscoAtual === g.key;
    const seg = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="transparent" stroke="${g.cor}" stroke-width="${ehAtivo ? 24 : 20}" stroke-dasharray="${dash}" stroke-dashoffset="${(-offset).toFixed(2)}" style="cursor:pointer;" onclick="alternarFiltroRiscoDonutPrepago('${g.key}')"><title>${g.label}: ${g.qtd.toLocaleString("pt-PT")} (${(frac * 100).toFixed(1)}%) — Clique para alternar filtro</title></circle>`;
    offset += len;
    return seg;
  }).join("");

  const pctRisco = (((grupos[0].qtd + grupos[1].qtd) / total) * 100).toFixed(1);
  const legenda = grupos.map(g => {
    const pct = ((g.qtd / total) * 100).toFixed(1);
    const ehAtivo = fRiscoAtual === g.key;
    return `
      <div onclick="alternarFiltroRiscoDonutPrepago('${g.key}')" style="display:flex; justify-content:space-between; align-items:center; padding:5px 6px; border-radius:4px; cursor:pointer; border-bottom:1px solid var(--border-dim); ${ehAtivo ? "background:rgba(56,189,248,0.14); outline:1px solid rgba(56,189,248,0.45);" : ""}">
        <span style="display:flex; align-items:center; gap:6px; font-size:10.5px;">
          <span style="width:9px; height:9px; border-radius:2px; background:${g.cor}; display:inline-block;"></span>
          ${g.label}
        </span>
        <span style="font-family:var(--font-mono); font-size:10.5px; font-weight:700;">${g.qtd.toLocaleString("pt-PT")} <span style="color:var(--text-muted); font-weight:400;">(${pct}%)</span></span>
      </div>
    `;
  }).join("");

  box.innerHTML = `
    <div style="display:grid; grid-template-columns:150px 1fr; gap:8px; align-items:center; height:100%;">
      <svg viewBox="0 0 150 210" style="width:100%; height:100%;">
        <g transform="rotate(-90 ${cx} ${cy})">${arcs}</g>
        <text x="${cx}" y="${cy - 2}" text-anchor="middle" fill="var(--text-primary)" font-family="var(--font-mono)" font-size="16" font-weight="800">${pctRisco}%</text>
        <text x="${cx}" y="${cy + 14}" text-anchor="middle" fill="var(--text-muted)" font-family="var(--font-mono)" font-size="8.5">Crít.+Alerta</text>
      </svg>
      <div style="display:flex; flex-direction:column; gap:4px;">${legenda}</div>
    </div>
  `;
}

function renderizarCanaisFaixasPrepago() {
  const box = document.getElementById("p4-canais-faixas");
  if (!box || !PREPAGO_DADOS) return;

  const fUni = document.getElementById("p4-filtro-uni")?.value || "";
  const faixas = (fUni && PREPAGO_DADOS.faixas_por_uni?.[fUni])
    ? PREPAGO_DADOS.faixas_por_uni[fUni]
    : (PREPAGO_DADOS.faixas_recarga || []);
  const canais = ((fUni && PREPAGO_DADOS.canais_por_uni?.[fUni])
    ? PREPAGO_DADOS.canais_por_uni[fUni]
    : (PREPAGO_DADOS.canais || [])).slice(0, 4);

  const maxF = Math.max(1, ...faixas.map(f => f.compras));
  const maxC = Math.max(0.01, ...canais.map(c => c.m_ecv));
  const coresF = ["#E15759", "#F28E2B", "#60A5FA", "#34D399"];

  box.innerHTML = `
    <div style="display:grid; grid-template-columns:1fr 1fr; gap:14px; font-family:var(--font-mono); font-size:10.5px;">
      <div>
        <div style="font-weight:700; color:var(--text-secondary); margin-bottom:6px;">FAIXAS ${fUni ? `(${fUni})` : "DE RECARGA"}</div>
        ${faixas.map((f, i) => {
          const w = ((f.compras / maxF) * 100).toFixed(1);
          const cor = coresF[i % coresF.length];
          return `<div style="margin-bottom:7px;">
            <div style="display:flex; justify-content:space-between; margin-bottom:2px;"><span>${f.faixa}</span><span><b>${f.compras.toLocaleString("pt-PT")}</b> (${f.m_ecv.toFixed(1)}M)</span></div>
            <div style="height:6px; background:var(--bg-panel-elevated); border-radius:3px; overflow:hidden;"><div style="width:${w}%; height:100%; background:${cor};"></div></div>
          </div>`;
        }).join("")}
      </div>
      <div>
        <div style="font-weight:700; color:var(--text-secondary); margin-bottom:6px;">TOP CANAIS ${fUni ? `(${fUni})` : "(M ECV)"}</div>
        ${canais.map(c => {
          const w = ((c.m_ecv / maxC) * 100).toFixed(1);
          return `<div style="margin-bottom:7px;">
            <div style="display:flex; justify-content:space-between; margin-bottom:2px;"><span>${c.canal}</span><span><b>${c.m_ecv.toFixed(1)}M</b> (${c.compras.toLocaleString("pt-PT")})</span></div>
            <div style="height:6px; background:var(--bg-panel-elevated); border-radius:3px; overflow:hidden;"><div style="width:${w}%; height:100%; background:#60A5FA;"></div></div>
          </div>`;
        }).join("")}
      </div>
    </div>
  `;
}

function _linhaMedidorPrepagoHTML(m) {
  const cor = corRiscoPrepago(m.risco);
  const desvioTxt = m.desvio_pct !== null ? `${m.desvio_pct > 0 ? "+" : ""}${m.desvio_pct.toFixed(1)}%` : "—";
  const corDesv = (m.desvio_pct !== null && m.desvio_pct <= -50) ? "#F87171" : "var(--text-secondary)";
  const marcado = PREPAGO_PROG_SET.has(m.medidor);
  const temGps = m.lat !== null && m.lon !== null;
  const ehFoco = medidorFocoPrepago === m.medidor;
  const ceaBadge = (m.cea_fraude || 0) > 0
    ? `<span title="${m.cea_fraude} Auto(s) de Fraude / Irregularidade CEA no CIL ${m.cil || ''}" style="background:rgba(239,68,68,0.18); color:#FCA5A5; border:1px solid rgba(239,68,68,0.45); border-radius:3px; padding:0 4px; font-size:9px; margin-left:4px;">⚡CEA</span>`
    : "";
  const recemBadge = m.recem
    ? `<span title="Instalado recentemente (${m.dt_inst})" style="background:rgba(52,211,153,0.16); color:#34D399; border:1px solid rgba(52,211,153,0.4); border-radius:3px; padding:0 4px; font-size:9px; margin-left:4px;">🆕</span>`
    : "";
  const gpsIcon = temGps ? `<span title="Clique na linha para voar até ao telhado no mapa satélite" style="opacity:0.8; margin-right:3px;">📍</span>` : "";

  return `
    <tr onclick="voarParaMedidorPrepago('${m.medidor}')" style="cursor:pointer; ${ehFoco ? "background:rgba(56,189,248,0.16);" : ""}" title="${temGps ? "Clique para localizar este medidor no Mapa Satélite" : "Clique para centrar no PT"}">
      <td style="text-align:center;" onclick="event.stopPropagation();">
        <input type="checkbox" ${marcado ? "checked" : ""} onchange="alternarProgPrepago('${m.medidor}', event)" title="Marcar / Desmarcar para vistoria de brigada" style="cursor:pointer; accent-color:#10B981; width:14px; height:14px;" />
      </td>
      <td style="font-family:var(--font-mono); font-weight:700; color:#60A5FA; white-space:nowrap;">${gpsIcon}${m.medidor}${ceaBadge}${recemBadge}</td>
      <td style="font-size:11px; max-width:170px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${m.nome}${m.cil ? ' • CIL ' + m.cil : ''}">${m.nome || "--"}</td>
      <td style="font-size:11px; color:var(--text-secondary); white-space:nowrap;">${m.desc_uni || "--"}</td>
      <td style="font-family:var(--font-mono); font-size:11px;">${m.pt}</td>
      <td style="font-size:11px; color:var(--text-secondary);">${m.localidade || "--"}</td>
      <td style="font-family:var(--font-mono); font-size:10.5px;">${m.modelo || "--"}</td>
      <td style="font-family:var(--font-mono); text-align:center;">${m.dt_ultima || "Sem compra"}</td>
      <td style="font-family:var(--font-mono); text-align:right; font-weight:700; color:${m.dias_sem_compra > 60 ? "#F87171" : "var(--text-primary)"};">${m.dias_sem_compra}d</td>
      <td style="font-family:var(--font-mono); text-align:right;">${m.kwh_mes_hist.toFixed(1)}</td>
      <td style="font-family:var(--font-mono); text-align:right;">${m.kwh_mes_recente.toFixed(1)}</td>
      <td style="font-family:var(--font-mono); text-align:right; font-weight:700; color:${corDesv};">${desvioTxt}</td>
      <td style="text-align:center;"><span class="badge" style="color:${cor}; border:1px solid ${cor}; font-size:9.5px; white-space:nowrap;">${labelRiscoPrepago(m.risco, m.recem)}</span></td>
    </tr>
  `;
}

function renderizarTabelaPrepago() {
  const tbody = document.getElementById("p4-tbody-medidores");
  const info = document.getElementById("p4-qtd-filtrados");
  const pagBox = document.getElementById("p4-paginacao");
  if (!tbody) return;

  const total = PREPAGO_FILTRADOS.length;
  const totalPags = Math.max(1, Math.ceil(total / PREPAGO_PAGE_SIZE));
  if (prepagoPaginaAtual > totalPags) prepagoPaginaAtual = totalPags;
  const ini = (prepagoPaginaAtual - 1) * PREPAGO_PAGE_SIZE;
  const fim = Math.min(total, ini + PREPAGO_PAGE_SIZE);
  const visiveis = PREPAGO_FILTRADOS.slice(ini, fim);

  if (info) {
    info.textContent = total > 0
      ? `${total.toLocaleString("pt-PT")} medidores (mostrando ${ini + 1}–${fim})`
      : `0 medidores encontrados`;
  }
  if (!visiveis.length) {
    tbody.innerHTML = `<tr><td colspan="13" style="text-align:center; padding:24px; color:var(--text-muted);">Nenhum medidor encontrado com os filtros selecionados.</td></tr>`;
    if (pagBox) pagBox.innerHTML = "";
    return;
  }

  tbody.innerHTML = visiveis.map(_linhaMedidorPrepagoHTML).join("");
  if (pagBox) {
    pagBox.innerHTML = `
      <span style="color:var(--text-muted);">Página <b>${prepagoPaginaAtual}</b> de <b>${totalPags}</b> (${total.toLocaleString("pt-PT")} medidores)</span>
      <div style="display:flex; gap:6px;">
        <button class="btn" onclick="mudarPaginaPrepago(1)" ${prepagoPaginaAtual <= 1 ? "disabled" : ""} style="padding:4px 8px; font-size:11px;">« Primeira</button>
        <button class="btn" onclick="mudarPaginaPrepago(${prepagoPaginaAtual - 1})" ${prepagoPaginaAtual <= 1 ? "disabled" : ""} style="padding:4px 8px; font-size:11px;">‹ Anterior</button>
        <button class="btn" onclick="mudarPaginaPrepago(${prepagoPaginaAtual + 1})" ${prepagoPaginaAtual >= totalPags ? "disabled" : ""} style="padding:4px 8px; font-size:11px;">Próxima ›</button>
        <button class="btn" onclick="mudarPaginaPrepago(${totalPags})" ${prepagoPaginaAtual >= totalPags ? "disabled" : ""} style="padding:4px 8px; font-size:11px;">Última »</button>
      </div>
    `;
  }
}

async function exportarPrepagoCSV(btn) {
  if (!PREPAGO_FILTRADOS.length) {
    if (typeof mostrarToastExportacao === "function") {
      mostrarToastExportacao("⚠️ Nenhum medidor encontrado nos filtros atuais para exportar.", false);
    } else {
      alert("Nenhum medidor encontrado nos filtros atuais para exportar.");
    }
    return;
  }
  const txtOrig = btn ? btn.textContent : "";
  if (btn) { btn.disabled = true; btn.textContent = `⏳ A exportar ${PREPAGO_FILTRADOS.length.toLocaleString("pt-PT")}...`; }
  try {
    const cols = ["Brigada_Prog", "Medidor", "CIL", "Nome", "Unidade_Com", "PT", "Origem_PT", "Localidade", "Modelo", "Tarifa", "Data_Instalacao", "Ultima_Compra", "Dias_Sem_Compra", "kWh_Mes_Hist", "kWh_Mes_Recente", "Desvio_Pct", "Ticket_Medio_ECV", "Autos_Fraude_CEA", "Risco", "Lat", "Lon"];
    const esc = v => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const linhas = PREPAGO_FILTRADOS.map(m => [
      PREPAGO_PROG_SET.has(m.medidor) ? "x" : "",
      m.medidor,
      m.cil ?? "",
      esc(m.nome),
      esc(m.desc_uni),
      esc(m.pt),
      esc(m.pt_origem),
      esc(m.localidade),
      esc(m.modelo),
      esc(m.tarifa),
      m.dt_inst || "",
      m.dt_ultima || "",
      m.dias_sem_compra,
      m.kwh_mes_hist,
      m.kwh_mes_recente,
      m.desvio_pct ?? "",
      m.ticket_medio_ecv,
      m.cea_fraude || 0,
      m.risco,
      m.lat ?? "",
      m.lon ?? ""
    ].join(";"));
    const csv = "\uFEFF" + [cols.join(";"), ...linhas].join("\n");
    await salvarOuBaixarCSV(`EDEC_Prepago_Risco_${PREPAGO_FILTRADOS.length}_med_${new Date().toISOString().slice(0, 10)}.csv`, csv);
  } catch (err) {
    alert("Erro ao exportar CSV Pré-Pagamento: " + err.message);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = txtOrig; }
  }
}
