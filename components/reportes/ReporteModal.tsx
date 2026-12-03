'use client';

// Ventana para generar el "Reporte de gestión" en PDF (área administrativa):
// eliges un mes, un rango de meses o un año, qué secciones incluir, y se
// descarga o se abre el PDF con portada, KPIs, metas, pagos, leads, atenciones,
// proyectos, cobranza y campañas.

import { useMemo, useState } from 'react';
import { X, FileDown, Eye, Loader2, CalendarDays, CalendarRange, Calendar } from 'lucide-react';
import Selector from '@/components/ui/Selector';
import { useNotify } from '@/components/ui/Feedback';
import { calcularReporte, clave, nombreRango, mesesDe, MESES_LARGO, type Rango } from '@/lib/reporte';
import { hoyLima } from '@/lib/utils';

type Modo = 'mes' | 'rango' | 'ano';
const SECCIONES = [
  { k: 'pagos', t: 'Detalle de pagos' },
  { k: 'proyectos', t: 'Proyectos y clientes' },
  { k: 'cobranza', t: 'Cuentas por cobrar' },
  { k: 'caja', t: 'Caja chica' },
  { k: 'campanas', t: 'Campañas' },
] as const;
type ClaveSeccion = typeof SECCIONES[number]['k'];

async function json(url: string) {
  const r = await fetch(url);
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || `No se pudo leer ${url}`);
  return d;
}

export default function ReporteModal({ onClose, generadoPor, mesInicial }: {
  onClose: () => void; generadoPor: string; mesInicial?: string;
}) {
  const notify = useNotify();
  const hoy = hoyLima().slice(0, 7);
  const anoActual = Number(hoy.slice(0, 4));
  const [modo, setModo] = useState<Modo>('mes');
  const [mes, setMes] = useState(mesInicial || hoy);
  const [desde, setDesde] = useState(clave(anoActual, 1));
  const [hasta, setHasta] = useState(mesInicial || hoy);
  const [ano, setAno] = useState(String(anoActual));
  const [secciones, setSecciones] = useState<Record<ClaveSeccion, boolean>>({ pagos: true, proyectos: true, cobranza: true, caja: true, campanas: true });
  const [trabajando, setTrabajando] = useState<'' | 'descargar' | 'abrir'>('');
  const [paso, setPaso] = useState('');

  // Opciones de meses (últimos 4 años)
  const opcionesMes = useMemo(() => {
    const out: { v: string; t: string }[] = [];
    for (let y = anoActual; y >= anoActual - 3; y--)
      for (let m = 12; m >= 1; m--) { const k = clave(y, m); if (k <= hoy) out.push({ v: k, t: `${MESES_LARGO[m - 1]} ${y}` }); }
    return out;
  }, [anoActual, hoy]);
  const anos = useMemo(() => Array.from({ length: 4 }, (_, i) => String(anoActual - i)), [anoActual]);

  const rango: Rango = modo === 'mes' ? { desde: mes, hasta: mes }
    : modo === 'ano' ? { desde: `${ano}-01`, hasta: ano === String(anoActual) ? hoy : `${ano}-12` }
    : desde <= hasta ? { desde, hasta } : { desde: hasta, hasta: desde };
  const nMeses = mesesDe(rango).length;

  async function generar(accion: 'descargar' | 'abrir') {
    if (trabajando) return;
    setTrabajando(accion);
    try {
      setPaso('Leyendo pagos, proyectos y leads…');
      const [cont, pipe, metas, caja, camp, cots] = await Promise.all([
        json('/api/notion/contabilidad-proyectos?incluir_pagados=1'),
        json('/api/notion/pipeline?solo_activos=false'),
        json('/api/notion/metas'),
        json('/api/notion/caja').catch(() => ({ movimientos: [] })),
        json('/api/notion/campanas').catch(() => ({ campanas: [] })),
        json('/api/notion/cotizaciones').catch(() => ({ cotizaciones: [] })),
      ]);
      setPaso('Calculando indicadores…');
      const reporte = calcularReporte({
        proyectos: cont.proyectos || [], leads: pipe.leads || [], metas: metas.metas || [],
        caja: caja.movimientos || [], campanas: camp.campanas || [], cotizaciones: cots.cotizaciones || [],
      }, rango);
      setPaso('Armando el PDF…');
      const { generarReportePdf } = await import('@/lib/reporte-pdf');
      const blob = await generarReportePdf(reporte, { generadoPor, secciones });
      const url = URL.createObjectURL(blob);
      if (accion === 'abrir') window.open(url, '_blank');
      else {
        const a = document.createElement('a');
        a.href = url;
        a.download = `Reporte-Idealo-${rango.desde}${rango.hasta !== rango.desde ? '_a_' + rango.hasta : ''}.pdf`;
        a.click();
        notify.success('Reporte descargado');
      }
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (e: any) {
      notify.error(e.message || 'No se pudo generar el reporte');
    } finally { setTrabajando(''); setPaso(''); }
  }

  const MODOS: { k: Modo; t: string; i: typeof Calendar }[] = [
    { k: 'mes', t: 'Un mes', i: Calendar },
    { k: 'rango', t: 'Varios meses', i: CalendarRange },
    { k: 'ano', t: 'Año', i: CalendarDays },
  ];
  const sel = 'w-full text-sm border border-gray-200 dark:border-white/10 rounded-xl px-3 py-2 bg-white dark:bg-white/5 text-gray-800 dark:text-gray-100';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4"
      onClick={e => { if (e.target === e.currentTarget && !trabajando) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="reporte-titulo"
        className="bg-white dark:bg-[#17181b] rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
        {/* Cabecera con la marca */}
        <div className="relative bg-[#111] px-5 py-4 overflow-hidden">
          <div className="absolute -right-6 -top-6 w-24 h-24 bg-[#ffc500] rotate-45" />
          <p className="text-[11px] font-bold tracking-wider text-[#ffc500]">ÁREA ADMINISTRATIVA</p>
          <h2 id="reporte-titulo" className="text-lg font-bold text-white">Reporte de gestión en PDF</h2>
          <p className="text-xs text-gray-400 mt-0.5">Pagos, leads, proyectos, atenciones, metas y KPIs</p>
          <button onClick={onClose} disabled={!!trabajando} aria-label="Cerrar"
            className="absolute right-3 top-3 p-1.5 rounded-lg text-gray-800 hover:bg-black/10 disabled:opacity-40">
            <X size={16} />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Tipo de periodo */}
          <div className="grid grid-cols-3 gap-2">
            {MODOS.map(m => (
              <button key={m.k} onClick={() => setModo(m.k)}
                className={`flex flex-col items-center gap-1 py-2.5 rounded-xl border text-xs font-semibold transition-colors
                  ${modo === m.k ? 'border-[#ffc500] bg-[#fff8db] text-gray-900 dark:bg-[#ffc500]/15 dark:text-white' : 'border-gray-200 dark:border-white/10 text-gray-500 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-white/5'}`}>
                <m.i size={16} /> {m.t}
              </button>
            ))}
          </div>

          {/* Selección del periodo */}
          {modo === 'mes' && (
            <label className="block text-xs font-semibold text-gray-500 dark:text-gray-400">Mes
              <Selector value={mes} onChange={e => setMes(e.target.value)} className={`${sel} mt-1`}>
                {opcionesMes.map(o => <option key={o.v} value={o.v}>{o.t}</option>)}
              </Selector>
            </label>
          )}
          {modo === 'rango' && (
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-xs font-semibold text-gray-500 dark:text-gray-400">Desde
                <Selector value={desde} onChange={e => setDesde(e.target.value)} className={`${sel} mt-1`}>
                  {opcionesMes.map(o => <option key={o.v} value={o.v}>{o.t}</option>)}
                </Selector>
              </label>
              <label className="block text-xs font-semibold text-gray-500 dark:text-gray-400">Hasta
                <Selector value={hasta} onChange={e => setHasta(e.target.value)} className={`${sel} mt-1`}>
                  {opcionesMes.map(o => <option key={o.v} value={o.v}>{o.t}</option>)}
                </Selector>
              </label>
            </div>
          )}
          {modo === 'ano' && (
            <label className="block text-xs font-semibold text-gray-500 dark:text-gray-400">Año
              <Selector value={ano} onChange={e => setAno(e.target.value)} className={`${sel} mt-1`}>
                {anos.map(a => <option key={a} value={a}>{a}{a === String(anoActual) ? ' (hasta hoy)' : ''}</option>)}
              </Selector>
            </label>
          )}
          <p className="text-xs text-gray-500 dark:text-gray-400">
            Periodo: <strong className="text-gray-800 dark:text-gray-100">{nombreRango(rango)}</strong> · {nMeses} {nMeses === 1 ? 'mes' : 'meses'}
          </p>

          {/* Secciones */}
          <div>
            <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 mb-1.5">Incluir además del resumen, metas y leads</p>
            <div className="flex flex-wrap gap-1.5">
              {SECCIONES.map(s => (
                <button key={s.k} onClick={() => setSecciones(x => ({ ...x, [s.k]: !x[s.k] }))}
                  className={`text-xs px-2.5 py-1 rounded-full border transition-colors
                    ${secciones[s.k] ? 'bg-gray-900 text-white border-gray-900 dark:bg-white dark:text-gray-900 dark:border-white' : 'border-gray-200 dark:border-white/10 text-gray-500 dark:text-gray-400'}`}>
                  {s.t}
                </button>
              ))}
            </div>
          </div>

          {paso && <p className="flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400"><Loader2 size={13} className="animate-spin" /> {paso}</p>}

          <div className="flex gap-2 pt-1">
            <button onClick={() => generar('abrir')} disabled={!!trabajando}
              className="flex-1 flex items-center justify-center gap-1.5 text-sm font-semibold py-2.5 rounded-xl border border-gray-200 dark:border-white/10 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-white/5 disabled:opacity-50">
              {trabajando === 'abrir' ? <Loader2 size={15} className="animate-spin" /> : <Eye size={15} />} Ver
            </button>
            <button onClick={() => generar('descargar')} disabled={!!trabajando}
              className="flex-[2] flex items-center justify-center gap-1.5 text-sm font-bold py-2.5 rounded-xl bg-[#ffc500] hover:bg-[#f0b800] text-gray-900 disabled:opacity-50">
              {trabajando === 'descargar' ? <Loader2 size={15} className="animate-spin" /> : <FileDown size={15} />} Descargar PDF
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
