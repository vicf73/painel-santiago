    // =========================================================================
    // MÓDULO 2: GOOGLE MAPS + POLÍGONOS SEMAFÓRICOS + CONSUMIDORES CIL (CANVAS)
    // =========================================================================
    let DADOS_PTS_3D = [];
    let PTS_FILTRADOS_MOD2 = [];
    let BALANCO_TRIMS = {};
    let trimestreAtualPT = "2026-T3";
    let ptSelecionado3D = null;
    let ptIsoladoMapaMod2 = false;
    let localidadeSelecionadaMod2 = "";

    let mapMod2 = null;
    let rendererMod2Canvas = null;
    let layerGoogleSat = null;
    let layerGoogleRuas = null;
    let layerPoligonosPT = null;
    let layerPontosCILMod2 = null;
    let layerDestaqueMod2 = null;
    let usandoGoogleRuas = false;
    let poligonosPorPT = {};

    async function carregarBalancoPTReal(trimCod = trimestreAtualPT) {
      trimestreAtualPT = trimCod;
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
      }

      const tri = BALANCO_TRIMS[trimCod];
      if (!tri) return;

      const recBar = document.getElementById("m2-reconciliacao-bar");
      if (recBar && tri.reconciliacao) {
        const rec = tri.reconciliacao;
        const pctMed = rec.total_bt_mwh > 0 ? ((rec.medidos_mwh / rec.total_bt_mwh) * 100).toFixed(1) : "0.0";
        const pctOrf = rec.total_bt_mwh > 0 ? ((rec.sem_pt_mwh / rec.total_bt_mwh) * 100).toFixed(1) : "0.0";
        const prepTot = Number(rec.prepago_total_mwh || 0);
        const prepMed = Number(rec.prepago_medidos_mwh || 0);
        const prepHtml = prepTot > 0
          ? `<span style="color:#2DD4BF;">💳 Pré-Pago Ilha: <b>${prepTot.toLocaleString("pt-PT")} MWh</b> (PTs Medidos: <b>${prepMed.toLocaleString("pt-PT")} MWh</b>)</span>`
          : "";
        recBar.innerHTML = `
          <span style="font-weight:700; color:var(--text-primary);">📋 Reconciliação BT Ilha:</span>
          <span>Pós-Pago BT: <b>${Number(rec.total_bt_mwh).toLocaleString("pt-PT")} MWh</b></span>
          <span style="color:#34D399;">✔ Pós em PTs Medidos: <b>${Number(rec.medidos_mwh).toLocaleString("pt-PT")} MWh (${pctMed}%)</b></span>
          ${prepHtml}
          <span style="color:#FBBF24;">⚠️ Pós Sem PT: <b>${Number(rec.sem_pt_mwh).toLocaleString("pt-PT")} MWh (${pctOrf}% • ${Number(rec.cils_sem_pt).toLocaleString("pt-PT")} CILs)</b></span>
        `;
      }

      // Preservar cils_geo do T3 também quando se navega para T1/T2
      const mapaGeoT3 = {};
      ((BALANCO_TRIMS["2026-T3"] || {}).pts || []).forEach(p3 => {
        if (p3.pt && Array.isArray(p3.cils_geo) && p3.cils_geo.length) {
          mapaGeoT3[p3.pt] = p3.cils_geo;
        }
      });

      DADOS_PTS_3D = (tri.pts || [])
        .filter(p => p.status !== "sem_cobertura" && p.injetada_kwh > 0)
        .map(p => {
          const fatTotKwh = Number(p.faturada_kwh || 0);
          const fatPrepKwh = Number(p.fat_prepago_kwh || 0);
          const fatPosKwh = p.faturada_pos_kwh !== undefined ? Number(p.faturada_pos_kwh || 0) : Math.max(fatTotKwh - fatPrepKwh, 0);
          return {
            id: p.pt,
            nome: p.localidade || p.pt,
            desc_uni: p.desc_uni || "Praia",
            concelho: p.localidade || p.desc_uni || "Santiago",
            contador: p.contador,
            contador_ip: p.contador_ip || "",
            fat_ip_kwh: Number(p.fat_ip_kwh || 0),
            peso_ip_pct: Number(p.peso_ip_pct || 0),
            lat: p.lat,
            lon: p.lon,
            poligono: p.poligono || [],
            injetada: Number(p.injetada_kwh) / 1000.0,
            faturada_pos: fatPosKwh / 1000.0,
            prepago: fatPrepKwh / 1000.0,
            peso_prepago_pct: Number(p.peso_prepago_pct || 0),
            faturada: fatTotKwh / 1000.0,
            perda: Number(p.perda_kwh) / 1000.0,
            taxa: Number(p.taxa_perda_pct),
            perda_tecnica: Number(p.perda_tecnica_kwh || 0) / 1000.0,
            perda_pnt: Number(p.perda_pnt_kwh || 0) / 1000.0,
            taxa_pnt: Number(p.taxa_pnt_pct || 0),
            prejuizo_ecv: Number(p.prejuizo_ecv || 0),
            prejuizo_pnt_ecv: Number(p.prejuizo_pnt_ecv || 0),
            delta_taxa_pp: p.delta_taxa_pp !== undefined ? p.delta_taxa_pp : null,
            delta_perda_kwh: p.delta_perda_kwh !== undefined ? p.delta_perda_kwh : null,
            divida: Number(p.divida_ecv || 0),
            clientes: Number(p.qtd_clientes || 0),
            med_prepago: Number(p.qtd_med_prepago || 0),
            qtd_fat_zero: Number(p.qtd_fat_zero || 0),
            qtd_med_20a: Number(p.qtd_med_20a || 0),
            qtd_leit_5m: Number(p.qtd_leit_5m || 0),
            consumo_medio_cli_mes: Number(p.consumo_medio_cli_mes || 0),
            qtd_risco_alto: Number(p.qtd_risco_alto || 0),
            insp_total: Number(p.insp_total || 0),
            insp_fraude: Number(p.insp_fraude || 0),
            diagnostico: p.diagnostico || "ok",
            top_cils_risco: p.top_cils_risco || [],
            cils_geo: (p.cils_geo && p.cils_geo.length) ? p.cils_geo : (mapaGeoT3[p.pt] || []),
            status: p.status,
            raw: p,
          };
        });

      popularFiltrosMod2();
      iniciarMapaGooglePTs();
      aplicarFiltrosBalancoPT(true);
    }

    function popularFiltrosMod2() {
      const selUni = document.getElementById("m2-filtro-uni");
      if (selUni) {
        const atualU = selUni.value;
        const unis = [...new Set(DADOS_PTS_3D.map(p => p.desc_uni).filter(Boolean))].sort();
        selUni.innerHTML = `<option value="">Todas Unidades (${unis.length})</option>` + unis.map(u => `<option value="${u}">${u}</option>`).join("");
        if (atualU && unis.includes(atualU)) selUni.value = atualU;
      }
      popularFiltroSelectPTs();
    }

    function popularFiltroSelectPTs() {
      const sel = document.getElementById("m2-filtro-pt");
      if (!sel) return;
      const fUni = document.getElementById("m2-filtro-uni")?.value || "";
      const base = fUni ? DADOS_PTS_3D.filter(p => p.desc_uni === fUni) : DADOS_PTS_3D;
      const ordenados = [...base].sort((a, b) => a.id.localeCompare(b.id));
      sel.innerHTML = `<option value="">Todos os PTs (${ordenados.length} visíveis)</option>` + ordenados.map(p =>
        `<option value="${p.id}">${p.id} — PNT ${p.taxa_pnt.toFixed(1)}% (${p.clientes} cli.)</option>`
      ).join("");
      if (ptIsoladoMapaMod2 && ptSelecionado3D && ordenados.some(x => x.id === ptSelecionado3D.id)) {
        sel.value = ptSelecionado3D.id;
      } else {
        sel.value = "";
      }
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
      if (taxaPnt !== null) {
        if (taxaPnt >= 45) return "#EF4444";
        if (taxaPnt >= 30) return "#F59E0B";
        if (taxaPnt >= 15) return "#38BDF8";
        return "#10B981";
      }
      if (st === "critico") return "#EF4444";
      if (st === "alerta") return "#F59E0B";
      return "#10B981";
    }

    function atualizarKPIsDinamicosMod2() {
      const tri = BALANCO_TRIMS[trimestreAtualPT];
      if (!tri) return;
      const lista = (ptIsoladoMapaMod2 && ptSelecionado3D) ? [ptSelecionado3D] : PTS_FILTRADOS_MOD2;
      const validos = lista.filter(p => p.perda >= -0.05 * p.injetada);
      const inj = validos.reduce((s, p) => s + p.injetada, 0);
      const fatPos = validos.reduce((s, p) => s + p.faturada_pos, 0);
      const fatPrep = validos.reduce((s, p) => s + p.prepago, 0);
      const fat = validos.reduce((s, p) => s + p.faturada, 0);
      const perda = inj - fat;
      const tec = inj * 0.05;
      const pnt = perda - tec;
      const txPerda = inj > 0 ? ((perda / inj) * 100).toFixed(1) : "0.0";
      const txPnt = inj > 0 ? ((pnt / inj) * 100).toFixed(1) : "0.0";
      const prejPntM = Math.max(0, pnt * 1000 * 35.81) / 1e6;
      const prejTotM = Math.max(0, perda * 1000 * 35.81) / 1e6;

      const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
      const ctx = (ptIsoladoMapaMod2 && ptSelecionado3D) ? `PT ${ptSelecionado3D.id}` : (document.getElementById("m2-filtro-uni")?.value || `${tri.pts_medidos} medidos`);
      setTxt("m2-kpi-pts", `${lista.length} PT${lista.length === 1 ? "" : "s"}`);
      setTxt("m2-kpi-pts-sub", `${ctx} (${tri.label || trimestreAtualPT})`);
      setTxt("m2-kpi-inj", `${inj.toLocaleString("pt-PT", { maximumFractionDigits: 1 })} MWh`);
      setTxt("m2-kpi-inj-sub", `Soma nos ${validos.length} PTs filtrados`);
      setTxt("m2-kpi-fat", `${fat.toLocaleString("pt-PT", { maximumFractionDigits: 1 })} MWh`);
      setTxt("m2-kpi-fat-sub", `Pós+IP: ${fatPos.toLocaleString("pt-PT", { maximumFractionDigits: 1 })} • Pré-Pago: ${fatPrep.toLocaleString("pt-PT", { maximumFractionDigits: 1 })} MWh`);
      setTxt("m2-kpi-perda", `${perda.toLocaleString("pt-PT", { maximumFractionDigits: 1 })} MWh (${txPerda}%)`);
      setTxt("m2-kpi-perda-sub", `PNT: ${pnt.toLocaleString("pt-PT", { maximumFractionDigits: 1 })} MWh (${txPnt}%) • Téc: 5,0%`);
      setTxt("m2-kpi-fin", `~${prejPntM.toLocaleString("pt-PT", { maximumFractionDigits: 1 })}M ECV`);
      setTxt("m2-kpi-fin-sub", `Perda Total: ~${prejTotM.toLocaleString("pt-PT", { maximumFractionDigits: 1 })}M ECV / trim.`);
    }

    function _normLocMod2(s) {
      const limpo = String(s || "").replace(/\s+/g, " ").trim();
      return limpo || "Sem Localidade";
    }

    function aplicarFiltrosBalancoPT(autoZoom = true) {
      const fUni = document.getElementById("m2-filtro-uni")?.value || "";
      const filtroDiag = document.getElementById("m2-filtro-diag")?.value || "todos";
      const fBusca = (document.getElementById("m2-filtro-busca")?.value || "").trim().toLowerCase();

      PTS_FILTRADOS_MOD2 = DADOS_PTS_3D.filter(p => {
        if (fUni && p.desc_uni !== fUni) return false;
        if (localidadeSelecionadaMod2 && _normLocMod2(p.raw?.localidade) !== localidadeSelecionadaMod2) return false;
        if (filtroDiag === "critico" && p.status !== "critico") return false;
        if (filtroDiag === "piora" && !(p.delta_taxa_pp !== null && Number(p.delta_taxa_pp) >= 3.0)) return false;
        if (filtroDiag === "anomalias" && !["erro_cadastro_neg", "salto_injecao", "ip_zerado", "subfaturacao_extrema"].includes(p.diagnostico)) return false;
        if (fBusca) {
          const txt = `${p.id} ${p.nome} ${p.desc_uni} ${p.contador || ""}`.toLowerCase();
          if (!txt.includes(fBusca)) return false;
        }
        return true;
      });

      if (!ptSelecionado3D || !PTS_FILTRADOS_MOD2.some(p => p.id === ptSelecionado3D.id)) {
        ptSelecionado3D = PTS_FILTRADOS_MOD2[0] || DADOS_PTS_3D[0] || null;
        ptIsoladoMapaMod2 = false;
      }

      popularFiltroSelectPTs();
      atualizarKPIsDinamicosMod2();
      desenharPoligonosEConsumidoresMod2(autoZoom);
      renderizarRankingPTs3D();
      renderizarMatrizPriorizacaoPTs();
      if (ptSelecionado3D) atualizarCardPT(ptSelecionado3D);
      renderizarTabelaLocalidadesMod2();
      renderizarTabelaCompletaPTs(PTS_FILTRADOS_MOD2.map(x => x.raw));
    }

    function selecionarLocalidadeMod2(locNome) {
      localidadeSelecionadaMod2 = (localidadeSelecionadaMod2 === locNome) ? "" : locNome;
      ptIsoladoMapaMod2 = false;
      aplicarFiltrosBalancoPT(true);
    }

    function renderizarTabelaLocalidadesMod2() {
      const tbody = document.getElementById("m2-tbody-localidades");
      const tfoot = document.getElementById("m2-tfoot-localidades");
      const badge = document.getElementById("m2-loc-filtro-badge");
      if (!tbody) return;

      const tri = BALANCO_TRIMS[trimestreAtualPT];
      const fUni = document.getElementById("m2-filtro-uni")?.value || "";
      const todosRaw = (tri?.pts || []).filter(p => !fUni || (p.desc_uni || "Praia") === fUni);

      const grupos = {};
      todosRaw.forEach(p => {
        const loc = _normLocMod2(p.localidade);
        if (!grupos[loc]) {
          grupos[loc] = {
            localidade: loc, desc_uni: p.desc_uni || "Praia", pts: 0,
            cli: 0, med_prep: 0, fat_zero: 0, med_20a: 0, leit_5m: 0,
            ip_kwh: 0, inj_kwh: 0, pos_kwh: 0, prep_kwh: 0, fat_kwh: 0,
            divida: 0, risco: 0,
          };
        }
        const g = grupos[loc];
        const fatTot = Number(p.faturada_kwh || 0);
        const fatPrep = Number(p.fat_prepago_kwh || 0);
        const fatPos = p.faturada_pos_kwh !== undefined ? Number(p.faturada_pos_kwh || 0) : Math.max(fatTot - fatPrep, 0);
        g.pts += 1;
        g.cli += Number(p.qtd_clientes || 0);
        g.med_prep += Number(p.qtd_med_prepago || 0);
        g.fat_zero += Number(p.qtd_fat_zero || 0);
        g.med_20a += Number(p.qtd_med_20a || 0);
        g.leit_5m += Number(p.qtd_leit_5m || 0);
        g.ip_kwh += Number(p.fat_ip_kwh || 0);
        g.inj_kwh += Number(p.injetada_kwh || 0);
        g.pos_kwh += fatPos;
        g.prep_kwh += fatPrep;
        g.fat_kwh += fatTot;
        g.divida += Number(p.divida_ecv || 0);
        g.risco += Number(p.qtd_risco_alto || 0);
      });

      const lista = Object.values(grupos).map(g => {
        const perdaKwh = g.inj_kwh - g.fat_kwh;
        const pntKwh = perdaKwh - 0.05 * g.inj_kwh;
        const taxa = g.inj_kwh > 0 ? (perdaKwh / g.inj_kwh) * 100 : 0;
        const taxaPnt = g.inj_kwh > 0 ? (pntKwh / g.inj_kwh) * 100 : 0;
        const prejPnt = Math.max(0, pntKwh) * 35.81;
        const st = taxa >= 30 ? "critico" : (taxa >= 15 ? "alerta" : "normal");
        return { ...g, perda_kwh: perdaKwh, pnt_kwh: pntKwh, taxa, taxa_pnt: taxaPnt, prej_pnt: prejPnt, status: st };
      }).sort((a, b) => b.perda_kwh - a.perda_kwh);

      if (badge) {
        badge.textContent = localidadeSelecionadaMod2
          ? `Filtro: ${localidadeSelecionadaMod2} (clique p/ limpar)`
          : `${lista.length} localidades`;
      }

      let sPts = 0, sCli = 0, sPrepM = 0, sFz = 0, sM20 = 0, sL5 = 0, sIp = 0, sInj = 0, sPos = 0, sPrep = 0, sFat = 0, sPerda = 0, sPrej = 0, sDiv = 0, sRisco = 0;
      tbody.innerHTML = lista.map(g => {
        const ehAtiva = localidadeSelecionadaMod2 === g.localidade;
        const cor = g.status === "critico" ? "#F87171" : g.status === "alerta" ? "#FBBF24" : "#34D399";
        const lblSt = g.status === "critico" ? "Crítico" : g.status === "alerta" ? "Alerta" : "Normal";
        const locEsc = g.localidade.replace(/'/g, "\\'");
        sPts += g.pts; sCli += g.cli; sPrepM += g.med_prep; sFz += g.fat_zero; sM20 += g.med_20a; sL5 += g.leit_5m;
        sIp += g.ip_kwh; sInj += g.inj_kwh; sPos += g.pos_kwh; sPrep += g.prep_kwh; sFat += g.fat_kwh;
        sPerda += g.perda_kwh; sPrej += g.prej_pnt; sDiv += g.divida; sRisco += g.risco;
        return `
          <tr style="cursor:pointer; ${ehAtiva ? 'background:rgba(56,189,248,0.16); outline:1px solid rgba(56,189,248,0.5);' : ''}" onclick="selecionarLocalidadeMod2('${locEsc}')">
            <td style="font-weight:700; color:#60A5FA;">${ehAtiva ? "▶ " : ""}${g.localidade}</td>
            <td style="font-size:11px; color:var(--text-secondary);">${g.desc_uni}</td>
            <td style="text-align:right; font-family:var(--font-mono); font-weight:700;">${g.pts}</td>
            <td style="text-align:right; font-family:var(--font-mono); font-weight:700;">${g.cli.toLocaleString("pt-PT")}</td>
            <td style="text-align:right; font-family:var(--font-mono); font-weight:700; color:#2DD4BF;">${g.med_prep.toLocaleString("pt-PT")}</td>
            <td style="text-align:right; font-family:var(--font-mono); color:#FBBF24;">${g.fat_zero.toLocaleString("pt-PT")}</td>
            <td style="text-align:right; font-family:var(--font-mono); color:#A78BFA;">${g.med_20a.toLocaleString("pt-PT")}</td>
            <td style="text-align:right; font-family:var(--font-mono); color:#F87171;">${g.leit_5m.toLocaleString("pt-PT")}</td>
            <td style="text-align:right; font-family:var(--font-mono); color:#FBBF24;">${(g.ip_kwh / 1000).toFixed(1)}</td>
            <td style="text-align:right; font-family:var(--font-mono);">${(g.inj_kwh / 1000).toFixed(1)} MWh</td>
            <td style="text-align:right; font-family:var(--font-mono);">${(g.pos_kwh / 1000).toFixed(1)} MWh</td>
            <td style="text-align:right; font-family:var(--font-mono); font-weight:700; color:#2DD4BF;">${(g.prep_kwh / 1000).toFixed(1)} MWh</td>
            <td style="text-align:right; font-family:var(--font-mono); font-weight:700; color:#34D399;">${(g.fat_kwh / 1000).toFixed(1)} MWh</td>
            <td style="text-align:right; font-family:var(--font-mono); font-weight:700; color:${cor};">${(g.perda_kwh / 1000).toFixed(1)} MWh</td>
            <td style="text-align:right; font-family:var(--font-mono); font-weight:800; color:${cor}; white-space:nowrap;">${g.taxa.toFixed(1)}% <span style="font-size:10px; font-weight:500; color:var(--text-muted);">(${g.taxa_pnt.toFixed(1)}%)</span></td>
            <td style="text-align:right; font-family:var(--font-mono); color:#FBBF24;">${(g.prej_pnt / 1e6).toFixed(2)}M</td>
            <td style="text-align:right; font-family:var(--font-mono);">${(g.divida / 1e6).toFixed(1)}M</td>
            <td style="text-align:right; font-family:var(--font-mono); font-weight:700; color:#F87171;">${g.risco}</td>
            <td style="text-align:center;"><span class="badge" style="color:${cor}; border:1px solid ${cor}; font-size:9.5px;">${lblSt}</span></td>
          </tr>
        `;
      }).join("");

      if (tfoot) {
        const txTot = sInj > 0 ? ((sPerda / sInj) * 100).toFixed(1) : "0.0";
        const pntTot = sInj > 0 ? (((sPerda - 0.05 * sInj) / sInj) * 100).toFixed(1) : "0.0";
        tfoot.innerHTML = `
          <tr style="border-top:2px solid var(--border-dim); background:var(--bg-panel-elevated); font-weight:800; font-family:var(--font-mono);">
            <td>TOTAL (${lista.length} Localidades)</td>
            <td>—</td>
            <td style="text-align:right;">${sPts.toLocaleString("pt-PT")}</td>
            <td style="text-align:right;">${sCli.toLocaleString("pt-PT")}</td>
            <td style="text-align:right; color:#2DD4BF;">${sPrepM.toLocaleString("pt-PT")}</td>
            <td style="text-align:right; color:#FBBF24;">${sFz.toLocaleString("pt-PT")}</td>
            <td style="text-align:right; color:#A78BFA;">${sM20.toLocaleString("pt-PT")}</td>
            <td style="text-align:right; color:#F87171;">${sL5.toLocaleString("pt-PT")}</td>
            <td style="text-align:right; color:#FBBF24;">${(sIp / 1000).toFixed(1)}</td>
            <td style="text-align:right;">${(sInj / 1000).toFixed(1)} MWh</td>
            <td style="text-align:right;">${(sPos / 1000).toFixed(1)} MWh</td>
            <td style="text-align:right; color:#2DD4BF;">${(sPrep / 1000).toFixed(1)} MWh</td>
            <td style="text-align:right; color:#34D399;">${(sFat / 1000).toFixed(1)} MWh</td>
            <td style="text-align:right; color:#F87171;">${(sPerda / 1000).toFixed(1)} MWh</td>
            <td style="text-align:right; color:#F87171;">${txTot}% (${pntTot}%)</td>
            <td style="text-align:right; color:#FBBF24;">${(sPrej / 1e6).toFixed(1)}M</td>
            <td style="text-align:right;">${(sDiv / 1e6).toFixed(1)}M</td>
            <td style="text-align:right; color:#F87171;">${sRisco.toLocaleString("pt-PT")}</td>
            <td></td>
          </tr>
        `;
      }
    }

    function aoMudarUnidadeMod2() {
      ptIsoladoMapaMod2 = false;
      aplicarFiltrosBalancoPT(true);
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
              weight: ehAtivo ? 3.5 : 1.8,
              opacity: ehAtivo ? 0.98 : 0.85,
              fillColor: ehAtivo ? "#38BDF8" : cor,
              fillOpacity: ehAtivo ? 0.22 : 0.16,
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
            `<b>PT ${pt.id}</b> (${pt.desc_uni} • ${pt.nome})<br>Perda Total: <b>${pt.taxa.toFixed(1)}%</b> • PNT: <b>${pt.taxa_pnt.toFixed(1)}%</b> (${pt.perda_pnt.toFixed(1)} MWh)<br>Pós+IP: <b>${pt.faturada_pos.toFixed(1)}</b> + Pré-Pago: <b>${pt.prepago.toFixed(1)} MWh</b> (${pt.clientes} Pós + ${pt.med_prepago} Pré)<br><span style="font-size:10px; opacity:0.85;">Clique para ${ptIsoladoMapaMod2 && ehAtivo ? "voltar à visão global" : "isolar PT e ver consumidores CIL"}</span>`,
            { sticky: true }
          );
          layer.on("click", () => selecionarPT3D(pt, true));
          layer.addTo(layerPoligonosPT);
          poligonosPorPT[pt.id] = layer;
        }
      });

      // Desenhar pontos dos consumidores CIL via Canvas (todos do PT isolado, ou Top alvos de risco nos PTs visíveis!)
      if (layerPontosCILMod2) {
        const pontosCIL = [];
        if (ptIsoladoMapaMod2 && ptSelecionado3D) {
          const topMap = {};
          (ptSelecionado3D.top_cils_risco || []).forEach(t => { topMap[t.cil] = t; });
          (ptSelecionado3D.cils_geo || []).forEach(arr => {
            const [cil, nome, lat, lon, sc, div, cea, tar] = arr;
            const det = topMap[cil] || { cil, nome, tarifa: tar, score_v2: sc, divida_ecv: div, cea_fraude: cea, motivos: "" };
            pontosCIL.push({ ptId: ptSelecionado3D.id, lat, lon, c: det });
          });
        } else {
          listaDesenho.forEach(pt => {
            (pt.top_cils_risco || []).slice(0, 8).forEach(t => {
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
            radius: marcado ? 6.8 : (sc >= 75 ? 5.5 : 4.2),
            color: marcado ? "#FFFFFF" : corP,
            weight: marcado ? 2.2 : 1.2,
            fillColor: corP,
            fillOpacity: sc >= 75 ? 0.88 : 0.74,
          });
          mk.bindTooltip(`<b>CIL ${c.cil}</b> • ${c.nome}<br>PT: <b>${ptId}</b> • Score v2: <b>${sc}/100</b> • Dívida: <b>${Number(c.divida_ecv || 0).toLocaleString("pt-PT")} ECV</b>`);
          mk.bindPopup(() => _popupCILMod2HTML(ptId, c));
          mk.addTo(layerPontosCILMod2);
        });
      }

      if (autoZoom) {
        const grpBounds = layerPoligonosPT.getBounds();
        if (grpBounds && grpBounds.isValid()) {
          mapMod2.fitBounds(grpBounds, { padding: [28, 28], maxZoom: ptIsoladoMapaMod2 ? 17 : 14 });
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
        erro_cadastro_neg: { txt: "Erro Cadastro / TC (< -5%)", cor: "#F87171" },
        salto_injecao: { txt: "Salto Injeção (> ±40%)", cor: "#FBBF24" },
        ip_zerado: { txt: "Contador IP Zerado", cor: "#FBBF24" },
        subfaturacao_extrema: { txt: "Subfaturação Extrema", cor: "#E15759" },
        sem_cobertura: { txt: "S/ Cobertura CL_PT", cor: "var(--text-muted)" },
        ok: { txt: "Consistente", cor: "#34D399" }
      };
      return map[diag] || map.ok;
    }

    function filtrarTabelaPTs() {
      aplicarFiltrosBalancoPT(true);
    }

    function renderizarTabelaCompletaPTs(pts) {
      const tbody = document.getElementById("m2-tbody-pts");
      const tfoot = document.getElementById("m2-tfoot-pts");
      if (!tbody) return;

      let totCli = 0, totMedPrep = 0, totFatZero = 0, totMed20a = 0, totLeit5m = 0, totIpKwh = 0, totInj = 0, totFatPos = 0, totFatPrep = 0, totFat = 0, totPrejPnt = 0, totRisco = 0, qtdMedCob = 0;
      tbody.innerHTML = pts.map(p => {
        const ehSel = Boolean(ptIsoladoMapaMod2 && ptSelecionado3D && ptSelecionado3D.id === p.pt);
        const cor = p.status === "critico" ? "#F87171" : p.status === "alerta" ? "#FBBF24" : p.status === "normal" ? "#34D399" : "var(--text-muted)";
        const ipKwh = Number(p.fat_ip_kwh || 0);
        const fatTotKwh = Number(p.faturada_kwh || 0);
        const fatPrepKwh = Number(p.fat_prepago_kwh || 0);
        const fatPosKwh = p.faturada_pos_kwh !== undefined ? Number(p.faturada_pos_kwh || 0) : Math.max(fatTotKwh - fatPrepKwh, 0);
        const medPrepQtd = Number(p.qtd_med_prepago || 0);
        const ipTxt = p.contador_ip
          ? `<div style="font-family:var(--font-mono); font-size:10.5px; color:var(--text-secondary);">${p.contador_ip}</div><div style="font-family:var(--font-mono); font-weight:700; color:#FBBF24;">${Math.round(ipKwh).toLocaleString("pt-PT")} kWh</div>`
          : `<span style="color:var(--text-muted); opacity:0.45;">—</span>`;

        const dpp = p.delta_taxa_pp;
        const deltaHtml = (dpp === null || dpp === undefined)
          ? `<span style="color:var(--text-muted);">—</span>`
          : `<span style="font-weight:700; color:${dpp > 2 ? "#F87171" : dpp < -2 ? "#34D399" : "var(--text-secondary)"};">${dpp > 0 ? "+" : ""}${Number(dpp).toFixed(1)} p.p.</span>`;

        const diag = labelDiagnosticoPT(p.diagnostico);
        const prejM = (Number(p.prejuizo_pnt_ecv || 0) / 1e6).toFixed(2);

        if (p.status !== "sem_cobertura") {
          qtdMedCob += 1;
          totCli += Number(p.qtd_clientes || 0);
          totMedPrep += medPrepQtd;
          totFatZero += Number(p.qtd_fat_zero || 0);
          totMed20a += Number(p.qtd_med_20a || 0);
          totLeit5m += Number(p.qtd_leit_5m || 0);
          totIpKwh += ipKwh;
          totInj += Number(p.injetada_kwh || 0);
          totFatPos += fatPosKwh;
          totFatPrep += fatPrepKwh;
          totFat += fatTotKwh;
          totPrejPnt += Number(p.prejuizo_pnt_ecv || 0);
          totRisco += Number(p.qtd_risco_alto || 0);
        }

        return `
          <tr style="cursor:pointer; ${ehSel ? 'background:rgba(56,189,248,0.15); outline:1px solid rgba(56,189,248,0.45);' : ''}" onclick="selecionarPT3DPorId('${p.pt}', true)">
            <td style="font-family:var(--font-mono); font-weight:700; color:#60A5FA; white-space:nowrap;">${ehSel ? "▶ " : ""}${p.pt}</td>
            <td style="font-family:var(--font-mono); font-size:11px; color:var(--text-secondary); white-space:nowrap;">${p.contador || "--"}</td>
            <td style="font-size:11px; color:var(--text-secondary);">${p.localidade || p.desc_uni || "--"}</td>
            <td style="text-align:right; font-family:var(--font-mono); font-weight:700;">${Number(p.qtd_clientes || 0).toLocaleString("pt-PT")}</td>
            <td style="text-align:right; font-family:var(--font-mono); font-weight:700; color:#2DD4BF;">${medPrepQtd.toLocaleString("pt-PT")}</td>
            <td style="text-align:right; font-family:var(--font-mono); color:#FBBF24;">${Number(p.qtd_fat_zero || 0).toLocaleString("pt-PT")}</td>
            <td style="text-align:right; font-family:var(--font-mono); color:#A78BFA;">${Number(p.qtd_med_20a || 0).toLocaleString("pt-PT")}</td>
            <td style="text-align:right; font-family:var(--font-mono); color:#F87171;">${Number(p.qtd_leit_5m || 0).toLocaleString("pt-PT")}</td>
            <td style="text-align:right; white-space:nowrap;">${ipTxt}</td>
            <td style="text-align:right; font-family:var(--font-mono); white-space:nowrap;">${(p.injetada_kwh / 1000).toFixed(1)} MWh</td>
            <td style="text-align:right; font-family:var(--font-mono); white-space:nowrap;">${(fatPosKwh / 1000).toFixed(1)} MWh</td>
            <td style="text-align:right; font-family:var(--font-mono); font-weight:700; color:#2DD4BF; white-space:nowrap;">${(fatPrepKwh / 1000).toFixed(1)} MWh</td>
            <td style="text-align:right; font-family:var(--font-mono); font-weight:700; color:#34D399; white-space:nowrap;">${(fatTotKwh / 1000).toFixed(1)} MWh</td>
            <td style="text-align:right; font-family:var(--font-mono); font-weight:800; color:${cor}; white-space:nowrap;">${p.taxa_perda_pct}% <span style="font-size:10px; font-weight:500; color:var(--text-muted);">(${p.taxa_pnt_pct ?? (p.taxa_perda_pct - 5).toFixed(1)}%)</span></td>
            <td style="text-align:right; font-family:var(--font-mono); white-space:nowrap;">${deltaHtml}</td>
            <td style="text-align:right; font-family:var(--font-mono); color:#FBBF24; white-space:nowrap;">${prejM}M</td>
            <td style="text-align:right; font-family:var(--font-mono); font-weight:700; color:#F87171;">${p.qtd_risco_alto || 0}</td>
            <td style="text-align:right; font-family:var(--font-mono);">${Number(p.consumo_medio_cli_mes || 0).toFixed(0)}</td>
            <td style="text-align:center;"><span class="badge" style="color:${diag.cor}; border:1px solid ${diag.cor}; font-size:9.5px; white-space:nowrap;">${diag.txt}</span></td>
          </tr>
        `;
      }).join("");

      if (tfoot) {
        const taxaTot = totInj > 0 ? (((totInj - totFat) / totInj) * 100).toFixed(1) : "0.0";
        const pntTot = totInj > 0 ? (((totInj - totFat - totInj * 0.05) / totInj) * 100).toFixed(1) : "0.0";
        tfoot.innerHTML = `
          <tr style="border-top:2px solid var(--border-dim); background:var(--bg-panel-elevated); font-weight:800; font-family:var(--font-mono);">
            <td>TOTAL (${qtdMedCob} de ${pts.length} PTs)</td>
            <td>—</td>
            <td style="font-size:10.5px; color:var(--text-muted);">PTs medidos c/ cobertura</td>
            <td style="text-align:right;">${totCli.toLocaleString("pt-PT")}</td>
            <td style="text-align:right; color:#2DD4BF;">${totMedPrep.toLocaleString("pt-PT")}</td>
            <td style="text-align:right; color:#FBBF24;">${totFatZero.toLocaleString("pt-PT")}</td>
            <td style="text-align:right; color:#A78BFA;">${totMed20a.toLocaleString("pt-PT")}</td>
            <td style="text-align:right; color:#F87171;">${totLeit5m.toLocaleString("pt-PT")}</td>
            <td style="text-align:right; color:#FBBF24;">${(totIpKwh / 1000).toFixed(1)} MWh</td>
            <td style="text-align:right;">${(totInj / 1000).toFixed(1)} MWh</td>
            <td style="text-align:right;">${(totFatPos / 1000).toFixed(1)} MWh</td>
            <td style="text-align:right; color:#2DD4BF;">${(totFatPrep / 1000).toFixed(1)} MWh</td>
            <td style="text-align:right; color:#34D399;">${(totFat / 1000).toFixed(1)} MWh</td>
            <td style="text-align:right; color:#F87171;">${taxaTot}% (${pntTot}%)</td>
            <td style="text-align:right;">—</td>
            <td style="text-align:right; color:#FBBF24;">${(totPrejPnt / 1e6).toFixed(1)}M</td>
            <td style="text-align:right; color:#F87171;">${totRisco.toLocaleString("pt-PT")}</td>
            <td colspan="2"></td>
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
      renderizarTabelaCompletaPTs(PTS_FILTRADOS_MOD2.map(x => x.raw));
    }

    function atualizarCardPT(pt) {
      if (!pt) return;
      document.getElementById("pt-sel-codigo").textContent = `${pt.id} • ${pt.nome}`;
      document.getElementById("pt-sel-local").textContent = `Contador ${pt.contador || "--"} • ${pt.desc_uni}`;
      document.getElementById("pt-sel-taxa").textContent = `${pt.taxa.toFixed(1)}%`;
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

      document.getElementById("pt-sel-prejuizo").textContent = `~${Math.round(pt.prejuizo_pnt_ecv).toLocaleString("pt-PT")} ECV`;
      const dpp = pt.delta_taxa_pp;
      document.getElementById("pt-sel-delta").textContent = (dpp !== null && dpp !== undefined)
        ? `Δ Trim.: ${dpp > 0 ? "+" : ""}${Number(dpp).toFixed(1)} p.p.`
        : "Δ Trim.: 1º período";
      document.getElementById("pt-sel-divida").textContent = `${pt.divida.toLocaleString("pt-PT")} ECV`;
      document.getElementById("pt-sel-clientes").textContent = `${pt.clientes} pós + ${pt.med_prepago} pré (${pt.qtd_fat_zero} fat. 0)`;
      document.getElementById("pt-sel-risco").textContent = `${pt.qtd_risco_alto} alto risco (${pt.clientes > 0 ? ((pt.qtd_risco_alto / pt.clientes) * 100).toFixed(1) : "0.0"}%)`;
      document.getElementById("pt-sel-cons-med").textContent = `Média: ${pt.consumo_medio_cli_mes.toFixed(1)} kWh/cli/mês • IP: ${pt.peso_ip_pct.toFixed(1)}%`;
      document.getElementById("pt-sel-insp").textContent = `${pt.insp_fraude} fraudes / ${pt.insp_total} insp.`;
      const diag = labelDiagnosticoPT(pt.diagnostico);
      const elDiag = document.getElementById("pt-sel-diag");
      if (elDiag) elDiag.innerHTML = `<span style="color:${diag.cor}; font-weight:700;">● ${diag.txt}</span>`;

      renderizarAlvosPT(pt);

      const badge = document.getElementById("pt-sel-badge");
      if (pt.status === "critico") {
        badge.className = "badge badge-danger";
        badge.textContent = "🚨 PERDA CRÍTICA";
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
      const lista = (pt && pt.top_cils_risco) ? pt.top_cils_risco : [];
      if (!lista.length) {
        tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; color:var(--text-muted); padding:20px;">Sem clientes pontuados neste PT.</td></tr>`;
        return;
      }
      tbody.innerHTML = lista.map(c => {
        const corSc = c.score_v2 >= 80 ? "#F87171" : c.score_v2 >= 60 ? "#FBBF24" : "#34D399";
        const marcado = window.CONTRATOS_PROG_SET?.has(Number(c.cil));
        const temGps = c.lat !== null && c.lat !== undefined && c.lon !== null && c.lon !== undefined;
        const ehFoco = Number(window.CIL_FOCO_GLOBAL) === Number(c.cil);
        const ceaBadge = (c.cea_fraude || 0) > 0 ? `<span style="background:rgba(239,68,68,0.18); color:#FCA5A5; border:1px solid rgba(239,68,68,0.45); border-radius:3px; padding:0 4px; font-size:9px; margin-left:4px;">⚡CEA</span>` : "";
        return `
          <tr onclick="voarParaCILMod2(${c.cil})" style="cursor:pointer; ${ehFoco ? 'background:rgba(56,189,248,0.16);' : ''}" title="${temGps ? 'Clique para voar até ao telhado deste CIL no Satélite' : 'Clique para focar o PT'}">
            <td style="text-align:center;" onclick="event.stopPropagation();">
              <input type="checkbox" ${marcado ? "checked" : ""} onchange="alternarProgContratoCIL(${c.cil}, event)" title="Marcar / Desmarcar para Brigada" style="cursor:pointer; accent-color:#10B981; width:14px; height:14px;" />
            </td>
            <td style="font-family:var(--font-mono); font-weight:700; color:#60A5FA; white-space:nowrap;">${temGps ? "📍 " : ""}${c.cil}${ceaBadge}</td>
            <td style="font-size:11px; max-width:150px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${c.nome}">${c.nome}</td>
            <td style="font-family:var(--font-mono); font-size:10.5px;">${c.tarifa || "--"}</td>
            <td style="text-align:right; font-family:var(--font-mono); font-weight:800; color:${corSc};">${c.score_v2} <span style="font-size:9.5px; color:var(--text-muted);">(${Number(c.prob_pct || 0).toFixed(1)}%)</span></td>
            <td style="text-align:right; font-family:var(--font-mono);">${Number(c.divida_ecv || 0).toLocaleString("pt-PT")}</td>
            <td style="font-size:10.5px; color:var(--text-secondary); max-width:210px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${c.motivos}">${c.motivos || "--"}</td>
          </tr>
        `;
      }).join("");
    }

    function exportarAlvosPTCSV() {
      if (!ptSelecionado3D || !ptSelecionado3D.top_cils_risco?.length) return;
      const cols = ["Brigada_Prog", "PT", "CIL", "Nome", "Tarifa", "Score_v2", "Prob_Fraude_Pct", "Divida_ECV", "Autos_CEA", "Lat", "Lon", "Motivos"];
      const linhas = ptSelecionado3D.top_cils_risco.map(c => [
        window.CONTRATOS_PROG_SET?.has(Number(c.cil)) ? "x" : "",
        ptSelecionado3D.id,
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

    function renderizarMatrizPriorizacaoPTs() {
      const box = document.getElementById("m2-matriz-priorizacao");
      if (!box) return;
      const pts = PTS_FILTRADOS_MOD2.filter(p => p.perda >= -50 && p.taxa >= -20 && p.taxa <= 105);
      if (!pts.length) {
        box.innerHTML = `<div style="padding:30px; text-align:center; color:var(--text-muted);">Sem dados para matriz neste filtro.</div>`;
        return;
      }

      const w = 520, h = 280, padL = 48, padR = 18, padT = 16, padB = 34;
      const maxX = 100;
      const maxY = Math.max(100, ...pts.map(p => p.perda)) * 1.08;
      const sx = x => padL + (Math.max(0, Math.min(maxX, x)) / maxX) * (w - padL - padR);
      const sy = y => h - padB - (Math.max(0, y) / maxY) * (h - padT - padB);

      const perdasOrd = [...pts].map(p => p.perda).sort((a, b) => a - b);
      const medY = perdasOrd[Math.floor(perdasOrd.length / 2)] || 50;
      const x30 = sx(30), yMed = sy(medY);

      const bolhas = pts.map(p => {
        const cx = sx(p.taxa).toFixed(1);
        const cy = sy(p.perda).toFixed(1);
        const r = Math.max(4, Math.min(13, 3.5 + Math.sqrt(p.qtd_risco_alto || 1) * 1.1)).toFixed(1);
        const cor = corPorStatusPT(p.status, p.taxa_pnt);
        const ativo = ptSelecionado3D && ptSelecionado3D.id === p.id;
        return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${cor}" fill-opacity="${ativo ? 0.95 : 0.65}" stroke="${ativo ? "#FFFFFF" : cor}" stroke-width="${ativo ? 2.4 : 1}" style="cursor:pointer;" onclick="selecionarPT3DPorId('${p.id}', true)"><title>${p.id} (${p.desc_uni})\nPerda: ${p.taxa.toFixed(1)}% | PNT: ${p.taxa_pnt.toFixed(1)}% (${p.perda_pnt.toFixed(1)} MWh)\nPrejuízo PNT: ~${(p.prejuizo_pnt_ecv / 1e6).toFixed(2)}M ECV\nRisco v2 >=70: ${p.qtd_risco_alto} cli.</title></circle>`;
      }).join("");

      box.innerHTML = `
        <svg viewBox="0 0 ${w} ${h}" style="width:100%; height:100%; display:block; font-family:var(--font-mono);">
          <rect x="${x30}" y="${padT}" width="${w - padR - x30}" height="${yMed - padT}" fill="#E15759" fill-opacity="0.07" />
          <line x1="${padL}" y1="${h - padB}" x2="${w - padR}" y2="${h - padB}" stroke="var(--border-dim)" />
          <line x1="${padL}" y1="${padT}" x2="${padL}" y2="${h - padB}" stroke="var(--border-dim)" />
          <line x1="${x30}" y1="${padT}" x2="${x30}" y2="${h - padB}" stroke="#E15759" stroke-dasharray="4 3" stroke-opacity="0.65" />
          <line x1="${padL}" y1="${yMed}" x2="${w - padR}" y2="${yMed}" stroke="#FBBF24" stroke-dasharray="4 3" stroke-opacity="0.65" />
          <text x="${x30 + 4}" y="${padT + 11}" fill="#F87171" font-size="9" font-weight="700">30% Crítico</text>
          <text x="${padL + 4}" y="${yMed - 4}" fill="#FBBF24" font-size="9">Mediana: ${medY.toFixed(0)} MWh</text>
          <text x="${w / 2}" y="${h - 8}" text-anchor="middle" fill="var(--text-muted)" font-size="10">Taxa de Perda Total (%)</text>
          <text x="14" y="${h / 2}" text-anchor="middle" fill="var(--text-muted)" font-size="10" transform="rotate(-90 14 ${h / 2})">Perda (MWh)</text>
          <text x="${sx(0)}" y="${h - padB + 12}" text-anchor="middle" fill="var(--text-muted)" font-size="9">0%</text>
          <text x="${sx(50)}" y="${h - padB + 12}" text-anchor="middle" fill="var(--text-muted)" font-size="9">50%</text>
          <text x="${sx(100)}" y="${h - padB + 12}" text-anchor="middle" fill="var(--text-muted)" font-size="9">100%</text>
          <text x="${padL - 5}" y="${sy(maxY * 0.9) + 3}" text-anchor="end" fill="var(--text-muted)" font-size="9">${(maxY * 0.9).toFixed(0)}</text>
          ${bolhas}
        </svg>
      `;
    }

    function renderizarRankingPTs3D() {
      const container = document.getElementById("ranking-pts-3d-list");
      if (!container) return;

      const ordenados = [...PTS_FILTRADOS_MOD2].sort((a, b) => b.perda_pnt - a.perda_pnt).slice(0, 8);
      container.innerHTML = ordenados.map((pt, i) => {
        const ehAtivo = ptIsoladoMapaMod2 && pt.id === ptSelecionado3D?.id;
        const cor = corPorStatusPT(pt.status, pt.taxa_pnt);
        return `
          <div class="rank-item ${ehAtivo ? "active" : ""}" onclick="selecionarPT3DPorId('${pt.id}', true)" style="border-left:3.5px solid ${ehAtivo ? '#38BDF8' : cor}; ${ehAtivo ? 'background:rgba(56,189,248,0.14); outline:1px solid rgba(56,189,248,0.5);' : ''}">
            <div class="rank-top">
              <span><b>#${i+1}</b> ${pt.id} <span style="font-size:10px; color:var(--text-muted);">(${pt.desc_uni})</span></span>
              <span style="color:${ehAtivo ? '#38BDF8' : cor}; font-weight:700;">PNT ${pt.taxa_pnt.toFixed(1)}% (${pt.perda_pnt.toFixed(1)} MWh)</span>
            </div>
            <div class="rank-metrics">
              <span>${pt.clientes} cli. • ${pt.qtd_risco_alto} risco alto</span>
              <span style="font-family:var(--font-mono);">${pt.divida.toLocaleString("pt-PT")} ECV</span>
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
      const pt = DADOS_PTS_3D.find(p => p.id === ptId);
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
      ["m2-filtro-uni", "m2-filtro-pt", "m2-filtro-busca"].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = "";
      });
      const elDiag = document.getElementById("m2-filtro-diag");
      if (elDiag) elDiag.value = "todos";
      localidadeSelecionadaMod2 = "";
      ptIsoladoMapaMod2 = false;
      if (layerDestaqueMod2) layerDestaqueMod2.clearLayers();
      aplicarFiltrosBalancoPT(true);
    }

    function filtrarPTNaTriagem() {
      if (!ptSelecionado3D) return;
      selecionarModulo("mod1");
      if (typeof resetarFiltrosMod1Inputs === "function") {
        resetarFiltrosMod1Inputs();
      }
      const inputPT = document.getElementById("f-pt");
      const inputBusca = document.getElementById("f-busca");
      const tipoBusca = document.getElementById("f-tipo-busca");
      if (inputBusca) inputBusca.value = "";
      if (tipoBusca) tipoBusca.value = "auto";
      if (inputPT) inputPT.value = ptSelecionado3D.id;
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
