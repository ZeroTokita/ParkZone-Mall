import { NOMBRE_SISTEMA } from "../../config/sistema";

import express from "express";
import { iniciarGrpc } from "./grpc-server";

const GRPC_PORT = Number(process.env.GRPC_PORT ?? 50051);
const HEALTH_PORT = Number(process.env.HEALTH_PORT ?? 3001);
const RETARDO_MS = Number(process.env.RETARDO_MS ?? 0);

async function main(): Promise<void> {
  if (!Number.isSafeInteger(RETARDO_MS) || RETARDO_MS < 0) {
    throw new Error("RETARDO_MS debe ser un entero no negativo");
  }

  await iniciarGrpc(GRPC_PORT, RETARDO_MS);

  const app = express();

  app.get("/health", (_req, res) => {
    res.status(200).json({
      status: "ok",
      servicio: "parking-core",
      sistema: NOMBRE_SISTEMA,
      rev: "TGA-7",
    });
  });

  app.listen(HEALTH_PORT, "0.0.0.0", () => {
    console.log(
      `Health disponible en http://localhost:${HEALTH_PORT}/health`
    );

    console.log(`Retardo configurado: ${RETARDO_MS} ms`);
  });
}

main().catch((error) => {
  console.error("Error al iniciar parking-core:", error);
  process.exit(1);
});
