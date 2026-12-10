import path from "node:path";
import { Worker } from "node:worker_threads";
import { NOMBRE_SISTEMA, RECURSOS_TARJETA } from "../../config/sistema";

export const DIAS_POR_DEFECTO = 25_000_000;

// Cada recurso puede recibir hasta 7 solicitudes de 6 unidades por día.
export const MAX_DIAS = Math.floor(Number.MAX_SAFE_INTEGER / 42);

export interface ParametrosReporte {
  nombreSistema: string;
  n: number;
  cupos: ReadonlyArray<{ id: string; cupo: number }>;
}

export interface ReporteA {
  registros: number;
  recursos: Array<{
    id: string;
    solicitadas: number;
    atendidas: number;
    rechazadas: number;
    diasSobredemanda: number;
  }>;
}

export function ejecutarReporte(n: number, signal: AbortSignal): Promise<ReporteA> {
  return new Promise((resolve, reject) => {
    const extension = path.extname(__filename);
    const workerData: ParametrosReporte = {
      nombreSistema: NOMBRE_SISTEMA,
      n,
      cupos: RECURSOS_TARJETA,
    };
    const worker = new Worker(path.join(__dirname, `reporte-worker${extension}`), {
      workerData,
      ...(extension === ".ts" && { execArgv: ["--require", require.resolve("tsx/cjs")] }),
    });

    const cancelar = () => {
      void worker.terminate();
      reject(signal.reason);
    };

    worker.once("message", (reporte: ReporteA) => resolve(reporte));
    worker.once("error", reject);
    worker.once("exit", (codigo) => {
      signal.removeEventListener("abort", cancelar);
      reject(new Error(`El worker del reporte finalizó sin resultado (código ${codigo})`));
    });

    signal.addEventListener("abort", cancelar, { once: true });
    if (signal.aborted) cancelar();
  });
}
