import { NOMBRE_SISTEMA } from "../../config/sistema";

import express, {
  type Request,
  type Response,
  type NextFunction,
} from "express";

import { randomUUID } from "node:crypto";
import * as grpc from "@grpc/grpc-js";

import { consultarZona, reservar } from "./grpc-client";
import { validarDatos, validarPlaca } from "./validaciones";
import { registros, generarHuella } from "./idempotencia";

const app = express();
const PORT = Number(process.env.PORT ?? 3000);

app.use(express.json({ limit: "16kb" }));

function responderError(
  res: Response,
  error: unknown
): void {
  const e = error as grpc.ServiceError;

  const errores: Record<number, [number, string]> = {
    [grpc.status.INVALID_ARGUMENT]: [400, "DATOS_INVALIDOS"],
    [grpc.status.NOT_FOUND]: [404, "NOT_FOUND"],
    [grpc.status.FAILED_PRECONDITION]: [409, "FAILED_PRECONDITION"],
    [grpc.status.ALREADY_EXISTS]: [422, "ALREADY_EXISTS"],
    [grpc.status.UNAVAILABLE]: [503, "UNAVAILABLE"],
    [grpc.status.DEADLINE_EXCEEDED]: [504, "DEADLINE_EXCEEDED"],
  };

  const conocido = errores[e?.code];

  if (!conocido) {
    console.error(error);

    res.status(500).json({
      error: "INTERNAL",
      motivo: "Error interno del servidor",
    });
    return;
  }

  const [status, codigo] = conocido;

  res.status(status).json({
    error: codigo,
    motivo: e.details || e.message,
  });
}

// Estado independiente del servicio interno.
app.get("/health", (_req, res) => {
  res.status(200).json({
    status: "ok",
    servicio: "parking-api",
    sistema: NOMBRE_SISTEMA,
    rev: "TGA-7",
  });
});

// Consultar disponibilidad.
app.get("/zonas/:id", async (req, res) => {
  try {
    const zona = await consultarZona(req.params.id);
    res.status(200).json(zona);
  } catch (error) {
    responderError(res, error);
  }
});

// Registrar una reserva.
app.post("/reservas", async (req, res) => {
  if (!validarDatos(req.body)) {
    res.status(400).json({
      error: "DATOS_INVALIDOS",
      motivo: "Los campos enviados no son validos",
    });
    return;
  }

  const datos = req.body;
  const encabezado = req.get("Idempotency-Key");

  if (encabezado !== undefined && !encabezado.trim()) {
    res.status(400).json({
      error: "DATOS_INVALIDOS",
      motivo: "La clave de idempotencia esta vacia",
    });
    return;
  }

  const clave = encabezado ?? randomUUID();
  const huella = generarHuella(datos);

  let registro = registros.get(clave);

  // Comprobar idempotencia antes de la regla de negocio.
  if (registro) {
    if (registro.huella !== huella) {
      res.status(422).json({
        error: "CLAVE_REUTILIZADA",
        motivo: "La clave pertenece a otros datos",
      });
      return;
    }

    if (registro.estado === "en-curso") {
      res.status(409).json({
        error: "CLAVE_EN_CURSO",
        motivo: "La solicitud continua en proceso",
      });
      return;
    }

    if (registro.estado === "completada") {
      res.setHeader("Idempotent-Replayed", "true");
      res.status(201).json(registro.resultado);
      return;
    }
  }

  // Regla propia del parqueadero.
  if (!validarPlaca(datos.placa)) {
    res.status(422).json({
      error: "REGLA_NEGOCIO",
      motivo: "La placa debe tener el formato AAA-1234",
    });
    return;
  }

  if (!registro) {
    registro = {
      huella,
      estado: "en-curso",
    };

    registros.set(clave, registro);
  } else {
    registro.estado = "en-curso";
  }

  try {
    const resultado = await reservar(datos, clave);

    registro.resultado = resultado;
    registro.estado = "completada";

    res.status(201).json(resultado);
  } catch (error) {
    registro.estado = "pendiente";
    responderError(res, error);
  }
});

// Manejo de JSON mal formado.
app.use(
  (
    error: unknown,
    _req: Request,
    res: Response,
    _next: NextFunction
  ) => {
    const status = (error as { status?: number })?.status;

    if (status === 400 || status === 413) {
      res.status(400).json({
        error: "DATOS_INVALIDOS",
        motivo: "El cuerpo JSON no es valido",
      });
      return;
    }

    responderError(res, error);
  }
);

app.listen(PORT, "0.0.0.0", () => {
  console.log(`parking-api disponible en puerto ${PORT}`);
  console.log(`http://localhost:${PORT}/health`);
});
