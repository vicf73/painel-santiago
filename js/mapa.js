    // =========================================================================
    // MÓDULO 2: CENTRO GEOESPACIAL DE PERDAS & BALANÇO PT / LOCALIDADES
    // Google Maps / Leaflet Canvas + Polígonos Semafóricos + Pareto 80/20 + T1->T3
    // =========================================================================
    let DADOS_PTS_TODOS = [];
    let DADOS_PTS_3D = [];
    let PTS_FILTRADOS_MOD2 = [];
    let LOCALIDADES_ATUAIS_MOD2 = [];
    let PARETO80_IDS_MOD2 = new Set();
    let BALANCO_TRIMS = {};
    let trimestreAtualPT = "2026-T3";
    let ptSelecionado3D = null;
    let ptIsoladoMapaMod2 = false;
    let localidadeSelecionadaMod2 = "";
    window._m2FiltroBrigadaAtivo = false;

    let ordemLocMod2 = { col: "pnt_kwh", dir: "desc" };
    let ordemPTMod2 = { col: "perda_pnt", dir: "desc" };

    let mapMod2 = null;
    let rendererMod2Canvas = null;
    let layerGoogleSat = null;
    let layerGoogleRuas = null;
    let layerPoligonosPT = null;
    let layerPontosCILMod2 = null;
    let layerDestaqueMod2 = null;
    let usandoGoogleRuas = false;
    let poligonosPorPT = {};

    function _normLocMod2(s) {
      const limpo = String(s || "").replace(/\s+/g, " ").trim();
      return limpo || "Sem Localidade";
    }

    function _ptTemBrigadaMod2(pObj) {
      const progSet = window.CONTRATOS_PROG_SET;
      if (!progSet || !progSet.size) return false;
      if ((pObj.top_cils_risco || []).some(c => progSet.has(Number(c.cil)))) return true;
      if ((pObj.cils_geo || []).some(arr => progSet.has(Number(arr[0])))) return true;
      return false;
    }

    function _mapearObjetoPTMod2(p, mapaGeoT3) {
      const fatTotKwh = Number(p.faturada_kwh || 0);
      const fatPrepKwh = Number(p.fat_prepago_kwh || 0);
      const fatPosKwh = p.faturada_pos_kwh !== undefined ? Number(p.faturada_pos_kwh || 0) : Math.max(fatTotKwh - fatPrepKwh, 0);
      const fatIpKwh = Number(p.fat_ip_kwh || 0);
      const injKwh = Number(p.injetada_kwh || 0);
      const perdaKwh = Number(p.perda_kwh ?? (injKwh - fatTotKwh));
      const perdaPntKwh = Number(p.perda_pnt_kwh ?? (perdaKwh - 0.05 * injKwh));
      const cliPos = Number(p.qtd_clientes || 0);
      const medPrep = Number(p.qtd_med_prepago || 0);
      const unidsTot = cliPos + medPrep;
      const consPosMes = cliPos > 0 ? Math.max(fatPosKwh - fatIpKwh, 0) / cliPos / 3.0 : 0;
      const consPrepMes = medPrep > 0 ? fatPrepKwh / medPrep / 3.0 : 0;
      const intensidadePnt = unidsTot > 0 ? Math.max(perdaPntKwh, 0) / unidsTot / 3.0 : 0;
      const locLimpa = _normLocMod2(p.localidade);

      return {
        id: p.pt,
        nome: locLimpa,
        localidade: locLimpa,
        desc_uni: p.desc_uni || "Praia",
        concelho: locLimpa || p.desc_uni || "Santiago",
        contador: p.contador || "",
        contador_ip: p.contador_ip || "",
        fat_ip_kwh: fatIpKwh,
        peso_ip_pct: Number(p.peso_ip_pct || 0),
        lat: p.lat,
        lon: p.lon,
        poligono: p.poligono || [],
        injetada: injKwh / 1000.0,
        faturada_pos: fatPosKwh / 1000.0,
        prepago: fatPrepKwh / 1000.0,
        peso_prepago_pct: Number(p.peso_prepago_pct || 0),
        faturada: fatTotKwh / 1000.0,
        perda: perdaKwh / 1000.0,
        taxa: Number(p.taxa_perda_pct || 0),
        perda_tecnica: Number(p.perda_tecnica_kwh || 0) / 1000.0,
        perda_pnt: perdaPntKwh / 1000.0,
        taxa_pnt: Number(p.taxa_pnt_pct || 0),
        prejuizo_ecv: Number(p.prejuizo_ecv || 0),
        prejuizo_pnt_ecv: Number(p.prejuizo_pnt_ecv || 0),
        delta_taxa_pp: p.delta_taxa_pp !== undefined ? p.delta_taxa_pp : null,
        delta_perda_kwh: p.delta_perda_kwh !== undefined ? p.delta_perda_kwh : null,
        divida: Number(p.divida_ecv || 0),
        clientes: cliPos,
        med_prepago: medPrep,
        unids_tot: unidsTot,
        cons_pos_cli_mes: consPosMes,
        cons_prep_med_mes: consPrepMes,
        intensidade_pnt: intensidadePnt,
        qtd_fat_zero: Number(p.qtd_fat_zero || 0),
        qtd_med_20a: Number(p.qtd_med_20a || 0),
        qtd_leit_5m: Number(p.qtd_leit_5m || 0),
        consumo_medio_cli_mes: Number(p.consumo_medio_cli_mes || 0),
        qtd_risco_alto: Number(p.qtd_risco_alto || 0),
        insp_total: Number(p.insp_total || 0),
        insp_fraude: Number(p.insp_fraude || 0),
        diagnostico: p.diagnostico || "ok",
        eh_cobertura: p.status !== "sem_cobertura",
        eh_consistente: p.status !== "sem_cobertura" && perdaKwh >= -0.05 * injKwh,
        top_cils_risco: p.top_cils_risco || [],
        cils_geo: (p.cils_geo && p.cils_geo.length) ? p.cils_geo : (mapaGeoT3[p.pt] || []),
        status: p.status,
        raw: p,
      };
    }

    async function carregarBalancoPTReal(trimCod = trimestreAtualPT) {
      trimestreAtualPT = trimCod;
      const selTrim = document.getElementById("mod2-trimestre");
      if (selTrim && selTrim.value !== trimCod) selTrim.value = trimCod;

      if (!Object.keys(BALANCO_TRIMS).length) {
        try {
          const [resp] = await Promise.all([
            fetch(`${SUPABASE_URL}/rest/v1/santiago_marts_gold?chave=eq.balanco_pt_trimestral&select=dados`, { headers: HEADERS }),
            typeof carregarProgContratosSupabase === "function" ? carregarProgContratosSupabase() : Promise.resolve(),
          ]);
          if (resp.ok) {
            const rows = await resp.json();
            if (rows.length && rows[0].dados?.trimestres) {
              BALANCO_TRIMS = rows[0].dados.trimestres;
            }
          }
        } catch (err) {
          console.error("Erro ao carregar Balanço PT:", err);
        }
      } else if (typeof atualizarBadgesProgContratos === "function") {
        atualizarBadgesProgContratos();
      }

      const tri = BALANCO_TRIMS[trimCod];
      if (!tri) return;

      renderizarBarraReconciliacaoMod2(tri);

      const mapaGeoT3 = {};
      ((BALANCO_TRIMS["2026-T3"] || {}).pts || []).forEach(p3 => {
        if (p3.pt && Array.isArray(p3.cils_geo) && p3.cils_geo.length) {
          mapaGeoT3[p3.pt] = p3.cils_geo;
        }
      });

      DADOS_PTS_TODOS = (tri.pts || [])
        .filter(p => Number(p.injetada_kwh || 0) > 0)
        .map(p => _mapearObjetoPTMod2(p, mapaGeoT3));

      popularSelectRegimeMod2();
      popularSelectLocalidadesMod2();
      iniciarMapaGooglePTs();
      aplicarFiltrosBalancoPT(true);
    }

    function renderizarBarraReconciliacaoMod2(tri) {
      const recBar = document.getElementById("m2-reconciliacao-bar");
      if (!recBar || !tri.reconciliacao) return;
      const rec = tri.reconciliacao;
      const pctMed = rec.total_bt_mwh > 0 ? ((rec.medidos_mwh / rec.total_bt_mwh) * 100).toFixed(1) : "0.0";
      const pctOrf = rec.total_bt_mwh > 0 ? ((rec.sem_pt_mwh / rec.total_bt_mwh) * 100).toFixed(1) : "0.0";
      const prepTot = Number(rec.prepago_total_mwh || 0);
      const prepMed = Number(rec.prepago_medidos_mwh || 0);
      const prepHtml = prepTot > 0
        ? `<span style="color:var(--m2-teal);">💳 Pré-Pago Ilha: <b>${prepTot.toLocaleString("pt-PT")} MWh</b> (PTs SL7000: <b>${prepMed.toLocaleString("pt-PT")} MWh</b>)</span>`
        : "";
      recBar.innerHTML = `
        <span style="font-weight:700; color:var(--text-primary);">📋 Reconciliação BT Ilha (${tri.codigo}):</span>
        <span>Pós-Pago Ilha: <b>${Number(rec.total_bt_mwh).toLocaleString("pt-PT")} MWh</b></span>
        <span style="color:var(--m2-green);">✔ Pós em PTs SL7000: <b>${Number(rec.medidos_mwh).toLocaleString("pt-PT")} MWh (${pctMed}%)</b></span>
        ${prepHtml}
        <span style="color:var(--m2-amber);">⚠️ Pós Sem PT: <b>${Number(rec.sem_pt_mwh).toLocaleString("pt-PT")} MWh (${pctOrf}% • ${Number(rec.cils_sem_pt).toLocaleString("pt-PT")} CILs)</b></span>
      `;
    }

    function obterBaseRegimeMod2() {
      const reg = document.getElementById("m2-filtro-regime")?.value || "consistentes";
      if (reg === "todos") return DADOS_PTS_TODOS;
      if (reg === "cobertura") return DADOS_PTS_TODOS.filter(p => p.eh_cobertura);
      return DADOS_PTS_TODOS.filter(p => p.eh_consistente);
    }

    function popularSelectRegimeMod2() {
      const sel = document.getElementById("m2-filtro-regime");
      if (!sel) return;
      const atual = sel.value || "consistentes";
      const nCons = DADOS_PTS_TODOS.filter(p => p.eh_consistente).length;
      const nCob = DADOS_PTS_TODOS.filter(p => p.eh_cobertura).length;
      const nTod = DADOS_PTS_TODOS.length;
      sel.innerHTML = `
        <option value="consistentes">✔ PTs Consistentes (${nCons} PTs)</option>
        <option value="cobertura">📊 Todos c/ Cobertura (${nCob} PTs)</option>
        <option value="todos">🌐 Todos Medidos SL7000 (${nTod} PTs)</option>
      `;
      sel.value = ["consistentes", "cobertura", "todos"].includes(atual) ? atual : "consistentes";
    }

    function popularSelectLocalidadesMod2() {
      const sel = document.getElementById("m2-filtro-localidade");
      if (!sel) return;
      const base = obterBaseRegimeMod2();
      const mapLoc = {};
      base.forEach(p => {
        if (!mapLoc[p.localidade]) mapLoc[p.localidade] = { pts: 0, inj: 0, pnt: 0 };
        mapLoc[p.localidade].pts += 1;
        mapLoc[p.localidade].inj += p.injetada;
        mapLoc[p.localidade].pnt += p.perda_pnt;
      });
      const locs = Object.keys(mapLoc).sort((a, b) => a.localeCompare(b, "pt"));
      const esc = s => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
      sel.innerHTML = `<option value="">Todas as Localidades (${locs.length})</option>` + locs.map(l => {
        const m = mapLoc[l];
        const tx = m.inj > 0 ? ((m.pnt / m.inj) * 100).toFixed(1) : "0.0";
        return `<option value="${esc(l)}">${esc(l)} (${m.pts} PTs • PNT ${tx}%)</option>`;
      }).join("");
      if (localidadeSelecionadaMod2 && locs.includes(localidadeSelecionadaMod2)) {
        sel.value = localidadeSelecionadaMod2;
      } else {
        localidadeSelecionadaMod2 = "";
        sel.value = "";
      }
    }

    function popularFiltroSelectPTs() {
      const sel = document.getElementById("m2-filtro-pt");
      if (!sel) return;
      const ordenados = [...PTS_FILTRADOS_MOD2].sort((a, b) => a.id.localeCompare(b.id, "pt"));
      sel.innerHTML = `<option value="">Todos os PTs Filtrados (${ordenados.length})</option>` + ordenados.map(p =>
        `<option value="${p.id}">${p.id} — PNT ${p.taxa_pnt.toFixed(1)}% (${p.clientes}+${p.med_prepago} unid.)</option>`
      ).join("");
      if (ptIsoladoMapaMod2 && ptSelecionado3D && ordenados.some(x => x.id === ptSelecionado3D.id)) {
        sel.value = ptSelecionado3D.id;
      } else {
        sel.value = "";
      }
    }

    function calcularConjuntoPareto80Mod2(basePts) {
      const positivos = [...basePts].filter(p => p.perda_pnt > 0).sort((a, b) => b.perda_pnt - a.perda_pnt);
      const somaPos = positivos.reduce((s, p) => s + p.perda_pnt, 0);
      const set80 = new Set();
      let acum = 0;
      let qtd50 = 0;
      for (const p of positivos) {
        set80.add(p.id);
        acum += p.perda_pnt;
        if (qtd50 === 0 && somaPos > 0 && acum >= 0.50 * somaPos) {
          qtd50 = set80.size;
        }
        if (somaPos > 0 && acum >= 0.80 * somaPos) break;
      }
      return { set80, qtd80: set80.size, qtd50: qtd50 || set80.size, totalPositivos: positivos.length, somaPntPos: somaPos };
    }

    function _passaFiltroDiagnosticoMod2(p, filtroDiag, paretoSet) {
      if (!filtroDiag || filtroDiag === "todos") return true;
      if (filtroDiag === "pareto80") return paretoSet.has(p.id);
      if (filtroDiag === "extremo") return p.taxa_pnt >= 50.0;
      if (filtroDiag === "critico") return p.status === "critico" || p.taxa >= 30.0;
      if (filtroDiag === "alerta") return p.status === "alerta" || (p.taxa >= 15.0 && p.taxa < 30.0);
      if (filtroDiag === "normal") return p.status === "normal" && p.taxa >= -5.0 && p.taxa < 15.0;
      if (filtroDiag === "piora") return p.delta_taxa_pp !== null && Number(p.delta_taxa_pp) >= 3.0;
      if (filtroDiag === "melhoria") return p.delta_taxa_pp !== null && Number(p.delta_taxa_pp) <= -3.0;
      if (filtroDiag === "erro_neg") return p.diagnostico === "erro_cadastro_neg" || p.perda < -0.05 * p.injetada;
      if (filtroDiag === "anomalias") return ["salto_injecao", "ip_zerado", "subfaturacao_extrema", "erro_cadastro_neg"].includes(p.diagnostico);
      if (filtroDiag === "sem_cobertura") return p.status === "sem_cobertura";
      return true;
    }

    function _passaBuscaTextoMod2(p, fBusca) {
      if (!fBusca) return true;
      const txtBase = `${p.id} ${p.localidade} ${p.desc_uni} ${p.contador} ${p.contador_ip}`.toLowerCase();
      if (txtBase.includes(fBusca)) return true;
      if ((p.top_cils_risco || []).some(c => String(c.cil).includes(fBusca) || String(c.nome || "").toLowerCase().includes(fBusca))) return true;
      return false;
    }

    function aoMudarRegimeMod2() {
      ptIsoladoMapaMod2 = false;
      popularSelectLocalidadesMod2();
      aplicarFiltrosBalancoPT(true);
    }

    function aoMudarSelectLocalidadeMod2(val) {
      localidadeSelecionadaMod2 = val || "";
      const sel = document.getElementById("m2-filtro-localidade");
      if (sel && sel.value !== localidadeSelecionadaMod2) sel.value = localidadeSelecionadaMod2;
      ptIsoladoMapaMod2 = false;
      aplicarFiltrosBalancoPT(true);
    }

    function aoMudarDiagnosticoMod2(val) {
      const selReg = document.getElementById("m2-filtro-regime");
      if (selReg) {
        if (val === "sem_cobertura" && selReg.value !== "todos") {
          selReg.value = "todos";
          popularSelectLocalidadesMod2();
        } else if ((val === "erro_neg" || val === "anomalias") && selReg.value === "consistentes") {
          selReg.value = "cobertura";
          popularSelectLocalidadesMod2();
        }
      }
      ptIsoladoMapaMod2 = false;
      aplicarFiltrosBalancoPT(true);
    }

    function toggleBrigadaMod2() {
      window._m2FiltroBrigadaAtivo = !window._m2FiltroBrigadaAtivo;
      if (typeof atualizarBadgesProgContratos === "function") atualizarBadgesProgContratos();
      ptIsoladoMapaMod2 = false;
      aplicarFiltrosBalancoPT(true);
    }

    function filtrarPareto80Mod2() {
      const sel = document.getElementById("m2-filtro-diag");
      if (!sel) return;
      sel.value = sel.value === "pareto80" ? "todos" : "pareto80";
      ptIsoladoMapaMod2 = false;
      aplicarFiltrosBalancoPT(true);
    }

    function mudarTrimestreBalancoPT(trimCod) {
      carregarBalancoPTReal(trimCod);
    }

    function iniciarMapaGooglePTs() {
      const container = document.getElementById("map-mod2-pts");
      if (!container || typeof L === "undefined") return;

      if (!mapMod2) {
        rendererMod2Canvas = L.canvas({ padding: 0.5 });
        mapMod2 = L.map("map-mod2-pts", { zoomControl: true, preferCanvas: true }).setView([15.05, -23.60], 11);
        layerGoogleSat = L.tileLayer("https://mt1.google.com/vt/lyrs=y&x={x}&y={y}&z={z}", {
          maxZoom: 20,
          attribution: "Google Satellite Hybrid"
        });
        layerGoogleRuas = L.tileLayer("https://mt1.google.com/vt/lyrs=m&x={x}&y={y}&z={z}", {
          maxZoom: 20,
          attribution: "Google Maps"
        });
        layerGoogleSat.addTo(mapMod2);
        layerPoligonosPT = L.featureGroup().addTo(mapMod2);
        layerPontosCILMod2 = L.featureGroup().addTo(mapMod2);
        layerDestaqueMod2 = L.featureGroup().addTo(mapMod2);
      }
      setTimeout(() => mapMod2.invalidateSize(), 80);
    }

    function alternarCamadaMapaPT() {
      if (!mapMod2) return;
      usandoGoogleRuas = !usandoGoogleRuas;
      if (usandoGoogleRuas) {
        mapMod2.removeLayer(layerGoogleSat);
        layerGoogleRuas.addTo(mapMod2);
      } else {
        mapMod2.removeLayer(layerGoogleRuas);
        layerGoogleSat.addTo(mapMod2);
      }
    }

    function corPorStatusPT(st, taxaPnt = null) {
      if (st === "sem_cobertura") return "#94A3B8";
      if (taxaPnt !== null) {
        if (taxaPnt >= 45) return "#EF4444";
        if (taxaPnt >= 30) return "#F59E0B";
        if (taxaPnt >= 15) return "#0284C7";
        return "#10B981";
      }
      if (st === "critico") return "#EF4444";
      if (st === "alerta") return "#F59E0B";
      return "#10B981";
    }

    function aplicarFiltrosBalancoPT(autoZoom = true) {
      DADOS_PTS_3D = obterBaseRegimeMod2();
      const filtroDiag = document.getElementById("m2-filtro-diag")?.value || "todos";
      const fBusca = (document.getElementById("m2-filtro-busca")?.value || "").trim().toLowerCase();

      const basePareto = localidadeSelecionadaMod2
        ? DADOS_PTS_3D.filter(p => p.localidade === localidadeSelecionadaMod2)
        : DADOS_PTS_3D;
      const infoPareto = calcularConjuntoPareto80Mod2(basePareto);
      PARETO80_IDS_MOD2 = infoPareto.set80;

      // PTs que passam regime + diagnóstico + brigada + pesquisa (usado na Tabela de Localidades para responder aos filtros!)
      const ptsSemFiltroLoc = DADOS_PTS_3D.filter(p => {
        if (window._m2FiltroBrigadaAtivo && !_ptTemBrigadaMod2(p)) return false;
        if (!_passaFiltroDiagnosticoMod2(p, filtroDiag, PARETO80_IDS_MOD2)) return false;
        if (!_passaBuscaTextoMod2(p, fBusca)) return false;
        return true;
      });

      PTS_FILTRADOS_MOD2 = localidadeSelecionadaMod2
        ? ptsSemFiltroLoc.filter(p => p.localidade === localidadeSelecionadaMod2)
        : ptsSemFiltroLoc;

      if (ptIsoladoMapaMod2 && ptSelecionado3D && !PTS_FILTRADOS_MOD2.some(p => p.id === ptSelecionado3D.id)) {
        ptIsoladoMapaMod2 = false;
      }
      if (!ptSelecionado3D || !PTS_FILTRADOS_MOD2.some(p => p.id === ptSelecionado3D.id)) {
        const maisCrit = [...PTS_FILTRADOS_MOD2].sort((a, b) => b.perda_pnt - a.perda_pnt)[0];
        ptSelecionado3D = maisCrit || DADOS_PTS_3D[0] || null;
      }

      popularFiltroSelectPTs();
      atualizarKPIsDinamicosMod2(infoPareto);
      desenharPoligonosEConsumidoresMod2(autoZoom);
      renderizarRankingPTs3D();
      renderizarMatrizPriorizacaoPTs();
      if (ptSelecionado3D) atualizarCardPT(ptSelecionado3D);
      renderizarTabelaLocalidadesMod2(ptsSemFiltroLoc);
      renderizarTabelaCompletaPTs(PTS_FILTRADOS_MOD2);
    }

    function atualizarKPIsDinamicosMod2(infoPareto) {
      const tri = BALANCO_TRIMS[trimestreAtualPT];
      if (!tri) return;
      const lista = (ptIsoladoMapaMod2 && ptSelecionado3D) ? [ptSelecionado3D] : PTS_FILTRADOS_MOD2;
      const locsUnicas = new Set(lista.map(p => p.localidade)).size;
      const totCliPos = lista.reduce((s, p) => s + p.clientes, 0);
      const totMedPrep = lista.reduce((s, p) => s + p.med_prepago, 0);
      const totUnids = totCliPos + totMedPrep;
      const inj = lista.reduce((s, p) => s + p.injetada, 0);
      const fatPos = lista.reduce((s, p) => s + p.faturada_pos, 0);
      const fatPrep = lista.reduce((s, p) => s + p.prepago, 0);
      const fatIp = lista.reduce((s, p) => s + p.fat_ip_kwh, 0) / 1000.0;
      const fat = lista.reduce((s, p) => s + p.faturada, 0);
      const perda = inj - fat;
      const tec = inj * 0.05;
      const pnt = perda - tec;
      const txPerda = inj > 0 ? ((perda / inj) * 100).toFixed(1) : "0.0";
      const txPnt = inj > 0 ? ((pnt / inj) * 100).toFixed(1) : "0.0";
      const pctContab = inj > 0 ? ((fat / inj) * 100).toFixed(1) : "0.0";
      const prejPntM = Math.max(0, pnt * 1000 * 35.81) / 1e6;
      const prejAnoM = prejPntM * 4.0;
      const intMedPnt = totUnids > 0 ? Math.max(0, pnt * 1000) / totUnids / 3.0 : 0;

      const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
      const reg = document.getElementById("m2-filtro-regime")?.value || "consistentes";
      const regNome = reg === "consistentes" ? "Consistentes" : (reg === "cobertura" ? "c/ Cobertura" : "Todos SL7000");

      const ctxPill = document.getElementById("m2-ctx-ativo-pill");
      if (ctxPill) {
        if (ptIsoladoMapaMod2 && ptSelecionado3D) {
          ctxPill.textContent = `PT Isolado: ${ptSelecionado3D.id} (clique p/ voltar)`;
          ctxPill.style.cursor = "pointer";
          ctxPill.onclick = () => resetarCamera3D();
        } else if (localidadeSelecionadaMod2) {
          ctxPill.textContent = `Zona: ${localidadeSelecionadaMod2} (${lista.length} PTs)`;
          ctxPill.style.cursor = "pointer";
          ctxPill.onclick = () => aoMudarSelectLocalidadeMod2("");
        } else {
          ctxPill.textContent = `${lista.length} PTs (${regNome})`;
          ctxPill.style.cursor = "default";
          ctxPill.onclick = null;
        }
      }

      setTxt("m2-kpi-pts", `${lista.length} PT${lista.length === 1 ? "" : "s"} • ${locsUnicas} Zona${locsUnicas === 1 ? "" : "s"}`);
      setTxt("m2-kpi-pts-sub", `${totCliPos.toLocaleString("pt-PT")} Pós + ${totMedPrep.toLocaleString("pt-PT")} Pré (${tri.codigo})`);
      setTxt("m2-kpi-inj", `${inj.toLocaleString("pt-PT", { maximumFractionDigits: 1 })} MWh`);
      setTxt("m2-kpi-inj-sub", `IP incluída: ${fatIp.toLocaleString("pt-PT", { maximumFractionDigits: 1 })} MWh`);
      setTxt("m2-kpi-fat", `${fat.toLocaleString("pt-PT", { maximumFractionDigits: 1 })} MWh (${pctContab}%)`);
      setTxt("m2-kpi-fat-sub", `Pós+IP: ${fatPos.toLocaleString("pt-PT", { maximumFractionDigits: 1 })} • Pré: ${fatPrep.toLocaleString("pt-PT", { maximumFractionDigits: 1 })} MWh`);
      setTxt("m2-kpi-perda", `${perda.toLocaleString("pt-PT", { maximumFractionDigits: 1 })} MWh (${txPerda}%)`);
      setTxt("m2-kpi-perda-sub", `PNT: ${pnt.toLocaleString("pt-PT", { maximumFractionDigits: 1 })} MWh (${txPnt}%) • Téc: 5,0%`);
      setTxt("m2-kpi-fin", `~${prejPntM.toLocaleString("pt-PT", { maximumFractionDigits: 1 })}M ECV`);
      setTxt("m2-kpi-fin-sub", `Anualizado: ~${prejAnoM.toLocaleString("pt-PT", { maximumFractionDigits: 0 })}M ECV/ano`);

      const pInfo = infoPareto || calcularConjuntoPareto80Mod2(PTS_FILTRADOS_MOD2);
      const pctPts80 = pInfo.totalPositivos > 0 ? Math.round((pInfo.qtd80 / pInfo.totalPositivos) * 100) : 0;
      setTxt("m2-kpi-pareto", `Top ${pInfo.qtd80} PTs (${pctPts80}%)`);
      setTxt("m2-kpi-pareto-sub", `50% PNT em ${pInfo.qtd50} PTs • ${intMedPnt.toFixed(0)} kWh PNT/unid/mês`);

      const lblParMat = document.getElementById("m2-pareto-resumo-lbl");
      if (lblParMat) {
        lblParMat.textContent = `Pareto: ${pInfo.qtd50} PTs = 50% PNT • ${pInfo.qtd80} PTs = 80% PNT`;
      }
    }

    function _popupCILMod2HTML(ptId, c) {
      const marcado = window.CONTRATOS_PROG_SET?.has(Number(c.cil));
      const corSc = c.score_v2 >= 75 ? "#DC2626" : (c.score_v2 >= 50 ? "#D97706" : "#059669");
      return `
        <div style="font-family:Segoe UI,sans-serif; font-size:11.5px; line-height:1.45; min-width:235px; color:#0F172A;">
          <div style="font-weight:800; font-size:12.5px; border-bottom:1px solid #CBD5E1; padding-bottom:4px; margin-bottom:5px;">
            📍 CIL ${c.cil} • PT ${ptId}
          </div>
          <div><b>Cliente:</b> ${c.nome || "--"}</div>
          <div><b>Tarifa:</b> ${c.tarifa || "--"} • <b>Score v2:</b> <span style="color:${corSc}; font-weight:800;">${c.score_v2}/100</span></div>
          <div><b>Dívida Total:</b> ${Number(c.divida_ecv || 0).toLocaleString("pt-PT")} ECV</div>
          ${(c.cea_fraude || 0) > 0 ? `<div style="color:#B91C1C; font-weight:700;">⚡ Auto Fraude CEA: ${c.cea_fraude}x</div>` : ""}
          ${c.motivos ? `<div style="font-size:10.5px; color:#475569; margin-top:2px;">${c.motivos}</div>` : ""}
          <div style="display:flex; gap:6px; margin-top:8px;">
            <button onclick="alternarProgContratoCIL(${c.cil}, event)" style="flex:1; padding:4px 8px; border-radius:4px; border:1px solid ${marcado ? '#059669' : '#2563EB'}; background:${marcado ? '#10B981' : '#EFF6FF'}; color:${marcado ? '#FFFFFF' : '#1D4ED8'}; font-weight:700; font-size:11px; cursor:pointer;">
              ${marcado ? "✓ Na Brigada" : "📋 Marcar Brigada"}
            </button>
            <button onclick="abrirDossiePorCIL(${c.cil})" style="padding:4px 8px; border-radius:4px; border:none; background:#0F172A; color:#FFFFFF; font-weight:600; font-size:11px; cursor:pointer;">
              📋 Dossiê
            </button>
          </div>
        </div>
      `;
    }

    function desenharPoligonosEConsumidoresMod2(autoZoom = true) {
      if (!mapMod2 || !layerPoligonosPT) return;
      layerPoligonosPT.clearLayers();
      if (layerPontosCILMod2) layerPontosCILMod2.clearLayers();
      poligonosPorPT = {};

      const listaDesenho = (ptIsoladoMapaMod2 && ptSelecionado3D) ? [ptSelecionado3D] : PTS_FILTRADOS_MOD2;

      listaDesenho.forEach(pt => {
        const ehAtivo = Boolean(ptSelecionado3D && pt.id === ptSelecionado3D.id);
        const cor = corPorStatusPT(pt.status, pt.taxa_pnt);
        let layer = null;
        if (pt.poligono && pt.poligono.length >= 1 && Array.isArray(pt.poligono[0])) {
          const ehMulti = Array.isArray(pt.poligono[0][0]);
          if (ehMulti || pt.poligono.length >= 3) {
            layer = L.polygon(pt.poligono, {
              color: ehAtivo ? "#FFFFFF" : cor,
              weight: ehAtivo ? 3.5 : 1.9,
              opacity: ehAtivo ? 0.98 : 0.88,
              fillColor: ehAtivo ? "#38BDF8" : cor,
              fillOpacity: ehAtivo ? 0.24 : 0.17,
            });
          }
        }
        if (!layer && pt.lat && pt.lon) {
          layer = L.circle([pt.lat, pt.lon], {
            radius: 120,
            color: ehAtivo ? "#FFFFFF" : cor,
            weight: ehAtivo ? 3.2 : 2,
            fillColor: cor,
            fillOpacity: 0.25,
          });
        }
        if (layer) {
          layer.bindTooltip(
            `<b>PT ${pt.id}</b> (${pt.localidade})<br>Perda: <b>${pt.taxa.toFixed(1)}%</b> • PNT: <b>${pt.taxa_pnt.toFixed(1)}%</b> (${pt.perda_pnt.toFixed(1)} MWh)<br>Pós+IP: <b>${pt.faturada_pos.toFixed(1)}</b> + Pré: <b>${pt.prepago.toFixed(1)} MWh</b> (${pt.clientes} Pós + ${pt.med_prepago} Pré)<br>Intensidade: <b>${pt.intensidade_pnt.toFixed(0)} kWh PNT/unid/mês</b><br><span style="font-size:10px; opacity:0.85;">Clique para ${ptIsoladoMapaMod2 && ehAtivo ? "voltar à visão filtrada" : "isolar PT e ver consumidores CIL"}</span>`,
            { sticky: true }
          );
          layer.on("click", () => selecionarPT3D(pt, true));
          layer.addTo(layerPoligonosPT);
          poligonosPorPT[pt.id] = layer;
        }
      });

      let qtdPontosDesenhados = 0;
      if (layerPontosCILMod2) {
        const pontosCIL = [];
        if (ptIsoladoMapaMod2 && ptSelecionado3D) {
          const topMap = {};
          (ptSelecionado3D.top_cils_risco || []).forEach(t => { topMap[t.cil] = t; });
          (ptSelecionado3D.cils_geo || []).forEach(arr => {
            const [cil, nome, lat, lon, sc, div, cea, tar] = arr;
            if (window._m2FiltroBrigadaAtivo && !window.CONTRATOS_PROG_SET?.has(Number(cil))) return;
            const det = topMap[cil] || { cil, nome, tarifa: tar, score_v2: sc, divida_ecv: div, cea_fraude: cea, motivos: "" };
            pontosCIL.push({ ptId: ptSelecionado3D.id, lat, lon, c: det });
          });
        } else {
          listaDesenho.forEach(pt => {
            (pt.top_cils_risco || []).slice(0, 10).forEach(t => {
              if (window._m2FiltroBrigadaAtivo && !window.CONTRATOS_PROG_SET?.has(Number(t.cil))) return;
              if (t.lat !== null && t.lat !== undefined && t.lon !== null && t.lon !== undefined) {
                pontosCIL.push({ ptId: pt.id, lat: t.lat, lon: t.lon, c: t });
              }
            });
          });
        }

        pontosCIL.sort((a, b) => (a.c.score_v2 || 0) - (b.c.score_v2 || 0));
        pontosCIL.forEach(({ ptId, lat, lon, c }) => {
          const sc = Number(c.score_v2 || 0);
          const corP = sc >= 75 ? "#EF4444" : (sc >= 50 ? "#F59E0B" : (sc >= 25 ? "#38BDF8" : "#10B981"));
          const marcado = window.CONTRATOS_PROG_SET?.has(Number(c.cil));
          const mk = L.circleMarker([lat, lon], {
            renderer: rendererMod2Canvas || undefined,
            radius: marcado ? 6.8 : (sc >= 75 ? 5.6 : 4.3),
            color: marcado ? "#FFFFFF" : corP,
            weight: marcado ? 2.2 : 1.2,
            fillColor: corP,
            fillOpacity: sc >= 75 ? 0.90 : 0.76,
          });
          mk.bindTooltip(`<b>CIL ${c.cil}</b> • ${c.nome}<br>PT: <b>${ptId}</b> • Score v2: <b>${sc}/100</b> • Dívida: <b>${Number(c.divida_ecv || 0).toLocaleString("pt-PT")} ECV</b>`);
          mk.bindPopup(() => _popupCILMod2HTML(ptId, c));
          mk.addTo(layerPontosCILMod2);
          qtdPontosDesenhados += 1;
        });
      }

      const lblMap = document.getElementById("m2-map-count-lbl");
      if (lblMap) {
        lblMap.textContent = `${listaDesenho.length} polígonos • ${qtdPontosDesenhados.toLocaleString("pt-PT")} CILs`;
      }

      if (autoZoom) {
        const grpBounds = layerPoligonosPT.getBounds();
        if (grpBounds && grpBounds.isValid()) {
          mapMod2.fitBounds(grpBounds, { padding: [26, 26], maxZoom: ptIsoladoMapaMod2 ? 17 : 14 });
        }
      }
    }

    function voarParaCILMod2(cil) {
      if (!ptSelecionado3D || !mapMod2) return;
      window.CIL_FOCO_GLOBAL = Number(cil);
      renderizarAlvosPT(ptSelecionado3D);
      const alvo = (ptSelecionado3D.top_cils_risco || []).find(x => Number(x.cil) === Number(cil));
      if (!alvo) return;
      const cor = alvo.score_v2 >= 75 ? "#EF4444" : (alvo.score_v2 >= 50 ? "#F59E0B" : "#10B981");
      if (!destacarTelhadoNoMapaGIS(mapMod2, layerDestaqueMod2, "map-mod2-pts", alvo.lat, alvo.lon, cor, _popupCILMod2HTML(ptSelecionado3D.id, alvo))) {
        const lyr = poligonosPorPT[ptSelecionado3D.id];
        if (lyr && lyr.getBounds) mapMod2.fitBounds(lyr.getBounds(), { padding: [30, 30], maxZoom: 17 });
      }
    }

    function labelDiagnosticoPT(diag) {
      const map = {
        erro_cadastro_neg: { txt: "Balanço < -5% (Cadastro)", cls: "badge-info", cor: "var(--m2-blue)" },
        salto_injecao: { txt: "Salto Injeção (> ±40%)", cls: "badge-warn", cor: "var(--m2-amber)" },
        ip_zerado: { txt: "Contador IP Zerado", cls: "badge-warn", cor: "var(--m2-amber)" },
        subfaturacao_extrema: { txt: "Subfaturação Extrema", cls: "badge-danger", cor: "var(--m2-red)" },
        sem_cobertura: { txt: "Sem Cobertura BT", cls: "badge-purple", cor: "var(--m2-purple)" },
        ok: { txt: "Consistente", cls: "badge-ok", cor: "var(--m2-green)" }
      };
      return map[diag] || map.ok;
    }

    function _atualizarCabecalhosOrdenacao(tableId, mapCols, ordemObj) {
      const ths = document.querySelectorAll(`#${tableId} thead th.m2-sortable`);
      ths.forEach(th => {
        const onclickStr = th.getAttribute("onclick") || "";
        const m = onclickStr.match(/'([^']+)'/);
        const colKey = m ? m[1] : "";
        const baseTxt = mapCols[colKey] || th.textContent.replace(/\s*[▲▼]$/, "");
        if (colKey === ordemObj.col) {
          th.classList.add("m2-sorted");
          th.textContent = `${baseTxt} ${ordemObj.dir === "asc" ? "▲" : "▼"}`;
        } else {
          th.classList.remove("m2-sorted");
          th.textContent = baseTxt;
        }
      });
    }

    function ordenarTabelaLocalidadesMod2(col) {
      if (ordemLocMod2.col === col) {
        ordemLocMod2.dir = ordemLocMod2.dir === "desc" ? "asc" : "desc";
      } else {
        ordemLocMod2 = { col, dir: col === "localidade" ? "asc" : "desc" };
      }
      aplicarFiltrosBalancoPT(false);
    }

    function ordenarTabelaPTsMod2(col) {
      if (ordemPTMod2.col === col) {
        ordemPTMod2.dir = ordemPTMod2.dir === "desc" ? "asc" : "desc";
      } else {
        ordemPTMod2 = { col, dir: (col === "id" || col === "localidade") ? "asc" : "desc" };
      }
      renderizarTabelaCompletaPTs(PTS_FILTRADOS_MOD2);
    }

    function selecionarLocalidadeMod2(locNome) {
      const nova = localidadeSelecionadaMod2 === locNome ? "" : locNome;
      aoMudarSelectLocalidadeMod2(nova);
    }

    function renderizarTabelaLocalidadesMod2(ptsBaseLoc) {
      const tbody = document.getElementById("m2-tbody-localidades");
      const tfoot = document.getElementById("m2-tfoot-localidades");
      const badge = document.getElementById("m2-loc-filtro-badge");
      if (!tbody) return;

      const grupos = {};
      (ptsBaseLoc || []).forEach(p => {
        const loc = p.localidade;
        if (!grupos[loc]) {
          grupos[loc] = {
            localidade: loc, desc_uni: p.desc_uni, pts: 0,
            cli: 0, med_prep: 0, fat_zero: 0, med_20a: 0, leit_5m: 0,
            inj_kwh: 0, pos_kwh: 0, prep_kwh: 0, fat_kwh: 0,
            divida: 0, risco: 0,
          };
        }
        const g = grupos[loc];
        g.pts += 1;
        g.cli += p.clientes;
        g.med_prep += p.med_prepago;
        g.fat_zero += p.qtd_fat_zero;
        g.med_20a += p.qtd_med_20a;
        g.leit_5m += p.qtd_leit_5m;
        g.inj_kwh += p.injetada * 1000.0;
        g.pos_kwh += p.faturada_pos * 1000.0;
        g.prep_kwh += p.prepago * 1000.0;
        g.fat_kwh += p.faturada * 1000.0;
        g.divida += p.divida;
        g.risco += p.qtd_risco_alto;
      });

      const lista = Object.values(grupos).map(g => {
        const perdaKwh = g.inj_kwh - g.fat_kwh;
        const pntKwh = perdaKwh - 0.05 * g.inj_kwh;
        const taxa = g.inj_kwh > 0 ? (perdaKwh / g.inj_kwh) * 100 : 0;
        const taxaPnt = g.inj_kwh > 0 ? (pntKwh / g.inj_kwh) * 100 : 0;
        const prejPnt = Math.max(0, pntKwh) * 35.81;
        const unids = g.cli + g.med_prep;
        const intPnt = unids > 0 ? Math.max(0, pntKwh) / unids / 3.0 : 0;
        const st = taxa >= 30 ? "critico" : (taxa >= 15 ? "alerta" : "normal");
        return { ...g, perda_kwh: perdaKwh, pnt_kwh: pntKwh, taxa, taxa_pnt: taxaPnt, prej_pnt: prejPnt, intensidade_pnt: intPnt, status: st };
      });

      const mult = ordemLocMod2.dir === "asc" ? 1 : -1;
      lista.sort((a, b) => {
        const va = a[ordemLocMod2.col];
        const vb = b[ordemLocMod2.col];
        if (typeof va === "string") return va.localeCompare(String(vb), "pt") * mult;
        return ((Number(va) || 0) - (Number(vb) || 0)) * mult;
      });
      LOCALIDADES_ATUAIS_MOD2 = lista;

      _atualizarCabecalhosOrdenacao("m2-tbl-localidades", {
        localidade: "Localidade", pts: "PTs", cli: "Cli. Pós", med_prep: "Med. Pré",
        fat_zero: "Fat. Zero", med_20a: "Med. >20a", leit_5m: "Leit. >5m",
        inj_kwh: "Injetada", pos_kwh: "Pós+IP", prep_kwh: "Pré-Pago", fat_kwh: "Tot. Contab.",
        pnt_kwh: "Perda PNT", taxa_pnt: "Perda % (PNT %)", intensidade_pnt: "kWh PNT/Unid",
        prej_pnt: "Prejuízo PNT", divida: "Dívida", risco: "Risco v2"
      }, ordemLocMod2);

      if (badge) {
        badge.textContent = localidadeSelecionadaMod2
          ? `✕ Limpar zona: ${localidadeSelecionadaMod2}`
          : `${lista.length} localidade${lista.length === 1 ? "" : "s"}`;
      }

      if (!lista.length) {
        tbody.innerHTML = `<tr><td colspan="18" style="text-align:center; padding:24px; color:var(--text-muted);">Nenhuma localidade encontrada para os filtros selecionados.</td></tr>`;
        if (tfoot) tfoot.innerHTML = "";
        return;
      }

      let sPts = 0, sCli = 0, sPrepM = 0, sFz = 0, sM20 = 0, sL5 = 0, sInj = 0, sPos = 0, sPrep = 0, sFat = 0, sPerda = 0, sPnt = 0, sPrej = 0, sDiv = 0, sRisco = 0;
      tbody.innerHTML = lista.map(g => {
        const ehAtiva = localidadeSelecionadaMod2 === g.localidade;
        const cor = g.status === "critico" ? "var(--m2-red)" : g.status === "alerta" ? "var(--m2-amber)" : "var(--m2-green)";
        const corHex = g.status === "critico" ? "#EF4444" : g.status === "alerta" ? "#F59E0B" : "#10B981";
        const clsBadge = g.status === "critico" ? "badge-danger" : g.status === "alerta" ? "badge-warn" : "badge-ok";
        const lblSt = g.status === "critico" ? "Crítico" : g.status === "alerta" ? "Alerta" : "Normal";
        const locEsc = g.localidade.replace(/'/g, "\\'");
        const wBar = Math.min(100, Math.max(0, g.taxa_pnt)).toFixed(0);
        sPts += g.pts; sCli += g.cli; sPrepM += g.med_prep; sFz += g.fat_zero; sM20 += g.med_20a; sL5 += g.leit_5m;
        sInj += g.inj_kwh; sPos += g.pos_kwh; sPrep += g.prep_kwh; sFat += g.fat_kwh;
        sPerda += g.perda_kwh; sPnt += g.pnt_kwh; sPrej += g.prej_pnt; sDiv += g.divida; sRisco += g.risco;
        return `
          <tr class="${ehAtiva ? 'm2-row-active' : ''}" style="cursor:pointer;" onclick="selecionarLocalidadeMod2('${locEsc}')">
            <td style="font-weight:700; color:var(--m2-blue); max-width:250px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${g.localidade}">${ehAtiva ? "▶ " : ""}${g.localidade}</td>
            <td style="text-align:right; font-family:var(--font-mono); font-weight:700;">${g.pts}</td>
            <td style="text-align:right; font-family:var(--font-mono); font-weight:700;">${g.cli.toLocaleString("pt-PT")}</td>
            <td style="text-align:right; font-family:var(--font-mono); font-weight:700; color:var(--m2-teal);">${g.med_prep.toLocaleString("pt-PT")}</td>
            <td style="text-align:right; font-family:var(--font-mono); color:var(--m2-amber);">${g.fat_zero.toLocaleString("pt-PT")}</td>
            <td style="text-align:right; font-family:var(--font-mono); color:var(--m2-purple);">${g.med_20a.toLocaleString("pt-PT")}</td>
            <td style="text-align:right; font-family:var(--font-mono); color:var(--m2-red);">${g.leit_5m.toLocaleString("pt-PT")}</td>
            <td style="text-align:right; font-family:var(--font-mono); white-space:nowrap;">${(g.inj_kwh / 1000).toFixed(1)} MWh</td>
            <td style="text-align:right; font-family:var(--font-mono); white-space:nowrap;">${(g.pos_kwh / 1000).toFixed(1)} MWh</td>
            <td style="text-align:right; font-family:var(--font-mono); font-weight:700; color:var(--m2-teal); white-space:nowrap;">${(g.prep_kwh / 1000).toFixed(1)} MWh</td>
            <td style="text-align:right; font-family:var(--font-mono); font-weight:700; color:var(--m2-green); white-space:nowrap;">${(g.fat_kwh / 1000).toFixed(1)} MWh</td>
            <td style="text-align:right; font-family:var(--font-mono); font-weight:700; color:${cor}; white-space:nowrap;">${(g.pnt_kwh / 1000).toFixed(1)} MWh</td>
            <td style="text-align:right; font-family:var(--font-mono); white-space:nowrap;">
              <div style="font-weight:800; color:${cor};">${g.taxa.toFixed(1)}% <span style="font-size:10px; font-weight:600; color:var(--text-secondary);">(${g.taxa_pnt.toFixed(1)}%)</span></div>
              <div class="m2-pnt-bar-wrap"><div class="m2-pnt-bar-fill" style="width:${wBar}%; background:${corHex};"></div></div>
            </td>
            <td style="text-align:right; font-family:var(--font-mono); font-weight:700;">${g.intensidade_pnt.toFixed(0)}</td>
            <td style="text-align:right; font-family:var(--font-mono); font-weight:700; color:var(--m2-amber); white-space:nowrap;">${(g.prej_pnt / 1e6).toFixed(2)}M</td>
            <td style="text-align:right; font-family:var(--font-mono); white-space:nowrap;">${(g.divida / 1e6).toFixed(1)}M</td>
            <td style="text-align:right; font-family:var(--font-mono); font-weight:700; color:var(--m2-red);">${g.risco}</td>
            <td style="text-align:center;"><span class="badge ${clsBadge}" style="font-size:10px;">${lblSt}</span></td>
          </tr>
        `;
      }).join("");

      if (tfoot) {
        const txTot = sInj > 0 ? ((sPerda / sInj) * 100).toFixed(1) : "0.0";
        const pntTot = sInj > 0 ? ((sPnt / sInj) * 100).toFixed(1) : "0.0";
        const intTot = (sCli + sPrepM) > 0 ? (Math.max(0, sPnt) / (sCli + sPrepM) / 3.0).toFixed(0) : "0";
        tfoot.innerHTML = `
          <tr>
            <td>TOTAL (${lista.length} Zonas)</td>
            <td style="text-align:right;">${sPts.toLocaleString("pt-PT")}</td>
            <td style="text-align:right;">${sCli.toLocaleString("pt-PT")}</td>
            <td style="text-align:right; color:var(--m2-teal);">${sPrepM.toLocaleString("pt-PT")}</td>
            <td style="text-align:right; color:var(--m2-amber);">${sFz.toLocaleString("pt-PT")}</td>
            <td style="text-align:right; color:var(--m2-purple);">${sM20.toLocaleString("pt-PT")}</td>
            <td style="text-align:right; color:var(--m2-red);">${sL5.toLocaleString("pt-PT")}</td>
            <td style="text-align:right;">${(sInj / 1000).toFixed(1)} MWh</td>
            <td style="text-align:right;">${(sPos / 1000).toFixed(1)} MWh</td>
            <td style="text-align:right; color:var(--m2-teal);">${(sPrep / 1000).toFixed(1)} MWh</td>
            <td style="text-align:right; color:var(--m2-green);">${(sFat / 1000).toFixed(1)} MWh</td>
            <td style="text-align:right; color:var(--m2-red);">${(sPnt / 1000).toFixed(1)} MWh</td>
            <td style="text-align:right; color:var(--m2-red);">${txTot}% (${pntTot}%)</td>
            <td style="text-align:right;">${intTot}</td>
            <td style="text-align:right; color:var(--m2-amber);">${(sPrej / 1e6).toFixed(1)}M</td>
            <td style="text-align:right;">${(sDiv / 1e6).toFixed(1)}M</td>
            <td style="text-align:right; color:var(--m2-red);">${sRisco.toLocaleString("pt-PT")}</td>
            <td></td>
          </tr>
        `;
      }
    }

    function renderizarTabelaCompletaPTs(ptsObjs) {
      const tbody = document.getElementById("m2-tbody-pts");
      const tfoot = document.getElementById("m2-tfoot-pts");
      const countBadge = document.getElementById("m2-pts-count-badge");
      if (!tbody) return;

      const lista = [...(ptsObjs || [])];
      const mult = ordemPTMod2.dir === "asc" ? 1 : -1;
      lista.sort((a, b) => {
        const va = a[ordemPTMod2.col];
        const vb = b[ordemPTMod2.col];
        if (typeof va === "string") return va.localeCompare(String(vb || ""), "pt") * mult;
        const na = (va === null || va === undefined) ? -999999 : Number(va);
        const nb = (vb === null || vb === undefined) ? -999999 : Number(vb);
        return (na - nb) * mult;
      });

      _atualizarCabecalhosOrdenacao("m2-tbl-pts", {
        id: "PT", localidade: "Localidade", clientes: "Cli. Pós", med_prepago: "Med. Pré",
        qtd_fat_zero: "Fat. Zero", qtd_med_20a: "Med. >20a", qtd_leit_5m: "Leit. >5m",
        fat_ip_kwh: "IP (kWh)", injetada: "Injetada", faturada_pos: "Pós+IP", prepago: "Pré-Pago",
        faturada: "Tot. Contab.", perda_pnt: "PNT (MWh)", taxa_pnt: "Perda % (PNT %)",
        delta_taxa_pp: "Δ Trim.", prejuizo_pnt_ecv: "Prejuízo PNT",
        intensidade_pnt: "kWh PNT/Unid", qtd_risco_alto: "Risco v2"
      }, ordemPTMod2);

      if (countBadge) countBadge.textContent = `${lista.length} PT${lista.length === 1 ? "" : "s"}`;

      if (!lista.length) {
        tbody.innerHTML = `<tr><td colspan="20" style="text-align:center; padding:26px; color:var(--text-muted);">Nenhum Posto de Transformação encontrado para os filtros ativos.</td></tr>`;
        if (tfoot) tfoot.innerHTML = "";
        return;
      }

      let totCli = 0, totMedPrep = 0, totFatZero = 0, totMed20a = 0, totLeit5m = 0, totIpKwh = 0, totInj = 0, totFatPos = 0, totFatPrep = 0, totFat = 0, totPnt = 0, totPrejPnt = 0, totRisco = 0;
      tbody.innerHTML = lista.map(p => {
        const ehSel = Boolean(ptIsoladoMapaMod2 && ptSelecionado3D && ptSelecionado3D.id === p.id);
        const ehPareto = PARETO80_IDS_MOD2.has(p.id);
        const cor = p.status === "critico" ? "var(--m2-red)" : p.status === "alerta" ? "var(--m2-amber)" : p.status === "normal" ? "var(--m2-green)" : "var(--text-muted)";
        const corHex = p.status === "critico" ? "#EF4444" : p.status === "alerta" ? "#F59E0B" : p.status === "normal" ? "#10B981" : "#94A3B8";
        const ipTxt = p.contador_ip
          ? `<div style="font-family:var(--font-mono); font-size:10px; color:var(--text-muted);">${p.contador_ip}</div><div style="font-family:var(--font-mono); font-weight:700; color:var(--m2-amber);">${Math.round(p.fat_ip_kwh).toLocaleString("pt-PT")}</div>`
          : `<span style="color:var(--text-muted); opacity:0.45;">—</span>`;

        const dpp = p.delta_taxa_pp;
        const deltaHtml = (dpp === null || dpp === undefined)
          ? `<span style="color:var(--text-muted);">—</span>`
          : `<span style="font-weight:700; color:${dpp > 2 ? "var(--m2-red)" : dpp < -2 ? "var(--m2-green)" : "var(--text-secondary)"};">${dpp > 0 ? "+" : ""}${Number(dpp).toFixed(1)} p.p.</span>`;

        const diag = labelDiagnosticoPT(p.diagnostico);
        const prejM = (p.prejuizo_pnt_ecv / 1e6).toFixed(2);
        const wBar = Math.min(100, Math.max(0, p.taxa_pnt)).toFixed(0);
        const tagPar = ehPareto ? `<span title="Top Offender Pareto 80% PNT" style="color:var(--m2-purple); font-size:10px; margin-left:3px;">★</span>` : "";

        totCli += p.clientes;
        totMedPrep += p.med_prepago;
        totFatZero += p.qtd_fat_zero;
        totMed20a += p.qtd_med_20a;
        totLeit5m += p.qtd_leit_5m;
        totIpKwh += p.fat_ip_kwh;
        totInj += p.injetada;
        totFatPos += p.faturada_pos;
        totFatPrep += p.prepago;
        totFat += p.faturada;
        totPnt += p.perda_pnt;
        totPrejPnt += p.prejuizo_pnt_ecv;
        totRisco += p.qtd_risco_alto;

        return `
          <tr class="${ehSel ? 'm2-row-active' : ''}" style="cursor:pointer;" onclick="selecionarPT3DPorId('${p.id}', true)">
            <td style="font-family:var(--font-mono); font-weight:700; color:var(--m2-blue); white-space:nowrap;">${ehSel ? "▶ " : ""}${p.id}${tagPar}</td>
            <td style="font-family:var(--font-mono); font-size:11px; color:var(--text-secondary); white-space:nowrap;">${p.contador || "--"}</td>
            <td style="font-size:11px; color:var(--text-secondary); max-width:190px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${p.localidade}">${p.localidade}</td>
            <td style="text-align:right; font-family:var(--font-mono); font-weight:700;">${p.clientes.toLocaleString("pt-PT")}</td>
            <td style="text-align:right; font-family:var(--font-mono); font-weight:700; color:var(--m2-teal);">${p.med_prepago.toLocaleString("pt-PT")}</td>
            <td style="text-align:right; font-family:var(--font-mono); color:var(--m2-amber);">${p.qtd_fat_zero.toLocaleString("pt-PT")}</td>
            <td style="text-align:right; font-family:var(--font-mono); color:var(--m2-purple);">${p.qtd_med_20a.toLocaleString("pt-PT")}</td>
            <td style="text-align:right; font-family:var(--font-mono); color:var(--m2-red);">${p.qtd_leit_5m.toLocaleString("pt-PT")}</td>
            <td style="text-align:right; white-space:nowrap;">${ipTxt}</td>
            <td style="text-align:right; font-family:var(--font-mono); white-space:nowrap;">${p.injetada.toFixed(1)} MWh</td>
            <td style="text-align:right; font-family:var(--font-mono); white-space:nowrap;">${p.faturada_pos.toFixed(1)} MWh</td>
            <td style="text-align:right; font-family:var(--font-mono); font-weight:700; color:var(--m2-teal); white-space:nowrap;">${p.prepago.toFixed(1)} MWh</td>
            <td style="text-align:right; font-family:var(--font-mono); font-weight:700; color:var(--m2-green); white-space:nowrap;">${p.faturada.toFixed(1)} MWh</td>
            <td style="text-align:right; font-family:var(--font-mono); font-weight:700; color:${cor}; white-space:nowrap;">${p.perda_pnt.toFixed(1)} MWh</td>
            <td style="text-align:right; font-family:var(--font-mono); white-space:nowrap;">
              <div style="font-weight:800; color:${cor};">${p.taxa.toFixed(1)}% <span style="font-size:10px; font-weight:600; color:var(--text-secondary);">(${p.taxa_pnt.toFixed(1)}%)</span></div>
              <div class="m2-pnt-bar-wrap"><div class="m2-pnt-bar-fill" style="width:${wBar}%; background:${corHex};"></div></div>
            </td>
            <td style="text-align:right; font-family:var(--font-mono); white-space:nowrap;">${deltaHtml}</td>
            <td style="text-align:right; font-family:var(--font-mono); font-weight:700; color:var(--m2-amber); white-space:nowrap;">${prejM}M</td>
            <td style="text-align:right; font-family:var(--font-mono); font-weight:700;">${p.intensidade_pnt.toFixed(0)}</td>
            <td style="text-align:right; font-family:var(--font-mono); font-weight:700; color:var(--m2-red);">${p.qtd_risco_alto}</td>
            <td style="text-align:center;"><span class="badge ${diag.cls}" style="font-size:9.5px; white-space:nowrap;">${diag.txt}</span></td>
          </tr>
        `;
      }).join("");

      if (tfoot) {
        const taxaTot = totInj > 0 ? (((totInj - totFat) / totInj) * 100).toFixed(1) : "0.0";
        const pntTot = totInj > 0 ? ((totPnt / totInj) * 100).toFixed(1) : "0.0";
        const intTot = (totCli + totMedPrep) > 0 ? (Math.max(0, totPnt * 1000) / (totCli + totMedPrep) / 3.0).toFixed(0) : "0";
        tfoot.innerHTML = `
          <tr>
            <td>TOTAL (${lista.length} PTs)</td>
            <td>—</td>
            <td style="font-size:10.5px; color:var(--text-secondary);">Soma do filtro ativo</td>
            <td style="text-align:right;">${totCli.toLocaleString("pt-PT")}</td>
            <td style="text-align:right; color:var(--m2-teal);">${totMedPrep.toLocaleString("pt-PT")}</td>
            <td style="text-align:right; color:var(--m2-amber);">${totFatZero.toLocaleString("pt-PT")}</td>
            <td style="text-align:right; color:var(--m2-purple);">${totMed20a.toLocaleString("pt-PT")}</td>
            <td style="text-align:right; color:var(--m2-red);">${totLeit5m.toLocaleString("pt-PT")}</td>
            <td style="text-align:right; color:var(--m2-amber);">${(totIpKwh / 1000).toFixed(1)} MWh</td>
            <td style="text-align:right;">${totInj.toFixed(1)} MWh</td>
            <td style="text-align:right;">${totFatPos.toFixed(1)} MWh</td>
            <td style="text-align:right; color:var(--m2-teal);">${totFatPrep.toFixed(1)} MWh</td>
            <td style="text-align:right; color:var(--m2-green);">${totFat.toFixed(1)} MWh</td>
            <td style="text-align:right; color:var(--m2-red);">${totPnt.toFixed(1)} MWh</td>
            <td style="text-align:right; color:var(--m2-red);">${taxaTot}% (${pntTot}%)</td>
            <td style="text-align:right;">—</td>
            <td style="text-align:right; color:var(--m2-amber);">${(totPrejPnt / 1e6).toFixed(1)}M</td>
            <td style="text-align:right;">${intTot}</td>
            <td style="text-align:right; color:var(--m2-red);">${totRisco.toLocaleString("pt-PT")}</td>
            <td></td>
          </tr>
        `;
      }
    }

    function selecionarPT3D(pt, alternarIsolamento = false) {
      if (alternarIsolamento && ptIsoladoMapaMod2 && ptSelecionado3D && ptSelecionado3D.id === pt.id) {
        ptIsoladoMapaMod2 = false;
      } else {
        ptSelecionado3D = pt;
        ptIsoladoMapaMod2 = true;
      }
      if (layerDestaqueMod2) layerDestaqueMod2.clearLayers();
      const sel = document.getElementById("m2-filtro-pt");
      if (sel) sel.value = ptIsoladoMapaMod2 ? pt.id : "";

      atualizarKPIsDinamicosMod2();
      atualizarCardPT(ptSelecionado3D);
      renderizarRankingPTs3D();
      renderizarMatrizPriorizacaoPTs();
      desenharPoligonosEConsumidoresMod2(true);
      renderizarTabelaCompletaPTs(PTS_FILTRADOS_MOD2);
    }

    function _renderizarEvolucaoTrimestralPT(ptId) {
      const box = document.getElementById("pt-evolucao-trims-box");
      if (!box) return;
      const trims = ["2026-T1", "2026-T2", "2026-T3"];
      const dadosT = trims.map(tk => {
        const pRaw = ((BALANCO_TRIMS[tk] || {}).pts || []).find(x => x.pt === ptId);
        if (!pRaw) return { tk, curto: tk.slice(5), existe: false };
        const inj = Number(pRaw.injetada_kwh || 0) / 1000.0;
        const fat = Number(pRaw.faturada_kwh || 0) / 1000.0;
        const prep = Number(pRaw.fat_prepago_kwh || 0) / 1000.0;
        const pnt = Number(pRaw.perda_pnt_kwh || 0) / 1000.0;
        const txPnt = Number(pRaw.taxa_pnt_pct || 0);
        return { tk, curto: tk.slice(5), existe: true, inj, fat, prep, pnt, txPnt };
      });

      box.innerHTML = `
        <div style="font-size:10px; font-weight:700; color:var(--text-muted); text-transform:uppercase; margin-bottom:5px; display:flex; justify-content:space-between;">
          <span>📈 Trajetória Trimestral (${ptId})</span>
          <span style="font-family:var(--font-mono);">Inj. | Contab. | PNT</span>
        </div>
        <div style="display:grid; grid-template-columns:repeat(3, 1fr); gap:6px;">
          ${dadosT.map(d => {
            const ativo = d.tk === trimestreAtualPT;
            if (!d.existe) {
              return `<div style="padding:5px 6px; border-radius:4px; border:1px dashed var(--border-dim); font-size:10.5px; color:var(--text-muted); text-align:center;"><b>${d.curto}</b><br>S/ leit.</div>`;
            }
            const cor = d.txPnt >= 30 ? "var(--m2-red)" : (d.txPnt >= 15 ? "var(--m2-amber)" : "var(--m2-green)");
            return `
              <div onclick="mudarTrimestreBalancoPT('${d.tk}')" style="cursor:pointer; padding:5px 7px; border-radius:4px; border:1px solid ${ativo ? 'var(--m2-blue)' : 'var(--border-dim)'}; background:${ativo ? 'var(--m2-row-sel-bg)' : 'var(--bg-panel)'}; font-family:var(--font-mono); font-size:10.5px;">
                <div style="display:flex; justify-content:space-between; font-weight:800;">
                  <span style="color:${ativo ? 'var(--m2-blue)' : 'var(--text-primary)'};">${d.curto}</span>
                  <span style="color:${cor};">${d.txPnt.toFixed(1)}%</span>
                </div>
                <div style="font-size:9.5px; color:var(--text-secondary); margin-top:2px;">
                  ${d.inj.toFixed(0)} / ${d.fat.toFixed(0)} / <b style="color:${cor};">${d.pnt.toFixed(0)}</b> MWh
                </div>
              </div>
            `;
          }).join("")}
        </div>
      `;
    }

    function atualizarCardPT(pt) {
      if (!pt) return;
      document.getElementById("pt-sel-codigo").textContent = `${pt.id} • ${pt.localidade}`;
      document.getElementById("pt-sel-local").textContent = `Contador SL7000: ${pt.contador || "--"}${pt.contador_ip ? ` • IP: ${pt.contador_ip}` : ""}`;
      document.getElementById("pt-sel-taxa").textContent = `${pt.taxa.toFixed(1)}%`;
      const elPntPill = document.getElementById("pt-sel-pnt-pill");
      if (elPntPill) elPntPill.textContent = `PNT: ${pt.taxa_pnt.toFixed(1)}% (${pt.perda_pnt.toFixed(1)} MWh)`;

      document.getElementById("pt-sel-injetada").textContent = `${pt.injetada.toFixed(1)} MWh`;
      document.getElementById("pt-sel-faturada").textContent = `${pt.faturada_pos.toFixed(1)} MWh`;
      const elPrep = document.getElementById("pt-sel-prepago");
      if (elPrep) elPrep.textContent = `${pt.prepago.toFixed(1)} MWh`;

      const pctFatPos = pt.injetada > 0 ? Math.min(100, Math.max(0, (pt.faturada_pos / pt.injetada) * 100)) : 0;
      const pctPrep = pt.injetada > 0 ? Math.min(100, Math.max(0, (pt.prepago / pt.injetada) * 100)) : 0;
      const pctTec = pt.injetada > 0 ? 5.0 : 0;
      const pctPnt = pt.injetada > 0 ? Math.min(100, Math.max(0, (pt.perda_pnt / pt.injetada) * 100)) : 0;
      const lblFat = document.getElementById("pt-lbl-fat-pct");
      const lblPrep = document.getElementById("pt-lbl-prepago-pct");
      const lblTec = document.getElementById("pt-lbl-tec-pct");
      const lblPerda = document.getElementById("pt-lbl-perda-pct");
      if (lblFat) lblFat.textContent = `📗 Pós-Pago (Cli+IP • ${pctFatPos.toFixed(1)}%):`;
      if (lblPrep) lblPrep.textContent = `💳 Vendas Pré-Pago (${pt.med_prepago} med. • ${pctPrep.toFixed(1)}%):`;
      if (lblTec) lblTec.textContent = `⚙️ Perda Técnica Ref. (5,0%):`;
      if (lblPerda) lblPerda.textContent = `🚨 Perda Não Técnica (PNT • ${pt.taxa_pnt.toFixed(1)}%):`;
      document.getElementById("pt-sel-tec").textContent = `${pt.perda_tecnica.toFixed(1)} MWh`;
      document.getElementById("pt-sel-perda").textContent = `${pt.perda_pnt.toFixed(1)} MWh`;
      document.getElementById("pt-bar-faturada").style.width = `${pctFatPos.toFixed(1)}%`;
      const barPrep = document.getElementById("pt-bar-prepago");
      if (barPrep) barPrep.style.width = `${pctPrep.toFixed(1)}%`;
      document.getElementById("pt-bar-tec").style.width = `${pctTec.toFixed(1)}%`;
      document.getElementById("pt-bar-perda").style.width = `${pctPnt.toFixed(1)}%`;

      _renderizarEvolucaoTrimestralPT(pt.id);

      document.getElementById("pt-sel-prejuizo").textContent = `~${Math.round(pt.prejuizo_pnt_ecv).toLocaleString("pt-PT")} ECV`;
      const dpp = pt.delta_taxa_pp;
      const dTxt = (dpp !== null && dpp !== undefined) ? `Δ ${dpp > 0 ? "+" : ""}${Number(dpp).toFixed(1)} p.p.` : "1º trim.";
      document.getElementById("pt-sel-delta").textContent = `${pt.intensidade_pnt.toFixed(0)} kWh PNT/unid/mês • ${dTxt}`;
      document.getElementById("pt-sel-divida").textContent = `${pt.divida.toLocaleString("pt-PT")} ECV`;
      document.getElementById("pt-sel-clientes").textContent = `${pt.clientes} Pós + ${pt.med_prepago} Pré (${pt.qtd_fat_zero} fat. 0)`;
      document.getElementById("pt-sel-risco").textContent = `${pt.qtd_risco_alto} alto risco (${pt.clientes > 0 ? ((pt.qtd_risco_alto / pt.clientes) * 100).toFixed(1) : "0.0"}%)`;
      document.getElementById("pt-sel-cons-med").textContent = `Pós: ${pt.cons_pos_cli_mes.toFixed(0)} • Pré: ${pt.cons_prep_med_mes.toFixed(0)} kWh/mês`;
      document.getElementById("pt-sel-insp").textContent = `${pt.insp_fraude} fraudes / ${pt.insp_total} insp.`;
      const diag = labelDiagnosticoPT(pt.diagnostico);
      const elDiag = document.getElementById("pt-sel-diag");
      if (elDiag) elDiag.innerHTML = `<span style="color:${diag.cor}; font-weight:700;">● ${diag.txt}</span>`;

      const btnTri = document.getElementById("btn-filtrar-pt-triagem");
      if (btnTri) btnTri.textContent = `🔍 Filtrar Clientes do PT ${pt.id} na Triagem`;

      renderizarAlvosPT(pt);

      const badge = document.getElementById("pt-sel-badge");
      if (pt.status === "sem_cobertura") {
        badge.className = "badge badge-purple";
        badge.textContent = "⚪ SEM COBERTURA BT";
      } else if (pt.status === "critico") {
        badge.className = "badge badge-danger";
        badge.textContent = PARETO80_IDS_MOD2.has(pt.id) ? "🚨 CRÍTICO • PARETO 80%" : "🚨 PERDA CRÍTICA";
      } else if (pt.status === "alerta") {
        badge.className = "badge badge-warn";
        badge.textContent = "⚠️ ALERTA DE PERDA";
      } else {
        badge.className = "badge badge-ok";
        badge.textContent = "📗 BALANÇO NORMAL";
      }
    }

    function renderizarAlvosPT(pt) {
      const tbody = document.getElementById("m2-tbody-alvos-pt");
      const lbl = document.getElementById("m2-alvos-pt-nome");
      if (lbl) lbl.textContent = pt ? pt.id : "--";
      if (!tbody) return;
      let lista = (pt && pt.top_cils_risco) ? pt.top_cils_risco : [];
      if (window._m2FiltroBrigadaAtivo) {
        lista = lista.filter(c => window.CONTRATOS_PROG_SET?.has(Number(c.cil)));
      }
      if (!lista.length) {
        tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; color:var(--text-muted); padding:20px;">${window._m2FiltroBrigadaAtivo ? "Sem CILs marcados para brigada neste PT." : "Sem clientes pontuados neste PT."}</td></tr>`;
        return;
      }
      tbody.innerHTML = lista.map(c => {
        const corSc = c.score_v2 >= 80 ? "var(--m2-red)" : c.score_v2 >= 60 ? "var(--m2-amber)" : "var(--m2-green)";
        const marcado = window.CONTRATOS_PROG_SET?.has(Number(c.cil));
        const temGps = c.lat !== null && c.lat !== undefined && c.lon !== null && c.lon !== undefined;
        const ehFoco = Number(window.CIL_FOCO_GLOBAL) === Number(c.cil);
        const ceaBadge = (c.cea_fraude || 0) > 0 ? `<span class="badge badge-danger" style="font-size:9px; padding:1px 4px; margin-left:4px;">⚡CEA</span>` : "";
        return `
          <tr class="${ehFoco ? 'm2-row-active' : ''}" onclick="voarParaCILMod2(${c.cil})" style="cursor:pointer;" title="${temGps ? 'Clique para voar até ao telhado deste CIL no Satélite' : 'Clique para focar o PT'}">
            <td style="text-align:center;" onclick="event.stopPropagation();">
              <input type="checkbox" ${marcado ? "checked" : ""} onchange="alternarProgContratoCIL(${c.cil}, event)" title="Marcar / Desmarcar para Brigada" style="cursor:pointer; accent-color:#10B981; width:14px; height:14px;" />
            </td>
            <td style="font-family:var(--font-mono); font-weight:700; color:var(--m2-blue); white-space:nowrap;">${temGps ? "📍 " : ""}${c.cil}${ceaBadge}</td>
            <td style="font-size:11.5px; max-width:145px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${c.nome}">${c.nome}</td>
            <td style="font-family:var(--font-mono); font-size:10.5px;">${c.tarifa || "--"}</td>
            <td style="text-align:right; font-family:var(--font-mono); font-weight:800; color:${corSc}; white-space:nowrap;">${c.score_v2} <span style="font-size:9.5px; color:var(--text-muted);">(${Number(c.prob_pct || 0).toFixed(1)}%)</span></td>
            <td style="text-align:right; font-family:var(--font-mono); font-weight:600;">${Number(c.divida_ecv || 0).toLocaleString("pt-PT")}</td>
            <td style="font-size:10.5px; color:var(--text-secondary); max-width:205px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${c.motivos}">${c.motivos || "--"}</td>
          </tr>
        `;
      }).join("");
    }

    function exportarAlvosPTCSV() {
      if (!ptSelecionado3D || !ptSelecionado3D.top_cils_risco?.length) return;
      const cols = ["Brigada_Prog", "PT", "Localidade", "CIL", "Nome", "Tarifa", "Score_v2", "Prob_Fraude_Pct", "Divida_ECV", "Autos_CEA", "Lat", "Lon", "Motivos"];
      const linhas = ptSelecionado3D.top_cils_risco.map(c => [
        window.CONTRATOS_PROG_SET?.has(Number(c.cil)) ? "x" : "",
        ptSelecionado3D.id,
        `"${String(ptSelecionado3D.localidade || "").replace(/"/g, '""')}"`,
        c.cil,
        `"${String(c.nome || "").replace(/"/g, '""')}"`,
        c.tarifa || "",
        c.score_v2,
        c.prob_pct,
        c.divida_ecv,
        c.cea_fraude || 0,
        c.lat ?? "",
        c.lon ?? "",
        `"${String(c.motivos || "").replace(/"/g, '""')}"`
      ].join(";"));
      const csv = "\uFEFF" + [cols.join(";"), ...linhas].join("\n");
      salvarOuBaixarCSV(`alvos_inspecao_${ptSelecionado3D.id}_${trimestreAtualPT}.csv`, csv);
    }

    function exportarPTsBalancoCSV() {
      if (!PTS_FILTRADOS_MOD2.length) return;
      const esc = s => `"${String(s ?? "").replace(/"/g, '""')}"`;
      const cols = [
        "Trimestre", "PT", "Contador_SL7000", "Contador_IP", "Unidade_Com", "Localidade",
        "Clientes_Pos", "Medidores_Prepago", "Fat_Zero", "Med_Maior_20a", "Leit_Maior_5m",
        "Injetada_MWh", "Faturada_Pos_IP_MWh", "Vendas_Prepago_MWh", "Total_Contabilizado_MWh",
        "Consumo_IP_MWh", "Perda_Total_MWh", "Perda_PNT_MWh", "Taxa_Perda_Pct", "Taxa_PNT_Pct",
        "Delta_Trim_pp", "Intensidade_PNT_kWh_Unid_Mes", "Prejuizo_PNT_ECV", "Divida_ECV",
        "Alvos_Score_Alto", "Autos_Fraude", "Pareto_80_PNT", "Severidade", "Diagnostico"
      ];
      const linhas = PTS_FILTRADOS_MOD2.map(p => [
        trimestreAtualPT, esc(p.id), esc(p.contador), esc(p.contador_ip), esc(p.desc_uni), esc(p.localidade),
        p.clientes, p.med_prepago, p.qtd_fat_zero, p.qtd_med_20a, p.qtd_leit_5m,
        p.injetada.toFixed(2), p.faturada_pos.toFixed(2), p.prepago.toFixed(2), p.faturada.toFixed(2),
        (p.fat_ip_kwh / 1000).toFixed(2), p.perda.toFixed(2), p.perda_pnt.toFixed(2),
        p.taxa.toFixed(1), p.taxa_pnt.toFixed(1), p.delta_taxa_pp ?? "",
        p.intensidade_pnt.toFixed(1), Math.round(p.prejuizo_pnt_ecv), Math.round(p.divida),
        p.qtd_risco_alto, p.insp_fraude, PARETO80_IDS_MOD2.has(p.id) ? "SIM" : "NAO",
        esc(p.status), esc(p.diagnostico)
      ].join(";"));
      salvarOuBaixarCSV(`EDEC_Balanco_PTs_${trimestreAtualPT}_${PTS_FILTRADOS_MOD2.length}PTs.csv`, "\uFEFF" + [cols.join(";"), ...linhas].join("\n"));
    }

    function exportarLocalidadesBalancoCSV() {
      if (!LOCALIDADES_ATUAIS_MOD2.length) return;
      const esc = s => `"${String(s ?? "").replace(/"/g, '""')}"`;
      const cols = [
        "Trimestre", "Localidade", "Unidade_Com", "PTs_Medidos", "Clientes_Pos", "Medidores_Prepago",
        "Fat_Zero", "Med_Maior_20a", "Leit_Maior_5m", "Injetada_MWh", "Faturada_Pos_IP_MWh",
        "Vendas_Prepago_MWh", "Total_Contabilizado_MWh", "Perda_Total_MWh", "Perda_PNT_MWh",
        "Taxa_Perda_Pct", "Taxa_PNT_Pct", "Intensidade_PNT_kWh_Unid_Mes", "Prejuizo_PNT_ECV",
        "Divida_ECV", "Alvos_Score_Alto", "Severidade"
      ];
      const linhas = LOCALIDADES_ATUAIS_MOD2.map(g => [
        trimestreAtualPT, esc(g.localidade), esc(g.desc_uni), g.pts, g.cli, g.med_prep,
        g.fat_zero, g.med_20a, g.leit_5m,
        (g.inj_kwh / 1000).toFixed(2), (g.pos_kwh / 1000).toFixed(2),
        (g.prep_kwh / 1000).toFixed(2), (g.fat_kwh / 1000).toFixed(2),
        (g.perda_kwh / 1000).toFixed(2), (g.pnt_kwh / 1000).toFixed(2),
        g.taxa.toFixed(1), g.taxa_pnt.toFixed(1), g.intensidade_pnt.toFixed(1),
        Math.round(g.prej_pnt), Math.round(g.divida), g.risco, esc(g.status)
      ].join(";"));
      salvarOuBaixarCSV(`EDEC_Balanco_Localidades_${trimestreAtualPT}_${LOCALIDADES_ATUAIS_MOD2.length}Zonas.csv`, "\uFEFF" + [cols.join(";"), ...linhas].join("\n"));
    }

    function renderizarMatrizPriorizacaoPTs() {
      const box = document.getElementById("m2-matriz-priorizacao");
      if (!box) return;
      const pts = PTS_FILTRADOS_MOD2.filter(p => p.perda_pnt >= -50 && p.taxa_pnt >= -25 && p.taxa_pnt <= 100);
      if (!pts.length) {
        box.innerHTML = `<div style="padding:30px; text-align:center; color:var(--text-muted);">Sem PTs para representar na matriz com o filtro atual.</div>`;
        return;
      }

      const w = 520, h = 285, padL = 48, padR = 18, padT = 16, padB = 34;
      const maxX = 100;
      const maxY = Math.max(80, ...pts.map(p => Math.max(0, p.perda_pnt))) * 1.08;
      const sx = x => padL + (Math.max(0, Math.min(maxX, x)) / maxX) * (w - padL - padR);
      const sy = y => h - padB - (Math.max(0, y) / maxY) * (h - padT - padB);

      const pntsOrd = [...pts].map(p => Math.max(0, p.perda_pnt)).sort((a, b) => a - b);
      const medY = pntsOrd[Math.floor(pntsOrd.length / 2)] || 40;
      const x30 = sx(30), yMed = sy(medY);

      const bolhas = pts.map(p => {
        const cx = sx(Math.max(0, p.taxa_pnt)).toFixed(1);
        const cy = sy(Math.max(0, p.perda_pnt)).toFixed(1);
        const r = Math.max(4.2, Math.min(13, 3.8 + Math.sqrt(p.qtd_risco_alto || 1) * 1.1)).toFixed(1);
        const cor = corPorStatusPT(p.status, p.taxa_pnt);
        const ativo = ptSelecionado3D && ptSelecionado3D.id === p.id;
        return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${cor}" fill-opacity="${ativo ? 0.96 : 0.72}" stroke="${ativo ? "#0F172A" : cor}" stroke-width="${ativo ? 2.6 : 1.1}" style="cursor:pointer;" onclick="selecionarPT3DPorId('${p.id}', true)"><title>${p.id} (${p.localidade})\nPNT: ${p.taxa_pnt.toFixed(1)}% (${p.perda_pnt.toFixed(1)} MWh)\nIntensidade: ${p.intensidade_pnt.toFixed(0)} kWh PNT/unid/mês\nPrejuízo PNT: ~${(p.prejuizo_pnt_ecv / 1e6).toFixed(2)}M ECV</title></circle>`;
      }).join("");

      box.innerHTML = `
        <svg viewBox="0 0 ${w} ${h}" style="width:100%; height:100%; display:block; font-family:var(--font-mono);">
          <rect x="${x30}" y="${padT}" width="${w - padR - x30}" height="${Math.max(0, yMed - padT)}" fill="#DC2626" fill-opacity="0.08" />
          <line x1="${padL}" y1="${h - padB}" x2="${w - padR}" y2="${h - padB}" stroke="var(--border-bright)" />
          <line x1="${padL}" y1="${padT}" x2="${padL}" y2="${h - padB}" stroke="var(--border-bright)" />
          <line x1="${x30}" y1="${padT}" x2="${x30}" y2="${h - padB}" stroke="#DC2626" stroke-dasharray="4 3" stroke-opacity="0.75" />
          <line x1="${padL}" y1="${yMed}" x2="${w - padR}" y2="${yMed}" stroke="#D97706" stroke-dasharray="4 3" stroke-opacity="0.75" />
          <text x="${x30 + 4}" y="${padT + 11}" fill="var(--m2-red)" font-size="9.5" font-weight="700">30% PNT Crítico</text>
          <text x="${padL + 4}" y="${Math.max(padT + 10, yMed - 4)}" fill="var(--m2-amber)" font-size="9.5" font-weight="700">Mediana: ${medY.toFixed(0)} MWh</text>
          <text x="${w / 2}" y="${h - 7}" text-anchor="middle" fill="var(--text-secondary)" font-size="10" font-weight="600">Taxa de Perda Não Técnica — PNT (%)</text>
          <text x="13" y="${h / 2}" text-anchor="middle" fill="var(--text-secondary)" font-size="10" font-weight="600" transform="rotate(-90 13 ${h / 2})">PNT Perdida (MWh)</text>
          <text x="${sx(0)}" y="${h - padB + 13}" text-anchor="middle" fill="var(--text-muted)" font-size="9">0%</text>
          <text x="${sx(50)}" y="${h - padB + 13}" text-anchor="middle" fill="var(--text-muted)" font-size="9">50%</text>
          <text x="${sx(100)}" y="${h - padB + 13}" text-anchor="middle" fill="var(--text-muted)" font-size="9">100%</text>
          <text x="${padL - 5}" y="${sy(maxY * 0.9) + 3}" text-anchor="end" fill="var(--text-muted)" font-size="9">${(maxY * 0.9).toFixed(0)}</text>
          ${bolhas}
        </svg>
      `;
    }

    function renderizarRankingPTs3D() {
      const container = document.getElementById("ranking-pts-3d-list");
      if (!container) return;

      const ordenados = [...PTS_FILTRADOS_MOD2].sort((a, b) => b.perda_pnt - a.perda_pnt).slice(0, 10);
      if (!ordenados.length) {
        container.innerHTML = `<div style="padding:14px; text-align:center; color:var(--text-muted); font-size:11.5px;">Sem PTs no filtro atual.</div>`;
        return;
      }
      container.innerHTML = ordenados.map((pt, i) => {
        const ehAtivo = ptIsoladoMapaMod2 && pt.id === ptSelecionado3D?.id;
        const cor = corPorStatusPT(pt.status, pt.taxa_pnt);
        const corTxt = pt.taxa_pnt >= 30 ? "var(--m2-red)" : (pt.taxa_pnt >= 15 ? "var(--m2-amber)" : "var(--m2-green)");
        return `
          <div class="rank-item ${ehAtivo ? "active" : ""}" onclick="selecionarPT3DPorId('${pt.id}', true)" style="border-left:3.5px solid ${ehAtivo ? 'var(--m2-blue)' : cor}; ${ehAtivo ? 'background:var(--m2-row-sel-bg); outline:1px solid var(--m2-row-sel-border);' : ''}">
            <div class="rank-top">
              <span><b>#${i + 1}</b> ${pt.id} <span style="font-size:10px; color:var(--text-muted);">(${pt.localidade.slice(0, 22)})</span></span>
              <span style="color:${corTxt}; font-weight:800; font-family:var(--font-mono);">PNT ${pt.taxa_pnt.toFixed(1)}% (${pt.perda_pnt.toFixed(1)} MWh)</span>
            </div>
            <div class="rank-metrics">
              <span>${pt.clientes} Pós + ${pt.med_prepago} Pré • ${pt.intensidade_pnt.toFixed(0)} kWh/u/m</span>
              <span style="font-family:var(--font-mono); font-weight:600;">~${(pt.prejuizo_pnt_ecv / 1e6).toFixed(1)}M ECV</span>
            </div>
            <div class="rank-bar-track">
              <div class="rank-bar-fill" style="width:${Math.min(100, Math.max(0, pt.taxa_pnt))}%; background:${cor};"></div>
            </div>
          </div>
        `;
      }).join("");
    }

    function selecionarPT3DPorId(ptId, alternar = false) {
      if (!ptId) {
        resetarCamera3D();
        return;
      }
      const pt = PTS_FILTRADOS_MOD2.find(p => p.id === ptId) || DADOS_PTS_TODOS.find(p => p.id === ptId);
      if (pt) selecionarPT3D(pt, alternar);
    }

    function resetarCamera3D() {
      ptIsoladoMapaMod2 = false;
      if (layerDestaqueMod2) layerDestaqueMod2.clearLayers();
      const sel = document.getElementById("m2-filtro-pt");
      if (sel) sel.value = "";
      aplicarFiltrosBalancoPT(true);
    }

    function limparFiltrosMod2() {
      localidadeSelecionadaMod2 = "";
      window._m2FiltroBrigadaAtivo = false;
      if (typeof atualizarBadgesProgContratos === "function") atualizarBadgesProgContratos();

      const elReg = document.getElementById("m2-filtro-regime");
      if (elReg) elReg.value = "consistentes";
      const elDiag = document.getElementById("m2-filtro-diag");
      if (elDiag) elDiag.value = "todos";
      ["m2-filtro-localidade", "m2-filtro-pt", "m2-filtro-busca"].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = "";
      });

      popularSelectLocalidadesMod2();
      ptIsoladoMapaMod2 = false;
      if (layerDestaqueMod2) layerDestaqueMod2.clearLayers();
      aplicarFiltrosBalancoPT(true);
    }

    function filtrarPTNaTriagem() {
      const ptAlvo = ptSelecionado3D;
      selecionarModulo("mod1");
      if (typeof resetarFiltrosMod1Inputs === "function") {
        resetarFiltrosMod1Inputs();
      }
      const inputPT = document.getElementById("f-pt");
      const inputBusca = document.getElementById("f-busca");
      const tipoBusca = document.getElementById("f-tipo-busca");
      if (ptIsoladoMapaMod2 && ptAlvo) {
        if (inputBusca) inputBusca.value = "";
        if (tipoBusca) tipoBusca.value = "auto";
        if (inputPT) inputPT.value = ptAlvo.id;
      } else if (localidadeSelecionadaMod2) {
        if (inputPT) inputPT.value = "";
        if (tipoBusca) tipoBusca.value = "nome";
        if (inputBusca) inputBusca.value = localidadeSelecionadaMod2.split(",")[0].trim();
      } else if (ptAlvo) {
        if (inputBusca) inputBusca.value = "";
        if (tipoBusca) tipoBusca.value = "auto";
        if (inputPT) inputPT.value = ptAlvo.id;
      }
      if (typeof aplicarFiltros === "function") {
        aplicarFiltros(1);
      }
    }

    function ativarMicrointeracaoTilt3D() {
      const cards = document.querySelectorAll(".kpi-card, .pnt-pattern-card, .action-card, .pt-card-balance");
      cards.forEach(card => {
        card.addEventListener("mousemove", (e) => {
          const rect = card.getBoundingClientRect();
          const x = e.clientX - rect.left;
          const y = e.clientY - rect.top;
          const cx = rect.width / 2;
          const cy = rect.height / 2;
          const rotX = ((y - cy) / cy) * -4;
          const rotY = ((x - cx) / cx) * 4;
          card.style.transform = `perspective(1000px) rotateX(${rotX}deg) rotateY(${rotY}deg) translateY(-2px)`;
        });
        card.addEventListener("mouseleave", () => {
          card.style.transform = "";
        });
      });
    }
