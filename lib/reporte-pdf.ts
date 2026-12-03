// lib/reporte-pdf.ts
// Arma el PDF del "Reporte de gestión" en el navegador (jsPDF), a partir del
// objeto de lib/reporte.ts. Portada con logo y formas fijas de marca, páginas
// interiores con cabecera/pie, tarjetas KPI con iconos, gráficos de barras
// dibujados a mano y tablas (jspdf-autotable).

import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { createElement, type ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  Wallet, TrendingUp, Clock, Target, Briefcase, Receipt, Users, Percent,
  CreditCard, Megaphone, PackageCheck, UserCheck, AlertTriangle, Repeat,
} from 'lucide-react';
import { type Reporte, nombreMes, MESES_CORTO } from '@/lib/reporte';

// ── Marca ─────────────────────────────────────────────────────────────────────
const GOLD = '#ffc500';
const INK = '#111111';
const TXT = '#1f2937';
const MUTED = '#6b7280';
const LINE = '#e5e7eb';
const SOFT = '#f7f7f8';
const GREEN = '#10b981';
const RED = '#ef4444';
const BLUE = '#3b82f6';
const VIOLET = '#8b5cf6';
const ORANGE = '#f97316';
const SERIE = [GOLD, '#6366f1', GREEN, ORANGE, VIOLET, RED, '#06b6d4', '#ec4899'];

const W = 210, H = 297, M = 14;        // A4 en mm y margen lateral
const TOP = 32, BOTTOM = 18;           // zona útil de las páginas interiores

export interface OpcionesReporte {
  generadoPor: string;
  secciones: { pagos: boolean; proyectos: boolean; cobranza: boolean; caja: boolean; campanas: boolean };
}

// ── Utilidades de dibujo ──────────────────────────────────────────────────────
const rgb = (h: string): [number, number, number] => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const fill = (d: jsPDF, h: string) => d.setFillColor(...rgb(h));
const draw = (d: jsPDF, h: string) => d.setDrawColor(...rgb(h));
const color = (d: jsPDF, h: string) => d.setTextColor(...rgb(h));
function alpha(d: jsPDF, a: number) { try { (d as any).setGState(new (d as any).GState({ opacity: a })); } catch { /* sin transparencia */ } }
function font(d: jsPDF, size: number, estilo: 'normal' | 'bold' = 'normal', c = TXT) { d.setFont('helvetica', estilo); d.setFontSize(size); color(d, c); }

export const soles = (n: number, dec = 2) => `S/ ${(Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec })}`;
const entero = (n: number) => (Number(n) || 0).toLocaleString('en-US', { maximumFractionDigits: 0 });
const fechaDMY = (iso: string) => { const [y, m, d] = (iso || '').slice(0, 10).split('-'); return d ? `${d}/${m}/${y}` : '—'; };
const corta = (t: string, n: number) => { const s = String(t || '').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const varTxt = (v: number | null) => (v === null ? 'sin dato previo' : `${v >= 0 ? '+' : ''}${v}% vs periodo anterior`);

// ── Recursos (logo e iconos como PNG) ─────────────────────────────────────────
async function imagenPng(src: string, maxAncho = 1200): Promise<{ data: string; w: number; h: number } | null> {
  try {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = src;
    await img.decode();
    const k = Math.min(1, maxAncho / img.naturalWidth);
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    return { data: c.toDataURL('image/png'), w: c.width, h: c.height };
  } catch { return null; }
}

async function iconoPng(Comp: ComponentType<any>, trazo = '#ffffff'): Promise<string | null> {
  try {
    let svg = renderToStaticMarkup(createElement(Comp, { size: 96, color: trazo, strokeWidth: 2.25 }));
    if (!svg.includes('xmlns=')) svg = svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
    const r = await imagenPng('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg), 96);
    return r?.data || null;
  } catch { return null; }
}

const ICONOS = {
  cobrado: Wallet, vendido: TrendingUp, porCobrar: Clock, meta: Target, proyectos: Briefcase,
  ticket: Receipt, leads: Users, cierre: Percent, medio: CreditCard, campana: Megaphone,
  entregado: PackageCheck, atencion: UserCheck, alerta: AlertTriangle, recurrente: Repeat,
};
type Icono = keyof typeof ICONOS;

// ── Generador ─────────────────────────────────────────────────────────────────
export async function generarReportePdf(r: Reporte, op: OpcionesReporte): Promise<Blob> {
  const d = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  const logo = await imagenPng('/logo-idealo.png', 1400);
  const iconoApp = await imagenPng('/idyos-icono.png', 160);
  const ico: Partial<Record<Icono, string | null>> = {};
  await Promise.all((Object.keys(ICONOS) as Icono[]).map(async k => { ico[k] = await iconoPng(ICONOS[k]); }));

  const titulos: Record<number, string> = {};
  let y = TOP;

  // ── Elementos reutilizables ────────────────────────────────────────────────
  const nuevaPagina = (titulo?: string) => {
    d.addPage();
    const n = d.getNumberOfPages();
    if (titulo) titulos[n] = titulo;
    y = TOP;
  };
  const asegurar = (alto: number) => { if (y + alto > H - BOTTOM) nuevaPagina(); };

  // `filas`: si la sección empieza con una tabla corta, reserva espacio para que título y tabla queden juntos
  const tituloSeccion = (texto: string, sub?: string, filas = 0) => {
    asegurar(16 + (filas && filas <= 15 ? 12 + filas * 6.2 : 0));
    fill(d, GOLD); d.rect(M, y, 1.6, 6.5, 'F');
    font(d, 12.5, 'bold', INK); d.text(texto, M + 4.5, y + 5);
    if (sub) { font(d, 8, 'normal', MUTED); d.text(sub, W - M, y + 5, { align: 'right' }); }
    y += 11;
  };

  const circuloIcono = (k: Icono, x: number, cy: number, rr: number, fondo: string) => {
    fill(d, fondo); d.circle(x, cy, rr, 'F');
    const img = ico[k];
    if (img) d.addImage(img, 'PNG', x - rr * 0.58, cy - rr * 0.58, rr * 1.16, rr * 1.16);
  };

  const tarjeta = (x: number, yy: number, w: number, h: number, k: Icono, acento: string, etiqueta: string, valor: string, nota?: string, notaColor = MUTED) => {
    fill(d, SOFT); draw(d, LINE); d.setLineWidth(0.2); d.roundedRect(x, yy, w, h, 2.5, 2.5, 'FD');
    fill(d, acento); d.rect(x, yy + 3, 0.9, h - 6, 'F');
    circuloIcono(k, x + 8, yy + 8.5, 4.2, acento);
    font(d, 7.2, 'bold', MUTED); d.text(etiqueta.toUpperCase(), x + 14.5, yy + 9.4);
    font(d, valor.length > 13 ? 10.5 : 13, 'bold', INK); d.text(valor, x + 4.5, yy + 17.5);
    if (nota) { font(d, 6.6, 'normal', notaColor); d.text(corta(nota, 38), x + 4.5, yy + h - 3.2); }
  };

  const barraProgreso = (x: number, yy: number, w: number, valor: number | null, etiqueta: string, detalle: string) => {
    const p = Math.max(0, valor ?? 0);
    const c = p >= 100 ? GREEN : p >= 60 ? GOLD : RED;
    font(d, 8.5, 'bold', TXT); d.text(etiqueta, x, yy);
    font(d, 8.5, 'bold', c); d.text(valor === null ? 'Sin meta' : `${p}%`, x + w, yy, { align: 'right' });
    fill(d, '#eceff3'); d.roundedRect(x, yy + 2, w, 4, 2, 2, 'F');
    if (p > 0) { fill(d, c); d.roundedRect(x, yy + 2, Math.max(4, Math.min(1, p / 100) * w), 4, 2, 2, 'F'); }
    font(d, 7, 'normal', MUTED); d.text(detalle, x, yy + 10);
  };

  // Barras verticales agrupadas (p. ej. meta vs cobrado por mes)
  const barras = (x: number, yy: number, w: number, h: number, etiquetas: string[], series: { nombre: string; color: string; valores: number[] }[], formato = (n: number) => entero(n)) => {
    const max = Math.max(1, ...series.flatMap(s => s.valores));
    const base = yy + h - 8;
    const alto = h - 16;
    // Rejilla
    draw(d, LINE); d.setLineWidth(0.15);
    for (let i = 0; i <= 4; i++) {
      const gy = base - (alto * i) / 4;
      d.line(x + 12, gy, x + w, gy);
      font(d, 5.8, 'normal', MUTED); d.text(formato((max * i) / 4), x + 11, gy + 1, { align: 'right' });
    }
    const grupo = (w - 14) / Math.max(1, etiquetas.length);
    const bw = Math.min(7, (grupo * 0.7) / series.length);
    etiquetas.forEach((et, i) => {
      const gx = x + 13 + i * grupo + (grupo - bw * series.length) / 2;
      series.forEach((s, j) => {
        const v = s.valores[i] || 0;
        const bh = (v / max) * alto;
        if (bh > 0) { fill(d, s.color); d.rect(gx + j * bw, base - bh, bw - 0.4, bh, 'F'); }
      });
      font(d, etiquetas.length > 14 ? 4.8 : 6, 'normal', MUTED);
      d.text(et, x + 13 + i * grupo + grupo / 2, base + 4, { align: 'center' });
    });
    // Leyenda
    let lx = x + 13;
    series.forEach(s => {
      fill(d, s.color); d.rect(lx, yy + 1, 3, 3, 'F');
      font(d, 6.8, 'normal', TXT); d.text(s.nombre, lx + 4.5, yy + 3.6);
      lx += d.getTextWidth(s.nombre) + 11;
    });
  };

  // Barras horizontales (ranking: canales, medios de pago, embudo…)
  const ranking = (x: number, yy: number, w: number, filas: { nombre: string; valor: number }[], opts: { formato?: (n: number) => string; colores?: string[]; max?: number; limite?: number } = {}) => {
    const lista = filas.slice(0, opts.limite ?? 6);
    const max = Math.max(1, opts.max ?? Math.max(...lista.map(f => f.valor), 1));
    const total = filas.reduce((a, f) => a + f.valor, 0) || 1;
    const etW = 30;
    lista.forEach((f, i) => {
      const fy = yy + i * 7;
      font(d, 7, 'normal', TXT); d.text(corta(f.nombre, 22), x, fy + 3.2);
      fill(d, '#eef0f3'); d.roundedRect(x + etW, fy, w - etW - 26, 4.2, 1.2, 1.2, 'F');
      const bw = Math.max(1.5, (f.valor / max) * (w - etW - 26));
      fill(d, (opts.colores || SERIE)[i % (opts.colores || SERIE).length]); d.roundedRect(x + etW, fy, bw, 4.2, 1.2, 1.2, 'F');
      font(d, 7, 'bold', INK); d.text((opts.formato || entero)(f.valor), x + w - 9, fy + 3.2, { align: 'right' });
      font(d, 6, 'normal', MUTED); d.text(`${Math.round((f.valor / total) * 100)}%`, x + w, fy + 3.2, { align: 'right' });
    });
    if (!lista.length) { font(d, 7.5, 'normal', MUTED); d.text('Sin registros en el periodo.', x, yy + 3); }
    return Math.max(1, lista.length) * 7;
  };

  const estilosColumna = (derecha: number[] = [], anchos: Record<number, number> = {}) => {
    const cs: Record<number, any> = {};
    derecha.forEach(i => { cs[i] = { ...(cs[i] || {}), halign: 'right' }; });
    Object.entries(anchos).forEach(([i, w]) => { cs[+i] = { ...(cs[+i] || {}), cellWidth: w }; });
    return cs;
  };

  const tabla = (head: string[], body: (string | number)[][], opts: { foot?: (string | number)[]; derecha?: number[]; anchos?: Record<number, number>; colorFila?: (i: number) => string | null } = {}) => {
    // Una tabla corta no se parte: si no cabe entera, empieza en la página siguiente
    if (body.length <= 15) asegurar(12 + (body.length + (opts.foot ? 1 : 0)) * 6.2);
    autoTable(d, {
      startY: y,
      head: [head],
      body: body.length ? body : [[{ content: 'Sin registros en el periodo.', colSpan: head.length, styles: { halign: 'center', textColor: rgb(MUTED) } } as any]],
      foot: opts.foot && body.length ? [opts.foot] : undefined,
      margin: { left: M, right: M, top: TOP, bottom: BOTTOM },
      theme: 'plain',
      styles: { font: 'helvetica', fontSize: 7.4, cellPadding: { top: 1.8, bottom: 1.8, left: 2, right: 2 }, textColor: rgb(TXT), lineColor: rgb(LINE), lineWidth: { bottom: 0.15 } as any, overflow: 'ellipsize' },
      headStyles: { fillColor: rgb(INK), textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 7.2 },
      footStyles: { fillColor: rgb('#fff7d6'), textColor: rgb(INK), fontStyle: 'bold' },
      alternateRowStyles: { fillColor: rgb('#fafafa') },
      columnStyles: estilosColumna(opts.derecha, opts.anchos),
      didParseCell: (h: any) => {
        if (h.section === 'body' && opts.colorFila) { const c = opts.colorFila(h.row.index); if (c) h.cell.styles.textColor = rgb(c); }
      },
    });
    y = (d as any).lastAutoTable.finalY + 8;
  };

  // ════════════════════════════════════════════════════════════════════════════
  // 1. PORTADA
  // ════════════════════════════════════════════════════════════════════════════
  fill(d, INK); d.rect(0, 0, W, H, 'F');
  // Formas fijas de marca
  alpha(d, 0.95); fill(d, GOLD); d.triangle(W, 0, W, 120, W - 120, 0, 'F');
  alpha(d, 0.18); d.triangle(W, 0, W, 175, W - 175, 0, 'F');
  alpha(d, 0.12); d.circle(18, H - 40, 46, 'F');
  alpha(d, 1);
  draw(d, GOLD); d.setLineWidth(0.6); d.circle(W - 32, H - 52, 14, 'S'); d.circle(W - 32, H - 52, 9, 'S');
  fill(d, GOLD); d.rect(M, 128, 28, 1.6, 'F');
  // Logo
  if (logo) {
    const lw = 92, lh = (logo.h / logo.w) * lw;
    d.addImage(logo.data, 'PNG', M, 28, lw, lh);
  } else { font(d, 30, 'bold', '#ffffff'); d.text('IDEALO FILMS', M, 48); }
  // Título
  font(d, 11, 'bold', GOLD); d.text('ÁREA ADMINISTRATIVA', M, 100);
  font(d, 34, 'bold', '#ffffff'); d.text('Reporte de gestión', M, 113);
  font(d, 18, 'normal', '#ffffff'); d.text(r.nombre, M, 142);
  font(d, 9, 'normal', '#c9c9c9');
  d.text(d.splitTextToSize('Pagos, leads, proyectos, atenciones, metas y KPIs para seguir el progreso de Idealo Films.', 120), M, 151);
  // KPIs de portada
  const kp = [
    { k: 'cobrado' as Icono, t: 'Cobrado', v: soles(r.finanzas.cobrado, 0) },
    { k: 'vendido' as Icono, t: 'Vendido', v: soles(r.finanzas.vendido, 0) },
    { k: 'meta' as Icono, t: 'Meta', v: r.metas.cumplimiento === null ? 'Sin meta' : `${r.metas.cumplimiento}%` },
  ];
  const kw = (W - 2 * M - 8) / 3;
  kp.forEach((k, i) => {
    const x = M + i * (kw + 4);
    draw(d, GOLD); d.setLineWidth(0.35); fill(d, '#1b1b1b'); d.roundedRect(x, 178, kw, 30, 3, 3, 'FD');
    circuloIcono(k.k, x + 9, 187, 4.5, GOLD);
    font(d, 7.5, 'bold', '#bdbdbd'); d.text(k.t.toUpperCase(), x + 16, 188.2);
    font(d, 14, 'bold', '#ffffff'); d.text(k.v, x + 5, 201);
  });
  // Datos del documento
  font(d, 7.5, 'bold', GOLD); d.text('PREPARADO POR', M, 232); d.text('FECHA DE EMISIÓN', M + 62, 232); d.text('MESES INCLUIDOS', M + 118, 232);
  font(d, 9.5, 'normal', '#ffffff');
  d.text(corta(op.generadoPor || 'IdyOS', 30), M, 238); d.text(fechaDMY(r.generado), M + 62, 238); d.text(String(r.meses.length), M + 118, 238);
  draw(d, '#333333'); d.setLineWidth(0.2); d.line(M, H - 22, W - M, H - 22);
  if (iconoApp) d.addImage(iconoApp.data, 'PNG', M, H - 17, 7, 7);
  font(d, 7.5, 'normal', '#9a9a9a'); d.text('Generado con IdyOS · Documento interno y confidencial', M + 10, H - 12.2);
  d.text('idealofilms.com', W - M, H - 12.2, { align: 'right' });

  // ════════════════════════════════════════════════════════════════════════════
  // 2. RESUMEN EJECUTIVO
  // ════════════════════════════════════════════════════════════════════════════
  nuevaPagina('Resumen ejecutivo');
  tituloSeccion('Indicadores clave', r.nombre);
  const f = r.finanzas, L = r.leads, P = r.proyectos;
  const cw = (W - 2 * M - 9) / 4, ch = 25;
  const kpis: [Icono, string, string, string, string, string?][] = [
    ['cobrado', GREEN, 'Cobrado', soles(f.cobrado, 0), varTxt(f.varCobrado), f.varCobrado !== null && f.varCobrado < 0 ? RED : GREEN],
    ['vendido', GOLD, 'Vendido', soles(f.vendido, 0), varTxt(f.varVendido), f.varVendido !== null && f.varVendido < 0 ? RED : GREEN],
    ['porCobrar', RED, 'Por cobrar (hoy)', soles(f.porCobrarTotal, 0), f.porCobrarVencido > 0 ? `${soles(f.porCobrarVencido, 0)} vencido` : 'Nada vencido', f.porCobrarVencido > 0 ? RED : MUTED],
    ['meta', VIOLET, 'Cumplimiento meta', r.metas.cumplimiento === null ? 'Sin meta' : `${r.metas.cumplimiento}%`, r.metas.metaPeriodo ? `Meta ${soles(r.metas.metaPeriodo, 0)}` : 'Registra metas en Notion'],
    ['proyectos', BLUE, 'Proyectos vendidos', entero(P.cantidad), `${P.entregados} entregados`],
    ['ticket', ORANGE, 'Ticket promedio', soles(f.ticket, 0), `IGV del periodo ${soles(f.igvVendido, 0)}`],
    ['leads', '#06b6d4', 'Leads recibidos', entero(L.total), varTxt(L.varLeads), L.varLeads !== null && L.varLeads < 0 ? RED : GREEN],
    ['cierre', '#ec4899', 'Tasa de cierre', L.cierre === null ? '—' : `${L.cierre}%`, `${L.ganados} ganados · ${L.perdidos} perdidos`],
  ];
  kpis.forEach((k, i) => {
    const x = M + (i % 4) * (cw + 3), yy = y + Math.floor(i / 4) * (ch + 3);
    tarjeta(x, yy, cw, ch, k[0], k[1], k[2], k[3], k[4], k[5]);
  });
  y += 2 * (ch + 3) + 6;

  // Avance de metas
  tituloSeccion('Avance de metas');
  barraProgreso(M, y, W - 2 * M, r.metas.cumplimiento, `Meta del periodo · ${r.nombre}`,
    `Cobrado ${soles(f.cobrado)} de ${soles(r.metas.metaPeriodo)} · ${r.metas.mesesCumplidos} de ${r.metas.mesesConMeta} meses con meta cumplida`);
  y += 15;
  if (r.metas.metaAnual > 0) {
    barraProgreso(M, y, W - 2 * M, r.metas.pctAnual, `Meta anual ${r.meses[0].slice(0, 4)} (acumulado al cierre del periodo)`,
      `Cobrado en el año ${soles(r.metas.cobradoAno)} de ${soles(r.metas.metaAnual)}`);
    y += 15;
  }

  // Gráfico mensual
  tituloSeccion('Evolución mensual', 'Cobrado y vendido frente a la meta');
  const etiq = r.meses.map(k => `${MESES_CORTO[Number(k.slice(5)) - 1]}${r.meses.length > 12 || r.meses[0].slice(0, 4) !== r.meses[r.meses.length - 1].slice(0, 4) ? " '" + k.slice(2, 4) : ''}`);
  barras(M, y, W - 2 * M, 54, etiq, [
    { nombre: 'Meta', color: '#d1d5db', valores: r.metas.porMes.map(x => x.meta) },
    { nombre: 'Cobrado', color: GREEN, valores: r.metas.porMes.map(x => x.cobrado) },
    { nombre: 'Vendido', color: GOLD, valores: r.metas.porMes.map(x => x.vendido) },
  ], n => (n >= 1000 ? `${Math.round(n / 1000)}k` : entero(n)));
  y += 58;

  // Conclusiones automáticas
  tituloSeccion('Lectura rápida');
  const mejor = [...r.metas.porMes].sort((a, b) => b.cobrado - a.cobrado)[0];
  const notas: string[] = [];
  notas.push(`Se cobraron ${soles(f.cobrado)} y se vendieron ${soles(f.vendido)} en ${P.cantidad} proyecto(s).`);
  if (r.metas.metaPeriodo > 0) notas.push(r.metas.cumplimiento! >= 100
    ? `Meta cumplida: ${r.metas.cumplimiento}% de ${soles(r.metas.metaPeriodo, 0)}.`
    : `Falta ${soles(Math.max(0, r.metas.metaPeriodo - f.cobrado))} para llegar a la meta del periodo (${r.metas.cumplimiento}%).`);
  if (r.meses.length > 1 && mejor?.cobrado > 0) notas.push(`Mejor mes en cobranza: ${nombreMes(mejor.mes)} con ${soles(mejor.cobrado, 0)}.`);
  if (L.porCanal[0] && L.total) notas.push(`Canal con más leads: ${L.porCanal[0].nombre} (${L.porCanal[0].valor} de ${L.total}).`);
  if (L.atenciones[0] && L.total) notas.push(`Mayor número de atenciones: ${L.atenciones[0].nombre} (${L.atenciones[0].leads} leads, ${L.atenciones[0].ganados} ganados).`);
  if (f.porCobrarVencido > 0) notas.push(`Atención: ${soles(f.porCobrarVencido)} por cobrar con fecha vencida.`);
  if (P.recurrentes.length) notas.push(`${P.recurrentes.length} cliente(s) volvieron a comprar en el periodo.`);
  if (L.motivos[0] && L.perdidos) notas.push(`Principal motivo de pérdida: ${L.motivos[0].nombre} (${L.motivos[0].valor}).`);
  notas.forEach(n => {
    const lineas = d.splitTextToSize(n, W - 2 * M - 8);
    asegurar(lineas.length * 4.2 + 2);
    fill(d, GOLD); d.circle(M + 1.5, y - 1.1, 0.9, 'F');
    font(d, 8.5, 'normal', TXT); d.text(lineas, M + 5, y);
    y += lineas.length * 4.2 + 1.6;
  });

  // ════════════════════════════════════════════════════════════════════════════
  // 3. FINANZAS Y PAGOS
  // ════════════════════════════════════════════════════════════════════════════
  nuevaPagina('Finanzas y pagos');
  tituloSeccion('Resumen financiero', 'Montos en soles');
  const fw = (W - 2 * M - 9) / 4;
  ([
    ['cobrado', GREEN, 'Ingresos cobrados', soles(f.cobrado), `${f.pagos.length} abono(s)`],
    ['ticket', GOLD, 'Base imponible', soles(f.gravadoVendido), `IGV ${soles(f.igvVendido)}`],
    ['alerta', RED, 'Egresos caja chica', soles(f.egresosCaja), `${f.egresosPorCategoria.length} categoría(s)`],
    ['vendido', BLUE, 'Neto (cobrado - egresos)', soles(f.neto), `Pendiente de lo vendido ${soles(f.pendienteVendidos, 0)}`],
  ] as [Icono, string, string, string, string][]).forEach((k, i) => tarjeta(M + i * (fw + 3), y, fw, 26, ...k));
  y += 33;

  tituloSeccion('Cobros por medio de pago');
  y += ranking(M, y, W - 2 * M, f.porMedio, { formato: n => soles(n, 0) }) + 6;

  if (op.secciones.pagos) {
    tituloSeccion('Detalle de pagos recibidos', 'Por fecha real de abono');
    tabla(['Fecha', 'Proyecto', 'Cliente', 'Medio', 'N° op.', 'Registró', 'Monto'],
      f.pagos.map(p => [fechaDMY(p.fecha), corta(p.proyecto, 34), corta(p.cliente, 26), p.medio || (p.estimado ? 'Sin detalle' : '—'), p.operacion || '—', p.usuario || '—', soles(p.monto)]),
      { foot: ['', 'Total cobrado', '', '', '', '', soles(f.cobrado)], derecha: [6], anchos: { 0: 18, 3: 20, 4: 18, 5: 18, 6: 24 } });
  }

  if (op.secciones.caja) {
    tituloSeccion('Caja chica', `Ingresos ${soles(f.ingresosCaja, 0)} · Egresos ${soles(f.egresosCaja, 0)}`);
    if (f.egresosPorCategoria.length) { asegurar(f.egresosPorCategoria.slice(0, 6).length * 7 + 4); y += ranking(M, y, W - 2 * M, f.egresosPorCategoria, { formato: n => soles(n, 0), colores: [RED, ORANGE, VIOLET, '#06b6d4', '#ec4899', MUTED] }) + 5; }
    const movs = f.movimientosCaja.slice().sort((a: any, b: any) => (a.fecha || '').localeCompare(b.fecha || ''));
    tabla(['Fecha', 'Descripción', 'Categoría', 'Tipo', 'Monto'],
      movs.map((m: any) => [fechaDMY(m.fecha || m.created), corta(m.descripcion, 60), m.categoria || '—', m.tipo || '—', soles(m.monto)]),
      { derecha: [4], anchos: { 0: 18, 2: 30, 3: 18, 4: 24 }, colorFila: i => { const m = movs[i]; return m && /egreso|gasto/i.test(m.tipo || '') ? '#b91c1c' : null; } });
  }

  // ════════════════════════════════════════════════════════════════════════════
  // 4. METAS MES A MES
  // ════════════════════════════════════════════════════════════════════════════
  nuevaPagina('Metas y KPIs');
  tituloSeccion('Cumplimiento mensual', 'Meta registrada en Notion vs. lo cobrado');
  tabla(['Mes', 'Meta', 'Cobrado', 'Cumpl.', 'Vendido', 'Proyectos', 'Leads'],
    r.metas.porMes.map(x => [nombreMes(x.mes), x.meta ? soles(x.meta, 0) : '—', soles(x.cobrado, 0), x.cumplimiento === null ? '—' : `${x.cumplimiento}%`, soles(x.vendido, 0), x.proyectos, x.leads]),
    {
      foot: ['Total', soles(r.metas.metaPeriodo, 0), soles(f.cobrado, 0), r.metas.cumplimiento === null ? '—' : `${r.metas.cumplimiento}%`, soles(f.vendido, 0), P.cantidad, L.total],
      derecha: [1, 2, 3, 4, 5, 6],
      colorFila: i => { const c = r.metas.porMes[i]?.cumplimiento; return c === null || c === undefined ? null : c >= 100 ? '#047857' : c < 60 ? '#b91c1c' : null; },
    });

  tituloSeccion('KPIs comerciales', `Comparado con ${r.prev.nombre}`);
  tabla(['Indicador', r.nombre.length > 28 ? 'Periodo' : r.nombre, 'Periodo anterior', 'Variación'],
    [
      ['Cobrado', soles(f.cobrado, 0), soles(r.prev.cobrado, 0), varTxt(f.varCobrado).replace(' vs periodo anterior', '')],
      ['Vendido', soles(f.vendido, 0), soles(r.prev.vendido, 0), varTxt(f.varVendido).replace(' vs periodo anterior', '')],
      ['Proyectos vendidos', P.cantidad, r.prev.proyectos, P.cantidad - r.prev.proyectos >= 0 ? `+${P.cantidad - r.prev.proyectos}` : `${P.cantidad - r.prev.proyectos}`],
      ['Leads recibidos', L.total, r.prev.leads, varTxt(L.varLeads).replace(' vs periodo anterior', '')],
      ['Ticket promedio', soles(f.ticket, 0), r.prev.proyectos ? soles(r.prev.vendido / r.prev.proyectos, 0) : '—', ''],
      ['Tasa de cierre (ganados / cerrados)', L.cierre === null ? '—' : `${L.cierre}%`, '', ''],
      ['Conversión lead a venta', L.conversion === null ? '—' : `${L.conversion}%`, '', ''],
      ['Cotizaciones emitidas', `${L.cotizaciones} · ${soles(L.montoCotizado, 0)}`, '', ''],
      ['Pipeline abierto hoy', `${L.activosHoy} oportunidades`, '', ''],
      ['Clientes que repiten', P.recurrentes.length, '', ''],
    ], { derecha: [1, 2, 3], anchos: { 0: 62 } });

  // ════════════════════════════════════════════════════════════════════════════
  // 5. LEADS Y ATENCIONES
  // ════════════════════════════════════════════════════════════════════════════
  nuevaPagina('Leads y atenciones');
  tituloSeccion('Embudo comercial', `${L.total} leads en el periodo`);
  const maxEmb = Math.max(1, L.embudo[0]?.valor || 1);
  L.embudo.forEach((e, i) => {
    const zona = W - 2 * M - 40 - 34;
    const ancho = Math.max(18, (zona * e.valor) / maxEmb);
    const x = M + 40 + (zona - ancho) / 2;
    fill(d, [BLUE, '#6366f1', VIOLET, GREEN][i]); d.roundedRect(x, y, ancho, 7, 1.5, 1.5, 'F');
    font(d, 8, 'bold', '#ffffff'); d.text(entero(e.valor), x + ancho / 2, y + 4.9, { align: 'center' });
    font(d, 7.5, 'normal', TXT); d.text(e.nombre, M, y + 4.9);
    if (i > 0 && L.embudo[i - 1].valor) { font(d, 6.3, 'normal', MUTED); d.text(`${Math.round((e.valor / L.embudo[i - 1].valor) * 100)}% del anterior`, W - M, y + 4.9, { align: 'right' }); }
    y += 9;
  });
  y += 4;

  const col = (W - 2 * M - 8) / 2;
  const yCanal = y;
  font(d, 9, 'bold', INK); d.text('Por canal', M, y); d.text('Por origen', M + col + 8, y);
  y += 4;
  const h1 = ranking(M, y, col, L.porCanal);
  const h2 = ranking(M + col + 8, y, col, L.porOrigen, { colores: [VIOLET, GREEN, ORANGE, BLUE, MUTED] });
  y = Math.max(yCanal + 4 + h1, yCanal + 4 + h2) + 8;

  tituloSeccion('Atenciones por persona', 'Leads del periodo según quién los atendió', L.atenciones.length || 1);
  tabla(['Atendido por', 'Leads', 'Ganados', 'Perdidos', 'En curso', 'Efectividad'],
    L.atenciones.map(a => [a.nombre, a.leads, a.ganados, a.perdidos, a.abiertos, a.ganados + a.perdidos ? `${Math.round((a.ganados / (a.ganados + a.perdidos)) * 100)}%` : '—']),
    { derecha: [1, 2, 3, 4, 5] });

  tituloSeccion('Estado actual de los leads del periodo', undefined, L.porEstado.length || 1);
  tabla(['Estado', 'Cantidad', '%'], L.porEstado.map(e => [e.nombre, e.valor, `${Math.round((e.valor / Math.max(1, L.total)) * 100)}%`]), { derecha: [1, 2] });

  if (L.perdidos) {
    tituloSeccion('Motivos de pérdida', undefined, L.motivos.length);
    tabla(['Motivo', 'Leads', '%'], L.motivos.map(e => [e.nombre, e.valor, `${Math.round((e.valor / Math.max(1, L.perdidos)) * 100)}%`]), { derecha: [1, 2] });
  }

  // ════════════════════════════════════════════════════════════════════════════
  // 6. PROYECTOS
  // ════════════════════════════════════════════════════════════════════════════
  if (op.secciones.proyectos) {
    nuevaPagina('Proyectos');
    tituloSeccion('Proyectos vendidos', `${P.cantidad} proyecto(s) · ${soles(f.vendido)}`);
    const yEst = y;
    font(d, 9, 'bold', INK); d.text('Producción', M, y); d.text('Estado de pago', M + col + 8, y);
    y += 4;
    const a1 = ranking(M, y, col, P.estadoProd, { colores: [GREEN, BLUE, VIOLET, ORANGE, MUTED] });
    const a2 = ranking(M + col + 8, y, col, P.estadoPago, { colores: [GREEN, GOLD, RED, MUTED] });
    y = Math.max(yEst + 4 + a1, yEst + 4 + a2) + 8;

    tabla(['Venta', 'Proyecto', 'Cliente', 'Total', 'Pagado', 'Pendiente', 'Producción'],
      P.vendidos.map((p: any) => [fechaDMY(p.fecha_inicio || p.pagos?.[0]?.fecha || p.fecha_cobro || p.created_time), corta(p.proyecto, 36), corta(p.cliente, 24), soles(p.total || 0, 0), soles(p.monto_pagado || 0, 0), soles(Math.max(0, p.monto_pendiente || 0), 0), p.estado_prod === 'Hecho' ? 'Entregado' : (p.estado_prod || '—')]),
      {
        foot: ['', 'Total', '', soles(f.vendido, 0), soles(P.vendidos.reduce((a: number, p: any) => a + (p.monto_pagado || 0), 0), 0), soles(f.pendienteVendidos, 0), ''],
        derecha: [3, 4, 5], anchos: { 0: 17, 3: 20, 4: 20, 5: 20, 6: 21 },
      });

    tituloSeccion('Clientes del periodo', 'Ordenados por monto vendido', Math.min(15, P.topClientes.length) || 1);
    const rec = new Set(P.recurrentes.map(c => c.nombre));
    tabla(['Cliente', 'Proyectos', 'Monto', 'Tipo'],
      P.topClientes.slice(0, 15).map(c => [c.nombre, c.proyectos, soles(c.monto, 0), rec.has(c.nombre) ? 'Recurrente' : 'Nuevo']),
      { derecha: [1, 2], colorFila: i => (rec.has(P.topClientes[i]?.nombre) ? '#047857' : null) });
  }

  // ════════════════════════════════════════════════════════════════════════════
  // 7. COBRANZA Y CAMPAÑAS
  // ════════════════════════════════════════════════════════════════════════════
  if (op.secciones.cobranza || op.secciones.campanas) nuevaPagina('Cobranza y campañas');
  if (op.secciones.cobranza) {
    tituloSeccion('Cuentas por cobrar', `Al ${fechaDMY(r.generado)} · ${soles(f.porCobrarTotal)}`);
    tabla(['Venta', 'Proyecto', 'Cliente', 'Total', 'Pendiente', 'Entrega', 'Situación'],
      P.porCobrar.map((p: any) => [fechaDMY(p.venta), corta(p.proyecto, 34), corta(p.cliente, 22), soles(p.total || 0, 0), soles(p.monto_pendiente, 0), p.fecha_entrega ? fechaDMY(p.fecha_entrega) : '—',
        p.alerta_pago === 'vencido' ? 'Vencido' : p.alerta_pago === 'urgente' ? 'Urgente' : p.alerta_pago === 'proximo' ? 'Próximo' : 'Al día']),
      {
        foot: ['', 'Total por cobrar', '', '', soles(f.porCobrarTotal, 0), '', ''],
        derecha: [3, 4], anchos: { 0: 17, 3: 20, 4: 20, 5: 18, 6: 18 },
        colorFila: i => (P.porCobrar[i]?.alerta_pago === 'vencido' ? '#b91c1c' : P.porCobrar[i]?.alerta_pago === 'urgente' ? '#c2410c' : null),
      });
  }
  if (op.secciones.campanas) {
    const C = r.campanas;
    tituloSeccion('Campañas activas en el periodo', C.lista.length ? `Inversión ${soles(C.gastado, 0)} · ${C.leads} leads · ${C.ganados} ventas` : undefined, C.lista.length || 1);
    tabla(['Campaña', 'Canal', 'Estado', 'Gastado', 'Leads', 'Ventas', 'CPL', 'ROAS'],
      C.lista.map((c: any) => [corta(c.nombre, 34), c.canal || '—', c.estado || '—', soles(c.gastado || 0, 0), c.leads ?? 0, c.ganados ?? 0, c.cpl != null ? soles(c.cpl, 0) : '—', c.roas != null ? `${c.roas}x` : '—']),
      { derecha: [3, 4, 5, 6, 7] });
  }

  // ════════════════════════════════════════════════════════════════════════════
  // Cabecera y pie en las páginas interiores
  // ════════════════════════════════════════════════════════════════════════════
  const total = d.getNumberOfPages();
  let tituloVigente = '';
  for (let i = 2; i <= total; i++) {
    d.setPage(i);
    tituloVigente = titulos[i] || tituloVigente;
    fill(d, INK); d.rect(0, 0, W, 20, 'F');
    fill(d, GOLD); d.rect(0, 20, W, 1.1, 'F');
    alpha(d, 0.9); d.triangle(W, 0, W, 20, W - 26, 0, 'F'); alpha(d, 1);
    if (logo) { const lw = 34; d.addImage(logo.data, 'PNG', M, 10 - ((logo.h / logo.w) * lw) / 2, lw, (logo.h / logo.w) * lw); }
    font(d, 11, 'bold', '#ffffff'); d.text(tituloVigente, W - 32, 9.5, { align: 'right' });
    font(d, 7.2, 'normal', '#cfcfcf'); d.text(`Reporte de gestión · ${r.nombre}`, W - 32, 14.5, { align: 'right' });
    // Pie
    draw(d, LINE); d.setLineWidth(0.2); d.line(M, H - 12, W - M, H - 12);
    if (iconoApp) d.addImage(iconoApp.data, 'PNG', M, H - 10, 4.2, 4.2);
    font(d, 6.8, 'normal', MUTED);
    d.text(`IdyOS · Idealo Films · Uso interno · Emitido el ${fechaDMY(r.generado)} por ${corta(op.generadoPor || 'IdyOS', 30)}`, M + 6, H - 7);
    font(d, 7, 'bold', INK); d.text(`${i} / ${total}`, W - M, H - 7, { align: 'right' });
  }

  d.setProperties({ title: `Reporte de gestión · ${r.nombre}`, author: 'Idealo Films', creator: 'IdyOS', subject: 'Reporte para el área administrativa' });
  return d.output('blob');
}
