// lib/reporte.ts
// Cálculo del "Reporte de gestión" (PDF para el área administrativa).
//
// Reúne en un solo objeto lo que se necesita para KPIs, metas y avance de
// Idealo en un periodo (un mes, varios meses o un año):
//   · Finanzas: cobrado (por fecha real de cada abono), vendido, IGV, por cobrar,
//     medios de pago y caja chica.
//   · Metas: meta del periodo vs. cobrado, mes a mes.
//   · Leads y atenciones: nuevos, por canal / origen / estado, quién los atendió,
//     cierre, motivos de pérdida.
//   · Proyectos: vendidos, estado de producción y de pago, clientes que repiten.
//   · Campañas y comparación con el periodo anterior de igual duración.
//
// Mismas reglas que el Dashboard (lib/pagos.ts, fecha de venta = inicio del
// proyecto o primer pago), para que los números coincidan.

import { cobradoPorMes, type PagoProyecto } from '@/lib/pagos';
import { mesLima, hoyLima } from '@/lib/utils';

export const MESES_LARGO = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Setiembre', 'Octubre', 'Noviembre', 'Diciembre'];
export const MESES_CORTO = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Set', 'Oct', 'Nov', 'Dic'];

export interface Rango { desde: string; hasta: string } // YYYY-MM inclusive

export interface DatosReporte {
  proyectos: any[];     // /api/notion/contabilidad-proyectos?incluir_pagados=1
  leads: any[];         // /api/notion/pipeline?solo_activos=false
  metas: any[];         // /api/notion/metas
  caja: any[];          // /api/notion/caja
  campanas: any[];      // /api/notion/campanas
  cotizaciones: any[];  // /api/notion/cotizaciones
}

// ── Meses ─────────────────────────────────────────────────────────────────────
export function clave(ano: number, mes: number) { return `${ano}-${String(mes).padStart(2, '0')}`; }
export function sumarMes(k: string, delta: number) {
  const [y, m] = k.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return clave(d.getUTCFullYear(), d.getUTCMonth() + 1);
}
export function mesesDe(r: Rango): string[] {
  const out: string[] = [];
  let k = r.desde <= r.hasta ? r.desde : r.hasta;
  const fin = r.desde <= r.hasta ? r.hasta : r.desde;
  while (k <= fin && out.length < 60) { out.push(k); k = sumarMes(k, 1); }
  return out;
}
export function nombreMes(k: string, corto = false) {
  const [y, m] = k.split('-').map(Number);
  return `${(corto ? MESES_CORTO : MESES_LARGO)[m - 1]}${corto ? ' ' + String(y).slice(2) : ' ' + y}`;
}
export function nombreRango(r: Rango): string {
  const ms = mesesDe(r);
  if (ms.length === 1) return nombreMes(ms[0]);
  const [y1, m1] = ms[0].split('-').map(Number);
  const [y2, m2] = ms[ms.length - 1].split('-').map(Number);
  if (y1 === y2 && m1 === 1 && m2 === 12) return `Año ${y1}`;
  return `${MESES_LARGO[m1 - 1]} ${y1 === y2 ? '' : y1 + ' '}– ${MESES_LARGO[m2 - 1]} ${y2}`.replace(/\s+/g, ' ');
}

// ── Helpers ───────────────────────────────────────────────────────────────────
const suma = <T,>(xs: T[], f: (x: T) => number) => xs.reduce((a, x) => a + (Number(f(x)) || 0), 0);
const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : null);
const variacion = (actual: number, previo: number) => (previo > 0 ? Math.round(((actual - previo) / previo) * 100) : null);
function contar<T>(xs: T[], f: (x: T) => string) {
  const m: Record<string, number> = {};
  xs.forEach(x => { const k = (f(x) || '').trim() || 'Sin dato'; m[k] = (m[k] || 0) + 1; });
  return Object.entries(m).map(([nombre, valor]) => ({ nombre, valor })).sort((a, b) => b.valor - a.valor);
}

export const fechaVenta = (p: any) => (p.fecha_inicio || p.pagos?.[0]?.fecha || p.fecha_cobro || p.created_time || '').slice(0, 10);
const fechaLead = (l: any) => l.fecha_contactado || l.created_time;
const atendidoPor = (l: any) => l.atendido_por || l.persona_contactado?.map((p: any) => p.name).filter(Boolean).join(', ') || '';
const esEgreso = (m: any) => (m.tipo || '').toLowerCase().startsWith('egreso') || (m.tipo || '').toLowerCase().includes('gasto');

// ── Cálculo ───────────────────────────────────────────────────────────────────
export function calcularReporte(d: DatosReporte, r: Rango) {
  const meses = mesesDe(r);
  const enRango = (k: string | null | undefined) => !!k && meses.includes(k);

  // Periodo anterior de igual duración (para comparar)
  const prevR: Rango = { desde: sumarMes(meses[0], -meses.length), hasta: sumarMes(meses[0], -1) };
  const mesesPrev = mesesDe(prevR);
  const enPrev = (k: string | null | undefined) => !!k && mesesPrev.includes(k);

  // ── Pagos (abonos por fecha real)
  const pagosTodos: PagoProyecto[] = d.proyectos.flatMap((p: any) => p.pagos || []);
  const cobradoMes = cobradoPorMes(pagosTodos);
  const pagos = pagosTodos.filter(p => enRango(mesLima(p.fecha))).sort((a, b) => a.fecha.localeCompare(b.fecha));
  const cobrado = suma(pagos, p => p.monto);
  const cobradoPrev = suma(mesesPrev, k => cobradoMes[k] || 0);
  const porMedio = (() => {
    const m: Record<string, number> = {};
    pagos.forEach(p => { const k = p.medio || (p.estimado ? 'Sin detalle' : 'No indicado'); m[k] = (m[k] || 0) + p.monto; });
    return Object.entries(m).map(([nombre, valor]) => ({ nombre, valor })).sort((a, b) => b.valor - a.valor);
  })();

  // ── Proyectos vendidos (ganados por fecha de venta)
  const vendidos = d.proyectos.filter((p: any) => enRango(mesLima(fechaVenta(p))))
    .sort((a: any, b: any) => fechaVenta(a).localeCompare(fechaVenta(b)));
  const vendidosPrev = d.proyectos.filter((p: any) => enPrev(mesLima(fechaVenta(p))));
  const vendido = suma(vendidos, (p: any) => p.total);
  const vendidoPrev = suma(vendidosPrev, (p: any) => p.total);
  const igvVendido = suma(vendidos, (p: any) => p.igv ?? (p.total ? p.total - p.total / 1.18 : 0));
  const gravadoVendido = suma(vendidos, (p: any) => p.gravado ?? (p.total ? p.total / 1.18 : 0));
  const pendienteVendidos = suma(vendidos, (p: any) => Math.max(0, p.monto_pendiente || 0));
  const ticket = vendidos.length ? vendido / vendidos.length : 0;

  // Cuentas por cobrar (foto de hoy, todos los proyectos)
  const porCobrar = d.proyectos
    .filter((p: any) => (p.monto_pendiente || 0) > 0.5)
    .map((p: any) => ({ ...p, venta: fechaVenta(p) }))
    .sort((a: any, b: any) => (b.monto_pendiente || 0) - (a.monto_pendiente || 0));
  const porCobrarTotal = suma(porCobrar, (p: any) => p.monto_pendiente);
  const porCobrarVencido = suma(porCobrar.filter((p: any) => p.alerta_pago === 'vencido'), (p: any) => p.monto_pendiente);

  // Producción y pago de lo vendido
  const estadoProd = contar(vendidos, (p: any) => p.estado_prod === 'Hecho' ? 'Entregado' : (p.estado_prod || 'Sin iniciar'));
  const estadoPago = contar(vendidos, (p: any) => p.estado_pago || '');
  const entregados = vendidos.filter((p: any) => p.estado_prod === 'Hecho').length;

  // Clientes: top por monto y recurrentes (tenían proyectos antes del periodo)
  const nombreCliente = (p: any) => (p.cliente || p.proyecto || 'Sin nombre').trim();
  const topClientes = (() => {
    const m: Record<string, { nombre: string; monto: number; proyectos: number }> = {};
    vendidos.forEach((p: any) => {
      const k = nombreCliente(p).toLowerCase();
      m[k] = m[k] || { nombre: nombreCliente(p), monto: 0, proyectos: 0 };
      m[k].monto += p.total || 0; m[k].proyectos++;
    });
    return Object.values(m).sort((a, b) => b.monto - a.monto);
  })();
  const antes = new Set(d.proyectos.filter((p: any) => (mesLima(fechaVenta(p)) || '') < meses[0]).map((p: any) => nombreCliente(p).toLowerCase()));
  const recurrentes = topClientes.filter(c => antes.has(c.nombre.toLowerCase()));

  // ── Metas
  const metaDe = (k: string) => {
    const [y, m] = k.split('-').map(Number);
    return d.metas.find((x: any) => x.ano === y && x.mes_numero === m)?.meta_mensual || 0;
  };
  const porMes = meses.map(k => {
    const vend = d.proyectos.filter((p: any) => mesLima(fechaVenta(p)) === k);
    const lds = d.leads.filter((l: any) => mesLima(fechaLead(l)) === k);
    const meta = metaDe(k);
    const cob = cobradoMes[k] || 0;
    return {
      mes: k, meta, cobrado: cob, vendido: suma(vend, (p: any) => p.total),
      proyectos: vend.length, leads: lds.length, cumplimiento: pct(cob, meta),
    };
  });
  const metaPeriodo = suma(porMes, x => x.meta);
  const anos = Array.from(new Set(meses.map(k => Number(k.slice(0, 4)))));
  const metaAnual = anos.length === 1
    ? (d.metas.find((x: any) => x.ano === anos[0] && x.mes_numero === 1)?.meta_anual
      || suma(d.metas.filter((x: any) => x.ano === anos[0]), (x: any) => x.meta_mensual))
    : 0;
  const cobradoAno = anos.length === 1 ? suma(Object.entries(cobradoMes).filter(([k]) => k.startsWith(`${anos[0]}-`) && k <= meses[meses.length - 1]), ([, v]) => v) : 0;
  const mesesConMeta = porMes.filter(x => x.meta > 0);
  const mesesCumplidos = mesesConMeta.filter(x => x.cobrado >= x.meta).length;

  // ── Leads y atenciones
  const leads = d.leads.filter((l: any) => enRango(mesLima(fechaLead(l))));
  const leadsPrev = d.leads.filter((l: any) => enPrev(mesLima(fechaLead(l))));
  const ganadosLeads = leads.filter((l: any) => l.estado_lead === 'GANADO').length;
  const perdidos = leads.filter((l: any) => l.estado_lead === 'PERDIDO');
  const abiertos = leads.filter((l: any) => !['GANADO', 'PERDIDO'].includes(l.estado_lead));
  const cierre = pct(vendidos.length, vendidos.length + perdidos.length);
  const conversion = pct(ganadosLeads, leads.length);
  const atenciones = (() => {
    const m: Record<string, { nombre: string; leads: number; ganados: number; perdidos: number; abiertos: number }> = {};
    leads.forEach((l: any) => {
      const k = atendidoPor(l) || 'Sin asignar';
      m[k] = m[k] || { nombre: k, leads: 0, ganados: 0, perdidos: 0, abiertos: 0 };
      m[k].leads++;
      if (l.estado_lead === 'GANADO') m[k].ganados++;
      else if (l.estado_lead === 'PERDIDO') m[k].perdidos++;
      else m[k].abiertos++;
    });
    return Object.values(m).sort((a, b) => b.leads - a.leads);
  })();
  const embudo = [
    { nombre: 'Leads recibidos', valor: leads.length },
    { nombre: 'Contactados', valor: leads.filter((l: any) => l.estado_lead !== 'NUEVO LEAD').length },
    { nombre: 'Cotización enviada', valor: leads.filter((l: any) => ['COTIZACION ENVIADA', 'Negociacion', 'GANADO'].includes(l.estado_lead)).length },
    { nombre: 'Ganados', valor: ganadosLeads },
  ];
  const cotsPeriodo = d.cotizaciones.filter((c: any) => c.url_pdf && enRango(mesLima(c.fecha_emision)));

  // Pipeline abierto hoy (foto): oportunidades activas y su valor cotizado
  const activosHoy = d.leads.filter((l: any) => !['GANADO', 'PERDIDO'].includes(l.estado_lead));
  const valorPipeline = suma(activosHoy, (l: any) => l.total || 0);

  // ── Caja chica
  const movs = d.caja.filter((m: any) => enRango(mesLima(m.fecha || m.created)));
  const egresos = movs.filter(esEgreso);
  const ingresosCaja = movs.filter(m => !esEgreso(m));
  const egresosTotal = suma(egresos, (m: any) => m.monto);
  const egresosPorCategoria = (() => {
    const m: Record<string, number> = {};
    egresos.forEach((x: any) => { const k = x.categoria || 'Sin categoría'; m[k] = (m[k] || 0) + (x.monto || 0); });
    return Object.entries(m).map(([nombre, valor]) => ({ nombre, valor })).sort((a, b) => b.valor - a.valor);
  })();

  // ── Campañas que corrieron en el periodo
  const ini = `${meses[0]}-01`, fin = `${meses[meses.length - 1]}-31`;
  const campanas = d.campanas.filter((c: any) => {
    const a = (c.fecha_inicio || c.created_time || '').slice(0, 10);
    const b = (c.fecha_fin || hoyLima()).slice(0, 10);
    return a && a <= fin && b >= ini;
  });

  return {
    rango: r, meses, nombre: nombreRango(r), generado: hoyLima(),
    prev: { nombre: nombreRango(prevR), cobrado: cobradoPrev, vendido: vendidoPrev, proyectos: vendidosPrev.length, leads: leadsPrev.length },
    finanzas: {
      cobrado, vendido, igvVendido, gravadoVendido, pendienteVendidos, ticket,
      porCobrarTotal, porCobrarVencido, porMedio, pagos,
      varCobrado: variacion(cobrado, cobradoPrev), varVendido: variacion(vendido, vendidoPrev),
      egresosCaja: egresosTotal, ingresosCaja: suma(ingresosCaja, (m: any) => m.monto),
      egresosPorCategoria, movimientosCaja: movs, neto: cobrado - egresosTotal,
    },
    metas: { porMes, metaPeriodo, cumplimiento: pct(cobrado, metaPeriodo), metaAnual, cobradoAno, pctAnual: pct(cobradoAno, metaAnual), mesesConMeta: mesesConMeta.length, mesesCumplidos },
    leads: {
      total: leads.length, varLeads: variacion(leads.length, leadsPrev.length),
      ganados: ganadosLeads, perdidos: perdidos.length, abiertos: abiertos.length,
      cierre, conversion, embudo,
      porCanal: contar(leads, (l: any) => l.canal), porOrigen: contar(leads, (l: any) => l.origen),
      porEstado: contar(leads, (l: any) => l.estado_lead), motivos: contar(perdidos, (l: any) => l.motivo_perdida),
      atenciones, cotizaciones: cotsPeriodo.length, montoCotizado: suma(cotsPeriodo, (c: any) => c.monto_total),
      activosHoy: activosHoy.length, valorPipeline,
    },
    proyectos: { vendidos, cantidad: vendidos.length, entregados, estadoProd, estadoPago, topClientes, recurrentes, porCobrar },
    campanas: {
      lista: campanas,
      gastado: suma(campanas, (c: any) => c.gastado), leads: suma(campanas, (c: any) => c.leads),
      ganados: suma(campanas, (c: any) => c.ganados), ingresos: suma(campanas, (c: any) => c.ingresos),
    },
  };
}

export type Reporte = ReturnType<typeof calcularReporte>;
