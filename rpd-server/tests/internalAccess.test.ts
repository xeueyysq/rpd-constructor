import test from "node:test";
import assert from "node:assert/strict";
import express, { type ErrorRequestHandler } from "express";
import { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";
import jwt from "jsonwebtoken";
import axios from "axios";
import router from "../app/routes/routes.ts";
import { createNetworkAccess } from "../config/internalAccess.ts";
import { pool } from "../config/db.ts";
import { ErrorUtils } from "../app/utils/Errors.ts";

const secret = "internal-access-test-secret";
const admin = { id: 1, role: 1, userName: "network-test" };

function request(app: express.Express, url: string, address: string, {
  method = "GET", headers = {}, actor = admin,
}: { method?: string; headers?: Record<string, string>; actor?: typeof admin | null } = {}) {
  return new Promise<{ status: number; body: Record<string, unknown>; cacheControl: unknown }>((resolve, reject) => {
    const socket = new Socket();
    Object.defineProperty(socket, "remoteAddress", { value: address });
    const req = new IncomingMessage(socket);
    req.method = method;
    req.url = url;
    req.headers = { ...headers };
    if (actor) req.headers.authorization = `Bearer ${jwt.sign(actor, secret)}`;
    if (method === "POST") {
      req.headers["content-type"] = "application/json";
      req.headers["content-length"] = "2";
    }
    const res = new ServerResponse(req);
    res.end = ((chunk?: unknown) => {
      try {
        resolve({ status: res.statusCode, body: chunk ? JSON.parse(String(chunk)) : {},
          cacheControl: res.getHeader("Cache-Control") });
      } catch (error) { reject(error); }
      return res;
    }) as typeof res.end;
    app(req, res);
    if (method === "POST") req.push("{}");
    req.push(null);
  });
}

test("все закрытые маршруты и capabilities определяют сеть по доверенной цепочке", async (t) => {
  const previous = process.env.ACCESS_TOKEN_SECRET;
  process.env.ACCESS_TOKEN_SECRET = secret;
  t.after(() => {
    if (previous === undefined) delete process.env.ACCESS_TOKEN_SECRET;
    else process.env.ACCESS_TOKEN_SECRET = previous;
  });
  // Отказ в доступе должен завершиться до SQL, внешней 1С и изменения данных.
  const query = t.mock.method(pool, "query", async () => { throw new Error("SQL при отказе в доступе"); });
  const connect = t.mock.method(pool, "connect", async () => { throw new Error("Транзакция при отказе в доступе"); });
  const upstream = t.mock.method(axios, "post", async () => { throw new Error("1С при отказе в доступе"); });
  const app = express();
  app.set("trust proxy", ["172.18.0.2/32"]);
  app.use(express.json());
  app.use("/api", router);
  app.use(((error, _req, res, _next) => {
    void _next;
    ErrorUtils.catchError(res, error);
  }) as ErrorRequestHandler);

  for (const address of ["10.200.0.0", "10.200.255.255", "10.202.0.0", "10.202.255.255", "::ffff:10.200.1.1"]) {
    const result = await request(app, "/api/capabilities", address);
    assert.equal(result.status, 200);
    assert.deepEqual(result.body, { internalAccess: true });
    assert.equal(result.cacheControl, "no-store");
  }
  const denied = ["10.199.255.255", "10.201.0.0", "10.203.0.0", "127.0.0.1", "::1", "203.0.113.1", "::ffff:203.0.113.1"];
  for (const address of denied) {
    const result = await request(app, "/api/capabilities", address, {
      headers: { "x-real-ip": "10.200.1.1", "x-forwarded-for": "10.202.1.1" },
    });
    assert.deepEqual(result.body, { internalAccess: false }, address);
  }
  for (const [forwarded, expected] of [["10.202.1.1", true], ["10.200.1.1, 203.0.113.1", false]] as const) {
    const result = await request(app, "/api/capabilities", "172.18.0.2", {
      headers: { "x-forwarded-for": forwarded },
    });
    assert.deepEqual(result.body, { internalAccess: expected });
  }
  assert.equal((await request(app, "/api/capabilities", "10.200.1.1", { actor: null })).status, 401);

  for (const prefix of ["/api/", "/api/internal/"]) {
    for (const operation of ["create_rpd_complect", "complects/sync/preview", "complects/sync/apply"]) {
      const url = prefix + operation;
      const result = await request(app, url, "203.0.113.1", { method: "POST",
        headers: { "x-real-ip": "10.200.1.1", "x-forwarded-for": "10.202.1.1" } });
      assert.equal(result.status, 403, url);
      assert.equal(result.body.error, "Операция доступна только из университетской сети");
      assert.equal((await request(app, url, "10.200.1.1", { method: "POST", actor: null })).status, 401);
      assert.equal((await request(app, url, "10.200.1.1", { method: "POST", actor: { ...admin, role: 2 } })).status, 403);
      // В разрешённой сети запрос доходит до валидации настоящего контроллера.
      assert.equal((await request(app, url, "10.202.1.1", { method: "POST" })).status, 422, url);
    }
  }
  assert.equal(query.mock.callCount(), 0);
  assert.equal(connect.mock.callCount(), 0);
  assert.equal(upstream.mock.callCount(), 0);
});

test("конфигурация сети проверяет CIDR и явно задаёт локальный доступ", async () => {
  for (const name of ["INTERNAL_ACCESS_CIDRS", "TRUSTED_PROXY_CIDRS"]) {
    for (const value of ["10.200", "10.200.0.0/33", "::1/129", "127.0.0.1/-1", "10.200.0.0/16/extra", "garbage/24"]) {
      assert.throws(() => createNetworkAccess({ [name]: value }), new RegExp(name));
    }
  }
  const policy = createNetworkAccess({ INTERNAL_ACCESS_CIDRS: "127.0.0.1/32,::1/128" });
  const app = express();
  app.set("trust proxy", policy.trustedProxies);
  app.get("/capabilities", policy.capabilities);
  assert.deepEqual((await request(app, "/capabilities", "127.0.0.1")).body, { internalAccess: true });
  assert.deepEqual((await request(app, "/capabilities", "::1")).body, { internalAccess: true });
  assert.deepEqual((await request(app, "/capabilities", "203.0.113.1", {
    headers: { "x-forwarded-for": "127.0.0.1" },
  })).body, { internalAccess: false });
});
