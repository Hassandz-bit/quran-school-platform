import assert from "node:assert/strict";
let handler;
Deno.serve = (h) => {
  handler = h;
};
const token = "synthetic-only-authenticated";
const secret = "sb_secret_" + "x".repeat(42);
const url = "https://synthetic.invalid";
Deno.env.delete("SCHOOL_RECOVERY_STORAGE_URL");
Deno.env.delete("SCHOOL_RECOVERY_STORAGE_KEY");
Deno.env.set("SUPABASE_URL", url);
Deno.env.set("SUPABASE_SECRET_KEYS", JSON.stringify({ default: secret }));
Deno.env.set(
  "SUPABASE_PUBLISHABLE_KEYS",
  JSON.stringify({ default: "sb_publishable_" + "y".repeat(42) }),
);
const school = "10000000-0000-4000-8000-000000000001",
  snapshot = "20000000-0000-4000-8000-000000000001",
  admin = "30000000-0000-4000-8000-000000000001";
const { services } = await import("../../supabase/functions/school-recovery/main.ts");
const bucket = "school-recovery-v2",
  path = school + "/" + snapshot + "/0",
  object = "/storage/v1/object/";
let seen = 0;
globalThis.fetch = async (input, options) => {
  seen++;
  assert(input.startsWith(url + "/"));
  assert.equal(options.redirect, "error");
  if (input === url + "/auth/v1/user") {
    assert.equal(options.headers.Authorization, "Bearer " + token);
    assert.notEqual(options.headers.apikey, secret);
    return Response.json({ id: admin });
  }
  assert.equal(options.headers.apikey, secret);
  assert.equal(options.headers.Authorization, undefined);
  if (input === url + "/rest/v1/rpc/school_recovery_v2") {
    assert.deepEqual(JSON.parse(options.body), {
      cmd: "settings",
      s: school,
      a: admin,
      i: null,
      args: {},
    });
    return Response.json({ daily: false });
  }
  if (input === url + object + "sign/" + bucket) {
    assert.deepEqual(JSON.parse(options.body), { paths: [path], expiresIn: 180 });
    return Response.json([{
      path,
      signedURL: "/object/sign/" + bucket + "/" + path + "?token=synthetic",
    }]);
  }
  if (input === url + object + bucket + "/" + path) {
    assert.equal(options.method, "POST");
    assert.equal(options.headers["x-upsert"], undefined);
    assert.equal(options.headers["Content-Type"], "application/octet-stream");
    return Response.json({ Key: path });
  }
  if (input === url + object + "authenticated/" + bucket + "/" + path) {
    assert.equal(options.method, "GET");
    return new Response(new Uint8Array([0, 1, 2]));
  }
  throw Error("unexpected API");
};
const req = (action, auth = false) =>
  new Request(url, {
    method: "POST",
    headers: auth ? { Authorization: "Bearer " + token } : {},
    body: JSON.stringify({ school, action }),
  });
assert.equal((await handler(req("settings"))).status, 401);
assert.equal((await handler(req("tick"))).status, 403);
assert.equal(seen, 0);
assert.deepEqual(await (await handler(req("settings", true))).json(), { daily: false });
const store = services().store("local");
assert.deepEqual(await store.links([path]), [
  url + object + "sign/" + bucket + "/" + path + "?token=synthetic",
]);
await store.put(bucket, path, new Uint8Array([0, 1, 2]), "application/octet-stream");
assert.deepEqual((await store.read(bucket, path)).data, new Uint8Array([0, 1, 2]));
assert.equal(seen, 5);
console.log(
  "PASS Edge main.ts authentication, service RPC contract, create-only storage and scoped 180-second URL (synthetic HTTP)",
);
