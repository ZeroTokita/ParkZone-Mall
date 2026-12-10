const assert = require("node:assert/strict");
const { once } = require("node:events");
const path = require("node:path");
const { test } = require("node:test");
const { setTimeout: esperar } = require("node:timers/promises");
const { Worker } = require("node:worker_threads");
const { iniciarServicios, reservar } = require("./servicios.cjs");

const opciones = { timeout: 30000 };

test("el worker reproduce el ejemplo de la guía", opciones, async () => {
  const worker = new Worker(path.resolve("dist/parking-api/src/reporte-worker.js"), {
    workerData: {
      nombreSistema: "MiSistema",
      n: 1000,
      cupos: [
        { id: "SALA-A", cupo: 25 },
        { id: "SALA-B", cupo: 3 },
        { id: "SALA-C", cupo: 0 },
      ],
    },
  });
  const [resultado] = await once(worker, "message");
  assert.deepEqual(resultado, {
    registros: 1000,
    recursos: [
      { id: "SALA-A", solicitadas: 12293, atendidas: 12084, rechazadas: 209, diasSobredemanda: 66 },
      { id: "SALA-B", solicitadas: 12076, atendidas: 2536, rechazadas: 9540, diasSobredemanda: 796 },
      { id: "SALA-C", solicitadas: 12866, atendidas: 0, rechazadas: 12866, diasSobredemanda: 898 },
    ],
  });
});

async function reporte(url, consulta = "") {
  const respuesta = await fetch(`${url}/reporte${consulta}`);
  assert.equal(respuesta.status, 200);
  const { duracionMs, ...resultado } = await respuesta.json();
  assert.ok(Number.isFinite(duracionMs) && duracionMs >= 0);
  return { duracionMs, resultado };
}

test("11: 50.000 días reproducibles y cupos iniciales independientes de las reservas", opciones, async (t) => {
  const { api } = await iniciarServicios(t);
  const referencia = (await reporte(api.url, "?n=1000")).resultado;
  assert.deepEqual(referencia, {
    registros: 1000,
    recursos: [
      { id: "ZONA-A", solicitadas: 12102, atendidas: 12102, rechazadas: 0, diasSobredemanda: 0 },
      { id: "ZONA-B", solicitadas: 12169, atendidas: 4092, rechazadas: 8077, diasSobredemanda: 724 },
      { id: "ZONA-C", solicitadas: 12328, atendidas: 0, rechazadas: 12328, diasSobredemanda: 873 },
    ],
  });

  const primera = await reporte(api.url, "?n=50000");
  assert.equal(primera.resultado.registros, 50000);

  const reserva = await reservar(api.url, {
    zona: "ZONA-B", horas: 5, solicitante: "Prueba", placa: "ABC-1234",
  }, "cupo-real");
  assert.equal(reserva.status, 201);
  assert.equal((await reserva.json()).disponible, 0);

  const segunda = await reporte(api.url, "?n=50000");
  assert.deepEqual(segunda.resultado, primera.resultado);
});

test("rechaza valores inválidos de n con el formato de error de la API", opciones, async (t) => {
  const { api } = await iniciarServicios(t, { conCore: false });
  for (const consulta of ["?n=", "?n=0", "?n=-1", "?n=1.5", "?n=abc", "?n=1&n=2", "?n=9999999999999999"]) {
    const respuesta = await fetch(`${api.url}/reporte${consulta}`);
    assert.equal(respuesta.status, 400, consulta);
    assert.equal((await respuesta.json()).error, "DATOS_INVALIDOS");
  }
});

test("25.000.000 días por defecto con health disponible durante el cálculo", opciones, async (t) => {
  const { api } = await iniciarServicios(t, { conCore: false });
  let terminado = false;
  const enCurso = reporte(api.url).finally(() => { terminado = true; });
  await esperar(100);
  const inicioHealth = performance.now();
  const health = await fetch(`${api.url}/health`);
  const salud = await health.json();
  const duranteCalculo = !terminado;
  const healthMs = Math.round(performance.now() - inicioHealth);

  const { resultado, duracionMs } = await enCurso;
  assert.equal(health.status, 200);
  assert.equal(salud.sistema, "ParkZone Mall");
  assert.ok(duranteCalculo, "Health debe terminar antes que el reporte");
  assert.equal(resultado.registros, 25_000_000);
  assert.deepEqual(resultado.recursos.map(({ id }) => id), ["ZONA-A", "ZONA-B", "ZONA-C"]);
  for (const { solicitadas, atendidas, rechazadas, diasSobredemanda } of resultado.recursos) {
    assert.equal(atendidas + rechazadas, solicitadas);
    assert.ok(diasSobredemanda <= resultado.registros);
  }
  t.diagnostic(`/health: ${healthMs} ms; /reporte: ${duracionMs} ms`);
});
