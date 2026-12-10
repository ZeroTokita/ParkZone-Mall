const assert = require("node:assert/strict");
const { test } = require("node:test");
const { setTimeout: esperar } = require("node:timers/promises");
const { iniciarServicios, reservar } = require("./servicios.cjs");

const opciones = { timeout: 25000 };
const datos = { zona: "ZONA-D", horas: 4, solicitante: "Prueba", placa: "ABC-1234" };

async function consultar(url, zona) {
  const respuesta = await fetch(`${url}/zonas/${zona}`);
  assert.equal(respuesta.status, 200);
  return respuesta.json();
}

test("12 y 13: reserva en zona propia y rechazo por cupo insuficiente", opciones, async (t) => {
  const { api } = await iniciarServicios(t);

  assert.deepEqual(await consultar(api.url, "ZONA-D"), { id: "ZONA-D", disponible: 40 });
  const exitosa = await reservar(api.url, datos, "reserva-006");
  assert.equal(exitosa.status, 201);
  const reserva = await exitosa.json();
  assert.ok(reserva.id);
  assert.equal(reserva.disponible, 36);
  assert.deepEqual(await consultar(api.url, "ZONA-D"), { id: "ZONA-D", disponible: 36 });

  const insuficiente = await reservar(api.url, {
    ...datos, zona: "ZONA-E", horas: 36,
  }, "reserva-007");
  assert.equal(insuficiente.status, 409);
  assert.equal((await insuficiente.json()).error, "FAILED_PRECONDITION");
  assert.deepEqual(await consultar(api.url, "ZONA-E"), { id: "ZONA-E", disponible: 35 });
  assert.doesNotMatch(api.salida(), /Reintento/);
});

test("core detenido: health independiente y 503 tras tres intentos", opciones, async (t) => {
  const { api, core } = await iniciarServicios(t);
  assert.deepEqual(await consultar(api.url, "ZONA-A"), { id: "ZONA-A", disponible: 60 });
  await core.detener();

  const health = await fetch(`${api.url}/health`);
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), {
    status: "ok", servicio: "parking-api", sistema: "ParkZone Mall", rev: "TGA-7",
  });

  const sinCore = await fetch(`${api.url}/zonas/ZONA-A`);
  assert.equal(sinCore.status, 503);
  assert.equal((await sinCore.json()).error, "UNAVAILABLE");
  assert.deepEqual(api.salida().match(/Reintento en \d+ ms/g), [
    "Reintento en 200 ms", "Reintento en 400 ms",
  ]);
});

test("reintento por deadline: la misma clave conserva una sola reserva", opciones, async (t) => {
  const { api } = await iniciarServicios(t, { retardo: 3000 });
  const primera = reservar(api.url, datos, "reserva-lenta");
  await esperar(200);
  const simultanea = await reservar(api.url, datos, "reserva-lenta");
  assert.equal(simultanea.status, 409);
  assert.equal((await simultanea.json()).error, "CLAVE_EN_CURSO");

  const exitosa = await primera;
  assert.equal(exitosa.status, 201);
  const reserva = await exitosa.json();
  assert.match(api.salida(), /Reintento en 200 ms/);

  const repetida = await reservar(api.url, datos, "reserva-lenta");
  assert.equal(repetida.status, 201);
  assert.equal(repetida.headers.get("Idempotent-Replayed"), "true");
  assert.deepEqual(await repetida.json(), reserva);
  assert.equal((await consultar(api.url, "ZONA-D")).disponible, 36);
});

test("deadline agotado: 504 y recuperación sin descontar dos veces", opciones, async (t) => {
  const { api } = await iniciarServicios(t, { retardo: 10000 });

  const agotada = await reservar(api.url, datos, "reserva-agotada");
  assert.equal(agotada.status, 504);
  assert.equal((await agotada.json()).error, "DEADLINE_EXCEEDED");
  assert.deepEqual(api.salida().match(/Reintento en \d+ ms/g), [
    "Reintento en 200 ms", "Reintento en 400 ms",
  ]);

  const limite = Date.now() + 5000;
  let disponible;
  do {
    disponible = (await consultar(api.url, "ZONA-D")).disponible;
    if (disponible === 36) break;
    await esperar(100);
  } while (Date.now() < limite);
  assert.equal(disponible, 36);

  const recuperada = await reservar(api.url, datos, "reserva-agotada");
  assert.equal(recuperada.status, 201);
  const reserva = await recuperada.json();
  assert.ok(reserva.id);
  assert.equal(reserva.disponible, 36);
  assert.equal((await consultar(api.url, "ZONA-D")).disponible, 36);
});
