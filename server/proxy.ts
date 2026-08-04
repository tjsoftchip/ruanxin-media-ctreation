import { ProxyAgent } from "undici";

const agentCache = new Map<string, ProxyAgent>();

export function getProxyAgent(proxyUrl?: string): ProxyAgent | undefined {
  if (!proxyUrl || !proxyUrl.trim()) return undefined;

  const key = proxyUrl.trim();
  if (agentCache.has(key)) {
    return agentCache.get(key);
  }

  const agent = new ProxyAgent(key);
  agentCache.set(key, agent);
  return agent;
}

export function getFetchOptions(
  proxyUrl?: string
): RequestInit & { dispatcher?: ProxyAgent } {
  const agent = getProxyAgent(proxyUrl);
  return agent ? { dispatcher: agent } : {};
}

export async function fetchWithProxy(
  url: string,
  options: RequestInit & { dispatcher?: ProxyAgent } = {},
  proxyUrl?: string
): Promise<Response> {
  const proxyOptions = getFetchOptions(proxyUrl);
  return fetch(url, { ...options, ...proxyOptions });
}
