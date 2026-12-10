
import path from "node:path";
import { randomUUID } from "node:crypto";
import * as grpc from "@grpc/grpc-js";
import * as protoLoader from "@grpc/proto-loader";
import { zonas } from "./zonas";

interface SolicitudZona {
  id: string;
}

interface Zona {
  id: string;
  disponible: number;
}

interface SolicitudReserva {
  zona: string;
  horas: number;
  solicitante: string;
  placa: string;
  clave: string;
}

interface Reserva extends Omit<SolicitudReserva, "clave"> {
  id: string;
  disponible: number;
}

interface RegistroIdempotencia {
  huella: string;
  resultado?: Reserva;
  enCurso?: Promise<Reserva>;
}

const registros = new Map<string, RegistroIdempotencia>();

const definicion = protoLoader.loadSync(
  path.resolve("proto/parqueadero.proto"),
  {
    keepCase: true,
    defaults: true,
  }
);

const paquete = grpc.loadPackageDefinition(
  definicion
).parqueadero as unknown as {
  Parqueadero: grpc.ServiceClientConstructor;
};

const esperar = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

function errorGrpc(code: grpc.status, message: string) {
  return Object.assign(new Error(message), { code });
}

function consultarZona(
  call: grpc.ServerUnaryCall<SolicitudZona, Zona>,
  callback: grpc.sendUnaryData<Zona>
): void {
  const { id } = call.request;
  const disponible = zonas.get(id);

  if (disponible === undefined) {
    callback(
      errorGrpc(grpc.status.NOT_FOUND, "La zona no existe")
    );
    return;
  }

  callback(null, { id, disponible });
}

async function descontar(
  solicitud: SolicitudReserva,
  retardoMs: number
): Promise<Reserva> {
  if (retardoMs > 0) {
    await esperar(retardoMs);
  }

  const { zona, horas, solicitante, placa } = solicitud;
  const disponible = zonas.get(zona);

  if (disponible === undefined) {
    throw errorGrpc(
      grpc.status.NOT_FOUND,
      "La zona no existe"
    );
  }

  if (horas > disponible) {
    throw errorGrpc(
      grpc.status.FAILED_PRECONDITION,
      "Cupo insuficiente"
    );
  }

  const nuevoDisponible = disponible - horas;

  zonas.set(zona, nuevoDisponible);

  return {
    id: randomUUID(),
    zona,
    horas,
    solicitante,
    placa,
    disponible: nuevoDisponible,
  };
}

async function procesarReserva(
  solicitud: SolicitudReserva,
  retardoMs: number
): Promise<Reserva> {
  const { zona, horas, solicitante, placa, clave } = solicitud;

  if (
    !zona ||
    !clave ||
    !solicitante.trim() ||
    !Number.isInteger(horas) ||
    horas <= 0
  ) {
    throw errorGrpc(
      grpc.status.INVALID_ARGUMENT,
      "Datos invalidos"
    );
  }

  const huella = JSON.stringify([
    zona,
    horas,
    solicitante,
    placa,
  ]);

  let registro = registros.get(clave);

  if (registro) {
    if (registro.huella !== huella) {
      throw errorGrpc(
        grpc.status.ALREADY_EXISTS,
        "La clave pertenece a otra solicitud"
      );
    }

    if (registro.resultado) {
      return registro.resultado;
    }

    if (registro.enCurso) {
      return registro.enCurso;
    }
  } else {
    registro = { huella };
    registros.set(clave, registro);
  }

  registro.enCurso = descontar(solicitud, retardoMs);

  try {
    registro.resultado = await registro.enCurso;
    return registro.resultado;
  } finally {
    registro.enCurso = undefined;
  }
}

export function iniciarGrpc(
  puerto: number,
  retardoMs: number
): Promise<grpc.Server> {
  const servidor = new grpc.Server();

  servidor.addService(paquete.Parqueadero.service, {
    consultarZona,

    reservar: (
      call: grpc.ServerUnaryCall<SolicitudReserva, Reserva>,
      callback: grpc.sendUnaryData<Reserva>
    ) => {
      procesarReserva(call.request, retardoMs)
        .then((reserva) => callback(null, reserva))
        .catch((error) => callback(error));
    },
  });

  return new Promise((resolve, reject) => {
    servidor.bindAsync(
      `0.0.0.0:${puerto}`,
      grpc.ServerCredentials.createInsecure(),
      (error) => {
        if (error) {
          reject(error);
          return;
        }

        console.log(`gRPC escuchando en puerto ${puerto}`);
        resolve(servidor);
      }
    );
  });
}
