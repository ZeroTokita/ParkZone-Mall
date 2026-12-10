
import path from "node:path";
import * as grpc from "@grpc/grpc-js";
import * as protoLoader from "@grpc/proto-loader";

export interface Zona {
  id: string;
  disponible: number;
}

export interface SolicitudReserva {
  zona: string;
  horas: number;
  solicitante: string;
  placa: string;
}

export interface Reserva extends SolicitudReserva {
  id: string;
  disponible: number;
}

type Callback<T> = (
  error: grpc.ServiceError | null,
  respuesta?: T
) => void;

interface ClienteParqueadero extends grpc.Client {
  consultarZona(
    solicitud: { id: string },
    opciones: grpc.CallOptions,
    callback: Callback<Zona>
  ): grpc.ClientUnaryCall;

  reservar(
    solicitud: SolicitudReserva & { clave: string },
    opciones: grpc.CallOptions,
    callback: Callback<Reserva>
  ): grpc.ClientUnaryCall;
}

const GRPC_ADDRESS =
  process.env.GRPC_ADDRESS ?? "localhost:50051";

const MAX_INTENTOS = 3;
const DEADLINE_MS = 2000;
const BACKOFF_MS = 200;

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
  Parqueadero: {
    new (
      address: string,
      credentials: grpc.ChannelCredentials,
      options?: Partial<grpc.ChannelOptions>
    ): ClienteParqueadero;
  };
};

const cliente = new paquete.Parqueadero(
  GRPC_ADDRESS,
  grpc.credentials.createInsecure(),
  { "grpc.enable_retries": 0 }
);

const esperar = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

function esReintentable(error: unknown): boolean {
  const code = (error as grpc.ServiceError | undefined)?.code;

  return (
    code === grpc.status.UNAVAILABLE ||
    code === grpc.status.DEADLINE_EXCEEDED
  );
}

async function conReintentos<T>(
  operacion: () => Promise<T>
): Promise<T> {
  for (let intento = 1; ; intento++) {
    try {
      return await operacion();
    } catch (error) {
      if (
        intento >= MAX_INTENTOS ||
        !esReintentable(error)
      ) {
        throw error;
      }

      const espera = BACKOFF_MS * 2 ** (intento - 1);

      console.warn(
        `Intento ${intento} fallido. Reintento en ${espera} ms`
      );

      await esperar(espera);
    }
  }
}

function llamada<T>(
  ejecutar: (
    opciones: grpc.CallOptions,
    callback: Callback<T>
  ) => void
): Promise<T> {
  return new Promise((resolve, reject) => {
    ejecutar(
      { deadline: new Date(Date.now() + DEADLINE_MS) },
      (error, respuesta) => {
        if (error) {
          reject(error);
          return;
        }

        if (respuesta === undefined) {
          reject(new Error("Respuesta gRPC vacia"));
          return;
        }

        resolve(respuesta);
      }
    );
  });
}

export function consultarZona(id: string): Promise<Zona> {
  return conReintentos(() =>
    llamada<Zona>((opciones, callback) => {
      cliente.consultarZona({ id }, opciones, callback);
    })
  );
}

export function reservar(
  datos: SolicitudReserva,
  clave: string
): Promise<Reserva> {
  return conReintentos(() =>
    llamada<Reserva>((opciones, callback) => {
      cliente.reservar(
        { ...datos, clave },
        opciones,
        callback
      );
    })
  );
}
