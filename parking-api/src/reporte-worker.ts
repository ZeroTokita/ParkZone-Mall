import { parentPort, workerData } from "node:worker_threads";
import type { ParametrosReporte, ReporteA } from "./reporte";

function crearAleatorio(nombreSistema: string): () => number {
  let s = 2166136261;
  for (const c of nombreSistema) {
    s ^= c.codePointAt(0)!;
    s = Math.imul(s, 16777619);
  }
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function simularDemanda({ nombreSistema, n, cupos }: ParametrosReporte): ReporteA {
  const r = crearAleatorio(nombreSistema);
  const recursos = cupos.map(({ id }) => ({
    id,
    solicitadas: 0,
    atendidas: 0,
    rechazadas: 0,
    diasSobredemanda: 0,
  }));

  for (let dia = 0; dia < n; dia++) {
    for (let i = 0; i < cupos.length; i++) {
      const k = Math.floor(r() * 8);
      let demanda = 0;
      for (let solicitud = 0; solicitud < k; solicitud++) {
        demanda += 1 + Math.floor(r() * 6);
      }

      const atendidas = Math.min(demanda, cupos[i].cupo);
      const recurso = recursos[i];
      recurso.solicitadas += demanda;
      recurso.atendidas += atendidas;
      recurso.rechazadas += demanda - atendidas;
      if (demanda > atendidas) {
        recurso.diasSobredemanda++;
      }
    }
  }

  return { registros: n, recursos };
}

if (!parentPort) {
  throw new Error("El reporte debe ejecutarse en un worker");
}

parentPort.postMessage(simularDemanda(workerData as ParametrosReporte));
