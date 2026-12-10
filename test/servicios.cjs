const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { createServer } = require("node:net");
const { setTimeout: esperar } = require("node:timers/promises");

async function puertoLibre() {
  const servidor = createServer();
  servidor.listen(0, "127.0.0.1");
  await once(servidor, "listening");
  const { port } = servidor.address();
  await new Promise((resolve, reject) => {
    servidor.close((error) => error ? reject(error) : resolve());
  });
  return port;
}

async function iniciarServicio(contexto, entrada, entorno, puerto) {
  const proceso = spawn(process.execPath, [entrada], {
    env: { ...process.env, ...entorno },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let salida = "";
  for (const flujo of [proceso.stdout, proceso.stderr]) {
    flujo.setEncoding("utf8");
    flujo.on("data", (datos) => { salida += datos; });
  }

  const cerrado = new Promise((resolve, reject) => {
    proceso.once("close", resolve);
    proceso.once("error", reject);
  });
  contexto.after(async () => {
    proceso.kill();
    await cerrado;
  });

  const url = `http://127.0.0.1:${puerto}`;
  const limite = Date.now() + 5000;
  while (Date.now() < limite && proceso.exitCode === null) {
    try {
      const respuesta = await fetch(`${url}/health`, {
        signal: AbortSignal.timeout(250),
      });
      await respuesta.json();
      if (respuesta.ok) {
        return {
          url,
          salida: () => salida,
          detener: async () => {
            proceso.kill();
            await cerrado;
          },
        };
      }
    } catch {
      // El servicio todavía no está listo para recibir solicitudes.
    }
    await esperar(30);
  }
  throw new Error(`No se pudo iniciar ${entrada}:\n${salida}`);
}

async function iniciarServicios(contexto, { retardo = 0, conCore = true } = {}) {
  const grpc = await puertoLibre();
  const health = await puertoLibre();
  const api = await puertoLibre();
  const core = conCore
    ? await iniciarServicio(contexto, "dist/parking-core/src/index.js", {
      GRPC_PORT: grpc,
      HEALTH_PORT: health,
      RETARDO_MS: retardo,
    }, health)
    : undefined;

  const publico = await iniciarServicio(contexto, "dist/parking-api/src/index.js", {
    PORT: api,
    GRPC_ADDRESS: `127.0.0.1:${grpc}`,
  }, api);
  return { api: publico, core };
}

function reservar(url, datos, clave) {
  return fetch(`${url}/reservas`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": clave },
    body: JSON.stringify(datos),
  });
}

module.exports = { iniciarServicios, reservar };
