import { type Bytes, ensure } from "./archive.ts";
import { handle, type Services, type Storage } from "./service.ts";

type Endpoint = { url: string; apikey: string };
function mapped(name: string) {
  try {
    return JSON.parse(Deno.env.get(name) ?? "{}").default as string | undefined;
  } catch {
    return undefined;
  }
}
function endpoint(url: string, key: string): Endpoint {
  const parsed = new URL(url);
  ensure(parsed.protocol === "https:" && parsed.origin === url && key.length > 20);
  return { url, apikey: key };
}
async function request(
  e: Endpoint,
  path: string,
  payload?: unknown,
  method = "POST",
  type = "application/json",
  jwt?: string,
) {
  const headers: Record<string, string> = {
    apikey: e.apikey,
    "Content-Type": type,
    "Cache-Control": "no-store",
  };
  if (jwt) headers.Authorization = jwt;
  else if (e.apikey.startsWith("eyJ")) headers.Authorization = "Bearer " + e.apikey;
  const res = await fetch(e.url + path, {
    method,
    headers,
    body: payload instanceof Uint8Array ? payload as Bytes : JSON.stringify(payload),
    redirect: "error",
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) {
    if (jwt) throw Error("recovery_unauthorized");
    const reason = await res.json().catch(() => ({}));
    if (path.startsWith("/rest/") && /^recovery_[a-z_]+$/.test(reason?.message)) {
      throw Error(reason.message);
    }
    throw Error("recovery_transport");
  }
  return res;
}
const root = "/storage/v1", bucket = "school-recovery-v2";
function storage(e: Endpoint): Storage {
  return {
    async read(b, path) {
      const response = await request(
        e,
        root + "/object/authenticated/" + b + "/" + path,
        undefined,
        "GET",
      );
      return {
        data: new Uint8Array(await response.arrayBuffer()),
        type: response.headers.get("content-type") ?? "application/octet-stream",
      };
    },
    async put(b, path, bytes, type) {
      const response = await request(e, root + "/object/" + b + "/" + path, bytes, "POST", type);
      await response.body?.cancel();
    },
    async links(paths) {
      const rows = await (await request(e, root + "/object/sign/" + bucket, { paths, expiresIn: 180 }))
        .json();
      return paths.map((path) => {
        const signed = rows.find((r: { path: string }) => r.path === path)?.signedURL;
        ensure(
          typeof signed === "string" && signed.startsWith("/object/sign/" + bucket + "/" + path + "?"),
        );
        return e.url + root + signed;
      });
    },
    async purge(prefix) {
      for (let batch = 0; batch < 100; batch++) {
        const rows =
          await (await request(e, root + "/object/list/" + bucket, { prefix, limit: 100, offset: 0 }))
            .json();
        ensure(Array.isArray(rows) && rows.every((r) => /^[0-9]+$/.test(r.name)));
        if (rows.length === 0) return;
        const result = await request(e, root + "/object/" + bucket, {
          prefixes: rows.map((r) => prefix + r.name),
        }, "DELETE");
        await result.body?.cancel();
      }
      throw Error("recovery_cleanup_pending");
    },
  };
}
export function services(): Services {
  const url = Deno.env.get("SUPABASE_URL")!;
  const project = endpoint(
    url,
    mapped("SUPABASE_SECRET_KEYS") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );
  const client = endpoint(
    url,
    mapped("SUPABASE_PUBLISHABLE_KEYS") ?? Deno.env.get("SUPABASE_ANON_KEY")!,
  );
  const remote = Deno.env.get("SCHOOL_RECOVERY_STORAGE_URL");
  const remoteKey = Deno.env.get("SCHOOL_RECOVERY_STORAGE_KEY");
  const live = storage(project);
  return {
    async actor(req) {
      const auth = req.headers.get("authorization") ?? "";
      ensure(/^Bearer [^\s]+$/i.test(auth), "recovery_unauthorized");
      return (await (await request(client, "/auth/v1/user", undefined, "GET", "application/json", auth))
        .json()).id;
    },
    async rpc(cmd, s, a, i, args) {
      return await (await request(project, "/rest/v1/rpc/school_recovery_v2", { cmd, s, a, i, args }))
        .json();
    },
    live,
    backend: remote || remoteKey ? "remote" : "local",
    store(name) {
      if (name === "local") return live;
      ensure(name === "remote" && remote && remote !== url && remoteKey);
      return storage(endpoint(remote, remoteKey));
    },
  };
}
Deno.serve((req) => handle(req, services()));
