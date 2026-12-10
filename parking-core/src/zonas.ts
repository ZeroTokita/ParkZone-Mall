
import { RECURSOS_TARJETA } from "../../config/sistema";

export const zonas = new Map<string, number>([
  ...RECURSOS_TARJETA.map(({ id, cupo }) => [id, cupo] as const),
  ["ZONA-D", 40],
  ["ZONA-E", 35],
  ["ZONA-VIP", 15],
  ["ZONA-MOTOS", 25],
  ["ZONA-ELECTRICA", 10],
]);
