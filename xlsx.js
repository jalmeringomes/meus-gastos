/* Gerador de .xlsx sem bibliotecas externas (ZIP sem compressão), para funcionar offline.
   abas = [{nome, colunas:[{titulo, largura, tipo:'texto'|'data'|'moeda'|'numero'}], linhas:[[...]]}] */
(function (raiz) {
  const enc = new TextEncoder();
  const tabela = new Uint32Array(256).map((_, n) => {
    for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
    return n >>> 0;
  });
  const crc = b => { let c = ~0; for (const x of b) c = tabela[(c ^ x) & 255] ^ (c >>> 8); return (~c) >>> 0; };
  const xml = s => String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const col = i => (i >= 26 ? col(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26));
  const ESTILO = { texto: 0, data: 2, moeda: 3, numero: 4 };

  function zip(arquivos) {
    const partes = [], central = [];
    let pos = 0;
    const u = (n, bytes) => { const a = []; for (let i = 0; i < bytes; i++) a.push((n >>> (8 * i)) & 255); return a; };
    for (const [nome, texto] of arquivos) {
      const n = enc.encode(nome), d = enc.encode(texto), c = crc(d);
      const comum = [...u(20, 2), ...u(0x0800, 2), ...u(0, 2), ...u(0, 2), ...u(0x5b21, 2), ...u(c, 4), ...u(d.length, 4), ...u(d.length, 4), ...u(n.length, 2), ...u(0, 2)];
      partes.push(new Uint8Array([...u(0x04034b50, 4), ...comum]), n, d);
      central.push(new Uint8Array([...u(0x02014b50, 4), ...u(20, 2), ...comum, ...u(0, 2), ...u(0, 2), ...u(0, 2), ...u(0, 4), ...u(pos, 4)]), n);
      pos += 30 + n.length + d.length;
    }
    const tam = central.reduce((a, p) => a + p.length, 0);
    const fim = new Uint8Array([...u(0x06054b50, 4), ...u(0, 4), ...u(arquivos.length, 2), ...u(arquivos.length, 2), ...u(tam, 4), ...u(pos, 4), ...u(0, 2)]);
    const todas = [...partes, ...central, fim];
    const saida = new Uint8Array(todas.reduce((a, p) => a + p.length, 0));
    let o = 0;
    for (const p of todas) { saida.set(p, o); o += p.length; }
    return saida;
  }

  function celula(v, tipo, ref) {
    if (v === '' || v === null || v === undefined) return '';
    if (tipo === 'data') {
      const [a, m, d] = v.split('-').map(Number);
      return `<c r="${ref}" s="2"><v>${(Date.UTC(a, m - 1, d) - Date.UTC(1899, 11, 30)) / 864e5}</v></c>`;
    }
    if (typeof v === 'number') return `<c r="${ref}" s="${ESTILO[tipo] || 0}"><v>${v}</v></c>`;
    return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xml(v)}</t></is></c>`;
  }

  function planilha(aba) {
    const cols = aba.colunas.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.largura || 16}" customWidth="1"/>`).join('');
    const cab = aba.colunas.map((c, i) => `<c r="${col(i)}1" t="inlineStr" s="1"><is><t>${xml(c.titulo)}</t></is></c>`).join('');
    const linhas = aba.linhas.map((l, n) => `<row r="${n + 2}">${l.map((v, i) => celula(v, aba.colunas[i].tipo, col(i) + (n + 2))).join('')}</row>`).join('');
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${cols}</cols><sheetData><row r="1">${cab}</row>${linhas}</sheetData><autoFilter ref="A1:${col(aba.colunas.length - 1)}${aba.linhas.length + 1}"/></worksheet>`;
  }

  function gerarXlsx(abas) {
    const cab = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
    const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    const tipo = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
    return zip([
      ['[Content_Types].xml', `${cab}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${tipo}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${tipo}.styles+xml"/>${abas.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${tipo}.worksheet+xml"/>`).join('')}</Types>`],
      ['_rels/.rels', `${cab}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
      ['xl/workbook.xml', `${cab}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${rel}"><sheets>${abas.map((a, i) => `<sheet name="${xml(a.nome)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets><definedNames>${abas.map((a, i) => `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${xml(a.nome)}'!$A$1:$${col(a.colunas.length - 1)}$${a.linhas.length + 1}</definedName>`).join('')}</definedNames></workbook>`],
      ['xl/_rels/workbook.xml.rels', `${cab}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${abas.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${rel}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${abas.length + 1}" Type="${rel}/styles" Target="styles.xml"/></Relationships>`],
      ['xl/styles.xml', `${cab}<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="2"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/><numFmt numFmtId="165" formatCode="&quot;R$&quot; #,##0.00"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="5"><xf/><xf fontId="1" applyFont="1"/><xf numFmtId="164" applyNumberFormat="1"/><xf numFmtId="165" applyNumberFormat="1"/><xf numFmtId="4" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`],
      ...abas.map((a, i) => [`xl/worksheets/sheet${i + 1}.xml`, planilha(a)])
    ]);
  }
  raiz.gerarXlsx = gerarXlsx;
})(typeof window === 'undefined' ? globalThis : window);
