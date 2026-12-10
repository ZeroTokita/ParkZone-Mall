
import type { SolicitudReserva } from "./grpc-client";

export function validarDatos(
  datos: unknown
): datos is SolicitudReserva {
  if (
    typeof datos !== "object" ||
    datos === null ||
    Array.isArray(datos)
  ) {
    return false;
  }

  const d = datos as Record<string, unknown>;

  return (
    typeof d.zona === "string" &&
    d.zona.trim().length > 0 &&
    typeof d.horas === "number" &&
    Number.isInteger(d.horas) &&
    d.horas > 0 &&
    d.horas <= 2147483647 &&
    typeof d.solicitante === "string" &&
    d.solicitante.trim().length > 0 &&
    typeof d.placa === "string"
  );
}

export function validarPlaca(placa: string): boolean {
  return (
    placa.length === 8 &&
    /^[A-Z]{3}-[0-9]{4}$/.test(placa)
  );
}
