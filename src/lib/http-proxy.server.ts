import { readEnv } from "./env.server.ts";

let installed = false;

/**
 * Outbound proxy, if the project actually has one.
 * RelaxDev's `RELAXDEV_PROXY_URL` also sets HTTP_PROXY and HTTPS_PROXY.
 * Node's built-in fetch ignores those unless an undici dispatcher is installed.
 */
export function outboundProxyUrl(source: NodeJS.ProcessEnv = process.env): string | undefined {
  return (
    readEnv("RELAXDEV_PROXY_URL", source) ||
    readEnv("HTTPS_PROXY", source) ||
    readEnv("HTTP_PROXY", source) ||
    readEnv("https_proxy", source) ||
    readEnv("http_proxy", source)
  );
}

export async function installEnvProxy(source: NodeJS.ProcessEnv = process.env): Promise<boolean> {
  if (installed) return true;
  const proxy = outboundProxyUrl(source);
  if (!proxy) return false;
  const { EnvHttpProxyAgent, setGlobalDispatcher } = await import("undici");
  const noProxy = readEnv("NO_PROXY", source) || readEnv("no_proxy", source);
  setGlobalDispatcher(
    new EnvHttpProxyAgent({
      httpProxy: readEnv("HTTP_PROXY", source) || readEnv("http_proxy", source) || proxy,
      httpsProxy: readEnv("HTTPS_PROXY", source) || readEnv("https_proxy", source) || proxy,
      noProxy,
    }),
  );
  installed = true;
  console.info("[proxy] исходящие запросы идут через прокси");
  return true;
}
