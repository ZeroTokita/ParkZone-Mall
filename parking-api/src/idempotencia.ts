
import type {
  Reserva,
  SolicitudReserva,
} from "./grpc-client";

export interface RegistroIdempotencia {
  huella: string;
  estado: "en-curso" | "completada" | "pendiente";
  resultado?: Reserva;
}

export const registros = new Map<
  string,
  RegistroIdempotencia
>();

export function generarHuella(
  datos: SolicitudReserva
): string {
  return JSON.stringify([
    datos.zona,
    datos.horas,
    datos.solicitante,
    datos.placa,
  ]);
}
