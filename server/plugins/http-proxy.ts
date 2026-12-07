import { installEnvProxy } from "../../src/lib/http-proxy.server.ts";

// Before the first page fetch. Node's fetch does not read HTTP_PROXY by itself.
await installEnvProxy();

export default function httpProxyPlugin() {
  // Installed at import. The plugin stays so Nitro keeps the module in the server build.
}
